import { useRef, useState } from 'react';
import {
  X,
  FolderOpen,
  FileDown,
  Upload,
  Copy,
  Trash2,
  Check,
  FilePlus2,
} from 'lucide-react';
import type { SavedDecalSheet } from '../types';
import { getSheetSummaryStats } from '../utils/sheetProject';
import { formatBuildTimestamp } from '../utils/buildInfo';

interface SavedSheetsModalProps {
  sheets: SavedDecalSheet[];
  activeSheetId: string;
  canExportCurrent: boolean;
  onOpenSheet: (sheet: SavedDecalSheet) => void;
  onDuplicateSheet: (sheet: SavedDecalSheet) => void;
  onDeleteSheet: (id: string) => void;
  onExportSheetFile: (sheet: SavedDecalSheet) => void;
  onExportCurrentFile: () => void;
  onImportSheetFile: (file: File) => void;
  onNewSheet: () => void;
  onClose: () => void;
}

export function SavedSheetsModal({
  sheets,
  activeSheetId,
  canExportCurrent,
  onOpenSheet,
  onDuplicateSheet,
  onDeleteSheet,
  onExportSheetFile,
  onExportCurrentFile,
  onImportSheetFile,
  onNewSheet,
  onClose,
}: SavedSheetsModalProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="My Saved Decal Sheets"
      onClick={onClose}
    >
      <div className="modal-card" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
        <input
          ref={fileInputRef}
          id="import-kirbyshop-file-input"
          type="file"
          accept=".kirbyshop,.json,application/json"
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onImportSheetFile(f);
            e.target.value = '';
          }}
        />

        <div className="modal-header">
          <div>
            <h2>My Saved Decal Sheets</h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
              Reopen any sheet to tweak sizes or counts, or save/open portable <code>.kirbyshop</code> files.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onClose}
            aria-label="Close Saved Sheets"
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Portable File Transfer / Backup Bar */}
          <div className="saved-sheets-file-bar">
            <button
              id="import-sheet-file-btn"
              type="button"
              className="btn btn-primary"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={18} />
              Open .kirbyshop File
            </button>

            <button
              id="export-current-sheet-btn"
              type="button"
              className="btn"
              disabled={!canExportCurrent}
              onClick={onExportCurrentFile}
            >
              <FileDown size={18} />
              Save Current as .kirbyshop File
            </button>

            <button
              type="button"
              className="btn"
              onClick={() => {
                onNewSheet();
                onClose();
              }}
            >
              <FilePlus2 size={18} />
              New Blank Sheet
            </button>
          </div>

          {sheets.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '38px 20px',
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-subtle)',
              }}
            >
              <p style={{ fontWeight: 700, fontSize: '1.08rem', marginBottom: 6 }}>
                No saved sheets yet
              </p>
              <p style={{ color: 'var(--ink-secondary)', fontSize: '0.94rem', maxWidth: 420, margin: '0 auto' }}>
                As soon as you add decals to a sheet (or give it a name), KirbyShop automatically saves it here so you can reopen and edit it anytime.
              </p>
            </div>
          ) : (
            <div className="saved-sheets-list">
              {sheets.map((sheet) => {
                const stats = getSheetSummaryStats(sheet);
                const isActive = sheet.id === activeSheetId;
                const confirming = confirmDeleteId === sheet.id;

                return (
                  <div
                    key={sheet.id}
                    className={`saved-sheet-card ${isActive ? 'active' : ''}`}
                  >
                    <div className="saved-sheet-thumbs">
                      {stats.previewAssets.length === 0 ? (
                        <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>Empty</span>
                      ) : (
                        stats.previewAssets.map((asset) => (
                          <div key={asset.id} className="saved-sheet-mini-thumb checkerboard">
                            <img src={asset.dataUrl} alt={asset.name} />
                          </div>
                        ))
                      )}
                    </div>

                    <div className="saved-sheet-info">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <h3 style={{ fontSize: '1.05rem', fontWeight: 800 }}>{sheet.name}</h3>
                        {isActive && (
                          <span className="saved-pill active">
                            <Check size={12} />
                            Open Now
                          </span>
                        )}
                        <span className="saved-pill">
                          {sheet.settings.paperType === 'white' ? 'White Paper' : 'Clear Paper'}
                        </span>
                      </div>
                      <p style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)', marginTop: 4 }}>
                        {stats.distinctDecals} {stats.distinctDecals === 1 ? 'decal' : 'decals'} ·{' '}
                        {stats.totalCount} total · Edited {formatBuildTimestamp(new Date(sheet.updatedAt).toISOString())}
                      </p>
                    </div>

                    <div className="saved-sheet-actions">
                      {!isActive && (
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => {
                            onOpenSheet(sheet);
                            onClose();
                          }}
                        >
                          <FolderOpen size={15} />
                          Open
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          onDuplicateSheet(sheet);
                          onClose();
                        }}
                        title="Make a copy of this sheet"
                      >
                        <Copy size={15} />
                        Copy
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onExportSheetFile(sheet)}
                        title="Save as portable .kirbyshop file"
                      >
                        <FileDown size={15} />
                        File
                      </button>
                      {confirming ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-crimson"
                          onClick={() => {
                            onDeleteSheet(sheet.id);
                            setConfirmDeleteId(null);
                          }}
                        >
                          Confirm Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-ghost"
                          onClick={() => setConfirmDeleteId(sheet.id)}
                          aria-label={`Delete ${sheet.name}`}
                          title="Delete saved sheet"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
            Tip: Every saved sheet includes its own copy of its decals, so old sheets never break.
          </span>
          <button type="button" className="btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
