import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  Car,
  Copy,
  ExternalLink,
  ClipboardPaste,
  Check,
  Upload,
  Crop,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
} from 'lucide-react';
import type { DecalAsset, NormalizedCrop, RotationDegrees } from '../types';
import {
  buildExtractDecalPrompt,
  buildGeminiPromptUrl,
  buildNewDecalPrompt,
} from '../config/geminiPrompts';
import {
  copyImageBlobToClipboard,
  copyTextToClipboard,
  loadImageElement,
  readImageFile,
  readImageFromClipboard,
  type LoadedImageFile,
} from '../utils/fileIO';
import {
  autoTrimCanvas,
  canvasToBlob,
  detectWhitePixels,
  removeSolidBackgroundInPlace,
  renderCroppedPhotoCanvas,
  sampleCornerBackground,
} from '../utils/imageOps';
import { CropModal } from './CropModal';

interface GeminiDecalWizardProps {
  onAddDecal: (decal: DecalAsset) => void;
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

type WizardMode = 'new-idea' | 'extract-car';
type DecalStyle = 'racing' | 'vintage' | 'clean-logo' | 'bold-text';

const PREVIEW_CARS = [
  { id: 'checker', label: 'Clear Grid', color: null },
  { id: 'white', label: 'White Car', color: '#FFFFFF' },
  { id: 'black', label: 'Black Car', color: '#18181B' },
  { id: 'red', label: 'Red Car', color: '#C62828' },
  { id: 'blue', label: 'Blue Car', color: '#1565C0' },
];

export function GeminiDecalWizard({ onAddDecal, onToast }: GeminiDecalWizardProps) {
  const [mode, setMode] = useState<WizardMode>('extract-car');
  const [description, setDescription] = useState('');
  const [style, setStyle] = useState<DecalStyle>('racing');
  const [containsWhite, setContainsWhite] = useState(false);

  // Car photo source for extraction mode
  const [carPhoto, setCarPhoto] = useState<LoadedImageFile | null>(null);
  const [carCrop, setCarCrop] = useState<NormalizedCrop | null>(null);
  const [carRotation, setCarRotation] = useState<RotationDegrees>(0);
  const [carPreviewUrl, setCarPreviewUrl] = useState<string | null>(null);
  const [showCarCropModal, setShowCarCropModal] = useState(false);

  // Pre-rendered cropped PNG blob so clipboard write completes in ~2ms before window.open
  const carPngBlobRef = useRef<Blob | null>(null);

  // Step completion checkmarks
  const [sentToGemini, setSentToGemini] = useState(false);
  const [showPromptDetails, setShowPromptDetails] = useState(false);

  // Returned Gemini image + automatic cleanup
  const [rawResult, setRawResult] = useState<LoadedImageFile | null>(null);
  const [tolerance, setTolerance] = useState(52);
  const [includeInterior, setIncludeInterior] = useState(true);
  const [cleanedUrl, setCleanedUrl] = useState<string | null>(null);
  const [cleanedDims, setCleanedDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [hasWhitePixels, setHasWhitePixels] = useState(false);
  const [previewCar, setPreviewCar] = useState('checker');
  const [decalName, setDecalName] = useState('');

  const carInputRef = useRef<HTMLInputElement | null>(null);
  const resultInputRef = useRef<HTMLInputElement | null>(null);

  const generatedPrompt = useMemo(() => {
    if (mode === 'new-idea') {
      return buildNewDecalPrompt({ description, containsWhite, style });
    }
    return buildExtractDecalPrompt({ description, containsWhite });
  }, [mode, description, containsWhite, style]);

  // Global Ctrl+V listener so pasting a copied image from Gemini anywhere on this screen works instantly
  useEffect(() => {
    const handleWindowPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          e.preventDefault();
          void readImageFile(file)
            .then((loaded) => {
              setRawResult(loaded);
              setDecalName((prev) => prev || description.trim() || 'Gemini Decal');
              onToast('Pasted & cleaned up background automatically!', 'success');
            })
            .catch(() => {
              onToast('Could not read pasted image.', 'error');
            });
          return;
        }
      }
    };

    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [description, onToast]);

  // Update cropped car photo preview + pre-render PNG blob for instant clipboard copy
  useEffect(() => {
    if (!carPhoto) {
      setCarPreviewUrl(null);
      carPngBlobRef.current = null;
      return;
    }
    let active = true;
    loadImageElement(carPhoto.dataUrl).then(async (img) => {
      if (!active) return;
      const cropped = renderCroppedPhotoCanvas(img, carRotation, carCrop, 1400);
      setCarPreviewUrl(cropped.toDataURL('image/jpeg', 0.92));
      try {
        const pngBlob = await canvasToBlob(cropped, 'image/png');
        if (active) carPngBlobRef.current = pngBlob;
      } catch {
        if (active) carPngBlobRef.current = null;
      }
    });
    return () => {
      active = false;
    };
  }, [carPhoto, carCrop, carRotation]);

  // Auto-clean pasted/loaded Gemini result
  useEffect(() => {
    if (!rawResult) {
      setCleanedUrl(null);
      return;
    }
    let active = true;
    loadImageElement(rawResult.dataUrl).then((img) => {
      if (!active) return;
      const work = document.createElement('canvas');
      work.width = img.naturalWidth;
      work.height = img.naturalHeight;
      const ctx = work.getContext('2d')!;
      ctx.drawImage(img, 0, 0);

      const imgData = ctx.getImageData(0, 0, work.width, work.height);
      const corner = sampleCornerBackground(imgData.data, work.width, work.height);

      if (!corner.hasTransparency) {
        const useGreen = corner.isChromaGreen || (containsWhite && !corner.isNearWhite);
        removeSolidBackgroundInPlace(imgData.data, work.width, work.height, {
          targetRgb: useGreen ? { r: 0, g: 255, b: 0 } : corner.rgb,
          tolerance: useGreen ? Math.max(tolerance, 62) : tolerance,
          includeInterior,
          decontaminateGreen: useGreen,
        });
        ctx.putImageData(imgData, 0, 0);
      }

      const trimmed = autoTrimCanvas(work, 2);
      const tCtx = trimmed.getContext('2d')!;
      const tData = tCtx.getImageData(0, 0, trimmed.width, trimmed.height);

      if (!active) return;
      setHasWhitePixels(detectWhitePixels(tData.data));
      setCleanedDims({ w: trimmed.width, h: trimmed.height });
      setCleanedUrl(trimmed.toDataURL('image/png'));
    });

    return () => {
      active = false;
    };
  }, [rawResult, containsWhite, tolerance, includeInterior]);

  const handleCarPhotoPick = async (file: File) => {
    try {
      const loaded = await readImageFile(file);
      setCarPhoto(loaded);
      setCarCrop(null);
      setCarRotation(0);
      setSentToGemini(false);
    } catch {
      onToast('Could not open that car photo.', 'error');
    }
  };

  /**
   * 1-button launch:
   * - Extract mode: copies ONLY the cropped car photo to clipboard (so it isn't overwritten by text)
   *   and embeds the prompt in the URL (`?prompt=...`) for the Gemini URL Prompt extension.
   * - New Idea mode: embeds `?prompt=...` in the URL and also copies the prompt to clipboard as backup.
   */
  const handleLaunchGemini = async () => {
    const geminiUrl = buildGeminiPromptUrl(generatedPrompt);

    if (mode === 'extract-car') {
      if (!carPhoto) return;
      try {
        let blob = carPngBlobRef.current;
        if (!blob) {
          const img = await loadImageElement(carPhoto.dataUrl);
          const cropped = renderCroppedPhotoCanvas(img, carRotation, carCrop, 1400);
          blob = await canvasToBlob(cropped, 'image/png');
          carPngBlobRef.current = blob;
        }
        const ok = await copyImageBlobToClipboard(blob);
        setSentToGemini(true);
        if (ok) {
          onToast('Car photo copied! In Gemini, press Ctrl+V to attach it and hit Enter.', 'success');
        } else {
          onToast(
            'Opened Gemini with instructions — upload the car photo manually if your browser blocked image copy.',
            'info'
          );
        }
      } catch {
        onToast('Could not copy the car photo, opening Gemini anyway.', 'info');
      }
      window.open(geminiUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    // New Idea mode (no car photo): put prompt in URL + copy to clipboard as backup
    await copyTextToClipboard(generatedPrompt);
    setSentToGemini(true);
    onToast('Opening Gemini with your instructions ready — just press Enter!', 'success');
    window.open(geminiUrl, '_blank', 'noopener,noreferrer');
  };

  const handleManualCopyPrompt = async () => {
    const ok = await copyTextToClipboard(generatedPrompt);
    if (ok) {
      onToast('Prompt text copied to clipboard!', 'success');
    } else {
      onToast('Could not copy prompt text.', 'error');
    }
  };

  const handlePasteGeminiResult = async () => {
    try {
      const pasted = await readImageFromClipboard();
      if (!pasted) {
        onToast(
          'No image on clipboard yet. Right-click the image in Gemini, click "Copy image", then click here (or press Ctrl+V).',
          'info'
        );
        return;
      }
      setRawResult(pasted);
      setDecalName(description.trim() || 'Gemini Decal');
      onToast('Pasted & cleaned up background automatically!', 'success');
    } catch {
      onToast('Could not read clipboard. Press Ctrl+V on this page or use "Choose Saved Image" below.', 'error');
    }
  };

  const handleResultFilePick = async (file: File) => {
    try {
      const loaded = await readImageFile(file);
      setRawResult(loaded);
      setDecalName(description.trim() || 'Gemini Decal');
      onToast('Loaded & cleaned up background automatically!', 'success');
    } catch {
      onToast('Could not open that image.', 'error');
    }
  };

  const handleAddFinished = () => {
    if (!cleanedUrl || cleanedDims.w === 0) return;
    onAddDecal({
      id: `decal_gemini_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: decalName.trim() || description.trim() || 'Gemini Decal',
      dataUrl: cleanedUrl,
      widthPx: cleanedDims.w,
      heightPx: cleanedDims.h,
      hasWhitePixels,
      createdAt: Date.now(),
      source: 'gemini',
    });
    setRawResult(null);
    setCleanedUrl(null);
    setSentToGemini(false);
  };

  const activeCar = PREVIEW_CARS.find((c) => c.id === previewCar);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <input
        ref={carInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleCarPhotoPick(f);
          e.target.value = '';
        }}
      />
      <input
        ref={resultInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleResultFilePick(f);
          e.target.value = '';
        }}
      />

      {/* Mode Switcher */}
      <div className="choice-grid">
        <button
          id="gemini-mode-extract"
          type="button"
          className={`choice-card ${mode === 'extract-car' ? 'active' : ''}`}
          onClick={() => {
            setMode('extract-car');
            setSentToGemini(false);
          }}
        >
          <span className="choice-card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Car size={20} color="#1d5b9b" />
            Pull a Decal Off a Real Car Photo
          </span>
          <span className="choice-card-desc">
            Have a photo of a real race car? Gemini flattens and isolates the door/hood decal cleanly for free.
          </span>
        </button>

        <button
          id="gemini-mode-new"
          type="button"
          className={`choice-card ${mode === 'new-idea' ? 'active' : ''}`}
          onClick={() => {
            setMode('new-idea');
            setSentToGemini(false);
          }}
        >
          <span className="choice-card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={20} color="#c63628" />
            Create a Brand-New Decal from an Idea
          </span>
          <span className="choice-card-desc">
            Describe a logo, flame, badge, or custom graphic and Gemini draws a crisp printable decal for free.
          </span>
        </button>
      </div>

      <div className="workspace-split-wide-side">
        {/* Left: Guided Numbered Steps */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Step 1: Describe / Pick Car Photo */}
          <div className={`step-card ${mode === 'extract-car' && carPhoto ? 'done' : description.trim() ? 'done' : ''}`}>
            <div className="step-badge-row">
              <span className="step-num">1</span>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800 }}>
                {mode === 'extract-car' ? 'Pick the Car Photo & Name the Decal' : 'Describe the Decal You Want'}
              </h3>
            </div>

            {mode === 'extract-car' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {!carPhoto ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => carInputRef.current?.click()}
                  >
                    <Upload size={18} />
                    Choose Real Car Photo
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    {carPreviewUrl && (
                      <img
                        src={carPreviewUrl}
                        alt="Car reference"
                        style={{
                          width: 96,
                          height: 72,
                          objectFit: 'cover',
                          borderRadius: 8,
                          border: '1px solid var(--border-medium)',
                        }}
                      />
                    )}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => setShowCarCropModal(true)}
                      >
                        <Crop size={15} />
                        {carCrop ? 'Adjust Box Around Decal' : 'Zoom Box Around Decal (Helpful!)'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => carInputRef.current?.click()}
                      >
                        Pick Different Photo
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="field">
              <label htmlFor="gemini-desc-input">
                {mode === 'extract-car'
                  ? 'Which decal on the car do you want?'
                  : 'What should the decal look like?'}
              </label>
              <input
                id="gemini-desc-input"
                className="input"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  mode === 'extract-car'
                    ? 'e.g., the STP logo on the door, or the red #43'
                    : 'e.g., vintage red and yellow racing eagle badge'
                }
              />
            </div>

            {mode === 'new-idea' && (
              <div>
                <span className="section-label" style={{ marginBottom: 6 }}>
                  Style
                </span>
                <div className="segmented" style={{ width: '100%' }}>
                  {(
                    [
                      { id: 'racing', label: 'Racing' },
                      { id: 'vintage', label: 'Vintage' },
                      { id: 'clean-logo', label: 'Clean Logo' },
                      { id: 'bold-text', label: 'Lettering' },
                    ] as { id: DecalStyle; label: string }[]
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={`segmented-btn ${style === s.id ? 'active' : ''}`}
                      style={{ flex: 1, minHeight: 36, fontSize: '0.86rem' }}
                      onClick={() => setStyle(s.id)}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <label className="checkbox-row" style={{ alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                checked={containsWhite}
                onChange={(e) => setContainsWhite(e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <span>
                <strong>Does this decal have white in it?</strong>
                <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 500, color: 'var(--ink-secondary)' }}>
                  Check this if the decal has white letters or white shapes — we&apos;ll ask Gemini for a bright green background so your white parts stay intact.
                </span>
              </span>
            </label>
          </div>

          {/* Step 2: 1-Button Launch to Gemini */}
          <div className={`step-card ${sentToGemini ? 'done' : ''}`}>
            <div className="step-badge-row">
              <span className="step-num">{sentToGemini ? '✓' : '2'}</span>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800 }}>Send to Free Gemini</h3>
            </div>

            <button
              id="gemini-copy-open-btn"
              type="button"
              className={`btn btn-lg ${sentToGemini ? 'btn-success' : 'btn-primary'}`}
              disabled={mode === 'extract-car' && !carPhoto}
              onClick={handleLaunchGemini}
              style={{ width: '100%' }}
            >
              {sentToGemini ? <Check size={20} /> : <ExternalLink size={20} />}
              {mode === 'extract-car'
                ? sentToGemini
                  ? 'Car Photo Copied & Gemini Opened!'
                  : 'Copy Car Photo & Open Gemini'
                : sentToGemini
                  ? 'Gemini Opened with Instructions!'
                  : 'Open Gemini with Instructions'}
            </button>

            <p style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
              {mode === 'extract-car' ? (
                <>
                  Gemini opens with your instructions filled in — press <strong>Ctrl+V</strong> to attach the car photo and press <strong>Enter</strong>. When the decal appears, right-click it → <strong>Copy image</strong>.
                </>
              ) : (
                <>
                  Gemini opens with your instructions ready — just press <strong>Enter</strong>. When the decal appears, right-click it → <strong>Copy image</strong>.
                </>
              )}
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ padding: '4px 8px' }}
                onClick={() => setShowPromptDetails((v) => !v)}
              >
                {showPromptDetails ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                {showPromptDetails ? 'Hide Prompt' : 'Inspect Prompt'}
              </button>

              <button
                id="gemini-manual-copy-prompt-btn"
                type="button"
                className="btn btn-sm btn-ghost"
                style={{ padding: '4px 8px' }}
                onClick={handleManualCopyPrompt}
                title="Copy the prompt text manually if the URL prefill extension is not installed"
              >
                <Copy size={14} />
                Copy Prompt Text
              </button>
            </div>

            {showPromptDetails && (
              <pre
                style={{
                  margin: 0,
                  padding: 12,
                  background: 'var(--bg-subtle)',
                  borderRadius: 8,
                  fontSize: '0.78rem',
                  fontFamily: 'var(--font-mono)',
                  whiteSpace: 'pre-wrap',
                  maxHeight: 200,
                  overflowY: 'auto',
                }}
              >
                {generatedPrompt}
              </pre>
            )}
          </div>

          {/* Step 3: Paste Result Back */}
          <div className={`step-card ${rawResult ? 'done' : ''}`}>
            <div className="step-badge-row">
              <span className="step-num">{rawResult ? '✓' : '3'}</span>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 800 }}>Bring Finished Decal Back Here</h3>
            </div>

            <button
              id="gemini-paste-result-btn"
              type="button"
              className="btn btn-success btn-lg"
              onClick={handlePasteGeminiResult}
              style={{ width: '100%' }}
            >
              <ClipboardPaste size={21} />
              Paste Decal Here (or Ctrl+V)
            </button>

            <button
              type="button"
              className="btn btn-sm"
              onClick={() => resultInputRef.current?.click()}
              style={{ width: '100%' }}
            >
              <Upload size={16} />
              Or Choose Saved Image from Computer
            </button>
          </div>
        </div>

        {/* Right: Automatic Cleanup Preview */}
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
              Cleaned &amp; Trimmed Result
            </span>
            <div className="swatch-row">
              {PREVIEW_CARS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  className={`swatch-btn ${c.color === null ? 'checkerboard' : ''} ${previewCar === c.id ? 'active' : ''}`}
                  style={c.color ? { backgroundColor: c.color } : undefined}
                  onClick={() => setPreviewCar(c.id)}
                />
              ))}
            </div>
          </div>

          {!cleanedUrl ? (
            <div
              className="checkerboard"
              style={{
                borderRadius: 'var(--radius-md)',
                border: '1.5px dashed var(--border-strong)',
                minHeight: 340,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: 32,
                gap: 10,
              }}
            >
              <Sparkles size={38} color="#736b61" />
              <h3 style={{ fontSize: '1.12rem', fontWeight: 700 }}>
                Waiting for Your Decal from Gemini
              </h3>
              <p style={{ maxWidth: 360, color: 'var(--ink-secondary)', fontSize: '0.95rem' }}>
                Follow Steps 1 → 2 → 3 on the left. As soon as you press <strong>Ctrl+V</strong> or click{' '}
                <strong>Paste Decal Here</strong>, KirbyShop removes the solid background and trims the edges automatically.
              </p>
            </div>
          ) : (
            <>
              <div
                className={activeCar?.color === null ? 'checkerboard' : ''}
                style={{
                  backgroundColor: activeCar?.color ?? undefined,
                  borderRadius: 'var(--radius-md)',
                  border: '1.5px solid var(--border-medium)',
                  minHeight: 300,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 24,
                }}
              >
                <img
                  src={cleanedUrl}
                  alt="Cleaned Gemini decal"
                  style={{ maxWidth: '100%', maxHeight: 280, objectFit: 'contain' }}
                />
              </div>

              {hasWhitePixels && (
                <div className="banner banner-amber">
                  <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    Contains white pixels — remember to print on <strong>White Decal Paper</strong> if you want solid white.
                  </span>
                </div>
              )}

              <div className="field">
                <label htmlFor="gemini-decal-name">Decal Name</label>
                <input
                  id="gemini-decal-name"
                  className="input"
                  value={decalName}
                  onChange={(e) => setDecalName(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="gemini-clean-tol">
                  Edge Cleanup Strength:{' '}
                  <span style={{ fontFamily: 'var(--font-mono)' }}>{tolerance}</span>
                </label>
                <input
                  id="gemini-clean-tol"
                  type="range"
                  min={15}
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
                <span>Also remove background inside closed letters (O, A, 8)</span>
              </label>

              <button
                type="button"
                className="btn btn-success btn-lg"
                onClick={handleAddFinished}
                style={{ width: '100%' }}
              >
                <Check size={20} />
                Add Decal to Sheet
              </button>
            </>
          )}
        </div>
      </div>

      {showCarCropModal && carPhoto && (
        <CropModal
          title="Draw a Box Around the Decal"
          subtitle="Zooming roughly around the decal helps Gemini extract the exact logo cleanly."
          imageDataUrl={carPhoto.dataUrl}
          initialRotation={carRotation}
          initialCrop={carCrop}
          showAspectPresets={false}
          onConfirm={(c, r) => {
            setCarCrop(c);
            setCarRotation(r);
            setSentToGemini(false);
            setShowCarCropModal(false);
          }}
          onCancel={() => setShowCarCropModal(false)}
        />
      )}
    </div>
  );
}
