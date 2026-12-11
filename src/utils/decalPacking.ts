import type { DecalAsset, MeasureUnit, SheetDecalItem, SheetSettings } from '../types';

export const US_LETTER_WIDTH_IN = 8.5;
export const US_LETTER_HEIGHT_IN = 11.0;
export const MM_PER_INCH = 25.4;
export const POINTS_PER_INCH = 72;
export const CALIBRATION_HEADER_IN = 0.42;

export function inchesToMm(inches: number): number {
  return inches * MM_PER_INCH;
}

export function mmToInches(mm: number): number {
  return mm / MM_PER_INCH;
}

export function formatUnitValue(inches: number, unit: MeasureUnit): string {
  if (unit === 'mm') {
    return `${(inches * MM_PER_INCH).toFixed(1)} mm`;
  }
  return `${inches.toFixed(2)}"`;
}

export interface ResolvedDecalSize {
  widthIn: number;
  heightIn: number;
}

/**
 * Resolves exact physical width and height (in inches) while preserving aspect ratio.
 * Supports setting Max Width only, Max Height only, or both (fits within box).
 */
export function resolveDecalPhysicalSize(
  asset: Pick<DecalAsset, 'widthPx' | 'heightPx'>,
  maxWidthIn: number | null,
  maxHeightIn: number | null,
  maxPrintableW = US_LETTER_WIDTH_IN - 0.7,
  maxPrintableH = US_LETTER_HEIGHT_IN - 1.2
): ResolvedDecalSize {
  const aspect = Math.max(0.05, asset.widthPx / Math.max(1, asset.heightPx));

  const validW = maxWidthIn !== null && Number.isFinite(maxWidthIn) && maxWidthIn > 0 ? maxWidthIn : null;
  const validH = maxHeightIn !== null && Number.isFinite(maxHeightIn) && maxHeightIn > 0 ? maxHeightIn : null;

  let w: number;
  let h: number;

  if (validW !== null && validH !== null) {
    // Fit proportionally inside [validW, validH]
    if (validW / validH > aspect) {
      h = validH;
      w = h * aspect;
    } else {
      w = validW;
      h = w / aspect;
    }
  } else if (validW !== null) {
    w = validW;
    h = w / aspect;
  } else if (validH !== null) {
    h = validH;
    w = h * aspect;
  } else {
    // Sensible Hot Wheels default (0.50 in longest edge)
    if (aspect >= 1) {
      w = 0.5;
      h = w / aspect;
    } else {
      h = 0.5;
      w = h * aspect;
    }
  }

  // Clamp cleanly to printable sheet bounds
  if (w > maxPrintableW) {
    w = maxPrintableW;
    h = w / aspect;
  }
  if (h > maxPrintableH) {
    h = maxPrintableH;
    w = h * aspect;
  }

  return {
    widthIn: Math.max(0.05, w),
    heightIn: Math.max(0.05, h),
  };
}

export interface PlacedDecalInstance {
  itemId: string;
  decalId: string;
  xIn: number;
  yIn: number;
  widthIn: number;
  heightIn: number;
  backingColor: string | null;
}

export interface PackedSheetPage {
  pageNumber: number;
  placements: PlacedDecalInstance[];
  /** Bottom-most occupied Y coordinate in inches */
  usedHeightIn: number;
  /** Percentage (0..100) of vertical printable area used */
  usedPercent: number;
}

export interface PackedDecalSheet {
  pages: PackedSheetPage[];
  totalDecals: number;
  printableWidthIn: number;
  printableHeightIn: number;
}

/**
 * Packs decal groups cleanly in horizontal rows onto US Letter (8.5" x 11") pages.
 * Keeps each decal group together in neat rows for easy cutting, spilling cleanly onto
 * Page 2+ when needed.
 */
export function packDecalSheet(
  items: SheetDecalItem[],
  assetsById: Map<string, DecalAsset>,
  settings: SheetSettings
): PackedDecalSheet {
  const margin = Math.max(0.2, Math.min(1.0, settings.marginIn));
  const spacing = Math.max(0.02, Math.min(0.5, settings.spacingIn));
  const headerOffset = settings.showCalibrationBar ? CALIBRATION_HEADER_IN : 0;

  const startX = margin;
  const startY = margin + headerOffset;
  const printableWidthIn = US_LETTER_WIDTH_IN - margin * 2;
  const printableHeightIn = US_LETTER_HEIGHT_IN - startY - margin;
  const maxY = US_LETTER_HEIGHT_IN - margin;

  const pages: PackedSheetPage[] = [];
  let currentPlacements: PlacedDecalInstance[] = [];
  let cursorY = startY;
  let totalDecals = 0;

  const finishPage = () => {
    const usedH = Math.max(0, cursorY - startY);
    const usedPercent = Math.min(100, Math.round((usedH / Math.max(0.1, printableHeightIn)) * 100));
    pages.push({
      pageNumber: pages.length + 1,
      placements: currentPlacements,
      usedHeightIn: usedH,
      usedPercent,
    });
    currentPlacements = [];
    cursorY = startY;
  };

  for (const item of items) {
    const asset = assetsById.get(item.decalId);
    if (!asset) continue;
    const qty = Math.max(0, Math.min(500, Math.round(item.quantity)));
    if (qty === 0) continue;

    const { widthIn, heightIn } = resolveDecalPhysicalSize(
      asset,
      item.maxWidthIn,
      item.maxHeightIn,
      printableWidthIn,
      printableHeightIn
    );

    const perRow = Math.max(1, Math.floor((printableWidthIn + spacing) / (widthIn + spacing)));
    let remaining = qty;

    while (remaining > 0) {
      // Check if a new row of this decal fits vertically on the current page
      if (cursorY + heightIn > maxY + 0.0001 && currentPlacements.length > 0) {
        finishPage();
      }

      const rowCount = Math.min(perRow, remaining);
      for (let col = 0; col < rowCount; col++) {
        currentPlacements.push({
          itemId: item.id,
          decalId: item.decalId,
          xIn: startX + col * (widthIn + spacing),
          yIn: cursorY,
          widthIn,
          heightIn,
          backingColor: settings.paperType === 'white' ? item.backingColor : null,
        });
        totalDecals++;
      }

      remaining -= rowCount;
      cursorY += heightIn + spacing;
    }

    // Small extra separation between distinct decal groups for easier scissor cutting
    cursorY += Math.min(0.1, spacing * 0.6);
  }

  if (currentPlacements.length > 0 || pages.length === 0) {
    finishPage();
  }

  return {
    pages,
    totalDecals,
    printableWidthIn,
    printableHeightIn,
  };
}
