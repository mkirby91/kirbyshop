import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Printer,
  FileDown,
  Image as ImageIcon,
  Type,
  Sparkles,
  FolderHeart,
  FolderOpen,
  FilePlus2,
  Copy,
  Trash2,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Info,
  Check,
} from 'lucide-react';
import type {
  DecalAsset,
  DecalPaperType,
  MeasureUnit,
  SavedDecalSheet,
  SheetDecalItem,
  SheetSettings,
} from '../types';
import {
  formatUnitValue,
  inchesToMm,
  mmToInches,
  packDecalSheet,
  resolveDecalPhysicalSize,
} from '../utils/decalPacking';
import {
  exportSheetAsPdfBlob,
  exportSheetPageAsPngBlob,
  printSheetDirectly,
  renderSheetPageCanvas,
} from '../utils/decalExport';
import {
  deleteDecalFromLibrary,
  deleteSavedSheet,
  loadAllDecals,
  loadAllSavedSheets,
  loadSheetState,
  saveDecalToLibrary,
  saveSheetProject,
  saveSheetState,
} from '../utils/decalLibraryDb';
import {
  buildSheetSnapshot,
  createSheetId,
  DEFAULT_SHEET_SETTINGS,
  makeSafeSheetFilename,
  parseSheetFileJson,
  serializeSheetFile,
} from '../utils/sheetProject';
import { formatDateStamp, loadImageElement, saveBlobWithPicker } from '../utils/fileIO';
import { DecalImagePrep } from './DecalImagePrep';
import { DecalTextMaker } from './DecalTextMaker';
import { GeminiDecalWizard } from './GeminiDecalWizard';
import { SavedSheetsModal } from './SavedSheetsModal';

interface DecalStudioProps {
  onToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
}

type StudioTab = 'sheet' | 'add';
type AddSubTab = 'upload' | 'text' | 'gemini' | 'library';

const BACKING_PRESETS = [
  { label: 'None (White)', value: null },
  { label: 'Black', value: '#111111' },
  { label: 'Red', value: '#C62828' },
  { label: 'Blue', value: '#1565C0' },
  { label: 'Yellow', value: '#F4C400' },
];

function DimensionInput({
  id,
  label,
  valueIn,
  unit,
  placeholder,
  onChangeIn,
}: {
  id: string;
  label: string;
  valueIn: number | null;
  unit: MeasureUnit;
  placeholder: string;
  onChangeIn: (valIn: number | null) => void;
}) {
  const formatVal = (v: number | null) => {
    if (v === null) return '';
    return unit === 'mm' ? Number(inchesToMm(v).toFixed(1)).toString() : Number(v.toFixed(3)).toString();
  };

  const [draft, setDraft] = useState(formatVal(valueIn));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatVal(valueIn));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueIn, unit, focused]);

  const handleChange = (raw: string) => {
    setDraft(raw);
    const trimmed = raw.trim();
    if (trimmed === '') {
      onChangeIn(null);
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) {
      const inches = unit === 'mm' ? mmToInches(parsed) : parsed;
      onChangeIn(Math.min(8, Math.max(0.04, inches)));
    }
  };

  return (
    <div className="field">
      <label htmlFor={id} style={{ fontSize: '0.82rem' }}>
        {label} ({unit})
      </label>
      <input
        id={id}
        type="number"
        step={unit === 'mm' ? '0.5' : '0.05'}
        min={unit === 'mm' ? '1' : '0.05'}
        max={unit === 'mm' ? '200' : '8'}
        className="input input-mono"
        style={{ minHeight: 40, padding: '6px 10px' }}
        value={draft}
        placeholder={placeholder}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setDraft(formatVal(valueIn));
        }}
        onChange={(e) => handleChange(e.target.value)}
      />
    </div>
  );
}

export function DecalStudio({ onToast }: DecalStudioProps) {
  const [tab, setTab] = useState<StudioTab>('sheet');
  const [addSubTab, setAddSubTab] = useState<AddSubTab>('text');

  const [library, setLibrary] = useState<DecalAsset[]>([]);
  const [savedSheets, setSavedSheets] = useState<SavedDecalSheet[]>([]);
  const [showSavedModal, setShowSavedModal] = useState(false);

  // Active sheet project state
  const [activeSheetId, setActiveSheetId] = useState<string>(() => createSheetId());
  const [activeSheetName, setActiveSheetName] = useState<string>('Untitled Sheet');
  const [activeSheetCreatedAt, setActiveSheetCreatedAt] = useState<number>(() => Date.now());
  const [items, setItems] = useState<SheetDecalItem[]>([]);
  const [settings, setSettings] = useState<SheetSettings>(DEFAULT_SHEET_SETTINGS);
  /** Self-contained snapshot assets loaded with the active sheet (so deleting library items never breaks sheets) */
  const [sheetSnapshotAssets, setSheetSnapshotAssets] = useState<DecalAsset[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [activePageIndex, setActivePageIndex] = useState(0);
  const [exporting, setExporting] = useState<'pdf' | 'png' | null>(null);

  const imageMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const [imageMapVersion, setImageMapVersion] = useState(0);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Load persisted Decal Library, Saved Sheets & active sheet on mount
  useEffect(() => {
    let active = true;
    Promise.all([loadAllDecals(), loadAllSavedSheets(), loadSheetState()]).then(
      ([savedDecals, allSheets, savedActive]) => {
        if (!active) return;
        setLibrary(savedDecals);
        setSavedSheets(allSheets);

        if (savedActive) {
          setActiveSheetId(savedActive.activeSheetId || createSheetId());
          setActiveSheetName(savedActive.activeSheetName || 'Untitled Sheet');
          setActiveSheetCreatedAt(savedActive.activeSheetCreatedAt || Date.now());
          setItems(savedActive.items);
          setSettings({ ...DEFAULT_SHEET_SETTINGS, ...savedActive.settings });
          setSheetSnapshotAssets(savedActive.assetsSnapshot ?? []);
        }
        setHydrated(true);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  // Unified lookup: library + self-contained active sheet snapshot assets
  const assetsById = useMemo(() => {
    const map = new Map<string, DecalAsset>();
    for (const a of sheetSnapshotAssets) map.set(a.id, a);
    for (const d of library) map.set(d.id, d);
    return map;
  }, [library, sheetSnapshotAssets]);

  // Decode all library + active-sheet snapshot images into cache for instant canvas rendering
  useEffect(() => {
    let active = true;
    const allAssets = Array.from(assetsById.values());
    const missing = allAssets.filter((d) => !imageMapRef.current.has(d.id));
    if (missing.length === 0) return;
    Promise.all(
      missing.map(async (d) => {
        const img = await loadImageElement(d.dataUrl);
        imageMapRef.current.set(d.id, img);
      })
    ).then(() => {
      if (active) setImageMapVersion((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [assetsById]);

  // Auto-save active sheet & keep Saved Sheets store synced whenever sheet has content or a custom name
  useEffect(() => {
    if (!hydrated) return;

    const snapshot = buildSheetSnapshot({
      id: activeSheetId,
      name: activeSheetName,
      items,
      settings,
      assetsById,
      createdAt: activeSheetCreatedAt,
      updatedAt: Date.now(),
    });

    void saveSheetState({
      activeSheetId: snapshot.id,
      activeSheetName: activeSheetName,
      activeSheetCreatedAt: snapshot.createdAt,
      items: snapshot.items,
      settings: snapshot.settings,
      assetsSnapshot: snapshot.assetsSnapshot,
    });

    const isNamed =
      activeSheetName.trim().length > 0 && activeSheetName.trim() !== 'Untitled Sheet';
    const alreadySaved = savedSheets.some((s) => s.id === activeSheetId);

    if (items.length > 0 || isNamed || alreadySaved) {
      void saveSheetProject(snapshot);
      setSavedSheets((prev) => {
        const filtered = prev.filter((s) => s.id !== snapshot.id);
        return [snapshot, ...filtered];
      });
    }
    // Intentionally omit `savedSheets` from deps to avoid loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheetId, activeSheetName, activeSheetCreatedAt, items, settings, assetsById, hydrated]);

  const packedSheet = useMemo(
    () => packDecalSheet(items, assetsById, settings),
    [items, assetsById, settings]
  );

  // Keep page index in range
  useEffect(() => {
    if (activePageIndex >= packedSheet.pages.length) {
      setActivePageIndex(Math.max(0, packedSheet.pages.length - 1));
    }
  }, [packedSheet.pages.length, activePageIndex]);

  // Render live US Letter preview canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || tab !== 'sheet') return;
    const page = packedSheet.pages[activePageIndex] ?? packedSheet.pages[0];
    if (!page) return;

    const rendered = renderSheetPageCanvas(page, imageMapRef.current, settings, 115);
    canvas.width = rendered.width;
    canvas.height = rendered.height;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(rendered, 0, 0);
  }, [packedSheet, activePageIndex, settings, imageMapVersion, tab]);

  const hasWhiteDecalOnClearPaper = useMemo(() => {
    if (settings.paperType !== 'clear') return false;
    return items.some((item) => assetsById.get(item.decalId)?.hasWhitePixels);
  }, [items, assetsById, settings.paperType]);

  const addDecalToSheet = (asset: DecalAsset, alreadyInLibrary = false) => {
    if (!alreadyInLibrary) {
      setLibrary((prev) => [asset, ...prev]);
      void saveDecalToLibrary(asset);
    }
    setSheetSnapshotAssets((prev) =>
      prev.some((a) => a.id === asset.id) ? prev : [...prev, asset]
    );

    const newItem: SheetDecalItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      decalId: asset.id,
      maxWidthIn: 0.5,
      maxHeightIn: null,
      quantity: 10,
      backingColor: null,
    };
    setItems((prev) => [...prev, newItem]);
    setTab('sheet');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    onToast(`Added "${asset.name}" to your decal sheet!`, 'success');
  };

  const updateItem = (id: string, patch: Partial<SheetDecalItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const removeItemFromSheet = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleDeleteFromLibrary = async (id: string) => {
    // Keep self-contained snapshot if the active sheet still uses this decal!
    const deletedAsset = library.find((d) => d.id === id);
    if (deletedAsset && items.some((it) => it.decalId === id)) {
      setSheetSnapshotAssets((prev) =>
        prev.some((a) => a.id === id) ? prev : [...prev, deletedAsset]
      );
    }
    setLibrary((prev) => prev.filter((d) => d.id !== id));
    await deleteDecalFromLibrary(id);
    onToast('Removed decal from your library (existing saved sheets stay intact).', 'info');
  };

  // ==================== SAVED SHEETS & PORTABLE .KIRBYSHOP HANDLERS ====================
  const openSavedSheet = (sheet: SavedDecalSheet) => {
    setActiveSheetId(sheet.id);
    setActiveSheetName(sheet.name);
    setActiveSheetCreatedAt(sheet.createdAt);
    setItems(sheet.items.map((it) => ({ ...it })));
    setSettings({ ...DEFAULT_SHEET_SETTINGS, ...sheet.settings });
    setSheetSnapshotAssets(sheet.assetsSnapshot.map((a) => ({ ...a })));
    setActivePageIndex(0);
    setTab('sheet');
    onToast(`Opened "${sheet.name}"!`, 'success');
  };

  const handleNewBlankSheet = () => {
    const now = Date.now();
    setActiveSheetId(createSheetId());
    setActiveSheetName('Untitled Sheet');
    setActiveSheetCreatedAt(now);
    setItems([]);
    setSheetSnapshotAssets([]);
    setActivePageIndex(0);
    setTab('sheet');
    onToast('Started a fresh blank sheet. Your previous sheet is auto-saved!', 'info');
  };

  const handleDuplicateSheet = (source?: SavedDecalSheet) => {
    const baseSheet =
      source ??
      buildSheetSnapshot({
        id: activeSheetId,
        name: activeSheetName,
        items,
        settings,
        assetsById,
        createdAt: activeSheetCreatedAt,
      });

    const now = Date.now();
    const copyName = `${baseSheet.name.replace(/\s*\(Copy\)$/i, '')} (Copy)`;
    const cloned: SavedDecalSheet = {
      ...baseSheet,
      id: createSheetId(),
      name: copyName,
      items: baseSheet.items.map((it, idx) => ({
        ...it,
        id: `item_${now}_${idx}`,
      })),
      assetsSnapshot: baseSheet.assetsSnapshot.map((a) => ({ ...a })),
      createdAt: now,
      updatedAt: now,
    };

    void saveSheetProject(cloned);
    setSavedSheets((prev) => [cloned, ...prev]);
    openSavedSheet(cloned);
    onToast(`Created copy "${copyName}"!`, 'success');
  };

  const handleDeleteSavedSheet = async (id: string) => {
    await deleteSavedSheet(id);
    const remaining = savedSheets.filter((s) => s.id !== id);
    setSavedSheets(remaining);
    if (id === activeSheetId) {
      if (remaining.length > 0) {
        openSavedSheet(remaining[0]);
      } else {
        const now = Date.now();
        setActiveSheetId(createSheetId());
        setActiveSheetName('Untitled Sheet');
        setActiveSheetCreatedAt(now);
        setItems([]);
        setSheetSnapshotAssets([]);
      }
    }
    onToast('Deleted saved sheet.', 'info');
  };

  const handleExportSheetFile = async (sheetToExport?: SavedDecalSheet) => {
    const sheet =
      sheetToExport ??
      buildSheetSnapshot({
        id: activeSheetId,
        name: activeSheetName,
        items,
        settings,
        assetsById,
        createdAt: activeSheetCreatedAt,
      });

    try {
      const json = serializeSheetFile(sheet);
      const blob = new Blob([json], { type: 'application/json' });
      const fileName = makeSafeSheetFilename(sheet.name);
      const res = await saveBlobWithPicker(blob, fileName, 'kirbyshop-decals', 'kirbyshop');
      if (res.saved) {
        onToast(`Saved editable sheet file "${res.fileName}"!`, 'success');
      }
    } catch {
      onToast('Could not save the .kirbyshop sheet file.', 'error');
    }
  };

  const handleImportSheetFile = async (file: File) => {
    try {
      const text = await file.text();
      const imported = parseSheetFileJson(text);

      // Also save any embedded decals into My Saved Library if missing so Dad can reuse them later
      const existingLibIds = new Set(library.map((d) => d.id));
      const newLibraryDecals = imported.assetsSnapshot.filter((a) => !existingLibIds.has(a.id));
      if (newLibraryDecals.length > 0) {
        setLibrary((prev) => [...newLibraryDecals, ...prev]);
        for (const d of newLibraryDecals) {
          void saveDecalToLibrary(d);
        }
      }

      await saveSheetProject(imported);
      setSavedSheets((prev) => [imported, ...prev]);
      openSavedSheet(imported);
      setShowSavedModal(false);
      onToast(
        `Opened "${imported.name}" (${imported.items.length} decal${imported.items.length === 1 ? '' : 's'})!`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not open that .kirbyshop file.';
      onToast(msg, 'error');
    }
  };

  const handlePaperTypeChange = (paperType: DecalPaperType) => {
    setSettings((prev) => ({
      ...prev,
      paperType,
      showCutGuides: paperType === 'white' ? true : prev.showCutGuides,
    }));
  };

  const handleSavePdf = async () => {
    if (packedSheet.totalDecals === 0) return;
    setExporting('pdf');
    try {
      const blob = await exportSheetAsPdfBlob(packedSheet, assetsById, settings);
      const slug = makeSafeSheetFilename(activeSheetName).replace(/\.kirbyshop$/, '');
      const res = await saveBlobWithPicker(
        blob,
        `${slug}_${formatDateStamp()}.pdf`,
        'kirbyshop-decals',
        'pdf'
      );
      if (res.saved) {
        onToast(
          `Saved "${res.fileName}"! Remember to print at 100% Actual Size.`,
          'success'
        );
      }
    } catch {
      onToast('Could not create the PDF sheet. Please try again.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleSavePng = async () => {
    if (packedSheet.totalDecals === 0) return;
    const page = packedSheet.pages[activePageIndex] ?? packedSheet.pages[0];
    if (!page) return;
    setExporting('png');
    try {
      const blob = await exportSheetPageAsPngBlob(page, imageMapRef.current, settings);
      const slug = makeSafeSheetFilename(activeSheetName).replace(/\.kirbyshop$/, '');
      const suffix = packedSheet.pages.length > 1 ? `_page${page.pageNumber}` : '';
      const res = await saveBlobWithPicker(
        blob,
        `${slug}_${formatDateStamp()}${suffix}_${settings.dpi}dpi.png`,
        'kirbyshop-decals',
        'png'
      );
      if (res.saved) {
        onToast(
          `Saved ${settings.dpi} DPI PNG "${res.fileName}" (exact 8.5" × 11" metadata included)!`,
          'success'
        );
      }
    } catch {
      onToast('Could not save the PNG sheet. Please try again.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handlePrintNow = () => {
    if (packedSheet.totalDecals === 0) return;
    printSheetDirectly(packedSheet, imageMapRef.current, settings);
  };

  const currentPage = packedSheet.pages[activePageIndex] ?? packedSheet.pages[0];
  const isCurrentSheetSaved =
    items.length > 0 ||
    (activeSheetName.trim().length > 0 && activeSheetName.trim() !== 'Untitled Sheet') ||
    savedSheets.some((s) => s.id === activeSheetId);

  return (
    <main className="main-container">
      <div className="workspace-header">
        <div>
          <h1>Hot Wheels Decal Sheet</h1>
          <p>
            Create or isolate decals, set exact inches or millimeters, repeat in rows, and print on 8.5&quot; × 11&quot; decal paper.
          </p>
        </div>

        <div className="segmented" role="tablist" aria-label="Decal Studio Mode">
          <button
            id="decal-tab-sheet"
            type="button"
            role="tab"
            aria-selected={tab === 'sheet'}
            className={`segmented-btn ${tab === 'sheet' ? 'active' : ''}`}
            onClick={() => setTab('sheet')}
          >
            <Printer size={18} />
            Sheet &amp; Print ({packedSheet.totalDecals})
          </button>
          <button
            id="decal-tab-add"
            type="button"
            role="tab"
            aria-selected={tab === 'add'}
            className={`segmented-btn ${tab === 'add' ? 'active' : ''}`}
            onClick={() => setTab('add')}
          >
            <Plus size={18} />
            Add / Make a Decal
          </button>
        </div>
      </div>

      {/* Saved Editable Sheet Bar */}
      <div className="sheet-project-bar">
        <div className="sheet-project-name-wrap">
          <label htmlFor="sheet-name-input" className="sheet-project-label">
            Sheet Name
          </label>
          <input
            id="sheet-name-input"
            type="text"
            className="input sheet-name-input"
            value={activeSheetName}
            onChange={(e) => setActiveSheetName(e.target.value)}
            placeholder="e.g., '69 Camaro Build"
            maxLength={64}
          />
          {isCurrentSheetSaved && (
            <span className="autosave-badge" title="Changes save automatically on this computer">
              <Check size={14} />
              Saved
            </span>
          )}
        </div>

        <div className="sheet-project-actions">
          <button
            id="open-saved-sheets-btn"
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => setShowSavedModal(true)}
          >
            <FolderOpen size={16} />
            Saved Sheets ({savedSheets.length})
          </button>

          <button
            id="duplicate-sheet-btn"
            type="button"
            className="btn btn-sm"
            disabled={items.length === 0}
            onClick={() => handleDuplicateSheet()}
            title="Duplicate this sheet as a new copy"
          >
            <Copy size={15} />
            Make a Copy
          </button>

          <button
            id="new-sheet-btn"
            type="button"
            className="btn btn-sm"
            onClick={handleNewBlankSheet}
          >
            <FilePlus2 size={16} />
            New Sheet
          </button>
        </div>
      </div>

      {tab === 'add' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="segmented" role="tablist" aria-label="How to add a decal">
            <button
              id="add-subtab-text"
              type="button"
              className={`segmented-btn ${addSubTab === 'text' ? 'active' : ''}`}
              onClick={() => setAddSubTab('text')}
            >
              <Type size={18} />
              Make Numbers / Text
            </button>
            <button
              id="add-subtab-upload"
              type="button"
              className={`segmented-btn ${addSubTab === 'upload' ? 'active' : ''}`}
              onClick={() => setAddSubTab('upload')}
            >
              <ImageIcon size={18} />
              From Image File
            </button>
            <button
              id="add-subtab-gemini"
              type="button"
              className={`segmented-btn ${addSubTab === 'gemini' ? 'active' : ''}`}
              onClick={() => setAddSubTab('gemini')}
            >
              <Sparkles size={18} />
              Ask Gemini (Free)
            </button>
            <button
              id="add-subtab-library"
              type="button"
              className={`segmented-btn ${addSubTab === 'library' ? 'active' : ''}`}
              onClick={() => setAddSubTab('library')}
            >
              <FolderHeart size={18} />
              My Saved Library ({library.length})
            </button>
          </div>

          {addSubTab === 'text' && <DecalTextMaker onAddDecal={(d) => addDecalToSheet(d)} />}
          {addSubTab === 'upload' && (
            <DecalImagePrep onAddDecal={(d) => addDecalToSheet(d)} onToast={onToast} />
          )}
          {addSubTab === 'gemini' && (
            <GeminiDecalWizard onAddDecal={(d) => addDecalToSheet(d)} onToast={onToast} />
          )}
          {addSubTab === 'library' && (
            <div className="panel">
              <div style={{ marginBottom: 16 }}>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 800 }}>My Saved Decal Library</h2>
                <p style={{ color: 'var(--ink-secondary)', fontSize: '0.94rem' }}>
                  Every decal you make or isolate is saved here on your computer so you can reuse it anytime.
                </p>
              </div>
              {library.length === 0 ? (
                <p style={{ color: 'var(--ink-muted)', padding: '24px 0' }}>
                  No saved decals yet. Use &quot;Make Numbers / Text&quot;, &quot;From Image File&quot;, or &quot;Ask Gemini&quot; above to add your first one.
                </p>
              ) : (
                <div className="library-grid">
                  {library.map((d) => (
                    <div key={d.id} className="library-card">
                      <div className="library-card-preview checkerboard">
                        <img src={d.dataUrl} alt={d.name} />
                      </div>
                      <span className="library-card-name" title={d.name}>
                        {d.name}
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{ flex: 1, padding: '4px 8px' }}
                          onClick={() => addDecalToSheet(d, true)}
                        >
                          <Plus size={15} />
                          Use
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-ghost"
                          style={{ padding: '4px 8px' }}
                          onClick={() => void handleDeleteFromLibrary(d.id)}
                          aria-label={`Delete ${d.name}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* SHEET LAYOUT & PRINT TAB */
        <div className="workspace-split-wide-side">
          {/* Left Column: Paper Settings & Decal Queue */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <span className="section-label">Decal Paper</span>
                  <div className="segmented" style={{ width: '100%' }}>
                    <button
                      id="paper-clear-btn"
                      type="button"
                      className={`segmented-btn ${settings.paperType === 'clear' ? 'active' : ''}`}
                      style={{ flex: 1, minHeight: 38, padding: '6px 8px' }}
                      onClick={() => handlePaperTypeChange('clear')}
                    >
                      Clear
                    </button>
                    <button
                      id="paper-white-btn"
                      type="button"
                      className={`segmented-btn ${settings.paperType === 'white' ? 'active' : ''}`}
                      style={{ flex: 1, minHeight: 38, padding: '6px 8px' }}
                      onClick={() => handlePaperTypeChange('white')}
                    >
                      White
                    </button>
                  </div>
                </div>

                <div>
                  <span className="section-label">Measure In</span>
                  <div className="segmented" style={{ width: '100%' }}>
                    <button
                      id="unit-in-btn"
                      type="button"
                      className={`segmented-btn ${settings.unit === 'in' ? 'active' : ''}`}
                      style={{ flex: 1, minHeight: 38, padding: '6px 8px' }}
                      onClick={() => setSettings((s) => ({ ...s, unit: 'in' }))}
                    >
                      Inches
                    </button>
                    <button
                      id="unit-mm-btn"
                      type="button"
                      className={`segmented-btn ${settings.unit === 'mm' ? 'active' : ''}`}
                      style={{ flex: 1, minHeight: 38, padding: '6px 8px' }}
                      onClick={() => setSettings((s) => ({ ...s, unit: 'mm' }))}
                    >
                      mm
                    </button>
                  </div>
                </div>
              </div>

              {hasWhiteDecalOnClearPaper && (
                <div className="banner banner-amber">
                  <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    One or more decals have white areas. Home printers leave white transparent on <strong>Clear</strong> paper — switch to <strong>White</strong> decal paper if you want solid white.
                  </span>
                </div>
              )}

              {settings.paperType === 'white' && (
                <div className="banner banner-blue">
                  <Info size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    <strong>White Decal Paper:</strong> Cut-guide boxes are available below, and you can add a matching car-paint background behind any decal for easier trimming.
                  </span>
                </div>
              )}
            </div>

            {/* Decal Queue */}
            <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <span className="section-label" style={{ marginBottom: 0 }}>
                  Decals on This Sheet ({items.length})
                </span>
                <button
                  id="sheet-add-decal-btn"
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => setTab('add')}
                >
                  <Plus size={16} />
                  Add Decal
                </button>
              </div>

              {items.length === 0 ? (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '28px 14px',
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <p style={{ fontWeight: 700, fontSize: '1.02rem' }}>Your decal sheet is empty</p>
                  <p style={{ fontSize: '0.92rem', color: 'var(--ink-secondary)', maxWidth: 300 }}>
                    Add racing numbers, upload a logo, ask Gemini to extract a decal, or open a saved sheet above.
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setAddSubTab('text');
                        setTab('add');
                      }}
                    >
                      <Type size={18} />
                      Make Numbers
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setAddSubTab('upload');
                        setTab('add');
                      }}
                    >
                      <ImageIcon size={18} />
                      Upload Logo
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setAddSubTab('gemini');
                        setTab('add');
                      }}
                    >
                      <Sparkles size={18} />
                      Ask Gemini
                    </button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {items.map((item) => {
                    const asset = assetsById.get(item.decalId);
                    if (!asset) return null;
                    const resolved = resolveDecalPhysicalSize(
                      asset,
                      item.maxWidthIn,
                      item.maxHeightIn
                    );

                    return (
                      <div key={item.id} className="decal-queue-item">
                        <div className="decal-queue-head">
                          <div
                            className={`decal-thumb ${!item.backingColor ? 'checkerboard' : ''}`}
                            style={
                              settings.paperType === 'white' && item.backingColor
                                ? { backgroundColor: item.backingColor }
                                : undefined
                            }
                          >
                            <img src={asset.dataUrl} alt={asset.name} />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p
                              style={{
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {asset.name}
                            </p>
                            <p
                              style={{
                                fontSize: '0.82rem',
                                fontFamily: 'var(--font-mono)',
                                color: 'var(--accent-blue)',
                                fontWeight: 600,
                                marginTop: 2,
                              }}
                            >
                              Exact print: {formatUnitValue(resolved.widthIn, 'in')} ×{' '}
                              {formatUnitValue(resolved.heightIn, 'in')} ({formatUnitValue(resolved.widthIn, 'mm')} ×{' '}
                              {formatUnitValue(resolved.heightIn, 'mm')})
                            </p>
                          </div>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-ghost"
                            style={{ padding: '6px 9px' }}
                            onClick={() => removeItemFromSheet(item.id)}
                            aria-label={`Remove ${asset.name} from sheet`}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>

                        <div className="decal-dims-grid">
                          <DimensionInput
                            id={`maxw-${item.id}`}
                            label="Max Width"
                            valueIn={item.maxWidthIn}
                            unit={settings.unit}
                            placeholder="Auto"
                            onChangeIn={(v) => updateItem(item.id, { maxWidthIn: v })}
                          />
                          <DimensionInput
                            id={`maxh-${item.id}`}
                            label="Max Height"
                            valueIn={item.maxHeightIn}
                            unit={settings.unit}
                            placeholder="Auto"
                            onChangeIn={(v) => updateItem(item.id, { maxHeightIn: v })}
                          />
                          <div className="field">
                            <label htmlFor={`qty-${item.id}`} style={{ fontSize: '0.82rem' }}>
                              How Many
                            </label>
                            <div className="stepper" style={{ minHeight: 40 }}>
                              <button
                                type="button"
                                onClick={() =>
                                  updateItem(item.id, { quantity: Math.max(1, item.quantity - 1) })
                                }
                                aria-label="Decrease quantity"
                              >
                                −
                              </button>
                              <input
                                id={`qty-${item.id}`}
                                type="number"
                                min={1}
                                max={500}
                                value={item.quantity}
                                onChange={(e) => {
                                  const n = Math.max(1, Math.min(500, parseInt(e.target.value, 10) || 1));
                                  updateItem(item.id, { quantity: n });
                                }}
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  updateItem(item.id, { quantity: Math.min(500, item.quantity + 1) })
                                }
                                aria-label="Increase quantity"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>

                        {settings.paperType === 'white' && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                              Car Color Match:
                            </span>
                            {BACKING_PRESETS.map((p) => (
                              <button
                                key={p.label}
                                type="button"
                                title={p.label}
                                className={`swatch-btn ${item.backingColor === p.value ? 'active' : ''}`}
                                style={{
                                  width: 24,
                                  height: 24,
                                  backgroundColor: p.value ?? '#FFFFFF',
                                }}
                                onClick={() => updateItem(item.id, { backingColor: p.value })}
                              />
                            ))}
                            <input
                              type="color"
                              value={item.backingColor ?? '#FFFFFF'}
                              onChange={(e) => updateItem(item.id, { backingColor: e.target.value })}
                              title="Pick custom car paint color"
                              style={{ width: 28, height: 24, border: 'none', cursor: 'pointer', background: 'transparent' }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Print Options */}
            <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span className="section-label" style={{ marginBottom: 2 }}>
                Sheet &amp; Print Options
              </span>

              <div className="field">
                <label htmlFor="sheet-spacing-range">
                  Cut Gap Between Decals:{' '}
                  <span style={{ fontFamily: 'var(--font-mono)' }}>
                    {formatUnitValue(settings.spacingIn, settings.unit)}
                  </span>
                </label>
                <input
                  id="sheet-spacing-range"
                  type="range"
                  min={0.04}
                  max={0.25}
                  step={0.01}
                  value={settings.spacingIn}
                  onChange={(e) => setSettings((s) => ({ ...s, spacingIn: Number(e.target.value) }))}
                />
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.showCalibrationBar}
                  onChange={(e) => setSettings((s) => ({ ...s, showCalibrationBar: e.target.checked }))}
                />
                <span>Print 1-inch ruler check bar at top of page</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.showCutGuides}
                  onChange={(e) => setSettings((s) => ({ ...s, showCutGuides: e.target.checked }))}
                />
                <span>Show faint dashed cut boxes around decals</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.mirrorFlip}
                  onChange={(e) => setSettings((s) => ({ ...s, mirrorFlip: e.target.checked }))}
                />
                <span>Mirror-flip decals (only for reverse-transfer paper)</span>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  PNG Resolution
                </span>
                <div className="segmented">
                  {([300, 600] as const).map((dpi) => (
                    <button
                      key={dpi}
                      type="button"
                      className={`segmented-btn ${settings.dpi === dpi ? 'active' : ''}`}
                      style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.86rem' }}
                      onClick={() => setSettings((s) => ({ ...s, dpi }))}
                    >
                      {dpi} DPI
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Live US Letter Sheet Preview & Export Actions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="sheet-preview-stage">
              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                }}
              >
                <div>
                  <strong>US Letter Sheet Preview (8.5&quot; × 11&quot;)</strong>
                  <span style={{ display: 'block', fontSize: '0.88rem', color: 'var(--ink-secondary)' }}>
                    {packedSheet.totalDecals === 0
                      ? 'Add decals on the left to fill your sheet'
                      : `Page ${currentPage.pageNumber} of ${packedSheet.pages.length} · ${currentPage.usedPercent}% full · ${packedSheet.totalDecals} total decals`}
                  </span>
                </div>

                {packedSheet.pages.length > 1 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={activePageIndex === 0}
                      onClick={() => setActivePageIndex((i) => Math.max(0, i - 1))}
                    >
                      <ChevronLeft size={16} />
                      Prev
                    </button>
                    <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                      {activePageIndex + 1} / {packedSheet.pages.length}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={activePageIndex >= packedSheet.pages.length - 1}
                      onClick={() =>
                        setActivePageIndex((i) => Math.min(packedSheet.pages.length - 1, i + 1))
                      }
                    >
                      Next
                      <ChevronRight size={16} />
                    </button>
                  </div>
                )}
              </div>

              <div className="sheet-paper-card">
                <canvas ref={previewCanvasRef} aria-label="US Letter decal sheet preview" />
              </div>
            </div>

            <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="banner banner-green">
                <Check size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  <strong>Exact-Size Tip:</strong> In the Windows print window, choose{' '}
                  <strong>Actual Size (100%)</strong> — never &quot;Fit to Page&quot;. Print on plain paper first and hold a ruler up to the 1-inch box at the top!
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
                  gap: 12,
                }}
              >
                <button
                  id="decal-save-pdf-btn"
                  type="button"
                  className="btn btn-success btn-lg"
                  disabled={packedSheet.totalDecals === 0 || exporting !== null}
                  onClick={handleSavePdf}
                >
                  <FileDown size={20} />
                  {exporting === 'pdf' ? 'Building PDF...' : 'Save Printable PDF'}
                </button>

                <button
                  id="decal-save-png-btn"
                  type="button"
                  className="btn btn-primary btn-lg"
                  disabled={packedSheet.totalDecals === 0 || exporting !== null}
                  onClick={handleSavePng}
                >
                  <ImageIcon size={20} />
                  {exporting === 'png'
                    ? 'Building PNG...'
                    : `Save Sheet as PNG (${settings.dpi} DPI)`}
                </button>

                <button
                  id="decal-print-now-btn"
                  type="button"
                  className="btn btn-lg"
                  disabled={packedSheet.totalDecals === 0 || exporting !== null}
                  onClick={handlePrintNow}
                >
                  <Printer size={20} />
                  Print Now
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showSavedModal && (
        <SavedSheetsModal
          sheets={savedSheets}
          activeSheetId={activeSheetId}
          canExportCurrent={items.length > 0}
          onOpenSheet={openSavedSheet}
          onDuplicateSheet={handleDuplicateSheet}
          onDeleteSheet={(id) => void handleDeleteSavedSheet(id)}
          onExportSheetFile={(s) => void handleExportSheetFile(s)}
          onExportCurrentFile={() => void handleExportSheetFile()}
          onImportSheetFile={(f) => void handleImportSheetFile(f)}
          onNewSheet={handleNewBlankSheet}
          onClose={() => setShowSavedModal(false)}
        />
      )}
    </main>
  );
}
