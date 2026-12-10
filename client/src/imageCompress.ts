// Compressão de imagem no cliente (navegador) antes do upload.
//
// Motivo: as fotos vão como base64 dentro do JSON do POST /actions e o
// Netlify Functions tem payload buffered de 6 MB (~4,5 MB efetivo para
// binário em base64). Uma foto de celular típica (2–6 MB) falharia com 413
// antes de chegar ao handler. Comprimir no navegador mantém o upload
// abaixo de ~1 MB em base64.
//
// Regras:
// - Lado maior máximo de 1600 px, preservando a proporção.
// - Saída JPEG qualidade ~0,8 (com novas tentativas mais baixas se ainda
//   ficar acima do alvo).
// - Imagens já pequenas (dimensões e tamanho dentro do limite) seguem
//   como estão, sem recompressão — não piora a qualidade à toa.
// - PNG mantém o formato (preserva transparência de logos); só vira JPEG
//   se mesmo redimensionado continuar acima do alvo.
// - Qualquer falha na compressão cai de volta para o base64 original:
//   o upload nunca quebra por causa da compressão.

export interface PreparedImage {
  /** base64 sem o prefixo `data:...;base64,` (pronto para `imageBase64`). */
  base64: string;
  /** Extensão a enviar junto (`jpg` | `png` | ...). */
  ext: string;
  /** true quando a imagem foi redimensionada/reencodificada. */
  compressed: boolean;
  /** Tamanho original do arquivo, em bytes. */
  originalSize: number;
  /** Tamanho dos bytes enviados, em bytes. */
  size: number;
}

/** Lado maior máximo da imagem enviada, em px. */
export const MAX_IMAGE_DIMENSION = 1600;

/** Qualidade JPEG da primeira tentativa de compressão. */
export const JPEG_QUALITY = 0.8;

/**
 * Teto de bytes enviados: base64 tem ~33% de overhead, então 750 KB de
 * bytes viram ~1 MB de base64 — dentro do limite efetivo do Netlify
 * Functions com folga.
 */
export const MAX_UPLOAD_BYTES = 750_000;

const JPEG_QUALITIES = [JPEG_QUALITY, 0.6, 0.45];

function extOf(file: File): string {
  return (file.name.split('.').pop() || 'png').toLowerCase();
}

function readAsBase64(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.includes(',') ? result.split(',')[1] : result);
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

function blobToBase64(blob: Blob): Promise<string> {
  return readAsBase64(blob);
}

async function decodeDimensions(
  file: File,
): Promise<{ width: number; height: number }> {
  // createImageBitmap é o caminho rápido e não precisa de <img> no DOM.
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const dims = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return dims;
    } catch {
      // cai para o caminho com <img> abaixo
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
      img.src = url;
    });
    return { width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawResized(
  source: CanvasImageSource,
  width: number,
  height: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas não disponível neste navegador.');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Não foi possível gerar a imagem.'));
      },
      type,
      quality,
    );
  });
}

async function loadImageElement(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
      img.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Prepara um arquivo de imagem para upload: comprime/redimensiona quando
 * necessário e devolve o base64 pronto para `imageBase64` + a extensão.
 * Arquivos que não são imagem passam direto (base64 original).
 */
export async function prepareImageForUpload(
  file: File,
): Promise<PreparedImage> {
  const originalSize = file.size;
  const ext = extOf(file);
  const passthrough = async (): Promise<PreparedImage> => ({
    base64: await readAsBase64(file),
    ext,
    compressed: false,
    originalSize,
    size: originalSize,
  });

  if (!file.type.startsWith('image/')) return passthrough();

  let dims: { width: number; height: number };
  try {
    dims = await decodeDimensions(file);
  } catch {
    // Não conseguiu decodificar: envia como está, o servidor valida.
    return passthrough();
  }

  const longestSide = Math.max(dims.width, dims.height);
  const needsResize = longestSide > MAX_IMAGE_DIMENSION;
  const needsShrink = file.size > MAX_UPLOAD_BYTES;
  if (!needsResize && !needsShrink) return passthrough();

  try {
    const scale = needsResize
      ? MAX_IMAGE_DIMENSION / longestSide
      : 1;
    const targetW = dims.width * scale;
    const targetH = dims.height * scale;

    const img = await loadImageElement(file);
    const canvas = drawResized(img, targetW, targetH);

    const isPng = file.type === 'image/png' || ext === 'png';

    // PNG primeiro como PNG (preserva transparência de logos).
    if (isPng) {
      const pngBlob = await canvasToBlob(canvas, 'image/png');
      if (pngBlob.size <= MAX_UPLOAD_BYTES) {
        return {
          base64: await blobToBase64(pngBlob),
          ext: 'png',
          compressed: true,
          originalSize,
          size: pngBlob.size,
        };
      }
      // PNG ainda grande demais (ex.: foto salva como PNG): vira JPEG.
    }

    // JPEG com qualidade decrescente até caber no alvo.
    let lastBlob: Blob | null = null;
    for (const quality of JPEG_QUALITIES) {
      const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
      lastBlob = blob;
      if (blob.size <= MAX_UPLOAD_BYTES) {
        return {
          base64: await blobToBase64(blob),
          ext: 'jpg',
          compressed: true,
          originalSize,
          size: blob.size,
        };
      }
    }

    // Mesmo na menor qualidade ficou acima do alvo: envia a menor versão
    // mesmo assim (ainda é bem menor que o original).
    const fallback = lastBlob as Blob;
    return {
      base64: await blobToBase64(fallback),
      ext: 'jpg',
      compressed: true,
      originalSize,
      size: fallback.size,
    };
  } catch {
    // Qualquer falha na compressão: envia o original.
    return passthrough();
  }
}
