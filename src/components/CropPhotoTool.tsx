import { useRef, useState } from 'react';
import { Upload, Save, ImagePlus, CheckCircle2 } from 'lucide-react';
import type { ExportQualityPreset, NormalizedCrop, RotationDegrees } from '../types';
import {
  formatDateStamp,
  loadImageElement,
  readImageFile,
  saveBlobWithPicker,
  stripExtension,
  type LoadedImageFile,
} from '../utils/fileIO';
import { canvasToBlob, renderCroppedPhotoCanvas } from '../utils/imageOps';
import { CropEditor } from './CropModal';

interface CropPhotoToolProps {
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

export function CropPhotoTool({ onToast }: CropPhotoToolProps) {
  const [photo, setPhoto] = useState<LoadedImageFile | null>(null);
  const [crop, setCrop] = useState<NormalizedCrop | null>(null);
  const [rotation, setRotation] = useState<RotationDegrees>(0);
  const [preset, setPreset] = useState<ExportQualityPreset>('ebay');
  const [saving, setSaving] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const [editorKey, setEditorKey] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadFile = async (file: File) => {
    try {
      const loaded = await readImageFile(file);
      setPhoto(loaded);
      setCrop(null);
      setRotation(0);
      setEditorKey((k) => k + 1);
    } catch {
      onToast('Could not open that image file. Please try a JPG or PNG photo.', 'error');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void loadFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void loadFile(file);
    }
  };

  const handleSave = async () => {
    if (!photo) return;
    setSaving(true);
    try {
      const img = await loadImageElement(photo.dataUrl);
      const maxEdge = preset === 'ebay' ? 1600 : undefined;
      const canvas = renderCroppedPhotoCanvas(img, rotation, crop, maxEdge);
      const blob = await canvasToBlob(canvas, 'image/jpeg', preset === 'ebay' ? 0.9 : 0.95);
      const base = stripExtension(photo.name) || `photo_${formatDateStamp()}`;
      const result = await saveBlobWithPicker(
        blob,
        `${base}_cropped.jpg`,
        'kirbyshop-photos',
        'jpeg'
      );
      if (result.saved) {
        onToast(`Saved "${result.fileName}"! Your original photo was not changed.`, 'success');
      }
    } catch {
      onToast('Could not save the photo. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="main-container">
      <input
        ref={fileInputRef}
        id="crop-file-input"
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      <div className="workspace-header">
        <div>
          <h1>Crop a Photo</h1>
          <p>Trim edges, rotate if needed, and save a fresh copy for eBay or forum posts.</p>
        </div>
        {photo && (
          <button
            id="crop-pick-another"
            type="button"
            className="btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus size={19} />
            Choose Different Photo
          </button>
        )}
      </div>

      {!photo ? (
        <div
          id="crop-dropzone"
          className={`dropzone ${draggingFile ? 'dragging' : ''}`}
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDraggingFile(true);
          }}
          onDragLeave={() => setDraggingFile(false)}
          onDrop={handleDrop}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
        >
          <Upload size={44} color="#1d5b9b" />
          <h2>Choose a Photo to Crop</h2>
          <p>Click here to open your Windows folder, or drag a photo straight into this box.</p>
          <span className="btn btn-primary btn-lg">Choose Photo from Computer</span>
        </div>
      ) : (
        <div className="workspace-split">
          <div className="panel">
            <CropEditor
              key={editorKey}
              imageDataUrl={photo.dataUrl}
              initialRotation={0}
              initialCrop={null}
              showAspectPresets
              onChange={(c, r) => {
                setCrop(c);
                setRotation(r);
              }}
            />
          </div>

          <aside className="panel" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div>
              <span className="section-label">Photo Info</span>
              <p style={{ fontWeight: 700, wordBreak: 'break-word' }}>{photo.name}</p>
              <p style={{ fontSize: '0.9rem', color: 'var(--ink-secondary)', marginTop: 4 }}>
                Original size: {photo.width} × {photo.height} px
              </p>
            </div>

            <div className="divider" style={{ margin: 0 }} />

            <div>
              <span className="section-label">Save Size</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <button
                  type="button"
                  className={`choice-card ${preset === 'ebay' ? 'active' : ''}`}
                  onClick={() => setPreset('ebay')}
                >
                  <span className="choice-card-title">Ready for eBay &amp; Forums</span>
                  <span className="choice-card-desc">
                    Crisp JPEG (up to 1600 px wide) — uploads fast and looks sharp everywhere.
                  </span>
                </button>
                <button
                  type="button"
                  className={`choice-card ${preset === 'original' ? 'active' : ''}`}
                  onClick={() => setPreset('original')}
                >
                  <span className="choice-card-title">Full Original Size</span>
                  <span className="choice-card-desc">
                    Keeps every pixel of your original camera photo (larger file).
                  </span>
                </button>
              </div>
            </div>

            <div className="banner banner-green">
              <CheckCircle2 size={20} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Saves as a <strong>new file</strong> (<code>{stripExtension(photo.name)}_cropped.jpg</code>). Your original photo stays untouched.
              </span>
            </div>

            <button
              id="crop-save-btn"
              type="button"
              className="btn btn-success btn-lg"
              disabled={saving}
              onClick={handleSave}
              style={{ width: '100%' }}
            >
              <Save size={20} />
              {saving ? 'Saving...' : 'Save Cropped Photo'}
            </button>
          </aside>
        </div>
      )}
    </main>
  );
}
