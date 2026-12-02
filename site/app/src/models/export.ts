import type { LetterArt } from './model-lettering.ts';

function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Image could not be decoded'));
    image.src = src;
  });
}

// Inline the original surfaces as PNG so the SVG also opens in slide editors and native rasterizers.
export async function standaloneSvg(art: LetterArt): Promise<Blob> {
  const doc = new DOMParser().parseFromString(art.svg, 'image/svg+xml');
  const xlink = 'http://www.w3.org/1999/xlink';
  await Promise.all(Array.from(doc.querySelectorAll('image'), async node => {
    const src = node.getAttributeNS(xlink, 'href');
    if (!src || src.startsWith('data:')) return;
    const image = await loadImage(src);
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    node.setAttributeNS(xlink, 'xlink:href', canvas.toDataURL('image/png'));
  }));
  return new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml;charset=utf-8' });
}

export async function retinaPng(svg: Blob, width: number, height: number): Promise<Blob> {
  const url = URL.createObjectURL(svg);
  try {
    const image = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * 2);
    canvas.height = Math.ceil(height * 2);
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob =>
      blob ? resolve(blob) : reject(new Error('PNG could not be encoded')), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
