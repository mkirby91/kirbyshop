import type { NormalizedCrop, RotationDegrees } from '../types';

export function getRotatedDimensions(
  width: number,
  height: number,
  rotation: RotationDegrees
): { width: number; height: number } {
  if (rotation === 90 || rotation === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}

/**
 * Computes the exact largest width & height matching (imgW / imgH) that fits
 * strictly inside (availW x availH) with zero overflow or distortion.
 */
export function computeContainedBox(
  availW: number,
  availH: number,
  imgW: number,
  imgH: number
): { width: number; height: number } {
  if (availW <= 0 || availH <= 0 || imgW <= 0 || imgH <= 0) {
    return { width: Math.max(1, availW), height: Math.max(1, availH) };
  }
  const imgAspect = imgW / imgH;
  const availAspect = availW / availH;
  if (imgAspect > availAspect) {
    return { width: availW, height: availW / imgAspect };
  }
  return { width: availH * imgAspect, height: availH };
}

/**
 * Draws an image rotated by 0/90/180/270 degrees onto a fresh canvas.
 */
export function renderRotatedCanvas(
  img: HTMLImageElement | HTMLCanvasElement,
  rotation: RotationDegrees
): HTMLCanvasElement {
  const srcW = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const srcH = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
  const { width, height } = getRotatedDimensions(srcW, srcH, rotation);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(img, -srcW / 2, -srcH / 2);
  ctx.restore();
  return canvas;
}

export interface PixelRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Maps a normalized [0..1] crop rectangle to exact integer source pixels on a rotated image.
 */
export function computeCropSourceRect(
  fullW: number,
  fullH: number,
  crop: NormalizedCrop | null
): PixelRect {
  if (!crop) {
    return { sx: 0, sy: 0, sw: fullW, sh: fullH };
  }
  const sx = Math.max(0, Math.min(fullW - 1, Math.round(crop.x * fullW)));
  const sy = Math.max(0, Math.min(fullH - 1, Math.round(crop.y * fullH)));
  const sw = Math.max(1, Math.min(fullW - sx, Math.round(crop.width * fullW)));
  const sh = Math.max(1, Math.min(fullH - sy, Math.round(crop.height * fullH)));
  return { sx, sy, sw, sh };
}

/**
 * Renders a rotated + normalized-cropped image to a canvas, optionally capped at maxEdgePx.
 */
export function renderCroppedPhotoCanvas(
  img: HTMLImageElement,
  rotation: RotationDegrees,
  crop: NormalizedCrop | null,
  maxEdgePx?: number
): HTMLCanvasElement {
  const rotated = renderRotatedCanvas(img, rotation);
  const fullW = rotated.width;
  const fullH = rotated.height;

  const { sx, sy, sw, sh } = computeCropSourceRect(fullW, fullH, crop);

  let outW = sw;
  let outH = sh;
  if (maxEdgePx && Math.max(sw, sh) > maxEdgePx) {
    const scale = maxEdgePx / Math.max(sw, sh);
    outW = Math.max(1, Math.round(sw * scale));
    outH = Math.max(1, Math.round(sh * scale));
  }

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(rotated, sx, sy, sw, sh, 0, 0, outW, outH);
  return out;
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: 'image/jpeg' | 'image/png',
  quality = 0.92
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not encode image.'))),
      mimeType,
      quality
    );
  });
}

export interface BoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

/**
 * Computes the tightest non-transparent bounding box from RGBA pixel data.
 */
export function findOpaqueBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  alphaThreshold = 12
): BoundingBox | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const a = data[rowOffset + x * 4 + 3];
      if (a > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return null;
  }

  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
  };
}

/**
 * Tightly trims transparent margins around a decal canvas so real-world width/height
 * matches the actual printed graphic edge.
 */
export function autoTrimCanvas(canvas: HTMLCanvasElement, padPx = 2): HTMLCanvasElement {
  const ctx = canvas.getContext('2d')!;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const bounds = findOpaqueBounds(imgData.data, canvas.width, canvas.height);
  if (!bounds) {
    return canvas;
  }

  const out = document.createElement('canvas');
  out.width = bounds.width + padPx * 2;
  out.height = bounds.height + padPx * 2;
  const outCtx = out.getContext('2d')!;
  outCtx.drawImage(
    canvas,
    bounds.minX,
    bounds.minY,
    bounds.width,
    bounds.height,
    padPx,
    padPx,
    bounds.width,
    bounds.height
  );
  return out;
}

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export function sampleCornerBackground(data: Uint8ClampedArray, width: number, height: number): {
  rgb: RGB;
  hasTransparency: boolean;
  isChromaGreen: boolean;
  isNearWhite: boolean;
} {
  const coords = [
    [1, 1],
    [Math.max(0, width - 2), 1],
    [1, Math.max(0, height - 2)],
    [Math.max(0, width - 2), Math.max(0, height - 2)],
  ];
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let transparentCount = 0;

  for (const [x, y] of coords) {
    const idx = (y * width + x) * 4;
    if (data[idx + 3] < 40) {
      transparentCount++;
    } else {
      rSum += data[idx];
      gSum += data[idx + 1];
      bSum += data[idx + 2];
    }
  }

  if (transparentCount >= 2) {
    return {
      rgb: { r: 255, g: 255, b: 255 },
      hasTransparency: true,
      isChromaGreen: false,
      isNearWhite: false,
    };
  }

  const opaque = Math.max(1, coords.length - transparentCount);
  const rgb = {
    r: Math.round(rSum / opaque),
    g: Math.round(gSum / opaque),
    b: Math.round(bSum / opaque),
  };
  const isChromaGreen = rgb.g > 180 && rgb.g - rgb.r > 70 && rgb.g - rgb.b > 70;
  const isNearWhite = rgb.r > 230 && rgb.g > 230 && rgb.b > 230;
  return { rgb, hasTransparency: false, isChromaGreen, isNearWhite };
}

export interface RemoveBgOptions {
  targetRgb: RGB;
  /** Color distance threshold (0..180), default 42 */
  tolerance: number;
  /** If true, removes matching color everywhere including inside letters (e.g. O, 8, A). If false, only flood-fills from edges. */
  includeInterior: boolean;
  /** Enables green-spill decontamination when removing chroma-key green backgrounds */
  decontaminateGreen?: boolean;
}

/**
 * Pure RGBA pixel processor for solid-color / chroma-key background removal with
 * soft anti-aliased edge transitions and optional green-fringe decontamination.
 */
export function removeSolidBackgroundInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options: RemoveBgOptions
): void {
  const { targetRgb, tolerance, includeInterior, decontaminateGreen } = options;
  const softBand = Math.max(14, tolerance * 0.45);
  const hardThresh = tolerance;
  const maxThresh = tolerance + softBand;

  const colorDist = (r: number, g: number, b: number) => {
    const dr = r - targetRgb.r;
    const dg = g - targetRgb.g;
    const db = b - targetRgb.b;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  if (includeInterior) {
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a === 0) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const dist = colorDist(r, g, b);

      if (dist <= hardThresh) {
        data[i + 3] = 0;
      } else if (dist < maxThresh) {
        const factor = (dist - hardThresh) / softBand;
        data[i + 3] = Math.round(a * factor);
        if (decontaminateGreen && g > Math.max(r, b)) {
          data[i + 1] = Math.round(Math.max(r, b));
        }
      } else if (decontaminateGreen && g > Math.max(r, b) + 35 && g > 130) {
        // Gentle green spill suppression on border anti-aliased pixels
        const maxRB = Math.max(r, b);
        data[i + 1] = Math.round(maxRB + (g - maxRB) * 0.25);
      }
    }
    return;
  }

  // Outer-edge BFS flood-fill
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const tryEnqueue = (x: number, y: number) => {
    const pos = y * width + x;
    if (visited[pos]) return;
    const idx = pos * 4;
    if (data[idx + 3] === 0) {
      visited[pos] = 1;
      queue[tail++] = pos;
      return;
    }
    const dist = colorDist(data[idx], data[idx + 1], data[idx + 2]);
    if (dist <= maxThresh) {
      visited[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < width; x++) {
    tryEnqueue(x, 0);
    tryEnqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    tryEnqueue(0, y);
    tryEnqueue(width - 1, y);
  }

  while (head < tail) {
    const pos = queue[head++];
    const x = pos % width;
    const y = (pos - x) / width;
    const idx = pos * 4;
    const dist = colorDist(data[idx], data[idx + 1], data[idx + 2]);

    if (dist <= hardThresh) {
      data[idx + 3] = 0;
      if (x > 0) tryEnqueue(x - 1, y);
      if (x < width - 1) tryEnqueue(x + 1, y);
      if (y > 0) tryEnqueue(x, y - 1);
      if (y < height - 1) tryEnqueue(x, y + 1);
    } else if (dist < maxThresh) {
      const factor = (dist - hardThresh) / softBand;
      data[idx + 3] = Math.round(data[idx + 3] * factor);
      if (decontaminateGreen && data[idx + 1] > Math.max(data[idx], data[idx + 2])) {
        data[idx + 1] = Math.round(Math.max(data[idx], data[idx + 2]));
      }
    }
  }
}

/**
 * Checks whether an isolated decal contains significant opaque near-white pixels
 * (important reminder when printing on clear waterslide decal paper).
 */
export function detectWhitePixels(data: Uint8ClampedArray): boolean {
  let opaqueCount = 0;
  let whiteCount = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 180) continue;
    opaqueCount++;
    if (data[i] >= 235 && data[i + 1] >= 235 && data[i + 2] >= 235) {
      whiteCount++;
    }
  }
  if (opaqueCount === 0) return false;
  return whiteCount / opaqueCount >= 0.015;
}

/**
 * Standard CRC32 table for PNG chunk checksums.
 */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Injects a standard PNG `pHYs` chunk specifying exact print DPI (e.g. 300 or 600 DPI)
 * so Windows, Photoshop, and print utilities automatically respect the exact physical 8.5"x11" size.
 */
export function injectPngDpi(pngBytes: Uint8Array, dpi: number): Uint8Array {
  // PNG signature is 8 bytes; IHDR chunk is always first (4 len + 4 type + 13 data + 4 crc = 25 bytes)
  if (pngBytes.length < 33 || pngBytes[0] !== 0x89 || pngBytes[1] !== 0x50) {
    return pngBytes;
  }

  const ppm = Math.round(dpi / 0.0254); // pixels per meter
  const physChunk = new Uint8Array(21); // 4 len + 4 type + 9 data + 4 crc
  const view = new DataView(physChunk.buffer);
  view.setUint32(0, 9, false); // data length = 9
  physChunk[4] = 0x70; // 'p'
  physChunk[5] = 0x48; // 'H'
  physChunk[6] = 0x59; // 'Y'
  physChunk[7] = 0x73; // 's'
  view.setUint32(8, ppm, false); // X pixels per unit
  view.setUint32(12, ppm, false); // Y pixels per unit
  physChunk[16] = 1; // unit specifier: 1 = meter
  const crc = crc32(physChunk.subarray(4, 17));
  view.setUint32(17, crc, false);

  // Strip any existing pHYs chunk and insert right after IHDR (offset 33)
  const chunks: Uint8Array[] = [pngBytes.subarray(0, 33), physChunk];
  let offset = 33;
  while (offset + 12 <= pngBytes.length) {
    const chunkView = new DataView(pngBytes.buffer, pngBytes.byteOffset + offset, 8);
    const len = chunkView.getUint32(0, false);
    const total = 12 + len;
    const isPhys =
      pngBytes[offset + 4] === 0x70 &&
      pngBytes[offset + 5] === 0x48 &&
      pngBytes[offset + 6] === 0x59 &&
      pngBytes[offset + 7] === 0x73;
    if (!isPhys) {
      chunks.push(pngBytes.subarray(offset, offset + total));
    }
    offset += total;
  }

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const c of chunks) {
    out.set(c, cursor);
    cursor += c.length;
  }
  return out;
}
