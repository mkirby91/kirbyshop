import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DecalAsset, SavedDecalSheet, SheetDecalItem, SheetSettings } from '../types';

interface KirbyShopSchema extends DBSchema {
  decals: {
    key: string;
    value: DecalAsset;
  };
  sheets: {
    key: string;
    value: SavedDecalSheet;
  };
  meta: {
    key: string;
    value: unknown;
  };
}

let dbPromise: Promise<IDBPDatabase<KirbyShopSchema>> | null = null;

function getDb(): Promise<IDBPDatabase<KirbyShopSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<KirbyShopSchema>('kirbyshop-db', 2, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('decals')) {
          db.createObjectStore('decals', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('sheets')) {
          db.createObjectStore('sheets', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
      },
    });
  }
  return dbPromise;
}

export async function loadAllDecals(): Promise<DecalAsset[]> {
  try {
    const db = await getDb();
    const all = await db.getAll('decals');
    return all.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function saveDecalToLibrary(decal: DecalAsset): Promise<void> {
  try {
    const db = await getDb();
    await db.put('decals', decal);
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function deleteDecalFromLibrary(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('decals', id);
  } catch {
    // Ignore gracefully
  }
}

export async function loadAllSavedSheets(): Promise<SavedDecalSheet[]> {
  try {
    const db = await getDb();
    const all = await db.getAll('sheets');
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveSheetProject(sheet: SavedDecalSheet): Promise<void> {
  try {
    const db = await getDb();
    await db.put('sheets', sheet);
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function deleteSavedSheet(id: string): Promise<void> {
  try {
    const db = await getDb();
    await db.delete('sheets', id);
  } catch {
    // Ignore gracefully
  }
}

export interface PersistedSheetState {
  activeSheetId?: string;
  activeSheetName?: string;
  activeSheetCreatedAt?: number;
  items: SheetDecalItem[];
  settings: SheetSettings;
  assetsSnapshot?: DecalAsset[];
}

export async function loadSheetState(): Promise<PersistedSheetState | null> {
  try {
    const db = await getDb();
    const data = await db.get('meta', 'active-sheet');
    return (data as PersistedSheetState) ?? null;
  } catch {
    return null;
  }
}

export async function saveSheetState(state: PersistedSheetState): Promise<void> {
  try {
    const db = await getDb();
    await db.put('meta', state, 'active-sheet');
  } catch {
    // Ignore gracefully
  }
}
