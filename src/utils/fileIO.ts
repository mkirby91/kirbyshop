export interface SaveResult {
  saved: boolean;
  cancelled: boolean;
  fileName?: string;
}

interface SavePickerType {
  description: string;
  accept: Record<string, string[]>;
}

interface WindowWithFilePicker extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    id?: string;
    startIn?: 'desktop' | 'documents' | 'downloads' | 'pictures';
    types?: SavePickerType[];
  }) => Promise<{
    name: string;
    createWritable: () => Promise<{
      write: (data: Blob) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

/**
 * Uses the native Windows/macOS "Save As" picker in Edge & Chrome (remembering the
 * last folder per `folderId`), falling back cleanly to a standard download elsewhere.
 */
export async function saveBlobWithPicker(
  blob: Blob,
  suggestedName: string,
  folderId: 'kirbyshop-photos' | 'kirbyshop-decals',
  fileType: 'jpeg' | 'png' | 'pdf' | 'kirbyshop'
): Promise<SaveResult> {
  const typesMap: Record<'jpeg' | 'png' | 'pdf' | 'kirbyshop', SavePickerType[]> = {
    jpeg: [{ description: 'JPEG Photo', accept: { 'image/jpeg': ['.jpg', '.jpeg'] } }],
    png: [{ description: 'PNG Image', accept: { 'image/png': ['.png'] } }],
    pdf: [{ description: 'Printable PDF Sheet', accept: { 'application/pdf': ['.pdf'] } }],
    kirbyshop: [
      {
        description: 'KirbyShop Decal Sheet (.kirbyshop)',
        accept: { 'application/json': ['.kirbyshop'] },
      },
    ],
  };

  const w = window as unknown as WindowWithFilePicker;
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName,
        id: folderId,
        startIn: fileType === 'pdf' || fileType === 'kirbyshop' ? 'documents' : 'pictures',
        types: typesMap[fileType],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { saved: true, cancelled: false, fileName: handle.name };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { saved: false, cancelled: true };
      }
      // Fall through to standard download if security/origin blocks picker
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { saved: true, cancelled: false, fileName: suggestedName };
}

export interface LoadedImageFile {
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

export function stripExtension(name: string): string {
  return name.replace(/\.[^/.]+$/, '');
}

export function formatDateStamp(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image.'));
    img.src = src;
  });
}

export function readImageFile(file: File): Promise<LoadedImageFile> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const dataUrl = String(reader.result);
        const img = await loadImageElement(dataUrl);
        resolve({
          name: file.name || 'photo.png',
          dataUrl,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
        });
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

export async function copyImageBlobToClipboard(blob: Blob): Promise<boolean> {
  try {
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
      return false;
    }
    const pngBlob = blob.type === 'image/png' ? blob : await convertBlobToPng(blob);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

async function convertBlobToPng(blob: Blob): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImageElement(url);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readImageFromClipboard(): Promise<LoadedImageFile | null> {
  if (!navigator.clipboard || !navigator.clipboard.read) {
    return null;
  }
  const items = await navigator.clipboard.read();
  for (const item of items) {
    const imageType = item.types.find((t) => t.startsWith('image/'));
    if (imageType) {
      const blob = await item.getType(imageType);
      const file = new File([blob], `pasted_decal_${formatDateStamp()}.png`, { type: imageType });
      return await readImageFile(file);
    }
  }
  return null;
}
