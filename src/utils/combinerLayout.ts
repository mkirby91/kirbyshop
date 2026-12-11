import type {
  BorderStyle,
  CombinerLayoutId,
  CombinerPhoto,
  CombinerSizingMode,
  UniformBoxRatio,
} from '../types';
import { getRotatedDimensions, renderCroppedPhotoCanvas } from './imageOps';

export interface PlacedSlot {
  photoIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComputedCombinerLayout {
  canvasWidth: number;
  canvasHeight: number;
  slots: PlacedSlot[];
  hasExtremeMismatch: boolean;
  suggestedAlternative: 'top-bottom' | 'same-box' | null;
}

export function getEffectiveAspectRatio(photo: CombinerPhoto): number {
  const rot = getRotatedDimensions(photo.naturalWidth, photo.naturalHeight, photo.rotation);
  const w = photo.crop ? rot.width * photo.crop.width : rot.width;
  const h = photo.crop ? rot.height * photo.crop.height : rot.height;
  return Math.max(0.1, Math.min(10, w / Math.max(1, h)));
}

export function getUniformBoxAspect(ratio: UniformBoxRatio): number {
  if (ratio === '4:3') return 4 / 3;
  if (ratio === '3:4') return 3 / 4;
  return 1;
}

export function getDefaultLayoutForCount(count: number): CombinerLayoutId {
  if (count <= 2) return 'side-by-side';
  if (count === 3) return 'two-top-one-bottom';
  return 'grid-2x2';
}

export function getAllowedLayoutsForCount(
  count: number
): { id: CombinerLayoutId; label: string }[] {
  if (count <= 1) {
    return [{ id: 'side-by-side', label: 'Single Photo' }];
  }
  if (count === 2) {
    return [
      { id: 'side-by-side', label: 'Side by Side' },
      { id: 'top-bottom', label: 'Top & Bottom' },
    ];
  }
  if (count === 3) {
    return [
      { id: 'two-top-one-bottom', label: '2 Top + 1 Bottom' },
      { id: 'side-by-side', label: '3 Side by Side' },
      { id: 'grid-2x2', label: '2×2 (1 Blank)' },
    ];
  }
  return [
    { id: 'grid-2x2', label: '2×2 Grid' },
    { id: 'side-by-side', label: '4 Side by Side' },
    { id: 'top-bottom', label: '4 Top & Bottom' },
  ];
}

export interface LayoutComputeOptions {
  photos: CombinerPhoto[];
  layout: CombinerLayoutId;
  sizingMode: CombinerSizingMode;
  uniformBoxRatio: UniformBoxRatio;
  borderStyle: BorderStyle;
  /** Target longest edge in pixels (e.g. 1600 for eBay, or higher for Original) */
  targetLongEdgePx: number;
}

/**
 * Pure geometry solver for KirbyShop's Photo Combiner.
 * Handles both "Keep Each Photo's Shape" (justified flush rows/columns) and
 * "Make All Boxes Same Size" (uniform independent grid cells).
 */
export function computeCombinerLayout(options: LayoutComputeOptions): ComputedCombinerLayout {
  const { photos, layout, sizingMode, uniformBoxRatio, borderStyle, targetLongEdgePx } = options;

  if (photos.length === 0) {
    return {
      canvasWidth: 1200,
      canvasHeight: 800,
      slots: [],
      hasExtremeMismatch: false,
      suggestedAlternative: null,
    };
  }

  // Normalized units: inner gap & outer padding as fraction of reference span (1.0)
  const gapFrac = borderStyle === 'none' ? 0 : 0.012;
  const padFrac = borderStyle === 'none' ? 0 : 0.012;

  const rawSlots: PlacedSlot[] = [];
  let normW = 1;
  let normH = 1;
  let hasExtremeMismatch = false;
  let suggestedAlternative: 'top-bottom' | 'same-box' | null = null;

  if (photos.length === 1) {
    const r = getEffectiveAspectRatio(photos[0]);
    const innerW = 1;
    const innerH = 1 / r;
    normW = innerW + padFrac * 2;
    normH = innerH + padFrac * 2;
    rawSlots.push({
      photoIndex: 0,
      x: padFrac,
      y: padFrac,
      width: innerW,
      height: innerH,
    });
  } else if (sizingMode === 'same-box') {
    const boxAspect = getUniformBoxAspect(uniformBoxRatio);
    const boxW = 1;
    const boxH = 1 / boxAspect;

    if (layout === 'side-by-side') {
      const n = photos.length;
      normW = padFrac * 2 + n * boxW + (n - 1) * gapFrac;
      normH = padFrac * 2 + boxH;
      for (let i = 0; i < n; i++) {
        rawSlots.push({
          photoIndex: i,
          x: padFrac + i * (boxW + gapFrac),
          y: padFrac,
          width: boxW,
          height: boxH,
        });
      }
    } else if (layout === 'top-bottom') {
      const n = photos.length;
      normW = padFrac * 2 + boxW;
      normH = padFrac * 2 + n * boxH + (n - 1) * gapFrac;
      for (let i = 0; i < n; i++) {
        rawSlots.push({
          photoIndex: i,
          x: padFrac,
          y: padFrac + i * (boxH + gapFrac),
          width: boxW,
          height: boxH,
        });
      }
    } else if (layout === 'two-top-one-bottom' && photos.length === 3) {
      const topRowW = 2 * boxW + gapFrac;
      normW = padFrac * 2 + topRowW;
      normH = padFrac * 2 + 2 * boxH + gapFrac;
      rawSlots.push({ photoIndex: 0, x: padFrac, y: padFrac, width: boxW, height: boxH });
      rawSlots.push({
        photoIndex: 1,
        x: padFrac + boxW + gapFrac,
        y: padFrac,
        width: boxW,
        height: boxH,
      });
      // Center the 3rd uniform box cleanly across the bottom, or span width cleanly
      rawSlots.push({
        photoIndex: 2,
        x: padFrac,
        y: padFrac + boxH + gapFrac,
        width: topRowW,
        height: boxH,
      });
    } else {
      // grid-2x2 (3 or 4 photos)
      normW = padFrac * 2 + 2 * boxW + gapFrac;
      normH = padFrac * 2 + 2 * boxH + gapFrac;
      const positions = [
        [0, 0],
        [1, 0],
        [0, 1],
        [1, 1],
      ];
      for (let i = 0; i < Math.min(4, photos.length); i++) {
        const [col, row] = positions[i];
        rawSlots.push({
          photoIndex: i,
          x: padFrac + col * (boxW + gapFrac),
          y: padFrac + row * (boxH + gapFrac),
          width: boxW,
          height: boxH,
        });
      }
    }
  } else {
    // "Keep Each Photo's Shape" — Justified flush rows / columns (zero forced cropping!)
    const ratios = photos.map(getEffectiveAspectRatio);
    const contentW = 1;

    if (layout === 'side-by-side') {
      const n = photos.length;
      const sumR = ratios.reduce((a, b) => a + b, 0);
      const availW = contentW - (n - 1) * gapFrac;
      const rowH = availW / sumR;
      let cursorX = padFrac;
      for (let i = 0; i < n; i++) {
        const w = rowH * ratios[i];
        rawSlots.push({ photoIndex: i, x: cursorX, y: padFrac, width: w, height: rowH });
        cursorX += w + gapFrac;
      }
      normW = contentW + padFrac * 2;
      normH = rowH + padFrac * 2;

      const minR = Math.min(...ratios);
      const maxR = Math.max(...ratios);
      if (maxR / minR > 3.2) {
        hasExtremeMismatch = true;
        suggestedAlternative = 'top-bottom';
      }
    } else if (layout === 'top-bottom') {
      const n = photos.length;
      let cursorY = padFrac;
      for (let i = 0; i < n; i++) {
        const h = contentW / ratios[i];
        rawSlots.push({ photoIndex: i, x: padFrac, y: cursorY, width: contentW, height: h });
        cursorY += h + gapFrac;
      }
      normW = contentW + padFrac * 2;
      normH = cursorY - gapFrac + padFrac;
    } else if (layout === 'two-top-one-bottom' && photos.length === 3) {
      const row1H = (contentW - gapFrac) / (ratios[0] + ratios[1]);
      const w0 = row1H * ratios[0];
      const w1 = row1H * ratios[1];
      const row2H = contentW / ratios[2];

      rawSlots.push({ photoIndex: 0, x: padFrac, y: padFrac, width: w0, height: row1H });
      rawSlots.push({
        photoIndex: 1,
        x: padFrac + w0 + gapFrac,
        y: padFrac,
        width: w1,
        height: row1H,
      });
      rawSlots.push({
        photoIndex: 2,
        x: padFrac,
        y: padFrac + row1H + gapFrac,
        width: contentW,
        height: row2H,
      });
      normW = contentW + padFrac * 2;
      normH = padFrac * 2 + row1H + gapFrac + row2H;

      if (Math.max(ratios[0], ratios[1]) / Math.min(ratios[0], ratios[1]) > 3.2) {
        hasExtremeMismatch = true;
        suggestedAlternative = 'same-box';
      }
    } else {
      // grid-2x2 (3 or 4 photos): Justified Row 1 + Justified Row 2
      const row1H = (contentW - gapFrac) / (ratios[0] + ratios[1]);
      const w0 = row1H * ratios[0];
      const w1 = row1H * ratios[1];
      rawSlots.push({ photoIndex: 0, x: padFrac, y: padFrac, width: w0, height: row1H });
      rawSlots.push({
        photoIndex: 1,
        x: padFrac + w0 + gapFrac,
        y: padFrac,
        width: w1,
        height: row1H,
      });

      if (photos.length === 3) {
        const halfW = (contentW - gapFrac) / 2;
        const row2H = halfW / ratios[2];
        rawSlots.push({
          photoIndex: 2,
          x: padFrac,
          y: padFrac + row1H + gapFrac,
          width: halfW,
          height: row2H,
        });
        normW = contentW + padFrac * 2;
        normH = padFrac * 2 + row1H + gapFrac + row2H;
      } else {
        const row2H = (contentW - gapFrac) / (ratios[2] + ratios[3]);
        const w2 = row2H * ratios[2];
        const w3 = row2H * ratios[3];
        rawSlots.push({
          photoIndex: 2,
          x: padFrac,
          y: padFrac + row1H + gapFrac,
          width: w2,
          height: row2H,
        });
        rawSlots.push({
          photoIndex: 3,
          x: padFrac + w2 + gapFrac,
          y: padFrac + row1H + gapFrac,
          width: w3,
          height: row2H,
        });
        normW = contentW + padFrac * 2;
        normH = padFrac * 2 + row1H + gapFrac + row2H;

        const r1Mismatch = Math.max(ratios[0], ratios[1]) / Math.min(ratios[0], ratios[1]);
        const r2Mismatch = Math.max(ratios[2], ratios[3]) / Math.min(ratios[2], ratios[3]);
        if (Math.max(r1Mismatch, r2Mismatch) > 3.2) {
          hasExtremeMismatch = true;
          suggestedAlternative = 'same-box';
        }
      }
    }
  }

  // Scale normalized layout to exact output pixels cleanly
  const scale = targetLongEdgePx / Math.max(normW, normH);
  const canvasWidth = Math.max(1, Math.round(normW * scale));
  const canvasHeight = Math.max(1, Math.round(normH * scale));

  const slots: PlacedSlot[] = rawSlots.map((s) => ({
    photoIndex: s.photoIndex,
    x: Math.round(s.x * scale),
    y: Math.round(s.y * scale),
    width: Math.max(1, Math.round(s.width * scale)),
    height: Math.max(1, Math.round(s.height * scale)),
  }));

  return {
    canvasWidth,
    canvasHeight,
    slots,
    hasExtremeMismatch,
    suggestedAlternative,
  };
}

/**
 * Renders the full combined image onto a canvas.
 */
export function renderCombinedCanvas(
  layoutResult: ComputedCombinerLayout,
  photos: CombinerPhoto[],
  imageMap: Map<string, HTMLImageElement>,
  sizingMode: CombinerSizingMode,
  borderStyle: BorderStyle
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = layoutResult.canvasWidth;
  canvas.height = layoutResult.canvasHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const bgColor = borderStyle === 'black' ? '#141210' : '#FFFFFF';
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const slot of layoutResult.slots) {
    const photo = photos[slot.photoIndex];
    if (!photo) continue;
    const img = imageMap.get(photo.id);
    if (!img) continue;

    const prepared = renderCroppedPhotoCanvas(img, photo.rotation, photo.crop);

    ctx.save();
    ctx.beginPath();
    ctx.rect(slot.x, slot.y, slot.width, slot.height);
    ctx.clip();

    if (sizingMode === 'keep-shape') {
      ctx.drawImage(prepared, slot.x, slot.y, slot.width, slot.height);
    } else if (photo.slotFit === 'fit') {
      // Fit whole photo cleanly with matching background
      const srcAspect = prepared.width / prepared.height;
      const dstAspect = slot.width / slot.height;
      let drawW = slot.width;
      let drawH = slot.height;
      if (srcAspect > dstAspect) {
        drawH = slot.width / srcAspect;
      } else {
        drawW = slot.height * srcAspect;
      }
      const dx = slot.x + (slot.width - drawW) / 2;
      const dy = slot.y + (slot.height - drawH) / 2;
      ctx.drawImage(prepared, dx, dy, drawW, drawH);
    } else {
      // Fill box cleanly (center cover)
      const srcAspect = prepared.width / prepared.height;
      const dstAspect = slot.width / slot.height;
      let drawW = slot.width;
      let drawH = slot.height;
      if (srcAspect > dstAspect) {
        drawW = slot.height * srcAspect;
      } else {
        drawH = slot.width / srcAspect;
      }
      const dx = slot.x + (slot.width - drawW) / 2;
      const dy = slot.y + (slot.height - drawH) / 2;
      ctx.drawImage(prepared, dx, dy, drawW, drawH);
    }

    ctx.restore();
  }

  return canvas;
}
