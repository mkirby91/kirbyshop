import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Save,
  Crop,
  RotateCw,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Undo2,
  AlertTriangle,
  RefreshCw,
  GripVertical,
} from 'lucide-react';
import type {
  BorderStyle,
  CombinerLayoutId,
  CombinerPhoto,
  CombinerSizingMode,
  ExportQualityPreset,
  NormalizedCrop,
  RotationDegrees,
  SlotFitMode,
  UniformBoxRatio,
} from '../types';
import {
  computeCombinerLayout,
  getAllowedLayoutsForCount,
  getDefaultLayoutForCount,
  getUniformBoxAspect,
  renderCombinedCanvas,
} from '../utils/combinerLayout';
import {
  formatDateStamp,
  loadImageElement,
  readImageFile,
  saveBlobWithPicker,
} from '../utils/fileIO';
import { canvasToBlob, renderCroppedPhotoCanvas } from '../utils/imageOps';
import { CropModal } from './CropModal';

interface CombinePhotosToolProps {
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

interface Snapshot {
  photos: CombinerPhoto[];
  layout: CombinerLayoutId;
  sizingMode: CombinerSizingMode;
  uniformBoxRatio: UniformBoxRatio;
  borderStyle: BorderStyle;
}

const MAX_PHOTOS = 4;

export function CombinePhotosTool({ onToast }: CombinePhotosToolProps) {
  const [photos, setPhotos] = useState<CombinerPhoto[]>([]);
  const [layout, setLayout] = useState<CombinerLayoutId>('side-by-side');
  const [sizingMode, setSizingMode] = useState<CombinerSizingMode>('keep-shape');
  const [uniformBoxRatio, setUniformBoxRatio] = useState<UniformBoxRatio>('4:3');
  const [borderStyle, setBorderStyle] = useState<BorderStyle>('white');
  const [preset, setPreset] = useState<ExportQualityPreset>('ebay');
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [saving, setSaving] = useState(false);
  const [draggingExternal, setDraggingExternal] = useState(false);

  // Drag-and-drop reordering state
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Per-photo crop modal
  const [croppingPhotoId, setCroppingPhotoId] = useState<string | null>(null);

  // Decoded HTMLImageElement cache & preview thumbnails
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [cacheVersion, setCacheVersion] = useState(0);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const pushHistory = () => {
    setHistory((prev) => [
      ...prev.slice(-14),
      {
        photos: photos.map((p) => ({ ...p, crop: p.crop ? { ...p.crop } : null })),
        layout,
        sizingMode,
        uniformBoxRatio,
        borderStyle,
      },
    ]);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setPhotos(last.photos);
    setLayout(last.layout);
    setSizingMode(last.sizingMode);
    setUniformBoxRatio(last.uniformBoxRatio);
    setBorderStyle(last.borderStyle);
    onToast('Undid last change.', 'info');
  };

  const addFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) return;

    const remaining = MAX_PHOTOS - photos.length;
    if (remaining <= 0) {
      onToast('You already have 4 photos. Remove one first to add another.', 'info');
      return;
    }

    const toLoad = incoming.slice(0, remaining);
    if (incoming.length > remaining) {
      onToast(`Added the first ${remaining} photo(s) — maximum is 4 combined photos.`, 'info');
    }

    pushHistory();
    const added: CombinerPhoto[] = [];
    for (const file of toLoad) {
      try {
        const loaded = await readImageFile(file);
        const id = `photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const img = await loadImageElement(loaded.dataUrl);
        imageCacheRef.current.set(id, img);
        added.push({
          id,
          name: loaded.name,
          dataUrl: loaded.dataUrl,
          naturalWidth: loaded.width,
          naturalHeight: loaded.height,
          rotation: 0,
          crop: null,
          slotFit: 'fill',
        });
      } catch {
        onToast(`Could not read "${file.name}".`, 'error');
      }
    }

    if (added.length > 0) {
      const nextPhotos = [...photos, ...added];
      setPhotos(nextPhotos);
      const allowed = getAllowedLayoutsForCount(nextPhotos.length);
      if (!allowed.some((a) => a.id === layout) || photos.length < 2) {
        setLayout(getDefaultLayoutForCount(nextPhotos.length));
      }
      setCacheVersion((v) => v + 1);
    }
  };

  // Ensure cached HTMLImageElements exist (e.g. after undo)
  useEffect(() => {
    let active = true;
    const missing = photos.filter((p) => !imageCacheRef.current.has(p.id));
    if (missing.length === 0) return;
    Promise.all(
      missing.map(async (p) => {
        const img = await loadImageElement(p.dataUrl);
        imageCacheRef.current.set(p.id, img);
      })
    ).then(() => {
      if (active) setCacheVersion((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [photos]);

  // Update per-tile cropped/rotated thumbnails cleanly
  useEffect(() => {
    const nextThumbs: Record<string, string> = {};
    for (const p of photos) {
      const img = imageCacheRef.current.get(p.id);
      if (!img) continue;
      const thumbCanvas = renderCroppedPhotoCanvas(img, p.rotation, p.crop, 360);
      nextThumbs[p.id] = thumbCanvas.toDataURL('image/jpeg', 0.82);
    }
    setThumbUrls(nextThumbs);
  }, [photos, cacheVersion]);

  const allowedLayouts = useMemo(() => getAllowedLayoutsForCount(photos.length), [photos.length]);

  const effectiveLayout: CombinerLayoutId = useMemo(() => {
    if (allowedLayouts.some((l) => l.id === layout)) return layout;
    return getDefaultLayoutForCount(photos.length);
  }, [allowedLayouts, layout, photos.length]);

  const previewLayout = useMemo(
    () =>
      computeCombinerLayout({
        photos,
        layout: effectiveLayout,
        sizingMode,
        uniformBoxRatio,
        borderStyle,
        targetLongEdgePx: 1100,
      }),
    [photos, effectiveLayout, sizingMode, uniformBoxRatio, borderStyle]
  );

  const exportLongEdge = useMemo(() => {
    if (preset === 'ebay') return 1600;
    const maxNatural = photos.reduce(
      (max, p) => Math.max(max, p.naturalWidth, p.naturalHeight),
      1600
    );
    return Math.min(4000, Math.max(1800, Math.round(maxNatural * 1.4)));
  }, [preset, photos]);

  const exportLayoutPreviewDims = useMemo(
    () =>
      computeCombinerLayout({
        photos,
        layout: effectiveLayout,
        sizingMode,
        uniformBoxRatio,
        borderStyle,
        targetLongEdgePx: exportLongEdge,
      }),
    [photos, effectiveLayout, sizingMode, uniformBoxRatio, borderStyle, exportLongEdge]
  );

  // Render live combined preview canvas
  useEffect(() => {
    const target = previewCanvasRef.current;
    if (!target || photos.length === 0) return;
    const rendered = renderCombinedCanvas(
      previewLayout,
      photos,
      imageCacheRef.current,
      sizingMode,
      borderStyle
    );
    target.width = rendered.width;
    target.height = rendered.height;
    const ctx = target.getContext('2d')!;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(rendered, 0, 0);
  }, [previewLayout, photos, sizingMode, borderStyle, cacheVersion]);

  const movePhoto = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= photos.length) return;
    pushHistory();
    setPhotos((prev) => {
      const next = [...prev];
      const [item] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, item);
      return next;
    });
  };

  const rotatePhoto = (id: string) => {
    pushHistory();
    setPhotos((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, rotation: ((p.rotation + 90) % 360) as RotationDegrees, crop: null }
          : p
      )
    );
  };

  const toggleSlotFit = (id: string, fit: SlotFitMode) => {
    pushHistory();
    setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, slotFit: fit } : p)));
  };

  const removePhoto = (id: string) => {
    pushHistory();
    setPhotos((prev) => {
      const next = prev.filter((p) => p.id !== id);
      const nextAllowed = getAllowedLayoutsForCount(next.length);
      if (!nextAllowed.some((a) => a.id === layout)) {
        setLayout(getDefaultLayoutForCount(next.length));
      }
      return next;
    });
  };

  const applyCropToPhoto = (id: string, nextCrop: NormalizedCrop | null, nextRot: RotationDegrees) => {
    pushHistory();
    setPhotos((prev) =>
      prev.map((p) => (p.id === id ? { ...p, crop: nextCrop, rotation: nextRot } : p))
    );
    setCroppingPhotoId(null);
  };

  const handleSave = async () => {
    if (photos.length === 0) return;
    setSaving(true);
    try {
      const finalCanvas = renderCombinedCanvas(
        exportLayoutPreviewDims,
        photos,
        imageCacheRef.current,
        sizingMode,
        borderStyle
      );
      const blob = await canvasToBlob(finalCanvas, 'image/jpeg', preset === 'ebay' ? 0.9 : 0.95);
      const countLabel = photos.length === 1 ? 'photo' : `combined_${photos.length}up`;
      const result = await saveBlobWithPicker(
        blob,
        `${countLabel}_${formatDateStamp()}.jpg`,
        'kirbyshop-photos',
        'jpeg'
      );
      if (result.saved) {
        onToast(`Saved "${result.fileName}"!`, 'success');
      }
    } catch {
      onToast('Could not save the combined photo. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const croppingPhoto = photos.find((p) => p.id === croppingPhotoId) ?? null;

  return (
    <main className="main-container">
      <input
        ref={fileInputRef}
        id="combine-file-input"
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div className="workspace-header">
        <div>
          <h1>Combine Photos</h1>
          <p>
            Add 2, 3, or 4 photos one at a time or all at once. Drag to reorder and crop any photo individually.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button
            id="combine-add-btn"
            type="button"
            className="btn btn-primary"
            disabled={photos.length >= MAX_PHOTOS}
            onClick={() => fileInputRef.current?.click()}
          >
            <Plus size={19} />
            Add Photos ({photos.length}/{MAX_PHOTOS})
          </button>

          <button
            id="combine-undo-btn"
            type="button"
            className="btn"
            disabled={history.length === 0}
            onClick={handleUndo}
          >
            <Undo2 size={18} />
            Undo
          </button>

          {photos.length > 0 && (
            <button
              id="combine-clear-btn"
              type="button"
              className="btn btn-danger-ghost"
              onClick={() => {
                pushHistory();
                setPhotos([]);
              }}
            >
              <RefreshCw size={17} />
              Start Over
            </button>
          )}
        </div>
      </div>

      {photos.length === 0 ? (
        <div
          id="combine-dropzone"
          className={`dropzone ${draggingExternal ? 'dragging' : ''}`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDraggingExternal(true);
          }}
          onDragLeave={() => setDraggingExternal(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDraggingExternal(false);
            if (e.dataTransfer.files) void addFiles(e.dataTransfer.files);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
        >
          <Plus size={44} color="#1b7a4b" />
          <h2>Add Photos to Combine</h2>
          <p>
            Pick 1 photo at a time or select up to 4 photos at once — you can always add more, reorder, or crop them right after.
          </p>
          <span className="btn btn-success btn-lg">Choose Photos from Computer</span>
        </div>
      ) : (
        <div className="workspace-split">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Live combined preview */}
            <div
              className="combiner-preview-frame"
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('Files')) {
                  e.preventDefault();
                  setDraggingExternal(true);
                }
              }}
              onDragLeave={() => setDraggingExternal(false)}
              onDrop={(e) => {
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  e.preventDefault();
                  setDraggingExternal(false);
                  void addFiles(e.dataTransfer.files);
                }
              }}
            >
              <canvas
                ref={previewCanvasRef}
                className="combiner-preview-canvas"
                aria-label="Combined photo preview"
              />
              <div
                style={{
                  marginTop: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  fontSize: '0.88rem',
                  color: 'var(--ink-secondary)',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <span>
                  {photos.length === 1
                    ? 'Tip: Click "Add Photos" above to add a 2nd, 3rd, or 4th photo.'
                    : 'Live preview of your saved image.'}
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                  Final image: {exportLayoutPreviewDims.canvasWidth} × {exportLayoutPreviewDims.canvasHeight} px
                </span>
              </div>
            </div>

            {/* Gentle mismatch warning when two photos in a justified row have wildly different shapes */}
            {previewLayout.hasExtremeMismatch && (
              <div className="banner banner-amber">
                <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                <div style={{ flex: 1 }}>
                  <strong>Different photo shapes detected:</strong> One photo is much taller or wider than its neighbor, making the row look uneven.
                  <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {previewLayout.suggestedAlternative === 'top-bottom' && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          pushHistory();
                          setLayout('top-bottom');
                        }}
                      >
                        Try Top &amp; Bottom
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        pushHistory();
                        setSizingMode('same-box');
                      }}
                    >
                      Switch to Same-Size Boxes
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Draggable / Reorderable Photo Tiles */}
            <div className="panel">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div>
                  <span className="section-label" style={{ marginBottom: 2 }}>
                    Your Photos ({photos.length} of {MAX_PHOTOS})
                  </span>
                  <p style={{ fontSize: '0.9rem', color: 'var(--ink-secondary)' }}>
                    Drag any card to change the order, or use the left/right arrows. Click <strong>Crop</strong> to trim any single photo.
                  </p>
                </div>
                {photos.length < MAX_PHOTOS && (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Plus size={16} />
                    Add Another Photo
                  </button>
                )}
              </div>

              <div className="photo-order-list">
                {photos.map((photo, index) => (
                  <div
                    key={photo.id}
                    className={`photo-tile ${dragOverIndex === index ? 'drag-over' : ''}`}
                    draggable
                    onDragStart={() => setDraggedIndex(index)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (draggedIndex !== null && draggedIndex !== index) {
                        setDragOverIndex(index);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverIndex === index) setDragOverIndex(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedIndex !== null && draggedIndex !== index) {
                        movePhoto(draggedIndex, index);
                      }
                      setDraggedIndex(null);
                      setDragOverIndex(null);
                    }}
                    onDragEnd={() => {
                      setDraggedIndex(null);
                      setDragOverIndex(null);
                    }}
                  >
                    <div className="photo-tile-thumb-wrap">
                      <img
                        src={thumbUrls[photo.id] ?? photo.dataUrl}
                        alt={`Photo ${index + 1}`}
                        draggable={false}
                      />
                      <span className="photo-badge">
                        <GripVertical
                          size={12}
                          style={{ display: 'inline', verticalAlign: '-1px', marginRight: 2 }}
                        />
                        Photo {index + 1}
                      </span>
                      {photo.crop && <span className="photo-cropped-tag">Cropped</span>}
                    </div>

                    <div className="photo-tile-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => setCroppingPhotoId(photo.id)}
                      >
                        <Crop size={15} />
                        Crop
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => rotatePhoto(photo.id)}
                        title="Rotate 90° clockwise"
                      >
                        <RotateCw size={15} />
                        Rotate
                      </button>
                    </div>

                    {sizingMode === 'same-box' && (
                      <div className="segmented" style={{ width: '100%' }}>
                        <button
                          type="button"
                          className={`segmented-btn ${photo.slotFit === 'fill' ? 'active' : ''}`}
                          style={{ flex: 1, minHeight: 34, fontSize: '0.82rem', padding: '4px 6px' }}
                          onClick={() => toggleSlotFit(photo.id, 'fill')}
                        >
                          Fill Box
                        </button>
                        <button
                          type="button"
                          className={`segmented-btn ${photo.slotFit === 'fit' ? 'active' : ''}`}
                          style={{ flex: 1, minHeight: 34, fontSize: '0.82rem', padding: '4px 6px' }}
                          onClick={() => toggleSlotFit(photo.id, 'fit')}
                        >
                          Fit Whole
                        </button>
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flex: 1, padding: '4px 6px' }}
                        disabled={index === 0}
                        onClick={() => movePhoto(index, index - 1)}
                        title="Move earlier"
                      >
                        <ChevronLeft size={16} />
                        Move
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flex: 1, padding: '4px 6px' }}
                        disabled={index === photos.length - 1}
                        onClick={() => movePhoto(index, index + 1)}
                        title="Move later"
                      >
                        Move
                        <ChevronRight size={16} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-ghost"
                        style={{ padding: '4px 9px' }}
                        onClick={() => removePhoto(photo.id)}
                        title="Remove this photo"
                        aria-label={`Remove Photo ${index + 1}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right Controls Sidebar */}
          <aside className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {photos.length >= 2 && (
              <div>
                <span className="section-label">1. Arrangement</span>
                <div className="segmented" style={{ width: '100%' }}>
                  {allowedLayouts.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`segmented-btn ${effectiveLayout === opt.id ? 'active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => {
                        pushHistory();
                        setLayout(opt.id);
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {photos.length >= 2 && (
              <div>
                <span className="section-label">2. Different Photo Shapes</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <button
                    id="combiner-mode-keep-shape"
                    type="button"
                    className={`choice-card ${sizingMode === 'keep-shape' ? 'active' : ''}`}
                    onClick={() => {
                      pushHistory();
                      setSizingMode('keep-shape');
                    }}
                  >
                    <span className="choice-card-title">Keep Each Photo&apos;s Shape</span>
                    <span className="choice-card-desc">
                      Shows 100% of every photo with zero blank bars. Cropping one photo only adjusts its width in the row.
                    </span>
                  </button>

                  <button
                    id="combiner-mode-same-box"
                    type="button"
                    className={`choice-card ${sizingMode === 'same-box' ? 'active' : ''}`}
                    onClick={() => {
                      pushHistory();
                      setSizingMode('same-box');
                    }}
                  >
                    <span className="choice-card-title">Make All Boxes Same Size</span>
                    <span className="choice-card-desc">
                      Identical frames for every photo. Cropping one photo never shifts or resizes the others.
                    </span>
                  </button>
                </div>

                {sizingMode === 'same-box' && (
                  <div style={{ marginTop: 12 }}>
                    <span className="section-label" style={{ marginBottom: 6 }}>
                      Box Shape
                    </span>
                    <div className="segmented" style={{ width: '100%' }}>
                      {(
                        [
                          { id: '4:3', label: 'Wide (4:3)' },
                          { id: '1:1', label: 'Square' },
                          { id: '3:4', label: 'Tall (3:4)' },
                        ] as { id: UniformBoxRatio; label: string }[]
                      ).map((box) => (
                        <button
                          key={box.id}
                          type="button"
                          className={`segmented-btn ${uniformBoxRatio === box.id ? 'active' : ''}`}
                          style={{ flex: 1 }}
                          onClick={() => {
                            pushHistory();
                            setUniformBoxRatio(box.id);
                          }}
                        >
                          {box.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <span className="section-label">3. Divider Line</span>
              <div className="segmented" style={{ width: '100%' }}>
                {(
                  [
                    { id: 'white', label: 'White Line' },
                    { id: 'black', label: 'Black Line' },
                    { id: 'none', label: 'No Line' },
                  ] as { id: BorderStyle; label: string }[]
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={`segmented-btn ${borderStyle === b.id ? 'active' : ''}`}
                    style={{ flex: 1 }}
                    onClick={() => {
                      pushHistory();
                      setBorderStyle(b.id);
                    }}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="section-label">4. Save Size</span>
              <div className="segmented" style={{ width: '100%' }}>
                <button
                  type="button"
                  className={`segmented-btn ${preset === 'ebay' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setPreset('ebay')}
                >
                  eBay / Forum (1600 px)
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${preset === 'original' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setPreset('original')}
                >
                  Full Size
                </button>
              </div>
            </div>

            <div className="divider" style={{ margin: 0 }} />

            <button
              id="combine-save-btn"
              type="button"
              className="btn btn-success btn-lg"
              disabled={saving || photos.length === 0}
              onClick={handleSave}
              style={{ width: '100%' }}
            >
              <Save size={20} />
              {saving ? 'Saving...' : 'Save Combined Photo'}
            </button>
          </aside>
        </div>
      )}

      {croppingPhoto && (
        <CropModal
          title={`Crop Photo ${photos.findIndex((p) => p.id === croppingPhoto.id) + 1}`}
          subtitle={
            sizingMode === 'same-box' && croppingPhoto.slotFit === 'fill'
              ? `Locked to ${uniformBoxRatio} so what you frame fills the box cleanly without shifting other photos.`
              : 'Drag the blue handles to trim this photo. Your other photos stay untouched.'
          }
          imageDataUrl={croppingPhoto.dataUrl}
          initialRotation={croppingPhoto.rotation}
          initialCrop={croppingPhoto.crop}
          lockedAspectRatio={
            sizingMode === 'same-box' && croppingPhoto.slotFit === 'fill'
              ? getUniformBoxAspect(uniformBoxRatio)
              : null
          }
          onConfirm={(c, r) => applyCropToPhoto(croppingPhoto.id, c, r)}
          onCancel={() => setCroppingPhotoId(null)}
        />
      )}
    </main>
  );
}
