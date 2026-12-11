import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Wand2,
  Pipette,
  Check,
  Sparkles,
  ClipboardPaste,
  AlertTriangle,
} from 'lucide-react';
import type { DecalAsset } from '../types';
import {
  loadImageElement,
  readImageFile,
  readImageFromClipboard,
  stripExtension,
  type LoadedImageFile,
} from '../utils/fileIO';
import {
  autoTrimCanvas,
  detectWhitePixels,
  removeSolidBackgroundInPlace,
  sampleCornerBackground,
  type RGB,
} from '../utils/imageOps';

type BgMode = 'none' | 'white' | 'green' | 'custom' | 'ai';

const CAR_PREVIEW_SWATCHES = [
  { id: 'checker', label: 'Clear Grid', color: null },
  { id: 'white', label: 'White Car', color: '#FFFFFF' },
  { id: 'black', label: 'Black Car', color: '#18181B' },
  { id: 'red', label: 'Red Car', color: '#C62828' },
  { id: 'blue', label: 'Blue Car', color: '#1565C0' },
  { id: 'silver', label: 'Silver Car', color: '#B0B7C3' },
];

interface DecalImagePrepProps {
  onAddDecal: (decal: DecalAsset) => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

export function DecalImagePrep({ onAddDecal, onToast }: DecalImagePrepProps) {
  const [sourceFile, setSourceFile] = useState<LoadedImageFile | null>(null);
  const [decalName, setDecalName] = useState('');
  const [bgMode, setBgMode] = useState<BgMode>('white');
  const [customRgb, setCustomRgb] = useState<RGB>({ r: 255, g: 255, b: 255 });
  const [tolerance, setTolerance] = useState(42);
  const [includeInterior, setIncludeInterior] = useState(true);
  const [autoTrim, setAutoTrim] = useState(true);
  const [pickingColor, setPickingColor] = useState(false);
  const [previewSwatch, setPreviewSwatch] = useState<string>('checker');

  const [aiBlobUrl, setAiBlobUrl] = useState<string | null>(null);
  const [aiWorking, setAiWorking] = useState(false);

  const [processedDataUrl, setProcessedDataUrl] = useState<string | null>(null);
  const [processedDims, setProcessedDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [hasWhitePixels, setHasWhitePixels] = useState(false);
  const [dragging, setDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const loadLoadedFile = async (loaded: LoadedImageFile) => {
    setSourceFile(loaded);
    setDecalName(stripExtension(loaded.name) || 'Custom Decal');
    setAiBlobUrl(null);
    setPickingColor(false);

    // Auto-analyze corners to pick the smartest default mode
    const img = await loadImageElement(loaded.dataUrl);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    sourceCanvasRef.current = c;

    const imgData = ctx.getImageData(0, 0, c.width, c.height);
    const corner = sampleCornerBackground(imgData.data, c.width, c.height);
    if (corner.hasTransparency) {
      setBgMode('none');
    } else if (corner.isChromaGreen) {
      setBgMode('green');
      setTolerance(68);
    } else if (corner.isNearWhite) {
      setBgMode('white');
      setTolerance(40);
    } else {
      setCustomRgb(corner.rgb);
      setBgMode('custom');
      setTolerance(42);
    }
  };

  const handleFile = async (file: File) => {
    try {
      const loaded = await readImageFile(file);
      await loadLoadedFile(loaded);
    } catch {
      onToast('Could not read that image file.', 'error');
    }
  };

  const handlePaste = async () => {
    try {
      const pasted = await readImageFromClipboard();
      if (!pasted) {
        onToast('No image found on your clipboard. Copy an image first and try again.', 'info');
        return;
      }
      await loadLoadedFile(pasted);
      onToast('Pasted image from clipboard!', 'success');
    } catch {
      onToast('Could not read clipboard image. You can also save the image and pick it as a file.', 'error');
    }
  };

  const runLocalAiCutout = async () => {
    if (!sourceFile) return;
    setAiWorking(true);
    try {
      const mod = await import('@imgly/background-removal');
      const resultBlob = await mod.removeBackground(sourceFile.dataUrl);
      const url = URL.createObjectURL(resultBlob);
      setAiBlobUrl(url);
      setBgMode('ai');
      onToast('Background removed locally!', 'success');
    } catch {
      onToast(
        'Local AI Cutout could not load right now. Try "Remove White" or "Click Color to Erase" instead.',
        'error'
      );
    } finally {
      setAiWorking(false);
    }
  };

  // Re-process preview whenever settings change
  useEffect(() => {
    if (!sourceFile) return;
    let active = true;

    const run = async () => {
      const activeSrc = bgMode === 'ai' && aiBlobUrl ? aiBlobUrl : sourceFile.dataUrl;
      const img = await loadImageElement(activeSrc);
      if (!active) return;

      const work = document.createElement('canvas');
      work.width = img.naturalWidth;
      work.height = img.naturalHeight;
      const ctx = work.getContext('2d')!;
      ctx.drawImage(img, 0, 0);

      if (bgMode === 'white' || bgMode === 'green' || bgMode === 'custom') {
        const imgData = ctx.getImageData(0, 0, work.width, work.height);
        const targetRgb: RGB =
          bgMode === 'white'
            ? { r: 255, g: 255, b: 255 }
            : bgMode === 'green'
              ? { r: 0, g: 255, b: 0 }
              : customRgb;

        removeSolidBackgroundInPlace(imgData.data, work.width, work.height, {
          targetRgb,
          tolerance,
          includeInterior,
          decontaminateGreen: bgMode === 'green',
        });
        ctx.putImageData(imgData, 0, 0);
      }

      const finalCanvas = autoTrim ? autoTrimCanvas(work, 2) : work;
      const finalCtx = finalCanvas.getContext('2d')!;
      const finalData = finalCtx.getImageData(0, 0, finalCanvas.width, finalCanvas.height);

      if (!active) return;
      setHasWhitePixels(detectWhitePixels(finalData.data));
      setProcessedDims({ w: finalCanvas.width, h: finalCanvas.height });
      setProcessedDataUrl(finalCanvas.toDataURL('image/png'));
    };

    void run();
    return () => {
      active = false;
    };
  }, [sourceFile, bgMode, customRgb, tolerance, includeInterior, autoTrim, aiBlobUrl]);

  const handlePreviewClick = (e: React.MouseEvent<HTMLImageElement>) => {
    if (!pickingColor || !sourceCanvasRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    const src = sourceCanvasRef.current;
    const px = Math.max(0, Math.min(src.width - 1, Math.floor(relX * src.width)));
    const py = Math.max(0, Math.min(src.height - 1, Math.floor(relY * src.height)));
    const d = src.getContext('2d')!.getImageData(px, py, 1, 1).data;
    setCustomRgb({ r: d[0], g: d[1], b: d[2] });
    setBgMode('custom');
    setPickingColor(false);
    onToast('Picked that background color and erased it!', 'success');
  };

  const handleConfirmAdd = () => {
    if (!processedDataUrl || processedDims.w === 0) return;
    const asset: DecalAsset = {
      id: `decal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: decalName.trim() || 'Custom Decal',
      dataUrl: processedDataUrl,
      widthPx: processedDims.w,
      heightPx: processedDims.h,
      hasWhitePixels,
      createdAt: Date.now(),
      source: 'upload',
    };
    onAddDecal(asset);
    setSourceFile(null);
    setProcessedDataUrl(null);
    setAiBlobUrl(null);
  };

  const activeSwatchObj = CAR_PREVIEW_SWATCHES.find((s) => s.id === previewSwatch);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <input
        ref={fileInputRef}
        id="decal-upload-input"
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
        }}
      />

      {!sourceFile ? (
        <div
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f && f.type.startsWith('image/')) void handleFile(f);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
        >
          <Upload size={42} color="#1d5b9b" />
          <h2>Pick a Logo or Decal Image</h2>
          <p>
            Choose a PNG, JPG, or SVG from your computer — KirbyShop can automatically remove a solid background and trim empty edges.
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
            <span className="btn btn-primary btn-lg">Choose Image File</span>
            <button
              type="button"
              className="btn btn-lg"
              onClick={(e) => {
                e.stopPropagation();
                void handlePaste();
              }}
            >
              <ClipboardPaste size={20} />
              Paste from Clipboard
            </button>
          </div>
        </div>
      ) : (
        <div className="workspace-split">
          <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
              }}
            >
              <span className="section-label" style={{ marginBottom: 0 }}>
                {pickingColor
                  ? 'Click directly on the background color you want to erase'
                  : 'Decal Preview (Check edges on different car colors)'}
              </span>
              <div className="swatch-row">
                {CAR_PREVIEW_SWATCHES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    title={s.label}
                    aria-label={s.label}
                    className={`swatch-btn ${s.color === null ? 'checkerboard' : ''} ${previewSwatch === s.id ? 'active' : ''}`}
                    style={s.color ? { backgroundColor: s.color } : undefined}
                    onClick={() => setPreviewSwatch(s.id)}
                  />
                ))}
              </div>
            </div>

            <div
              className={activeSwatchObj?.color === null ? 'checkerboard' : ''}
              style={{
                backgroundColor: activeSwatchObj?.color ?? undefined,
                borderRadius: 'var(--radius-md)',
                border: '1.5px solid var(--border-medium)',
                minHeight: 330,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 24,
              }}
            >
              <img
                src={pickingColor ? sourceFile.dataUrl : (processedDataUrl ?? sourceFile.dataUrl)}
                alt="Decal preview"
                onClick={handlePreviewClick}
                style={{
                  maxWidth: '100%',
                  maxHeight: 320,
                  objectFit: 'contain',
                  cursor: pickingColor ? 'crosshair' : 'default',
                }}
              />
            </div>

            {hasWhitePixels && (
              <div className="banner banner-amber">
                <AlertTriangle size={19} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  <strong>Heads up for Clear Decal Paper:</strong> This decal has white areas. Home printers don&apos;t print white ink, so white parts will look transparent on clear paper (use <strong>White Decal Paper</strong> if you need solid white).
                </span>
              </div>
            )}
          </div>

          <aside className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="field">
              <label htmlFor="decal-prep-name">Decal Name</label>
              <input
                id="decal-prep-name"
                className="input"
                type="text"
                value={decalName}
                onChange={(e) => setDecalName(e.target.value)}
                placeholder="e.g., Gulf Logo"
              />
            </div>

            <div>
              <span className="section-label">Background Cleanup</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${bgMode === 'none' ? 'btn-primary' : ''}`}
                  onClick={() => {
                    setPickingColor(false);
                    setBgMode('none');
                  }}
                >
                  Keep As-Is (Already Transparent)
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${bgMode === 'white' ? 'btn-primary' : ''}`}
                  onClick={() => {
                    setPickingColor(false);
                    setBgMode('white');
                  }}
                >
                  <Wand2 size={16} />
                  Remove White Background
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${bgMode === 'green' ? 'btn-primary' : ''}`}
                  onClick={() => {
                    setPickingColor(false);
                    setBgMode('green');
                    setTolerance(68);
                  }}
                >
                  <Wand2 size={16} />
                  Remove Green Background
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${pickingColor || bgMode === 'custom' ? 'btn-primary' : ''}`}
                  onClick={() => setPickingColor((v) => !v)}
                >
                  <Pipette size={16} />
                  {pickingColor ? 'Now Click the Image...' : 'Click a Color on Image to Erase'}
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${bgMode === 'ai' ? 'btn-primary' : ''}`}
                  disabled={aiWorking}
                  onClick={runLocalAiCutout}
                >
                  <Sparkles size={16} />
                  {aiWorking ? 'Removing Background...' : 'Smart AI Cutout (Free, Local)'}
                </button>
              </div>
            </div>

            {(bgMode === 'white' || bgMode === 'green' || bgMode === 'custom') && (
              <>
                <div className="field">
                  <label htmlFor="bg-tolerance-range">
                    Cleanup Strength: <span style={{ fontFamily: 'var(--font-mono)' }}>{tolerance}</span>
                  </label>
                  <input
                    id="bg-tolerance-range"
                    type="range"
                    min={10}
                    max={120}
                    value={tolerance}
                    onChange={(e) => setTolerance(Number(e.target.value))}
                  />
                </div>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={includeInterior}
                    onChange={(e) => setIncludeInterior(e.target.checked)}
                  />
                  <span>Also erase inside letters (O, A, 8)</span>
                </label>
              </>
            )}

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={autoTrim}
                onChange={(e) => setAutoTrim(e.target.checked)}
              />
              <span>Auto-trim empty edges (keeps inches/mm exact)</span>
            </label>

            <div className="divider" style={{ margin: 0 }} />

            <button
              id="decal-prep-add-btn"
              type="button"
              className="btn btn-success btn-lg"
              onClick={handleConfirmAdd}
              style={{ width: '100%' }}
            >
              <Check size={20} />
              Add Decal to Sheet
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setSourceFile(null)}
              style={{ width: '100%' }}
            >
              Choose a Different Image
            </button>
          </aside>
        </div>
      )}
    </div>
  );
}
