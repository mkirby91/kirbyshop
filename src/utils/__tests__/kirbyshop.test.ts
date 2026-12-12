import { describe, expect, it } from 'vitest';
import type { CombinerPhoto, DecalAsset, SheetDecalItem, SheetSettings } from '../../types';
import { computeCombinerLayout, getEffectiveAspectRatio } from '../combinerLayout';
import {
  CALIBRATION_HEADER_IN,
  inchesToMm,
  mmToInches,
  packDecalSheet,
  resolveDecalPhysicalSize,
  US_LETTER_HEIGHT_IN,
  US_LETTER_WIDTH_IN,
} from '../decalPacking';
import {
  computeContainedBox,
  computeCropSourceRect,
  detectWhitePixels,
  findOpaqueBounds,
  injectPngDpi,
  removeSolidBackgroundInPlace,
  sampleCornerBackground,
} from '../imageOps';
import {
  fitAspectCrop,
  fitCropToAspect,
  isNearlyFullCrop,
} from '../../components/InlineCropCanvas';
import { buildExtractDecalPrompt, buildNewDecalPrompt } from '../../config/geminiPrompts';

describe('combinerLayout', () => {
  const makePhoto = (id: string, w: number, h: number): CombinerPhoto => ({
    id,
    name: `${id}.jpg`,
    dataUrl: '',
    naturalWidth: w,
    naturalHeight: h,
    rotation: 0,
    crop: null,
    slotFit: 'fill',
  });

  it('computes effective aspect ratio with rotation and explicit crop', () => {
    const p = makePhoto('p1', 2000, 1000); // 2:1
    expect(getEffectiveAspectRatio(p)).toBeCloseTo(2.0, 4);

    const rotated: CombinerPhoto = { ...p, rotation: 90 }; // becomes 1000 x 2000 -> 0.5
    expect(getEffectiveAspectRatio(rotated)).toBeCloseTo(0.5, 4);

    const cropped: CombinerPhoto = {
      ...p,
      crop: { x: 0.25, y: 0, width: 0.5, height: 1 }, // 1000 x 1000 -> 1.0
    };
    expect(getEffectiveAspectRatio(cropped)).toBeCloseTo(1.0, 4);
  });

  it('aligns mixed aspect ratios with flush outer edges in Keep-Shape side-by-side mode', () => {
    const wide = makePhoto('a', 1600, 1200); // 4:3
    const tall = makePhoto('b', 900, 1200); // 3:4
    const res = computeCombinerLayout({
      photos: [wide, tall],
      layout: 'side-by-side',
      sizingMode: 'keep-shape',
      uniformBoxRatio: '4:3',
      borderStyle: 'white',
      targetLongEdgePx: 1600,
    });

    expect(res.slots).toHaveLength(2);
    // Both photos share identical height in side-by-side Keep-Shape mode
    expect(res.slots[0].height).toBe(res.slots[1].height);
    // Wide photo gets proportionally wider slot than tall photo
    expect(res.slots[0].width).toBeGreaterThan(res.slots[1].width);
    expect(res.hasExtremeMismatch).toBe(false);
  });

  it('keeps other slots completely untouched when cropping one photo in Same-Box 2x2 mode', () => {
    const photos = [
      makePhoto('1', 1600, 1200),
      makePhoto('2', 1200, 1600),
      makePhoto('3', 2000, 1000),
      makePhoto('4', 1000, 1000),
    ];
    const before = computeCombinerLayout({
      photos,
      layout: 'grid-2x2',
      sizingMode: 'same-box',
      uniformBoxRatio: '1:1',
      borderStyle: 'white',
      targetLongEdgePx: 1600,
    });

    const afterPhotos = photos.map((p, i) =>
      i === 2 ? { ...p, crop: { x: 0.1, y: 0.1, width: 0.4, height: 0.7 } } : p
    );
    const after = computeCombinerLayout({
      photos: afterPhotos,
      layout: 'grid-2x2',
      sizingMode: 'same-box',
      uniformBoxRatio: '1:1',
      borderStyle: 'white',
      targetLongEdgePx: 1600,
    });

    expect(after.slots).toEqual(before.slots);
  });

  it('detects extreme aspect ratio mismatch in justified side-by-side rows', () => {
    const pano = makePhoto('pano', 2400, 600); // 4:1
    const skinny = makePhoto('skinny', 400, 1200); // 1:3
    const res = computeCombinerLayout({
      photos: [pano, skinny],
      layout: 'side-by-side',
      sizingMode: 'keep-shape',
      uniformBoxRatio: '4:3',
      borderStyle: 'none',
      targetLongEdgePx: 1600,
    });
    expect(res.hasExtremeMismatch).toBe(true);
    expect(res.suggestedAlternative).toBe('top-bottom');
  });
});

describe('decalPacking', () => {
  const defaultSettings: SheetSettings = {
    unit: 'in',
    paperType: 'clear',
    spacingIn: 0.1,
    marginIn: 0.35,
    showCutGuides: false,
    showCalibrationBar: true,
    mirrorFlip: false,
    dpi: 300,
  };

  it('converts inches and millimeters accurately', () => {
    expect(inchesToMm(1)).toBeCloseTo(25.4, 5);
    expect(mmToInches(25.4)).toBeCloseTo(1, 5);
  });

  it('resolves aspect-locked decal physical sizes for maxW only, maxH only, and both', () => {
    const wideAsset = { widthPx: 1000, heightPx: 500 }; // 2:1

    const byW = resolveDecalPhysicalSize(wideAsset, 0.8, null);
    expect(byW.widthIn).toBeCloseTo(0.8, 4);
    expect(byW.heightIn).toBeCloseTo(0.4, 4);

    const byH = resolveDecalPhysicalSize(wideAsset, null, 0.25);
    expect(byH.widthIn).toBeCloseTo(0.5, 4);
    expect(byH.heightIn).toBeCloseTo(0.25, 4);

    // Bounded by both 1.0" wide and 0.3" tall -> height wins (0.6" x 0.3")
    const byBoth = resolveDecalPhysicalSize(wideAsset, 1.0, 0.3);
    expect(byBoth.widthIn).toBeCloseTo(0.6, 4);
    expect(byBoth.heightIn).toBeCloseTo(0.3, 4);
  });

  it('packs multiple decal batches (20 + 15 + 30) neatly inside US Letter margins and overflows cleanly', () => {
    const a1: DecalAsset = {
      id: 'd1',
      name: '55',
      dataUrl: '',
      widthPx: 500,
      heightPx: 500,
      hasWhitePixels: false,
      createdAt: 1,
      source: 'text-maker',
    };
    const a2: DecalAsset = {
      id: 'd2',
      name: 'Stripe',
      dataUrl: '',
      widthPx: 1200,
      heightPx: 300,
      hasWhitePixels: false,
      createdAt: 2,
      source: 'upload',
    };

    const assetsById = new Map<string, DecalAsset>([
      ['d1', a1],
      ['d2', a2],
    ]);

    const items: SheetDecalItem[] = [
      { id: 'i1', decalId: 'd1', maxWidthIn: 0.5, maxHeightIn: null, quantity: 20, backingColor: null },
      { id: 'i2', decalId: 'd2', maxWidthIn: 1.0, maxHeightIn: null, quantity: 15, backingColor: null },
      { id: 'i3', decalId: 'd1', maxWidthIn: 0.3, maxHeightIn: null, quantity: 30, backingColor: null },
    ];

    const packed = packDecalSheet(items, assetsById, defaultSettings);
    expect(packed.totalDecals).toBe(65);
    expect(packed.pages.length).toBe(1);

    for (const p of packed.pages[0].placements) {
      expect(p.xIn).toBeGreaterThanOrEqual(defaultSettings.marginIn - 0.001);
      expect(p.xIn + p.widthIn).toBeLessThanOrEqual(US_LETTER_WIDTH_IN - defaultSettings.marginIn + 0.001);
      expect(p.yIn).toBeGreaterThanOrEqual(defaultSettings.marginIn + CALIBRATION_HEADER_IN - 0.001);
      expect(p.yIn + p.heightIn).toBeLessThanOrEqual(US_LETTER_HEIGHT_IN - defaultSettings.marginIn + 0.001);
    }
  });
});

describe('imageOps & prompts', () => {
  it('finds exact opaque bounding box for auto-trim', () => {
    const w = 10;
    const h = 10;
    const data = new Uint8ClampedArray(w * h * 4);
    // Set opaque pixels at (3,2) and (7,8)
    const setPx = (x: number, y: number) => {
      const i = (y * w + x) * 4;
      data[i] = 200;
      data[i + 1] = 20;
      data[i + 2] = 20;
      data[i + 3] = 255;
    };
    setPx(3, 2);
    setPx(7, 8);

    const bounds = findOpaqueBounds(data, w, h);
    expect(bounds).toEqual({
      minX: 3,
      minY: 2,
      maxX: 7,
      maxY: 8,
      width: 5,
      height: 7,
    });
  });

  it('removes chroma-key green background while keeping white pixels intact', () => {
    const w = 4;
    const h = 4;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      // Fill with #00FF00 green
      data[i * 4] = 0;
      data[i * 4 + 1] = 255;
      data[i * 4 + 2] = 0;
      data[i * 4 + 3] = 255;
    }
    // Put a white pixel at center (1,1)
    const center = (1 * w + 1) * 4;
    data[center] = 255;
    data[center + 1] = 255;
    data[center + 2] = 255;
    data[center + 3] = 255;

    const corner = sampleCornerBackground(data, w, h);
    expect(corner.isChromaGreen).toBe(true);

    removeSolidBackgroundInPlace(data, w, h, {
      targetRgb: { r: 0, g: 255, b: 0 },
      tolerance: 60,
      includeInterior: true,
      decontaminateGreen: true,
    });

    // Corner green removed
    expect(data[3]).toBe(0);
    // White center preserved!
    expect(data[center + 3]).toBe(255);
    expect(detectWhitePixels(data)).toBe(true);
  });

  it('injects a valid PNG pHYs 300 DPI chunk after IHDR', () => {
    // Minimal fake PNG header (8-byte sig + 25-byte IHDR + 12-byte IEND)
    const fakePng = new Uint8Array(8 + 25 + 12);
    fakePng.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    // IHDR length = 13
    fakePng[11] = 13;
    fakePng.set([0x49, 0x48, 0x44, 0x52], 12);
    // IEND length = 0
    fakePng.set([0x49, 0x45, 0x4e, 0x44], 8 + 25 + 4);

    const out = injectPngDpi(fakePng, 300);
    expect(out.length).toBe(fakePng.length + 21);
    // pHYs chunk starts at offset 33
    expect(String.fromCharCode(out[37], out[38], out[39], out[40])).toBe('pHYs');
    const view = new DataView(out.buffer);
    const ppm = view.getUint32(41, false);
    expect(ppm).toBe(Math.round(300 / 0.0254)); // 11811
    expect(out[49]).toBe(1); // meter unit
  });

  it('selects pure white vs chroma-key green background in Gemini prompts and builds URL-safe ?prompt= links', async () => {
    const { buildGeminiPromptUrl } = await import('../../config/geminiPrompts');
    const noWhite = buildNewDecalPrompt({ description: 'red 55', containsWhite: false });
    expect(noWhite).toContain('#FFFFFF');

    const withWhite = buildExtractDecalPrompt({ description: 'white STP logo', containsWhite: true });
    expect(withWhite).toContain('#00FF00');

    const url = buildGeminiPromptUrl(withWhite);
    expect(url.startsWith('https://gemini.google.com/app?prompt=')).toBe(true);
    expect(decodeURIComponent(url.split('?prompt=')[1])).toBe(withWhite);
  });
});

describe('crop alignment & accuracy', () => {
  it('fits any image strictly inside a padded tile container with zero vertical/horizontal overflow', () => {
    const cases = [
      // Padded tile from a 2-up side-by-side slot (top 58px reserved for Done bar -> shorter height!)
      { availW: 480, availH: 260, imgW: 800, imgH: 600 },
      // Tall portrait photo inside a wide tile
      { availW: 420, availH: 240, imgW: 600, imgH: 1000 },
      // Wide landscape photo inside a narrow tile
      { availW: 200, availH: 380, imgW: 1600, imgH: 900 },
      // Square photo inside a non-square stage
      { availW: 640, availH: 480, imgW: 1000, imgH: 1000 },
    ];

    for (const c of cases) {
      const box = computeContainedBox(c.availW, c.availH, c.imgW, c.imgH);
      // Never overflows the available box (prevents top/bottom clipping outside crop rect!)
      expect(box.width).toBeLessThanOrEqual(c.availW + 1e-6);
      expect(box.height).toBeLessThanOrEqual(c.availH + 1e-6);
      // Exact aspect ratio match so normalized [0..1] crop coords map 1:1 to image pixels
      expect(box.width / box.height).toBeCloseTo(c.imgW / c.imgH, 5);
      // Maximally fills at least one dimension
      const fillsW = Math.abs(box.width - c.availW) < 1e-4;
      const fillsH = Math.abs(box.height - c.availH) < 1e-4;
      expect(fillsW || fillsH).toBe(true);
    }
  });

  it('maps normalized crop rectangles to exact source pixels and preserves full bounds when null', () => {
    expect(computeCropSourceRect(800, 600, null)).toEqual({
      sx: 0,
      sy: 0,
      sw: 800,
      sh: 600,
    });

    // Cropping off the top 25% of an 800x600 image must slice starting at y=150 with height=450
    expect(
      computeCropSourceRect(800, 600, { x: 0, y: 0.25, width: 1, height: 0.75 })
    ).toEqual({
      sx: 0,
      sy: 150,
      sw: 800,
      sh: 450,
    });

    // Center sub-crop
    expect(
      computeCropSourceRect(1000, 800, { x: 0.1, y: 0.2, width: 0.5, height: 0.5 })
    ).toEqual({
      sx: 100,
      sy: 160,
      sw: 500,
      sh: 400,
    });
  });

  it('keeps aspect-fitted crops strictly inside [0..1] and recognizes full-image crops cleanly', () => {
    expect(isNearlyFullCrop({ x: 0, y: 0, width: 1, height: 1 })).toBe(true);
    expect(isNearlyFullCrop({ x: 0, y: 0.05, width: 1, height: 0.95 })).toBe(false);

    const squareOnWide = fitAspectCrop(1600, 800, 1);
    expect(squareOnWide.x).toBeCloseTo(0.25, 5);
    expect(squareOnWide.width).toBeCloseTo(0.5, 5);
    expect(squareOnWide.y).toBe(0);
    expect(squareOnWide.height).toBe(1);

    const wideOnTall = fitAspectCrop(600, 1200, 4 / 3);
    expect(wideOnTall.x).toBe(0);
    expect(wideOnTall.width).toBe(1);
    expect(wideOnTall.y).toBeGreaterThan(0);
    expect(wideOnTall.y + wideOnTall.height).toBeLessThanOrEqual(1 + 1e-6);
    const resultingPixelRatio = (wideOnTall.width * 600) / (wideOnTall.height * 1200);
    expect(resultingPixelRatio).toBeCloseTo(4 / 3, 4);
  });

  it('restores original slot ratio when re-entering crop mode on a previously cropped photo', () => {
    const p1: CombinerPhoto = {
      id: 'p1',
      name: 'wide.jpg',
      dataUrl: '',
      naturalWidth: 1600,
      naturalHeight: 1200, // 4:3
      rotation: 0,
      crop: { x: 0.35, y: 0, width: 0.3, height: 1 }, // previously cropped into skinny 0.4:1 slice
      slotFit: 'fill',
    };
    const p2: CombinerPhoto = {
      id: 'p2',
      name: 'tall.jpg',
      dataUrl: '',
      naturalWidth: 900,
      naturalHeight: 1200, // 3:4
      rotation: 0,
      crop: null,
      slotFit: 'fill',
    };

    const croppedLayout = computeCombinerLayout({
      photos: [p1, p2],
      layout: 'side-by-side',
      sizingMode: 'keep-shape',
      uniformBoxRatio: '4:3',
      borderStyle: 'white',
      targetLongEdgePx: 1100,
    });
    // While displaying cropped result, p1 is narrower than p2
    expect(croppedLayout.slots[0].width).toBeLessThan(croppedLayout.slots[1].width);

    // Re-entering crop mode on p1 temporarily computes layout with p1.crop = null
    const recropLayout = computeCombinerLayout({
      photos: [{ ...p1, crop: null }, p2],
      layout: 'side-by-side',
      sizingMode: 'keep-shape',
      uniformBoxRatio: '4:3',
      borderStyle: 'white',
      targetLongEdgePx: 1100,
    });
    // Slot 0 immediately expands back to its full 4:3 width (> p2's 3:4 width)
    expect(recropLayout.slots[0].width).toBeGreaterThan(recropLayout.slots[1].width);
    expect(recropLayout.slots[0].width / recropLayout.slots[0].height).toBeCloseTo(4 / 3, 2);
  });

  it('adapts an existing crop cleanly to the current Box Shape when switching 4:3 -> 1:1 -> 3:4', () => {
    const imgW = 1600;
    const imgH = 1200;

    // 1. User previously cropped to a 4:3 region centered at (0.5, 0.5)
    const crop43 = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
    expect((crop43.width * imgW) / (crop43.height * imgH)).toBeCloseTo(4 / 3, 4);

    // 2. User switches Box Shape to Square (1:1) and clicks Crop -> boundary must be 1:1!
    const adaptedSquare = fitCropToAspect(imgW, imgH, crop43, 1);
    expect((adaptedSquare.width * imgW) / (adaptedSquare.height * imgH)).toBeCloseTo(1, 4);
    expect(adaptedSquare.x + adaptedSquare.width / 2).toBeCloseTo(0.5, 4);
    expect(adaptedSquare.y + adaptedSquare.height / 2).toBeCloseTo(0.5, 4);

    // 3. User switches Box Shape to Tall (3:4) and clicks Crop -> boundary must be 3:4!
    const adaptedTall = fitCropToAspect(imgW, imgH, adaptedSquare, 3 / 4);
    expect((adaptedTall.width * imgW) / (adaptedTall.height * imgH)).toBeCloseTo(3 / 4, 4);
    expect(adaptedTall.x).toBeGreaterThanOrEqual(0);
    expect(adaptedTall.y).toBeGreaterThanOrEqual(0);
    expect(adaptedTall.x + adaptedTall.width).toBeLessThanOrEqual(1 + 1e-6);
    expect(adaptedTall.y + adaptedTall.height).toBeLessThanOrEqual(1 + 1e-6);

    // 4. Switching back from Tall (3:4) to Wide (4:3) -> boundary must be 4:3!
    const adaptedBackWide = fitCropToAspect(imgW, imgH, adaptedTall, 4 / 3);
    expect((adaptedBackWide.width * imgW) / (adaptedBackWide.height * imgH)).toBeCloseTo(4 / 3, 4);
  });

  it('formats build ISO timestamps cleanly and falls back gracefully on invalid strings', async () => {
    const { formatBuildTimestamp } = await import('../buildInfo');
    const formatted = formatBuildTimestamp('2026-12-12T04:15:00.000Z');
    expect(formatted.length).toBeGreaterThan(5);
    expect(formatBuildTimestamp('not-a-date')).toBe('not-a-date');
  });
});

describe('saved decal sheets & .kirbyshop files', () => {
  it('builds self-contained deduped decal snapshots and roundtrips .kirbyshop JSON cleanly', async () => {
    const {
      buildSheetSnapshot,
      DEFAULT_SHEET_SETTINGS,
      getSheetSummaryStats,
      makeSafeSheetFilename,
      parseSheetFileJson,
      serializeSheetFile,
    } = await import('../sheetProject');

    const asset1: DecalAsset = {
      id: 'd1',
      name: 'Red 55',
      dataUrl: 'data:image/png;base64,AAAA',
      widthPx: 400,
      heightPx: 250,
      hasWhitePixels: false,
      createdAt: 100,
      source: 'text-maker',
    };
    const asset2: DecalAsset = {
      id: 'd2',
      name: 'Unused Logo',
      dataUrl: 'data:image/png;base64,BBBB',
      widthPx: 300,
      heightPx: 300,
      hasWhitePixels: true,
      createdAt: 200,
      source: 'upload',
    };

    const assetsById = new Map<string, DecalAsset>([
      ['d1', asset1],
      ['d2', asset2],
    ]);

    const snapshot = buildSheetSnapshot({
      id: 'sheet_1',
      name: "'69 Camaro Build!",
      items: [
        { id: 'i1', decalId: 'd1', maxWidthIn: 0.5, maxHeightIn: null, quantity: 20, backingColor: '#C62828' },
        { id: 'i2', decalId: 'd1', maxWidthIn: 0.25, maxHeightIn: null, quantity: 15, backingColor: null },
      ],
      settings: { ...DEFAULT_SHEET_SETTINGS, paperType: 'white', unit: 'mm' },
      assetsById,
    });

    // Dedupes asset1 and omits unused asset2
    expect(snapshot.assetsSnapshot).toHaveLength(1);
    expect(snapshot.assetsSnapshot[0].id).toBe('d1');

    const stats = getSheetSummaryStats(snapshot);
    expect(stats.distinctDecals).toBe(2);
    expect(stats.totalCount).toBe(35);
    expect(stats.previewAssets).toHaveLength(1);

    expect(makeSafeSheetFilename("'69 Camaro Build!")).toBe('69_camaro_build.kirbyshop');

    // Portable file roundtrip
    const rawJson = serializeSheetFile(snapshot);
    const imported = parseSheetFileJson(rawJson);
    expect(imported.name).toBe("'69 Camaro Build!");
    expect(imported.settings.paperType).toBe('white');
    expect(imported.settings.unit).toBe('mm');
    expect(imported.items).toHaveLength(2);
    expect(imported.items[0].quantity).toBe(20);
    expect(imported.items[0].backingColor).toBe('#C62828');
    expect(imported.assetsSnapshot[0].dataUrl).toBe('data:image/png;base64,AAAA');

    // Invalid file throws friendly error
    expect(() => parseSheetFileJson('{"hello": "world"}')).toThrow(/\.kirbyshop/i);
    expect(() => parseSheetFileJson('not json')).toThrow(/\.kirbyshop/i);
  });
});




