import type {
  DecalAsset,
  KirbyShopSheetFile,
  SavedDecalSheet,
  SheetDecalItem,
  SheetSettings,
} from '../types';

export const DEFAULT_SHEET_SETTINGS: SheetSettings = {
  unit: 'in',
  paperType: 'clear',
  spacingIn: 0.08,
  marginIn: 0.35,
  showCutGuides: false,
  showCalibrationBar: true,
  mirrorFlip: false,
  dpi: 300,
};

export function createSheetId(): string {
  return `sheet_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Builds a self-contained SavedDecalSheet containing a deduped snapshot of every
 * DecalAsset referenced by `items` so deleting a decal from My Saved Library never
 * breaks saved sheets.
 */
export function buildSheetSnapshot(params: {
  id: string;
  name: string;
  items: SheetDecalItem[];
  settings: SheetSettings;
  assetsById: Map<string, DecalAsset>;
  createdAt?: number;
  updatedAt?: number;
}): SavedDecalSheet {
  const seen = new Set<string>();
  const assetsSnapshot: DecalAsset[] = [];

  for (const item of params.items) {
    if (seen.has(item.decalId)) continue;
    const asset = params.assetsById.get(item.decalId);
    if (asset) {
      seen.add(item.decalId);
      assetsSnapshot.push({ ...asset });
    }
  }

  const now = params.updatedAt ?? Date.now();
  return {
    id: params.id,
    name: params.name.trim() || 'Untitled Sheet',
    items: params.items.map((it) => ({ ...it })),
    settings: { ...DEFAULT_SHEET_SETTINGS, ...params.settings },
    assetsSnapshot,
    createdAt: params.createdAt ?? now,
    updatedAt: now,
  };
}

/**
 * Generates a clean Windows-safe `.kirbyshop` filename from a sheet title.
 */
export function makeSafeSheetFilename(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `${cleaned || 'decal_sheet'}.kirbyshop`;
}

/**
 * Serializes a SavedDecalSheet into a portable, self-contained `.kirbyshop` JSON string.
 */
export function serializeSheetFile(sheet: SavedDecalSheet): string {
  const payload: KirbyShopSheetFile = {
    format: 'kirbyshop-decal-sheet',
    version: 1,
    exportedAt: new Date().toISOString(),
    sheet: {
      name: sheet.name.trim() || 'Untitled Sheet',
      items: sheet.items,
      settings: sheet.settings,
      assetsSnapshot: sheet.assetsSnapshot,
    },
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Validates and parses a `.kirbyshop` file's JSON text into a fresh SavedDecalSheet.
 * Throws a plain-English error if the file is not a valid KirbyShop sheet.
 */
export function parseSheetFileJson(rawText: string): SavedDecalSheet {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('That file does not look like a valid .kirbyshop sheet file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('That file does not contain a KirbyShop decal sheet.');
  }

  const obj = parsed as Partial<KirbyShopSheetFile>;
  if (obj.format !== 'kirbyshop-decal-sheet' || !obj.sheet || typeof obj.sheet !== 'object') {
    throw new Error('Please choose a .kirbyshop decal sheet file saved from KirbyShop.');
  }

  const rawSheet = obj.sheet;
  if (!Array.isArray(rawSheet.items) || !Array.isArray(rawSheet.assetsSnapshot)) {
    throw new Error('This .kirbyshop file is missing decal sheet data.');
  }

  const validAssets: DecalAsset[] = rawSheet.assetsSnapshot.filter(
    (a): a is DecalAsset =>
      Boolean(a) &&
      typeof a.id === 'string' &&
      typeof a.dataUrl === 'string' &&
      typeof a.widthPx === 'number' &&
      typeof a.heightPx === 'number'
  );

  const assetIds = new Set(validAssets.map((a) => a.id));
  const validItems: SheetDecalItem[] = rawSheet.items
    .filter(
      (it): it is SheetDecalItem =>
        Boolean(it) &&
        typeof it.decalId === 'string' &&
        assetIds.has(it.decalId) &&
        typeof it.quantity === 'number'
    )
    .map((it) => ({
      id: typeof it.id === 'string' ? it.id : `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      decalId: it.decalId,
      maxWidthIn: typeof it.maxWidthIn === 'number' && it.maxWidthIn > 0 ? it.maxWidthIn : null,
      maxHeightIn: typeof it.maxHeightIn === 'number' && it.maxHeightIn > 0 ? it.maxHeightIn : null,
      quantity: Math.max(1, Math.min(500, Math.round(it.quantity))),
      backingColor: typeof it.backingColor === 'string' ? it.backingColor : null,
    }));

  const mergedSettings: SheetSettings = {
    ...DEFAULT_SHEET_SETTINGS,
    ...(rawSheet.settings && typeof rawSheet.settings === 'object' ? rawSheet.settings : {}),
  };

  const now = Date.now();
  return {
    id: createSheetId(),
    name: typeof rawSheet.name === 'string' && rawSheet.name.trim() ? rawSheet.name.trim() : 'Imported Sheet',
    items: validItems,
    settings: mergedSettings,
    assetsSnapshot: validAssets,
    createdAt: now,
    updatedAt: now,
  };
}

export interface SheetSummaryStats {
  distinctDecals: number;
  totalCount: number;
  previewAssets: DecalAsset[];
}

export function getSheetSummaryStats(sheet: SavedDecalSheet): SheetSummaryStats {
  const byId = new Map<string, DecalAsset>();
  for (const a of sheet.assetsSnapshot) byId.set(a.id, a);

  let totalCount = 0;
  const previewAssets: DecalAsset[] = [];
  const seen = new Set<string>();

  for (const it of sheet.items) {
    totalCount += Math.max(0, Math.round(it.quantity));
    if (!seen.has(it.decalId)) {
      const a = byId.get(it.decalId);
      if (a) {
        seen.add(it.decalId);
        if (previewAssets.length < 4) previewAssets.push(a);
      }
    }
  }

  return {
    distinctDecals: sheet.items.length,
    totalCount,
    previewAssets,
  };
}
