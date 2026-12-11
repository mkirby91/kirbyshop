import { useEffect, useState } from 'react';
import { Check, Type } from 'lucide-react';
import type { DecalAsset } from '../types';
import { autoTrimCanvas, detectWhitePixels } from '../utils/imageOps';

interface DecalTextMakerProps {
  onAddDecal: (decal: DecalAsset) => void;
}

const RACING_FONTS = [
  { id: 'Racing Sans One', label: 'Racing Italic', family: '"Racing Sans One", sans-serif' },
  { id: 'Anton', label: 'NASCAR Block', family: '"Anton", Impact, sans-serif' },
  { id: 'Bebas Neue', label: 'Tall Condensed', family: '"Bebas Neue", sans-serif' },
  { id: 'Oswald', label: 'Classic Motorsport', family: '"Oswald", sans-serif' },
  { id: 'Black Ops One', label: 'Stencil Military', family: '"Black Ops One", sans-serif' },
  { id: 'Bangers', label: 'Hot Rod Flash', family: '"Bangers", cursive' },
  { id: 'Permanent Marker', label: 'Brush Script', family: '"Permanent Marker", cursive' },
];

const QUICK_COLORS = [
  { label: 'Racing Red', hex: '#D62828' },
  { label: 'Pure Black', hex: '#111111' },
  { label: 'Pure White', hex: '#FFFFFF' },
  { label: 'Speed Yellow', hex: '#F4C400' },
  { label: 'Cobalt Blue', hex: '#1565C0' },
  { label: 'Safety Orange', hex: '#F76B1C' },
  { label: 'Kelly Green', hex: '#1B8A3D' },
  { label: 'Gold', hex: '#D4A017' },
];

type BackingShape = 'none' | 'circle' | 'oval' | 'banner';

const PREVIEW_CARS = [
  { id: 'checker', label: 'Clear Grid', color: null },
  { id: 'white', label: 'White Car', color: '#FFFFFF' },
  { id: 'black', label: 'Black Car', color: '#18181B' },
  { id: 'red', label: 'Red Car', color: '#C62828' },
  { id: 'blue', label: 'Blue Car', color: '#1565C0' },
  { id: 'silver', label: 'Silver Car', color: '#B0B7C3' },
];

export function DecalTextMaker({ onAddDecal }: DecalTextMakerProps) {
  const [text, setText] = useState('55');
  const [fontId, setFontId] = useState(RACING_FONTS[0].id);
  const [fillColor, setFillColor] = useState('#D62828');
  const [outlineColor, setOutlineColor] = useState('#111111');
  const [outlineWidth, setOutlineWidth] = useState<number>(8);
  const [slant, setSlant] = useState<boolean>(false);
  const [backing, setBacking] = useState<BackingShape>('none');
  const [backingColor, setBackingColor] = useState('#FFFFFF');
  const [backingBorder, setBackingBorder] = useState('#111111');
  const [previewCar, setPreviewCar] = useState('checker');

  const [renderedUrl, setRenderedUrl] = useState<string>('');
  const [renderedDims, setRenderedDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [hasWhite, setHasWhite] = useState(false);

  const fontObj = RACING_FONTS.find((f) => f.id === fontId) ?? RACING_FONTS[0];

  useEffect(() => {
    let active = true;

    const render = async () => {
      if (document.fonts && document.fonts.load) {
        try {
          await document.fonts.load(`700 180px ${fontObj.family}`);
        } catch {
          // Continue with available font
        }
      }
      if (!active) return;

      const label = text.trim() || '55';
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 900;
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const fontSize = label.length <= 2 ? 320 : label.length <= 5 ? 250 : 185;
      ctx.font = `700 ${fontSize}px ${fontObj.family}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const metrics = ctx.measureText(label);
      const textW = Math.max(120, metrics.width);
      const textH = fontSize * 0.92;
      const cx = canvas.width / 2;
      const cy = canvas.height / 2;

      // Optional racing roundel / oval / banner backing
      if (backing !== 'none') {
        ctx.save();
        ctx.fillStyle = backingColor;
        ctx.strokeStyle = backingBorder;
        ctx.lineWidth = 14;

        if (backing === 'circle') {
          const radius = Math.max(textW, textH) * 0.64;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (backing === 'oval') {
          ctx.beginPath();
          ctx.ellipse(cx, cy, textW * 0.72, textH * 0.72, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (backing === 'banner') {
          const bw = textW + 130;
          const bh = textH + 80;
          const bx = cx - bw / 2;
          const by = cy - bh / 2;
          ctx.beginPath();
          ctx.roundRect(bx, by, bw, bh, 26);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.save();
      ctx.translate(cx, cy);
      if (slant) {
        ctx.transform(1, 0, -0.2, 1, 0, 0);
      }
      ctx.font = `700 ${fontSize}px ${fontObj.family}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';

      if (outlineWidth > 0) {
        ctx.strokeStyle = outlineColor;
        ctx.lineWidth = outlineWidth * 3.2;
        ctx.strokeText(label, 0, 0);
      }

      ctx.fillStyle = fillColor;
      ctx.fillText(label, 0, 0);
      ctx.restore();

      const trimmed = autoTrimCanvas(canvas, 6);
      const tCtx = trimmed.getContext('2d')!;
      const imgData = tCtx.getImageData(0, 0, trimmed.width, trimmed.height);

      if (!active) return;
      setHasWhite(detectWhitePixels(imgData.data));
      setRenderedDims({ w: trimmed.width, h: trimmed.height });
      setRenderedUrl(trimmed.toDataURL('image/png'));
    };

    void render();
    return () => {
      active = false;
    };
  }, [text, fontObj.family, fillColor, outlineColor, outlineWidth, slant, backing, backingColor, backingBorder]);

  const handleAdd = () => {
    if (!renderedUrl || renderedDims.w === 0) return;
    const cleanText = text.trim() || '55';
    onAddDecal({
      id: `decal_text_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `Text "${cleanText}"`,
      dataUrl: renderedUrl,
      widthPx: renderedDims.w,
      heightPx: renderedDims.h,
      hasWhitePixels: hasWhite,
      createdAt: Date.now(),
      source: 'text-maker',
    });
  };

  const activeCar = PREVIEW_CARS.find((c) => c.id === previewCar);

  return (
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
            Live Racing Decal Preview (Razor-Sharp 600 DPI)
          </span>
          <div className="swatch-row">
            {PREVIEW_CARS.map((c) => (
              <button
                key={c.id}
                type="button"
                title={c.label}
                aria-label={c.label}
                className={`swatch-btn ${c.color === null ? 'checkerboard' : ''} ${previewCar === c.id ? 'active' : ''}`}
                style={c.color ? { backgroundColor: c.color } : undefined}
                onClick={() => setPreviewCar(c.id)}
              />
            ))}
          </div>
        </div>

        <div
          className={activeCar?.color === null ? 'checkerboard' : ''}
          style={{
            backgroundColor: activeCar?.color ?? undefined,
            borderRadius: 'var(--radius-md)',
            border: '1.5px solid var(--border-medium)',
            minHeight: 340,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 32,
          }}
        >
          {renderedUrl && (
            <img
              src={renderedUrl}
              alt={`Racing decal preview for ${text}`}
              style={{ maxWidth: '100%', maxHeight: 280, objectFit: 'contain' }}
            />
          )}
        </div>
      </div>

      <aside className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="field">
          <label htmlFor="text-decal-input">
            <Type size={16} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} />
            Number or Letters
          </label>
          <input
            id="text-decal-input"
            className="input"
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g., 55 or CAMARO"
            maxLength={24}
          />
        </div>

        <div className="field">
          <label htmlFor="text-decal-font">Font Style</label>
          <select
            id="text-decal-font"
            className="select"
            value={fontId}
            onChange={(e) => setFontId(e.target.value)}
          >
            {RACING_FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="section-label">Letter Color</span>
          <div className="swatch-row">
            {QUICK_COLORS.map((c) => (
              <button
                key={c.hex}
                type="button"
                title={c.label}
                aria-label={c.label}
                className={`swatch-btn ${fillColor.toUpperCase() === c.hex ? 'active' : ''}`}
                style={{ backgroundColor: c.hex }}
                onClick={() => setFillColor(c.hex)}
              />
            ))}
            <input
              type="color"
              value={fillColor}
              onChange={(e) => setFillColor(e.target.value)}
              title="Pick custom color"
              style={{ width: 38, height: 34, border: 'none', cursor: 'pointer', background: 'transparent' }}
            />
          </div>
        </div>

        <div>
          <span className="section-label">Outline</span>
          <div className="segmented" style={{ width: '100%', marginBottom: 10 }}>
            {[
              { label: 'None', w: 0 },
              { label: 'Thin', w: 5 },
              { label: 'Medium', w: 9 },
              { label: 'Thick', w: 15 },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                className={`segmented-btn ${outlineWidth === opt.w ? 'active' : ''}`}
                style={{ flex: 1, minHeight: 36, fontSize: '0.88rem' }}
                onClick={() => setOutlineWidth(opt.w)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {outlineWidth > 0 && (
            <div className="swatch-row">
              {QUICK_COLORS.slice(0, 5).map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={`Outline: ${c.label}`}
                  className={`swatch-btn ${outlineColor.toUpperCase() === c.hex ? 'active' : ''}`}
                  style={{ backgroundColor: c.hex, width: 28, height: 28 }}
                  onClick={() => setOutlineColor(c.hex)}
                />
              ))}
              <input
                type="color"
                value={outlineColor}
                onChange={(e) => setOutlineColor(e.target.value)}
                title="Custom outline color"
                style={{ width: 34, height: 30, border: 'none', cursor: 'pointer', background: 'transparent' }}
              />
            </div>
          )}
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={slant}
            onChange={(e) => setSlant(e.target.checked)}
          />
          <span>Speed Slant (Forward Italic Lean)</span>
        </label>

        <div>
          <span className="section-label">Backing Shape (Optional)</span>
          <div className="segmented" style={{ width: '100%' }}>
            {(
              [
                { id: 'none', label: 'None' },
                { id: 'circle', label: 'Circle' },
                { id: 'oval', label: 'Oval' },
                { id: 'banner', label: 'Box' },
              ] as { id: BackingShape; label: string }[]
            ).map((b) => (
              <button
                key={b.id}
                type="button"
                className={`segmented-btn ${backing === b.id ? 'active' : ''}`}
                style={{ flex: 1, minHeight: 36, fontSize: '0.86rem' }}
                onClick={() => setBacking(b.id)}
              >
                {b.label}
              </button>
            ))}
          </div>
          {backing !== 'none' && (
            <div style={{ display: 'flex', gap: 14, marginTop: 10, alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.88rem', fontWeight: 600 }}>
                Fill
                <input
                  type="color"
                  value={backingColor}
                  onChange={(e) => setBackingColor(e.target.value)}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.88rem', fontWeight: 600 }}>
                Border
                <input
                  type="color"
                  value={backingBorder}
                  onChange={(e) => setBackingBorder(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>

        <button
          id="text-decal-add-btn"
          type="button"
          className="btn btn-success btn-lg"
          onClick={handleAdd}
          style={{ width: '100%' }}
        >
          <Check size={20} />
          Add Decal to Sheet
        </button>
      </aside>
    </div>
  );
}
