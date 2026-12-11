import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import type { DecalAsset, SheetSettings } from '../types';
import {
  POINTS_PER_INCH,
  US_LETTER_HEIGHT_IN,
  US_LETTER_WIDTH_IN,
  type PackedDecalSheet,
  type PackedSheetPage,
} from './decalPacking';
import { canvasToBlob, injectPngDpi } from './imageOps';
import { loadImageElement } from './fileIO';

function parseHexToRgb01(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return {
    r: parseInt(clean.slice(0, 2), 16) / 255,
    g: parseInt(clean.slice(2, 4), 16) / 255,
    b: parseInt(clean.slice(4, 6), 16) / 255,
  };
}

/**
 * Renders one US Letter (8.5" x 11") decal sheet page to a canvas at the requested DPI.
 * Used for both crisp on-screen preview (e.g. 110 DPI) and exact 300/600 DPI PNG export.
 */
export function renderSheetPageCanvas(
  page: PackedSheetPage,
  imageMap: Map<string, HTMLImageElement>,
  settings: SheetSettings,
  dpi: number
): HTMLCanvasElement {
  const wPx = Math.round(US_LETTER_WIDTH_IN * dpi);
  const hPx = Math.round(US_LETTER_HEIGHT_IN * dpi);

  const canvas = document.createElement('canvas');
  canvas.width = wPx;
  canvas.height = hPx;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Pure white paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, wPx, hPx);

  const px = (inches: number) => inches * dpi;

  // Calibration verification bar (exact 1.00 inch + 25 mm)
  if (settings.showCalibrationBar) {
    const barX = px(settings.marginIn);
    const barY = px(settings.marginIn);
    const oneInchPx = px(1.0);
    const barH = px(0.11);

    ctx.save();
    ctx.strokeStyle = '#333333';
    ctx.fillStyle = '#333333';
    ctx.lineWidth = Math.max(1, dpi / 200);
    ctx.strokeRect(barX, barY, oneInchPx, barH);

    // Quarter-inch tick marks
    for (let i = 1; i < 4; i++) {
      const tx = barX + (oneInchPx * i) / 4;
      ctx.beginPath();
      ctx.moveTo(tx, barY);
      ctx.lineTo(tx, barY + barH * (i === 2 ? 0.85 : 0.55));
      ctx.stroke();
    }

    const fontSize = Math.max(9, Math.round(dpi * 0.085));
    ctx.font = `600 ${fontSize}px sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `1.00 in (25.4 mm) Scale Check — Print at 100% Actual Size  |  KirbyShop Page ${page.pageNumber}`,
      barX + oneInchPx + px(0.12),
      barY + barH / 2
    );

    // Subtle divider line below header
    ctx.strokeStyle = '#D8D4CC';
    ctx.beginPath();
    ctx.moveTo(barX, barY + px(0.28));
    ctx.lineTo(wPx - barX, barY + px(0.28));
    ctx.stroke();
    ctx.restore();
  }

  // Draw each decal placement
  for (const p of page.placements) {
    const img = imageMap.get(p.decalId);
    if (!img) continue;

    const x = px(p.xIn);
    const y = px(p.yIn);
    const w = px(p.widthIn);
    const h = px(p.heightIn);
    const bleed = px(0.02);

    // Optional car-paint backing color for White decal paper
    if (p.backingColor) {
      ctx.save();
      ctx.fillStyle = p.backingColor;
      ctx.fillRect(x - bleed, y - bleed, w + bleed * 2, h + bleed * 2);
      ctx.restore();
    }

    ctx.save();
    if (settings.mirrorFlip) {
      ctx.translate(x + w, y);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0, w, h);
    } else {
      ctx.drawImage(img, x, y, w, h);
    }
    ctx.restore();

    // Optional faint cut-guide box
    if (settings.showCutGuides) {
      ctx.save();
      ctx.strokeStyle = 'rgba(130, 130, 130, 0.55)';
      ctx.lineWidth = Math.max(0.75, dpi / 300);
      ctx.setLineDash([px(0.04), px(0.03)]);
      ctx.strokeRect(x - bleed, y - bleed, w + bleed * 2, h + bleed * 2);
      ctx.restore();
    }
  }

  return canvas;
}

/**
 * Exports a single US Letter sheet page as a 300 or 600 DPI PNG with exact pHYs DPI metadata
 * embedded so Windows/Photoshop/printing utilities automatically honor 8.5" x 11".
 */
export async function exportSheetPageAsPngBlob(
  page: PackedSheetPage,
  imageMap: Map<string, HTMLImageElement>,
  settings: SheetSettings
): Promise<Blob> {
  const canvas = renderSheetPageCanvas(page, imageMap, settings, settings.dpi);
  const rawBlob = await canvasToBlob(canvas, 'image/png');
  const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
  const dpiBytes = injectPngDpi(rawBytes, settings.dpi);
  const copy = new Uint8Array(dpiBytes.byteLength);
  copy.set(dpiBytes);
  return new Blob([copy], { type: 'image/png' });
}

async function dataUrlToPngBytes(dataUrl: string, mirrorFlip: boolean): Promise<Uint8Array> {
  if (!mirrorFlip && dataUrl.startsWith('data:image/png;base64,')) {
    const res = await fetch(dataUrl);
    return new Uint8Array(await res.arrayBuffer());
  }
  const img = await loadImageElement(dataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  if (mirrorFlip) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(img, 0, 0);
  const blob = await canvasToBlob(canvas, 'image/png');
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Generates an exact-scale multi-page US Letter (612 x 792 pt) PDF using pdf-lib.
 */
export async function exportSheetAsPdfBlob(
  packed: PackedDecalSheet,
  assetsById: Map<string, DecalAsset>,
  settings: SheetSettings
): Promise<Blob> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('KirbyShop Hot Wheels Decal Sheet');
  pdfDoc.setCreator('KirbyShop');

  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Embed each distinct decal PNG once for tiny, razor-sharp PDFs
  const embeddedImages = new Map<string, Awaited<ReturnType<PDFDocument['embedPng']>>>();
  for (const page of packed.pages) {
    for (const p of page.placements) {
      if (embeddedImages.has(p.decalId)) continue;
      const asset = assetsById.get(p.decalId);
      if (!asset) continue;
      const bytes = await dataUrlToPngBytes(asset.dataUrl, settings.mirrorFlip);
      const pdfImg = await pdfDoc.embedPng(bytes);
      embeddedImages.set(p.decalId, pdfImg);
    }
  }

  const pageW = US_LETTER_WIDTH_IN * POINTS_PER_INCH; // 612 pt
  const pageH = US_LETTER_HEIGHT_IN * POINTS_PER_INCH; // 792 pt
  const pt = (inches: number) => inches * POINTS_PER_INCH;

  for (const pageData of packed.pages) {
    const page = pdfDoc.addPage([pageW, pageH]);

    if (settings.showCalibrationBar) {
      const barX = pt(settings.marginIn);
      const barTopY = pageH - pt(settings.marginIn);
      const barH = pt(0.11);
      const oneInchPt = pt(1.0);

      page.drawRectangle({
        x: barX,
        y: barTopY - barH,
        width: oneInchPt,
        height: barH,
        borderColor: rgb(0.2, 0.2, 0.2),
        borderWidth: 0.75,
      });

      for (let i = 1; i < 4; i++) {
        const tx = barX + (oneInchPt * i) / 4;
        page.drawLine({
          start: { x: tx, y: barTopY },
          end: { x: tx, y: barTopY - barH * (i === 2 ? 0.85 : 0.55) },
          color: rgb(0.2, 0.2, 0.2),
          thickness: 0.6,
        });
      }

      page.drawText(
        `1.00 in (25.4 mm) Scale Check — Print at 100% Actual Size  |  KirbyShop Page ${pageData.pageNumber}`,
        {
          x: barX + oneInchPt + pt(0.12),
          y: barTopY - barH * 0.78,
          size: 7.5,
          font,
          color: rgb(0.2, 0.2, 0.2),
        }
      );

      page.drawLine({
        start: { x: barX, y: barTopY - pt(0.28) },
        end: { x: pageW - barX, y: barTopY - pt(0.28) },
        color: rgb(0.84, 0.82, 0.78),
        thickness: 0.5,
      });
    }

    for (const p of pageData.placements) {
      const pdfImg = embeddedImages.get(p.decalId);
      if (!pdfImg) continue;

      const x = pt(p.xIn);
      const w = pt(p.widthIn);
      const h = pt(p.heightIn);
      // PDF origin is bottom-left
      const y = pageH - pt(p.yIn) - h;
      const bleed = pt(0.02);

      if (p.backingColor) {
        const c = parseHexToRgb01(p.backingColor);
        if (c) {
          page.drawRectangle({
            x: x - bleed,
            y: y - bleed,
            width: w + bleed * 2,
            height: h + bleed * 2,
            color: rgb(c.r, c.g, c.b),
          });
        }
      }

      page.drawImage(pdfImg, { x, y, width: w, height: h });

      if (settings.showCutGuides) {
        page.drawRectangle({
          x: x - bleed,
          y: y - bleed,
          width: w + bleed * 2,
          height: h + bleed * 2,
          borderColor: rgb(0.55, 0.55, 0.55),
          borderWidth: 0.35,
          borderDashArray: [2.5, 2],
        });
      }
    }
  }

  const pdfBytes = await pdfDoc.save();
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);
  return new Blob([copy], { type: 'application/pdf' });
}

/**
 * Triggers native browser printing at exact 8.5in x 11in physical dimensions.
 */
export function printSheetDirectly(
  packed: PackedDecalSheet,
  imageMap: Map<string, HTMLImageElement>,
  settings: SheetSettings
): void {
  const pageDataUrls = packed.pages.map((p) => {
    const canvas = renderSheetPageCanvas(p, imageMap, settings, 300);
    return canvas.toDataURL('image/png');
  });

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument!;
  doc.open();
  doc.write(`<!doctype html>
<html>
<head>
<title>KirbyShop Decal Sheet</title>
<style>
  @page { size: 8.5in 11in; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  img.sheet-page {
    display: block;
    width: 8.5in;
    height: 11in;
    page-break-after: always;
    break-after: page;
  }
  img.sheet-page:last-child { page-break-after: auto; break-after: auto; }
</style>
</head>
<body>
${pageDataUrls.map((url, idx) => `<img class="sheet-page" src="${url}" alt="Sheet page ${idx + 1}" />`).join('')}
</body>
</html>`);
  doc.close();

  const win = iframe.contentWindow!;
  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  };

  win.onafterprint = cleanup;
  setTimeout(() => {
    win.focus();
    win.print();
  }, 300);
}
