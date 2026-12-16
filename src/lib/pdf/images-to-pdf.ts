export interface ImagePdfItem {
  file: File;
  rotationDeg: number;
}

export interface BuildPdfResult {
  file: File;
  pageCount: number;
  bytes: number;
  qualityUsed: number;
}

function sanitizePdfFilename(rawName: string): string {
  const clean = (rawName || 'ENTREGA_UAX')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_');
  const withExt = clean.toLowerCase().endsWith('.pdf') ? clean : `${clean}.pdf`;
  return withExt.length > 4 ? withExt : 'ENTREGA_UAX.pdf';
}

function loadBitmapOrImage(file: File): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  cleanup: () => void;
}> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width || 1200,
        height: img.naturalHeight || img.height || 1600,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`No se pudo leer la imagen ${file.name}`));
    };
    img.src = url;
  });
}

async function encodeImageAsJpeg(
  file: File,
  rotationDeg: number,
  maxLongEdge: number,
  quality: number
): Promise<{ jpegBytes: Uint8Array; width: number; height: number }> {
  const img = await loadBitmapOrImage(file);
  try {
    const rot = ((rotationDeg % 360) + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const srcW = img.width;
    const srcH = img.height;
    const scale = Math.min(1, maxLongEdge / Math.max(srcW, srcH));
    const drawW = Math.max(1, Math.round(srcW * scale));
    const drawH = Math.max(1, Math.round(srcH * scale));

    const canvasW = swap ? drawH : drawW;
    const canvasH = swap ? drawW : drawH;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D no disponible');

    // Fondo blanco para PNG/WebP transparentes
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasW, canvasH);

    ctx.save();
    ctx.translate(canvasW / 2, canvasH / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.translate(-drawW / 2, -drawH / 2);
    img.draw(ctx, drawW, drawH);
    ctx.restore();

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Fallo al comprimir imagen a JPEG'))),
        'image/jpeg',
        quality
      );
    });
    const ab = await blob.arrayBuffer();
    return {
      jpegBytes: new Uint8Array(ab),
      width: canvasW,
      height: canvasH,
    };
  } finally {
    img.cleanup();
  }
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Compila un arreglo ordenado de imágenes en un documento PDF estándar A4 (%PDF-1.4)
 * usando objetos DCTDecode (JPEG), sin dependencias externas.
 */
function assembleJpegPagesToPdfBytes(
  pages: Array<{ jpegBytes: Uint8Array; width: number; height: number }>
): Uint8Array {
  const enc = new TextEncoder();
  const str = (s: string) => enc.encode(s);

  // Objetos PDF:
  // 1: Catalog
  // 2: Pages
  // Por cada página i (0..N-1):
  //   imgObj = 3 + i * 3
  //   cntObj = 4 + i * 3
  //   pagObj = 5 + i * 3
  const pageCount = pages.length;
  const objects: Array<{ id: number; parts: Uint8Array[] }> = [];

  const pageKids: string[] = [];
  for (let i = 0; i < pageCount; i++) {
    pageKids.push(`${5 + i * 3} 0 R`);
  }

  objects.push({
    id: 1,
    parts: [str('<< /Type /Catalog /Pages 2 0 R >>')],
  });
  objects.push({
    id: 2,
    parts: [str(`<< /Type /Pages /Kids [${pageKids.join(' ')}] /Count ${pageCount} >>`)],
  });

  // A4 en puntos (72 DPI): 595.28 x 841.89
  const A4_W = 595.28;
  const A4_H = 841.89;
  const MARGIN = 18;

  for (let i = 0; i < pageCount; i++) {
    const p = pages[i];
    const imgId = 3 + i * 3;
    const cntId = 4 + i * 3;
    const pagId = 5 + i * 3;
    const isLandscape = p.width > p.height * 1.12;
    const pageW = isLandscape ? A4_H : A4_W;
    const pageH = isLandscape ? A4_W : A4_H;

    const maxDrawW = pageW - MARGIN * 2;
    const maxDrawH = pageH - MARGIN * 2;
    const ratio = Math.min(maxDrawW / p.width, maxDrawH / p.height);
    const drawW = Number((p.width * ratio).toFixed(2));
    const drawH = Number((p.height * ratio).toFixed(2));
    const drawX = Number(((pageW - drawW) / 2).toFixed(2));
    const drawY = Number(((pageH - drawH) / 2).toFixed(2));

    objects.push({
      id: imgId,
      parts: [
        str(
          `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
        ),
        p.jpegBytes,
        str('\nendstream'),
      ],
    });

    const contentStream = `q\n${drawW} 0 0 ${drawH} ${drawX} ${drawY} cm\n/Im${i} Do\nQ\n`;
    const contentBytes = str(contentStream);
    objects.push({
      id: cntId,
      parts: [
        str(`<< /Length ${contentBytes.length} >>\nstream\n`),
        contentBytes,
        str('endstream'),
      ],
    });

    objects.push({
      id: pagId,
      parts: [
        str(
          `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im${i} ${imgId} 0 R >> >> /Contents ${cntId} 0 R >>`
        ),
      ],
    });
  }

  objects.sort((a, b) => a.id - b.id);

  const bodyChunks: Uint8Array[] = [];
  const header = str('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  bodyChunks.push(header);
  let byteOffset = header.length;

  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(byteOffset);
    const head = str(`${obj.id} 0 obj\n`);
    const foot = str('\nendobj\n');
    bodyChunks.push(head, ...obj.parts, foot);
    byteOffset += head.length + foot.length;
    for (const pt of obj.parts) byteOffset += pt.length;
  }

  const xrefOffset = byteOffset;
  const xrefLines = [`xref\n0 ${offsets.length}\n0000000000 65535 f \n`];
  for (let id = 1; id < offsets.length; id++) {
    xrefLines.push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  xrefLines.push(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );
  bodyChunks.push(str(xrefLines.join('')));

  return concatUint8Arrays(bodyChunks);
}

/**
 * Convierte un arreglo ordenado de imágenes en un solo File PDF comprimido (< 8.5 MB si es posible).
 */
export async function buildOrderedPdfFromImages(
  items: ImagePdfItem[],
  outputFilename: string,
  onProgress?: (label: string) => void
): Promise<BuildPdfResult> {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Agrega al menos una imagen para generar el PDF.');
  }

  const safeName = sanitizePdfFilename(outputFilename);
  const passes = [
    { maxLongEdge: 1650, quality: 0.82 },
    { maxLongEdge: 1350, quality: 0.68 },
    { maxLongEdge: 1080, quality: 0.54 },
  ];

  const MAX_TARGET_BYTES = 8.5 * 1024 * 1024;
  let finalBytes: Uint8Array | null = null;
  let qualityUsed = passes[0].quality;

  for (let pIdx = 0; pIdx < passes.length; pIdx++) {
    const pass = passes[pIdx];
    const encodedPages: Array<{ jpegBytes: Uint8Array; width: number; height: number }> = [];
    for (let i = 0; i < items.length; i++) {
      onProgress?.(
        `Procesando imagen ${i + 1} de ${items.length}${pIdx > 0 ? ' (optimizando peso...)' : '...'}`
      );
      const encoded = await encodeImageAsJpeg(
        items[i].file,
        items[i].rotationDeg || 0,
        pass.maxLongEdge,
        pass.quality
      );
      encodedPages.push(encoded);
    }

    onProgress?.('Ensamblando documento PDF en secuencia...');
    const pdfBytes = assembleJpegPagesToPdfBytes(encodedPages);
    finalBytes = pdfBytes;
    qualityUsed = pass.quality;
    if (pdfBytes.length <= MAX_TARGET_BYTES) {
      break;
    }
  }

  const bytesOut = finalBytes || new Uint8Array(0);
  const blob = new Blob([bytesOut as unknown as BlobPart], { type: 'application/pdf' });
  const file = new File([blob], safeName, {
    type: 'application/pdf',
    lastModified: Date.now(),
  });

  return {
    file,
    pageCount: items.length,
    bytes: file.size,
    qualityUsed,
  };
}
