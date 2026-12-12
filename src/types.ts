export type AppScreen = 'home' | 'photos' | 'decals';

/** Normalized crop box in 0..1 coordinates relative to the rotated image */
export interface NormalizedCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type RotationDegrees = 0 | 90 | 180 | 270;

export type ExportQualityPreset = 'ebay' | 'original';

export type CombinerLayoutId =
  | 'side-by-side'
  | 'top-bottom'
  | 'two-top-one-bottom'
  | 'grid-2x2';

export type CombinerSizingMode = 'keep-shape' | 'same-box';

export type UniformBoxRatio = '1:1' | '4:3' | '3:4';

export type SlotFitMode = 'fill' | 'fit';

export type BorderStyle = 'white' | 'black' | 'none';

export interface CombinerPhoto {
  id: string;
  name: string;
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  rotation: RotationDegrees;
  /** Optional explicit user crop on the rotated photo */
  crop: NormalizedCrop | null;
  /** Used in "Make All Boxes Same Size" mode */
  slotFit: SlotFitMode;
}

export type MeasureUnit = 'in' | 'mm';

export type DecalPaperType = 'clear' | 'white';

export interface DecalAsset {
  id: string;
  name: string;
  /** Transparent-background tightly trimmed high-DPI PNG data URL */
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  /** True if image has significant pure/near-white opaque pixels */
  hasWhitePixels: boolean;
  createdAt: number;
  source: 'upload' | 'text-maker' | 'gemini';
}

export interface SheetDecalItem {
  id: string;
  decalId: string;
  /** Entered max width in inches (null means unconstrained) */
  maxWidthIn: number | null;
  /** Entered max height in inches (null means unconstrained) */
  maxHeightIn: number | null;
  quantity: number;
  /** Optional car-paint color fill behind each decal (useful on white decal paper) */
  backingColor: string | null;
}

export interface SheetSettings {
  unit: MeasureUnit;
  paperType: DecalPaperType;
  spacingIn: number;
  marginIn: number;
  showCutGuides: boolean;
  showCalibrationBar: boolean;
  mirrorFlip: boolean;
  dpi: 300 | 600;
}

export interface SavedDecalSheet {
  id: string;
  name: string;
  items: SheetDecalItem[];
  settings: SheetSettings;
  /** Self-contained copy of every DecalAsset referenced by `items` */
  assetsSnapshot: DecalAsset[];
  createdAt: number;
  updatedAt: number;
}

export interface KirbyShopSheetFile {
  format: 'kirbyshop-decal-sheet';
  version: 1;
  exportedAt: string;
  sheet: {
    name: string;
    items: SheetDecalItem[];
    settings: SheetSettings;
    assetsSnapshot: DecalAsset[];
  };
}

