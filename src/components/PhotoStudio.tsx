import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Save,
  Crop,
  RotateCw,
  RotateCcw,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Undo2,
  AlertTriangle,
  RefreshCw,
  GripVertical,
  Check,
  Maximize2,
  CheckCircle2,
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
  stripExtension,
} from '../utils/fileIO';
import {
  canvasToBlob,
  getRotatedDimensions,
  renderCroppedPhotoCanvas,
} from '../utils/imageOps';
import { fitAspectCrop, fitCropToAspect, InlineCropCanvas } from './InlineCropCanvas';
import { CropModal } from './CropModal';

interface PhotoStudioProps {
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

export function PhotoStudio({ onToast }: PhotoStudioProps) {
  const [photos, setPhotos] = useState<CombinerPhoto[]>([]);
  const [layout, setLayout] = useState<CombinerLayoutId>('side-by-side');
  const [sizingMode, setSizingMode] = useState<CombinerSizingMode>('keep-shape');
  const [uniformBoxRatio, setUniformBoxRatio] = useState<UniformBoxRatio>('4:3');
  const [borderStyle, setBorderStyle] = useState<BorderStyle>('white');
  const [preset, setPreset] = useState<ExportQualityPreset>('ebay');
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [saving, setSaving] = useState(false);
  const [draggingExternal, setDraggingExternal] = useState(false);

  // Single-photo aspect preset
  const [singleAspectPreset, setSingleAspectPreset] = useState<number | null>(null);

  // Multi-photo direct-on-preview interaction states
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inlineCroppingId, setInlineCroppingId] = useState<string | null>(null);
  const [inlineDraftCrop, setInlineDraftCrop] = useState<NormalizedCrop | null>(null);
  const [expandedModalId, setExpandedModalId] = useState<string | null>(null);

  // Drag-to-reorder directly on the live preview tiles
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Decoded HTMLImageElement cache & cropped display URLs
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [cacheVersion, setCacheVersion] = useState(0);
  const [renderedTileUrls, setRenderedTileUrls] = useState<Record<string, string>>({});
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

  const commitInlineCrop = (silent = false) => {
    if (!inlineCroppingId) return photos;
    const targetId = inlineCroppingId;
    const nextCrop = inlineDraftCrop;
    const updated = photos.map((p) => (p.id === targetId ? { ...p, crop: nextCrop } : p));
    if (!silent) pushHistory();
    setPhotos(updated);
    setInlineCroppingId(null);
    return updated;
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    setInlineCroppingId(null);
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

    const currentPhotos = inlineCroppingId ? commitInlineCrop(true) : photos;
    const remaining = MAX_PHOTOS - currentPhotos.length;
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
      const nextPhotos = [...currentPhotos, ...added];
      setPhotos(nextPhotos);
      setSelectedId(added[0].id);
      setSingleAspectPreset(null);
      const allowed = getAllowedLayoutsForCount(nextPhotos.length);
      if (!allowed.some((a) => a.id === layout) || currentPhotos.length < 2) {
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

  // Build crisp cropped+rotated tile images for the live interactive preview
  useEffect(() => {
    const nextUrls: Record<string, string> = {};
    for (const p of photos) {
      const img = imageCacheRef.current.get(p.id);
      if (!img) continue;
      const rendered = renderCroppedPhotoCanvas(img, p.rotation, p.crop, 1200);
      nextUrls[p.id] = rendered.toDataURL('image/jpeg', 0.9);
    }
    setRenderedTileUrls(nextUrls);
  }, [photos, cacheVersion]);

  const allowedLayouts = useMemo(() => getAllowedLayoutsForCount(photos.length), [photos.length]);

  const effectiveLayout: CombinerLayoutId = useMemo(() => {
    if (allowedLayouts.some((l) => l.id === layout)) return layout;
    return getDefaultLayoutForCount(photos.length);
  }, [allowedLayouts, layout, photos.length]);

  const liveLayout = useMemo(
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

  // While inline-cropping a photo, expand its slot back to its full uncropped aspect ratio
  // (keeping its existing crop box intact!) so expanding a previous crop is spacious and
  // consistent — and stays rock-steady while dragging handles.
  const displayedLayout = useMemo(() => {
    if (!inlineCroppingId) return liveLayout;
    const uncroppedActive = photos.map((p) =>
      p.id === inlineCroppingId ? { ...p, crop: null } : p
    );
    return computeCombinerLayout({
      photos: uncroppedActive,
      layout: effectiveLayout,
      sizingMode,
      uniformBoxRatio,
      borderStyle,
      targetLongEdgePx: 1100,
    });
  }, [
    inlineCroppingId,
    liveLayout,
    photos,
    effectiveLayout,
    sizingMode,
    uniformBoxRatio,
    borderStyle,
  ]);

  const exportLongEdge = useMemo(() => {
    if (preset === 'ebay') return 1600;
    const maxNatural = photos.reduce(
      (max, p) => Math.max(max, p.naturalWidth, p.naturalHeight),
      1600
    );
    return Math.min(4000, Math.max(1800, Math.round(maxNatural * 1.4)));
  }, [preset, photos]);

  const exportPreviewDims = useMemo(() => {
    if (photos.length === 1) {
      const p = photos[0];
      const rot = getRotatedDimensions(p.naturalWidth, p.naturalHeight, p.rotation);
      const sw = p.crop ? Math.round(p.crop.width * rot.width) : rot.width;
      const sh = p.crop ? Math.round(p.crop.height * rot.height) : rot.height;
      if (preset === 'ebay' && Math.max(sw, sh) > 1600) {
        const s = 1600 / Math.max(sw, sh);
        return { width: Math.round(sw * s), height: Math.round(sh * s) };
      }
      return { width: sw, height: sh };
    }
    const calc = computeCombinerLayout({
      photos,
      layout: effectiveLayout,
      sizingMode,
      uniformBoxRatio,
      borderStyle,
      targetLongEdgePx: exportLongEdge,
    });
    return { width: calc.canvasWidth, height: calc.canvasHeight };
  }, [photos, effectiveLayout, sizingMode, uniformBoxRatio, borderStyle, exportLongEdge, preset]);

  const startInlineCrop = (photo: CombinerPhoto) => {
    if (inlineCroppingId && inlineCroppingId !== photo.id) {
      commitInlineCrop(false);
    }
    setSelectedId(photo.id);
    setInlineCroppingId(photo.id);

    // In Same-Size Boxes + Fill mode, always start the crop boundary in the CURRENT Box Shape
    // (matching the centered cover region already visible on screen even if Box Shape changed!)
    if (sizingMode === 'same-box' && photo.slotFit === 'fill') {
      const rot = getRotatedDimensions(photo.naturalWidth, photo.naturalHeight, photo.rotation);
      setInlineDraftCrop(
        fitCropToAspect(rot.width, rot.height, photo.crop, getUniformBoxAspect(uniformBoxRatio))
      );
    } else {
      setInlineDraftCrop(photo.crop);
    }
  };

  const movePhoto = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || toIndex < 0 || toIndex >= photos.length) return;
    if (inlineCroppingId) commitInlineCrop(true);
    pushHistory();
    setPhotos((prev) => {
      const next = [...prev];
      const [item] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, item);
      return next;
    });
  };

  const rotatePhoto = (id: string, delta: 90 | -90 = 90) => {
    pushHistory();
    const target = photos.find((p) => p.id === id);
    const nextRot = target
      ? (((((target.rotation + delta) % 360) + 360) % 360) as RotationDegrees)
      : 0;
    setPhotos((prev) =>
      prev.map((p) => (p.id === id ? { ...p, rotation: nextRot, crop: null } : p))
    );
    if (inlineCroppingId === id && target) {
      if (sizingMode === 'same-box' && target.slotFit === 'fill') {
        const nextDims = getRotatedDimensions(target.naturalWidth, target.naturalHeight, nextRot);
        setInlineDraftCrop(
          fitAspectCrop(nextDims.width, nextDims.height, getUniformBoxAspect(uniformBoxRatio))
        );
      } else {
        setInlineDraftCrop(null);
      }
    }
  };

  const toggleSlotFit = (id: string, fit: SlotFitMode) => {
    if (inlineCroppingId) commitInlineCrop(true);
    pushHistory();
    setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, slotFit: fit } : p)));
  };

  const removePhoto = (id: string) => {
    if (inlineCroppingId === id) {
      setInlineCroppingId(null);
    }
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

  const applySingleAspectPreset = (ratio: number | null) => {
    setSingleAspectPreset(ratio);
    if (photos.length !== 1 || ratio === null) return;
    const p = photos[0];
    const rot = getRotatedDimensions(p.naturalWidth, p.naturalHeight, p.rotation);
    pushHistory();
    setPhotos([{ ...p, crop: fitAspectCrop(rot.width, rot.height, ratio) }]);
  };

  const handleSave = async () => {
    const activePhotos = inlineCroppingId ? commitInlineCrop(true) : photos;
    if (activePhotos.length === 0) return;
    setSaving(true);
    try {
      if (activePhotos.length === 1) {
        const p = activePhotos[0];
        const img = imageCacheRef.current.get(p.id) ?? (await loadImageElement(p.dataUrl));
        const maxEdge = preset === 'ebay' ? 1600 : undefined;
        const canvas = renderCroppedPhotoCanvas(img, p.rotation, p.crop, maxEdge);
        const blob = await canvasToBlob(canvas, 'image/jpeg', preset === 'ebay' ? 0.9 : 0.95);
        const base = stripExtension(p.name) || `photo_${formatDateStamp()}`;
        const result = await saveBlobWithPicker(
          blob,
          `${base}_cropped.jpg`,
          'kirbyshop-photos',
          'jpeg'
        );
        if (result.saved) {
          onToast(`Saved "${result.fileName}"! Your original photo was not changed.`, 'success');
        }
      } else {
        const finalLayout = computeCombinerLayout({
          photos: activePhotos,
          layout: effectiveLayout,
          sizingMode,
          uniformBoxRatio,
          borderStyle,
          targetLongEdgePx: exportLongEdge,
        });
        const finalCanvas = renderCombinedCanvas(
          finalLayout,
          activePhotos,
          imageCacheRef.current,
          sizingMode,
          borderStyle
        );
        const blob = await canvasToBlob(finalCanvas, 'image/jpeg', preset === 'ebay' ? 0.9 : 0.95);
        const result = await saveBlobWithPicker(
          blob,
          `combined_${activePhotos.length}up_${formatDateStamp()}.jpg`,
          'kirbyshop-photos',
          'jpeg'
        );
        if (result.saved) {
          onToast(`Saved "${result.fileName}"!`, 'success');
        }
      }
    } catch {
      onToast('Could not save the photo. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const singlePhoto = photos.length === 1 ? photos[0] : null;
  const expandedModalPhoto = photos.find((p) => p.id === expandedModalId) ?? null;

  return (
    <main className="main-container">
      <input
        ref={fileInputRef}
        id="photos-file-input"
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
          <h1>Photos — Crop &amp; Combine</h1>
          <p>
            Pick 1 photo to crop right away, or add up to 4 photos to combine them. Everything works directly on the preview.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button
            id="photos-add-btn"
            type="button"
            className="btn btn-primary"
            disabled={photos.length >= MAX_PHOTOS}
            onClick={() => fileInputRef.current?.click()}
          >
            <Plus size={19} />
            {photos.length === 0
              ? 'Choose Photo(s)'
              : photos.length === 1
                ? 'Add Another Photo to Combine'
                : `Add Photo (${photos.length}/${MAX_PHOTOS})`}
          </button>

          <button
            id="photos-undo-btn"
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
              id="photos-clear-btn"
              type="button"
              className="btn btn-danger-ghost"
              onClick={() => {
                setInlineCroppingId(null);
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
          id="photos-dropzone"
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
          <Plus size={44} color="#1d5b9b" />
          <h2>Choose 1 Photo to Crop — or Up to 4 to Combine</h2>
          <p>
            Click here to pick one or more photos from your computer, or drag them straight into this box. You can always add more photos later.
          </p>
          <span className="btn btn-primary btn-lg">Choose Photo(s) from Computer</span>
        </div>
      ) : (
        <div className="workspace-split">
          {/* LEFT: LIVE INTERACTIVE STAGE (1 PHOTO INSTANT CROP OR 2-4 PHOTO DIRECT PREVIEW) */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {singlePhoto ? (
              /* SINGLE PHOTO: Immediate dynamic crop handles right on the photo! */
              <div
                className="panel"
                style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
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
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => rotatePhoto(singlePhoto.id, -90)}
                    >
                      <RotateCcw size={17} />
                      Rotate Left
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => rotatePhoto(singlePhoto.id, 90)}
                    >
                      <RotateCw size={17} />
                      Rotate Right
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!singlePhoto.crop && singlePhoto.rotation === 0}
                      onClick={() => {
                        pushHistory();
                        setSingleAspectPreset(null);
                        setPhotos([{ ...singlePhoto, crop: null, rotation: 0 }]);
                      }}
                    >
                      <Undo2 size={17} />
                      Reset Crop
                    </button>
                  </div>

                  <div className="segmented" role="group" aria-label="Crop Shape">
                    {[
                      { label: 'Freeform', ratio: null },
                      { label: 'Square', ratio: 1 },
                      { label: '4:3', ratio: 4 / 3 },
                      { label: '16:9', ratio: 16 / 9 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        className={`segmented-btn ${singleAspectPreset === p.ratio ? 'active' : ''}`}
                        onClick={() => applySingleAspectPreset(p.ratio)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <InlineCropCanvas
                  imageDataUrl={singlePhoto.dataUrl}
                  rotation={singlePhoto.rotation}
                  crop={singlePhoto.crop}
                  naturalWidth={singlePhoto.naturalWidth}
                  naturalHeight={singlePhoto.naturalHeight}
                  aspectRatio={singleAspectPreset}
                  variant="stage"
                  onChange={(nextCrop) => {
                    setPhotos([{ ...singlePhoto, crop: nextCrop }]);
                  }}
                />

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.9rem',
                    color: 'var(--ink-secondary)',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <span>
                    Drag the blue corners to crop — or click <strong>Add Another Photo to Combine</strong> above.
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                    Save size: {exportPreviewDims.width} × {exportPreviewDims.height} px
                  </span>
                </div>
              </div>
            ) : (
              /* MULTI-PHOTO (2-4): THE LIVE PREVIEW *IS* THE INTERACTIVE EDITOR! */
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
                <div
                  style={{
                    width: '100%',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                    fontSize: '0.9rem',
                    color: 'var(--ink-secondary)',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <span>
                    {inlineCroppingId
                      ? 'Drag the blue handles directly on the photo, then click Done.'
                      : 'Click any photo to Crop, Rotate, or Move — or drag one photo onto another to swap.'}
                  </span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                    Final image: {exportPreviewDims.width} × {exportPreviewDims.height} px
                  </span>
                </div>

                {/* Exact-Ratio WYSIWYG Interactive Board */}
                <div
                  className="interactive-board"
                  style={{
                    aspectRatio: `${displayedLayout.canvasWidth} / ${displayedLayout.canvasHeight}`,
                    maxWidth:
                      displayedLayout.canvasHeight > displayedLayout.canvasWidth
                        ? `${Math.max(360, Math.round((displayedLayout.canvasWidth / displayedLayout.canvasHeight) * 620))}px`
                        : '100%',
                    backgroundColor: borderStyle === 'black' ? '#141210' : '#FFFFFF',
                  }}
                >
                  {displayedLayout.slots.map((slot) => {
                    const photo = photos[slot.photoIndex];
                    if (!photo) return null;
                    const idx = slot.photoIndex;
                    const isCroppingThis = inlineCroppingId === photo.id;
                    const isSelected = selectedId === photo.id || isCroppingThis;
                    const isDragTarget = dragOverIndex === idx;

                    return (
                      <div
                        key={photo.id}
                        className={`board-slot ${isSelected ? 'selected' : ''} ${isCroppingThis ? 'cropping' : ''} ${isDragTarget ? 'drag-target' : ''}`}
                        style={{
                          left: `${(slot.x / displayedLayout.canvasWidth) * 100}%`,
                          top: `${(slot.y / displayedLayout.canvasHeight) * 100}%`,
                          width: `${(slot.width / displayedLayout.canvasWidth) * 100}%`,
                          height: `${(slot.height / displayedLayout.canvasHeight) * 100}%`,
                        }}
                        draggable={!isCroppingThis}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (inlineCroppingId && inlineCroppingId !== photo.id) {
                            commitInlineCrop(false);
                          }
                          setSelectedId(photo.id);
                        }}
                        onDragStart={(e) => {
                          if (isCroppingThis) {
                            e.preventDefault();
                            return;
                          }
                          setDraggedIndex(idx);
                          e.dataTransfer.effectAllowed = 'move';
                        }}
                        onDragOver={(e) => {
                          if (draggedIndex !== null && draggedIndex !== idx) {
                            e.preventDefault();
                            setDragOverIndex(idx);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverIndex === idx) setDragOverIndex(null);
                        }}
                        onDrop={(e) => {
                          if (draggedIndex !== null && draggedIndex !== idx) {
                            e.preventDefault();
                            e.stopPropagation();
                            movePhoto(draggedIndex, idx);
                          }
                          setDraggedIndex(null);
                          setDragOverIndex(null);
                        }}
                        onDragEnd={() => {
                          setDraggedIndex(null);
                          setDragOverIndex(null);
                        }}
                      >
                        {isCroppingThis ? (
                          <>
                            <InlineCropCanvas
                              imageDataUrl={photo.dataUrl}
                              rotation={photo.rotation}
                              crop={inlineDraftCrop}
                              naturalWidth={photo.naturalWidth}
                              naturalHeight={photo.naturalHeight}
                              aspectRatio={
                                sizingMode === 'same-box' && photo.slotFit === 'fill'
                                  ? getUniformBoxAspect(uniformBoxRatio)
                                  : null
                              }
                              variant="tile"
                              onChange={setInlineDraftCrop}
                            />

                            {/* Inline Crop Floating Action Bar */}
                            <div
                              className="slot-crop-bar"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                id={`slot-crop-done-${idx + 1}`}
                                type="button"
                                className="slot-pill-btn green"
                                onClick={() => commitInlineCrop(false)}
                              >
                                <Check size={15} />
                                Done
                              </button>
                              <button
                                type="button"
                                className="slot-pill-btn"
                                onClick={() => rotatePhoto(photo.id, 90)}
                                title="Rotate 90°"
                              >
                                <RotateCw size={14} />
                              </button>
                              <button
                                type="button"
                                className="slot-pill-btn"
                                onClick={() => {
                                  if (sizingMode === 'same-box' && photo.slotFit === 'fill') {
                                    const rot = getRotatedDimensions(
                                      photo.naturalWidth,
                                      photo.naturalHeight,
                                      photo.rotation
                                    );
                                    setInlineDraftCrop(
                                      fitAspectCrop(
                                        rot.width,
                                        rot.height,
                                        getUniformBoxAspect(uniformBoxRatio)
                                      )
                                    );
                                  } else {
                                    setInlineDraftCrop(null);
                                  }
                                }}
                                title="Reset Crop"
                              >
                                Reset
                              </button>
                              <button
                                type="button"
                                className="slot-pill-btn"
                                onClick={() => {
                                  const committed = commitInlineCrop(true);
                                  const target = committed.find((p) => p.id === photo.id);
                                  if (target) setExpandedModalId(target.id);
                                }}
                                title="Open Larger Crop View"
                              >
                                <Maximize2 size={14} />
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            <img
                              src={renderedTileUrls[photo.id] ?? photo.dataUrl}
                              alt={`Photo ${idx + 1}`}
                              draggable={false}
                              className="board-slot-img"
                              style={{
                                objectFit:
                                  sizingMode === 'keep-shape'
                                    ? 'fill'
                                    : photo.slotFit === 'fit'
                                      ? 'contain'
                                      : 'cover',
                              }}
                            />

                            {/* Top-left number badge */}
                            <span className="slot-number-badge">
                              <GripVertical size={12} />
                              {idx + 1}
                              {photo.crop && <span className="slot-crop-dot" title="Cropped" />}
                            </span>

                            {/* Direct-on-preview floating toolbar */}
                            <div
                              className="slot-overlay-bar"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                id={`slot-crop-btn-${idx + 1}`}
                                type="button"
                                className="slot-pill-btn primary"
                                onClick={() => startInlineCrop(photo)}
                              >
                                <Crop size={14} />
                                Crop
                              </button>

                              <button
                                type="button"
                                className="slot-pill-btn"
                                onClick={() => rotatePhoto(photo.id, 90)}
                                title="Rotate 90°"
                                aria-label={`Rotate Photo ${idx + 1}`}
                              >
                                <RotateCw size={14} />
                              </button>

                              {sizingMode === 'same-box' && (
                                <button
                                  type="button"
                                  className="slot-pill-btn"
                                  onClick={() =>
                                    toggleSlotFit(photo.id, photo.slotFit === 'fill' ? 'fit' : 'fill')
                                  }
                                  title={
                                    photo.slotFit === 'fill'
                                      ? 'Switch to Fit Whole Photo'
                                      : 'Switch to Fill Box'
                                  }
                                >
                                  {photo.slotFit === 'fill' ? 'Fill' : 'Fit'}
                                </button>
                              )}

                              <button
                                type="button"
                                className="slot-pill-btn"
                                disabled={idx === 0}
                                onClick={() => movePhoto(idx, idx - 1)}
                                title="Move earlier"
                                aria-label={`Move Photo ${idx + 1} earlier`}
                              >
                                <ChevronLeft size={15} />
                              </button>
                              <button
                                type="button"
                                className="slot-pill-btn"
                                disabled={idx === photos.length - 1}
                                onClick={() => movePhoto(idx, idx + 1)}
                                title="Move later"
                                aria-label={`Move Photo ${idx + 1} later`}
                              >
                                <ChevronRight size={15} />
                              </button>

                              <button
                                type="button"
                                className="slot-pill-btn danger"
                                onClick={() => removePhoto(photo.id)}
                                title="Remove photo"
                                aria-label={`Remove Photo ${idx + 1}`}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Gentle mismatch tip when justified row is lopsided */}
            {photos.length >= 2 && liveLayout.hasExtremeMismatch && !inlineCroppingId && (
              <div className="banner banner-amber">
                <AlertTriangle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                <div style={{ flex: 1 }}>
                  <strong>Different photo shapes detected:</strong> One photo is much taller or wider than its neighbor.
                  <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {liveLayout.suggestedAlternative === 'top-bottom' && (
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
          </div>

          {/* RIGHT SIDEBAR: CONTEXTUAL CONTROLS & SAVE */}
          <aside className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {singlePhoto ? (
              <>
                <div>
                  <span className="section-label">1 Photo Loaded</span>
                  <p style={{ fontWeight: 700, wordBreak: 'break-word' }}>{singlePhoto.name}</p>
                  <p style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)', marginTop: 4 }}>
                    Original: {singlePhoto.naturalWidth} × {singlePhoto.naturalHeight} px
                  </p>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                  style={{ width: '100%' }}
                >
                  <Plus size={18} />
                  Add a 2nd Photo to Combine
                </button>

                <div className="divider" style={{ margin: 0 }} />
              </>
            ) : (
              <>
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
                          if (inlineCroppingId) commitInlineCrop(true);
                          pushHistory();
                          setLayout(opt.id);
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="section-label">2. Different Photo Shapes</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <button
                      id="combiner-mode-keep-shape"
                      type="button"
                      className={`choice-card ${sizingMode === 'keep-shape' ? 'active' : ''}`}
                      onClick={() => {
                        if (inlineCroppingId) commitInlineCrop(true);
                        pushHistory();
                        setSizingMode('keep-shape');
                      }}
                    >
                      <span className="choice-card-title">Keep Each Photo&apos;s Shape</span>
                      <span className="choice-card-desc">
                        Shows 100% of every photo with zero blank bars. Cropping one photo only adjusts its share of the row.
                      </span>
                    </button>

                    <button
                      id="combiner-mode-same-box"
                      type="button"
                      className={`choice-card ${sizingMode === 'same-box' ? 'active' : ''}`}
                      onClick={() => {
                        if (inlineCroppingId) commitInlineCrop(true);
                        pushHistory();
                        setSizingMode('same-box');
                      }}
                    >
                      <span className="choice-card-title">Make All Boxes Same Size</span>
                      <span className="choice-card-desc">
                        Identical frames for every photo. Cropping one photo never moves or resizes the others.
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
                              if (inlineCroppingId) commitInlineCrop(true);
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

                <div>
                  <span className="section-label">3. Divider Line</span>
                  <div className="segmented" style={{ width: '100%' }}>
                    {(
                      [
                        { id: 'white', label: 'White' },
                        { id: 'black', label: 'Black' },
                        { id: 'none', label: 'None' },
                      ] as { id: BorderStyle; label: string }[]
                    ).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        className={`segmented-btn ${borderStyle === b.id ? 'active' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => {
                          if (inlineCroppingId) commitInlineCrop(true);
                          pushHistory();
                          setBorderStyle(b.id);
                        }}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div>
              <span className="section-label">Save Size</span>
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

            <div className="banner banner-green">
              <CheckCircle2 size={19} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Always saves as a <strong>new file</strong> — your original camera photos stay untouched.
              </span>
            </div>

            <button
              id="photos-save-btn"
              type="button"
              className="btn btn-success btn-lg"
              disabled={saving || photos.length === 0}
              onClick={handleSave}
              style={{ width: '100%' }}
            >
              <Save size={20} />
              {saving
                ? 'Saving...'
                : photos.length === 1
                  ? 'Save Cropped Photo'
                  : 'Save Combined Photo'}
            </button>
          </aside>
        </div>
      )}

      {/* Optional expanded crop view if user clicks Maximize on a small tile */}
      {expandedModalPhoto && (
        <CropModal
          title={`Crop Photo ${photos.findIndex((p) => p.id === expandedModalPhoto.id) + 1}`}
          subtitle="Larger crop view — your other photos stay untouched."
          imageDataUrl={expandedModalPhoto.dataUrl}
          initialRotation={expandedModalPhoto.rotation}
          initialCrop={
            sizingMode === 'same-box' && expandedModalPhoto.slotFit === 'fill'
              ? (() => {
                  const rot = getRotatedDimensions(
                    expandedModalPhoto.naturalWidth,
                    expandedModalPhoto.naturalHeight,
                    expandedModalPhoto.rotation
                  );
                  return fitCropToAspect(
                    rot.width,
                    rot.height,
                    expandedModalPhoto.crop,
                    getUniformBoxAspect(uniformBoxRatio)
                  );
                })()
              : expandedModalPhoto.crop
          }
          lockedAspectRatio={
            sizingMode === 'same-box' && expandedModalPhoto.slotFit === 'fill'
              ? getUniformBoxAspect(uniformBoxRatio)
              : null
          }
          onConfirm={(c, r) => {
            pushHistory();
            setPhotos((prev) =>
              prev.map((p) =>
                p.id === expandedModalPhoto.id ? { ...p, crop: c, rotation: r } : p
              )
            );
            setExpandedModalId(null);
          }}
          onCancel={() => setExpandedModalId(null)}
        />
      )}
    </main>
  );
}
