import { useEffect, useRef, useState } from 'react';
import { RotateCcw, RotateCw, Undo2, Check, X } from 'lucide-react';
import type { NormalizedCrop, RotationDegrees } from '../types';
import { loadImageElement } from '../utils/fileIO';
import { renderRotatedCanvas } from '../utils/imageOps';

type HandleKind = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

export interface CropEditorProps {
  imageDataUrl: string;
  initialRotation: RotationDegrees;
  initialCrop: NormalizedCrop | null;
  /** Optional locked aspect ratio (width / height), e.g., when matching a uniform combiner box */
  lockedAspectRatio?: number | null;
  onChange?: (crop: NormalizedCrop | null, rotation: RotationDegrees) => void;
  /** If true, shows aspect ratio preset buttons */
  showAspectPresets?: boolean;
}

const FULL_CROP: NormalizedCrop = { x: 0, y: 0, width: 1, height: 1 };

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function isFullCrop(c: NormalizedCrop): boolean {
  return c.x <= 0.002 && c.y <= 0.002 && c.width >= 0.996 && c.height >= 0.996;
}

function fitRatioCrop(imgW: number, imgH: number, targetAspect: number): NormalizedCrop {
  const imgAspect = imgW / Math.max(1, imgH);
  if (imgAspect > targetAspect) {
    const normW = targetAspect / imgAspect;
    return { x: (1 - normW) / 2, y: 0, width: normW, height: 1 };
  }
  const normH = imgAspect / targetAspect;
  return { x: 0, y: (1 - normH) / 2, width: 1, height: normH };
}

export function CropEditor({
  imageDataUrl,
  initialRotation,
  initialCrop,
  lockedAspectRatio = null,
  onChange,
  showAspectPresets = true,
}: CropEditorProps) {
  const [rotation, setRotation] = useState<RotationDegrees>(initialRotation);
  const [crop, setCrop] = useState<NormalizedCrop>(initialCrop ?? FULL_CROP);
  const [aspectPreset, setAspectPreset] = useState<number | null>(lockedAspectRatio);
  const [rotatedUrl, setRotatedUrl] = useState<string>(imageDataUrl);
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 1000, h: 1000 });

  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    kind: HandleKind;
    startX: number;
    startY: number;
    startCrop: NormalizedCrop;
    boxW: number;
    boxH: number;
  } | null>(null);

  useEffect(() => {
    setAspectPreset(lockedAspectRatio);
  }, [lockedAspectRatio]);

  useEffect(() => {
    let active = true;
    loadImageElement(imageDataUrl).then((img) => {
      if (!active) return;
      const canvas = renderRotatedCanvas(img, rotation);
      setImgDims({ w: canvas.width, h: canvas.height });
      setRotatedUrl(canvas.toDataURL('image/jpeg', 0.92));
    });
    return () => {
      active = false;
    };
  }, [imageDataUrl, rotation]);

  const emitChange = (nextCrop: NormalizedCrop, nextRot: RotationDegrees) => {
    setCrop(nextCrop);
    setRotation(nextRot);
    onChange?.(isFullCrop(nextCrop) ? null : nextCrop, nextRot);
  };

  const handleRotate = (delta: 90 | -90) => {
    const nextRot = (((rotation + delta) % 360) + 360) % 360 as RotationDegrees;
    const nextCrop = aspectPreset ? fitRatioCrop(imgDims.h, imgDims.w, aspectPreset) : FULL_CROP;
    emitChange(nextCrop, nextRot);
  };

  const handlePreset = (ratio: number | null) => {
    setAspectPreset(ratio);
    if (ratio === null) {
      return;
    }
    const fitted = fitRatioCrop(imgDims.w, imgDims.h, ratio);
    emitChange(fitted, rotation);
  };

  const handleReset = () => {
    setAspectPreset(lockedAspectRatio);
    const nextCrop = lockedAspectRatio
      ? fitRatioCrop(imgDims.w, imgDims.h, lockedAspectRatio)
      : FULL_CROP;
    emitChange(nextCrop, 0);
  };

  const startDrag = (e: React.PointerEvent, kind: HandleKind) => {
    e.preventDefault();
    e.stopPropagation();
    const box = boxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      startCrop: { ...crop },
      boxW: Math.max(1, rect.width),
      boxH: Math.max(1, rect.height),
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / drag.boxW;
    const dy = (e.clientY - drag.startY) / drag.boxH;
    const s = drag.startCrop;
    const minSize = 0.06;

    let x = s.x;
    let y = s.y;
    let w = s.width;
    let h = s.height;

    if (drag.kind === 'move') {
      x = clamp(s.x + dx, 0, 1 - s.width);
      y = clamp(s.y + dy, 0, 1 - s.height);
    } else {
      let left = s.x;
      let right = s.x + s.width;
      let top = s.y;
      let bottom = s.y + s.height;

      if (drag.kind.includes('w')) left = clamp(s.x + dx, 0, right - minSize);
      if (drag.kind.includes('e')) right = clamp(s.x + s.width + dx, left + minSize, 1);
      if (drag.kind.includes('n')) top = clamp(s.y + dy, 0, bottom - minSize);
      if (drag.kind.includes('s')) bottom = clamp(s.y + s.height + dy, top + minSize, 1);

      x = left;
      y = top;
      w = right - left;
      h = bottom - top;

      // Enforce locked aspect ratio in pixel coordinates if active
      if (aspectPreset) {
        const imgAspect = imgDims.w / Math.max(1, imgDims.h);
        const normAspect = aspectPreset / imgAspect; // required (w / h) in normalized coords
        const anchorRight = drag.kind.includes('w');
        const anchorBottom = drag.kind.includes('n');

        if (drag.kind === 'n' || drag.kind === 's') {
          w = h * normAspect;
          if (x + w > 1) {
            w = 1 - x;
            h = w / normAspect;
          }
        } else {
          h = w / normAspect;
          if (anchorBottom) {
            y = bottom - h;
            if (y < 0) {
              y = 0;
              h = bottom;
              w = h * normAspect;
              if (anchorRight) x = right - w;
            }
          } else if (y + h > 1) {
            h = 1 - y;
            w = h * normAspect;
            if (anchorRight) x = right - w;
          }
        }
        if (anchorRight) {
          x = clamp(right - w, 0, 1 - minSize);
        }
      }
    }

    const next = {
      x: clamp(x, 0, 1 - minSize),
      y: clamp(y, 0, 1 - minSize),
      width: clamp(w, minSize, 1 - clamp(x, 0, 1 - minSize)),
      height: clamp(h, minSize, 1 - clamp(y, 0, 1 - minSize)),
    };
    emitChange(next, rotation);
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const croppedPxW = Math.round(crop.width * imgDims.w);
  const croppedPxH = Math.round(crop.height * imgDims.h);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => handleRotate(-90)}
          >
            <RotateCcw size={17} />
            Rotate Left
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => handleRotate(90)}
          >
            <RotateCw size={17} />
            Rotate Right
          </button>
          <button type="button" className="btn btn-sm" onClick={handleReset}>
            <Undo2 size={17} />
            Reset Crop
          </button>
        </div>

        {showAspectPresets && !lockedAspectRatio && (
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
                className={`segmented-btn ${aspectPreset === p.ratio ? 'active' : ''}`}
                onClick={() => handlePreset(p.ratio)}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div
        className="crop-stage-wrap"
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className="crop-image-box" ref={boxRef}>
          <img src={rotatedUrl} alt="Photo to crop" draggable={false} />
          <div
            className="crop-rect"
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.width * 100}%`,
              height: `${crop.height * 100}%`,
            }}
            onPointerDown={(e) => startDrag(e, 'move')}
          >
            {/* Rule of thirds guides */}
            <div className="crop-grid-line" style={{ left: '33.33%', top: 0, bottom: 0, width: 1 }} />
            <div className="crop-grid-line" style={{ left: '66.66%', top: 0, bottom: 0, width: 1 }} />
            <div className="crop-grid-line" style={{ top: '33.33%', left: 0, right: 0, height: 1 }} />
            <div className="crop-grid-line" style={{ top: '66.66%', left: 0, right: 0, height: 1 }} />

            <div className="crop-handle nw" onPointerDown={(e) => startDrag(e, 'nw')} />
            <div className="crop-handle ne" onPointerDown={(e) => startDrag(e, 'ne')} />
            <div className="crop-handle sw" onPointerDown={(e) => startDrag(e, 'sw')} />
            <div className="crop-handle se" onPointerDown={(e) => startDrag(e, 'se')} />
            <div className="crop-handle n" onPointerDown={(e) => startDrag(e, 'n')} />
            <div className="crop-handle s" onPointerDown={(e) => startDrag(e, 's')} />
            <div className="crop-handle w" onPointerDown={(e) => startDrag(e, 'w')} />
            <div className="crop-handle e" onPointerDown={(e) => startDrag(e, 'e')} />
          </div>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: '0.9rem',
          color: 'var(--ink-secondary)',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <span>Drag the blue corner handles to crop, or drag inside the box to move it.</span>
        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
          Selected area: {croppedPxW} × {croppedPxH} px
        </span>
      </div>
    </div>
  );
}

interface CropModalProps {
  title: string;
  subtitle?: string;
  imageDataUrl: string;
  initialRotation: RotationDegrees;
  initialCrop: NormalizedCrop | null;
  lockedAspectRatio?: number | null;
  showAspectPresets?: boolean;
  onConfirm: (crop: NormalizedCrop | null, rotation: RotationDegrees) => void;
  onCancel: () => void;
}

export function CropModal({
  title,
  subtitle,
  imageDataUrl,
  initialRotation,
  initialCrop,
  lockedAspectRatio = null,
  showAspectPresets,
  onConfirm,
  onCancel,
}: CropModalProps) {
  const [draftCrop, setDraftCrop] = useState<NormalizedCrop | null>(initialCrop);
  const [draftRotation, setDraftRotation] = useState<RotationDegrees>(initialRotation);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && (
              <p style={{ fontSize: '0.92rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
                {subtitle}
              </p>
            )}
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <CropEditor
            imageDataUrl={imageDataUrl}
            initialRotation={initialRotation}
            initialCrop={initialCrop}
            lockedAspectRatio={lockedAspectRatio}
            showAspectPresets={showAspectPresets ?? !lockedAspectRatio}
            onChange={(c, r) => {
              setDraftCrop(c);
              setDraftRotation(r);
            }}
          />
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button
            id="crop-modal-apply"
            type="button"
            className="btn btn-success btn-lg"
            onClick={() => onConfirm(draftCrop, draftRotation)}
          >
            <Check size={20} />
            Apply Crop
          </button>
        </div>
      </div>
    </div>
  );
}
