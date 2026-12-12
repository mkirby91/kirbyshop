import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { NormalizedCrop, RotationDegrees } from '../types';
import { loadImageElement } from '../utils/fileIO';
import {
  computeContainedBox,
  getRotatedDimensions,
  renderRotatedCanvas,
} from '../utils/imageOps';

type HandleKind = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

const FULL_CROP: NormalizedCrop = { x: 0, y: 0, width: 1, height: 1 };

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function isNearlyFullCrop(c: NormalizedCrop): boolean {
  return c.x <= 0.002 && c.y <= 0.002 && c.width >= 0.996 && c.height >= 0.996;
}

export function fitAspectCrop(imgW: number, imgH: number, targetAspect: number): NormalizedCrop {
  const imgAspect = imgW / Math.max(1, imgH);
  if (imgAspect > targetAspect) {
    const normW = targetAspect / imgAspect;
    return { x: (1 - normW) / 2, y: 0, width: normW, height: 1 };
  }
  const normH = imgAspect / targetAspect;
  return { x: 0, y: (1 - normH) / 2, width: 1, height: normH };
}

/**
 * Fits an existing normalized crop (or the full image if null) to match a target
 * pixel aspect ratio, returning the exact centered sub-rectangle shown by Fill/cover.
 */
export function fitCropToAspect(
  imgW: number,
  imgH: number,
  existingCrop: NormalizedCrop | null,
  targetAspect: number
): NormalizedCrop {
  const base = existingCrop ?? FULL_CROP;
  const basePxW = base.width * imgW;
  const basePxH = base.height * imgH;
  const baseAspect = basePxW / Math.max(1, basePxH);

  if (Math.abs(baseAspect - targetAspect) / Math.max(0.01, targetAspect) < 0.005) {
    return base;
  }

  let nextPxW: number;
  let nextPxH: number;
  if (baseAspect > targetAspect) {
    nextPxH = basePxH;
    nextPxW = basePxH * targetAspect;
  } else {
    nextPxW = basePxW;
    nextPxH = basePxW / targetAspect;
  }

  const nextW = clamp(nextPxW / Math.max(1, imgW), 0.05, 1);
  const nextH = clamp(nextPxH / Math.max(1, imgH), 0.05, 1);
  const nextX = clamp(base.x + (base.width - nextW) / 2, 0, 1 - nextW);
  const nextY = clamp(base.y + (base.height - nextH) / 2, 0, 1 - nextH);
  return { x: nextX, y: nextY, width: nextW, height: nextH };
}

export interface InlineCropCanvasProps {
  imageDataUrl: string;
  rotation: RotationDegrees;
  crop: NormalizedCrop | null;
  naturalWidth?: number;
  naturalHeight?: number;
  aspectRatio?: number | null;
  /** 'stage' fills a big single-photo stage; 'tile' fills inside a combiner slot */
  variant?: 'stage' | 'tile';
  onChange: (nextCrop: NormalizedCrop | null) => void;
}

/**
 * Interactive crop overlay that measures its container with ResizeObserver and sets exact
 * pixel dimensions on the image wrapper via computeContainedBox(), guaranteeing that the
 * displayed image and the crop coordinate box ALWAYS align 1:1 with zero overflow.
 */
export function InlineCropCanvas({
  imageDataUrl,
  rotation,
  crop,
  naturalWidth,
  naturalHeight,
  aspectRatio = null,
  variant = 'stage',
  onChange,
}: InlineCropCanvasProps) {
  const initialDims =
    naturalWidth && naturalHeight
      ? getRotatedDimensions(naturalWidth, naturalHeight, rotation)
      : { width: 1000, height: 750 };

  const [rotatedUrl, setRotatedUrl] = useState<string>(rotation === 0 ? imageDataUrl : '');
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({
    w: initialDims.width,
    h: initialDims.height,
  });
  const [availSize, setAvailSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const activeCrop = crop ?? FULL_CROP;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    kind: HandleKind;
    startX: number;
    startY: number;
    startCrop: NormalizedCrop;
    boxW: number;
    boxH: number;
  } | null>(null);

  // Measure exact available inner space inside wrapRef (minus padding)
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;

    const measure = () => {
      const style = window.getComputedStyle(el);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
      const w = Math.max(40, el.clientWidth - padX);
      const h = Math.max(40, el.clientHeight - padY);
      setAvailSize((prev) => (Math.abs(prev.w - w) < 0.5 && Math.abs(prev.h - h) < 0.5 ? prev : { w, h }));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [variant]);

  // Keep rotated image & exact pixel dimensions synced
  useEffect(() => {
    let active = true;

    if (rotation === 0) {
      setRotatedUrl(imageDataUrl);
      if (naturalWidth && naturalHeight) {
        setImgDims({ w: naturalWidth, h: naturalHeight });
      }
      loadImageElement(imageDataUrl)
        .then((img) => {
          if (!active) return;
          setImgDims({ w: img.naturalWidth, h: img.naturalHeight });
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }

    loadImageElement(imageDataUrl)
      .then((img) => {
        if (!active) return;
        const canvas = renderRotatedCanvas(img, rotation);
        setImgDims({ w: canvas.width, h: canvas.height });
        setRotatedUrl(canvas.toDataURL('image/jpeg', 0.92));
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [imageDataUrl, rotation, naturalWidth, naturalHeight]);

  const fitted =
    availSize.w > 0 && availSize.h > 0
      ? computeContainedBox(availSize.w, availSize.h, imgDims.w, imgDims.h)
      : null;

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
      startCrop: { ...activeCrop },
      boxW: Math.max(1, rect.width),
      boxH: Math.max(1, rect.height),
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    const dx = (e.clientX - drag.startX) / drag.boxW;
    const dy = (e.clientY - drag.startY) / drag.boxH;
    const s = drag.startCrop;
    const minSize = 0.08;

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

      if (aspectRatio) {
        const imgAspect = imgDims.w / Math.max(1, imgDims.h);
        const normAspect = aspectRatio / imgAspect;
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
          }
        }
        if (anchorRight) {
          x = clamp(right - w, 0, 1 - minSize);
        }
      }
    }

    const next: NormalizedCrop = {
      x: clamp(x, 0, 1 - minSize),
      y: clamp(y, 0, 1 - minSize),
      width: clamp(w, minSize, 1 - clamp(x, 0, 1 - minSize)),
      height: clamp(h, minSize, 1 - clamp(y, 0, 1 - minSize)),
    };
    onChange(isNearlyFullCrop(next) ? null : next);
  };

  const endDrag = (e: React.PointerEvent) => {
    if (dragRef.current) {
      e.stopPropagation();
      dragRef.current = null;
    }
  };

  const isTile = variant === 'tile';

  return (
    <div
      ref={wrapRef}
      className={isTile ? 'inline-tile-crop-wrap' : 'crop-stage-wrap'}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onClick={(e) => e.stopPropagation()}
    >
      {fitted && rotatedUrl && (
        <div
          ref={boxRef}
          className={`crop-image-box ${isTile ? 'inline-tile-crop-box' : ''}`}
          style={{
            width: `${fitted.width}px`,
            height: `${fitted.height}px`,
            flexShrink: 0,
          }}
        >
          <img
            src={rotatedUrl}
            alt="Crop selection"
            draggable={false}
            style={{
              width: '100%',
              height: '100%',
              maxWidth: 'none',
              maxHeight: 'none',
              display: 'block',
              pointerEvents: 'none',
            }}
          />
          <div
            className="crop-rect"
            style={{
              left: `${activeCrop.x * 100}%`,
              top: `${activeCrop.y * 100}%`,
              width: `${activeCrop.width * 100}%`,
              height: `${activeCrop.height * 100}%`,
            }}
            onPointerDown={(e) => startDrag(e, 'move')}
          >
            <div className="crop-grid-line" style={{ left: '33.33%', top: 0, bottom: 0, width: 1 }} />
            <div className="crop-grid-line" style={{ left: '66.66%', top: 0, bottom: 0, width: 1 }} />
            <div className="crop-grid-line" style={{ top: '33.33%', left: 0, right: 0, height: 1 }} />
            <div className="crop-grid-line" style={{ top: '66.66%', left: 0, right: 0, height: 1 }} />

            <div className={`crop-handle nw ${isTile ? 'tile-handle' : ''}`} onPointerDown={(e) => startDrag(e, 'nw')} />
            <div className={`crop-handle ne ${isTile ? 'tile-handle' : ''}`} onPointerDown={(e) => startDrag(e, 'ne')} />
            <div className={`crop-handle sw ${isTile ? 'tile-handle' : ''}`} onPointerDown={(e) => startDrag(e, 'sw')} />
            <div className={`crop-handle se ${isTile ? 'tile-handle' : ''}`} onPointerDown={(e) => startDrag(e, 'se')} />
            <div className={`crop-handle n ${isTile ? 'tile-handle' : ''}`} onPointerDown={(e) => startDrag(e, 'n')} />
            <div className={`crop-handle s ${isTile ? 'tile-handle' : ''}`} onPointerDown={(e) => startDrag(e, 's')} />
            <div className={`crop-handle w ${isTile ? 'tile-handle' : ''}`} onPointerDown={(e) => startDrag(e, 'w')} />
            <div className={`crop-handle e ${isTile ? 'tile-handle' : ''}`} onPointerDown={(e) => startDrag(e, 'e')} />
          </div>
        </div>
      )}
    </div>
  );
}
