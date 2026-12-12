import { useEffect, useState } from 'react';
import { RotateCcw, RotateCw, Undo2, Check, X } from 'lucide-react';
import type { NormalizedCrop, RotationDegrees } from '../types';
import { loadImageElement } from '../utils/fileIO';
import { getRotatedDimensions } from '../utils/imageOps';
import { fitAspectCrop, InlineCropCanvas } from './InlineCropCanvas';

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
  const [aspectPreset, setAspectPreset] = useState<number | null>(lockedAspectRatio);
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number }>({ w: 1000, h: 750 });

  useEffect(() => {
    let active = true;
    loadImageElement(imageDataUrl)
      .then((img) => {
        if (active) setNaturalDims({ w: img.naturalWidth, h: img.naturalHeight });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [imageDataUrl]);

  const rotDims = getRotatedDimensions(naturalDims.w, naturalDims.h, draftRotation);
  const activeCrop = draftCrop ?? { x: 0, y: 0, width: 1, height: 1 };
  const croppedPxW = Math.round(activeCrop.width * rotDims.width);
  const croppedPxH = Math.round(activeCrop.height * rotDims.height);

  const handleRotate = (delta: 90 | -90) => {
    const nextRot = ((((draftRotation + delta) % 360) + 360) % 360) as RotationDegrees;
    const nextDims = getRotatedDimensions(naturalDims.w, naturalDims.h, nextRot);
    setDraftRotation(nextRot);
    setDraftCrop(aspectPreset ? fitAspectCrop(nextDims.width, nextDims.height, aspectPreset) : null);
  };

  const handlePreset = (ratio: number | null) => {
    setAspectPreset(ratio);
    if (ratio !== null) {
      setDraftCrop(fitAspectCrop(rotDims.width, rotDims.height, ratio));
    }
  };

  const handleReset = () => {
    setAspectPreset(lockedAspectRatio);
    setDraftRotation(0);
    setDraftCrop(
      lockedAspectRatio ? fitAspectCrop(naturalDims.w, naturalDims.h, lockedAspectRatio) : null
    );
  };

  const displayPresets = showAspectPresets ?? !lockedAspectRatio;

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

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
              <button type="button" className="btn btn-sm" onClick={() => handleRotate(-90)}>
                <RotateCcw size={17} />
                Rotate Left
              </button>
              <button type="button" className="btn btn-sm" onClick={() => handleRotate(90)}>
                <RotateCw size={17} />
                Rotate Right
              </button>
              <button type="button" className="btn btn-sm" onClick={handleReset}>
                <Undo2 size={17} />
                Reset Crop
              </button>
            </div>

            {displayPresets && (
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

          <InlineCropCanvas
            imageDataUrl={imageDataUrl}
            rotation={draftRotation}
            crop={draftCrop}
            naturalWidth={naturalDims.w}
            naturalHeight={naturalDims.h}
            aspectRatio={aspectPreset}
            variant="stage"
            onChange={setDraftCrop}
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
            <span>Drag the blue corner handles to crop, or drag inside the box to move it.</span>
            <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
              Selected area: {croppedPxW} × {croppedPxH} px
            </span>
          </div>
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
