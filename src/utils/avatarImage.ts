const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const MAX_DATA_URL_LENGTH = 55000;
const OUTPUT_SIZE = 160;

export function isSafeAvatarUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 60000) return false;
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return true;
  if (/^https:\/\//.test(trimmed)) return true;
  return false;
}

export async function compressAvatarFile(file: File): Promise<string> {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    throw new Error('Please choose a JPG, PNG, or WebP photo.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('Please choose an image smaller than 8 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not prepare the image crop.');
    }

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const side = Math.min(srcW, srcH);
    const sx = Math.max(0, (srcW - side) / 2);
    const sy = Math.max(0, (srcH - side) / 2);

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

    const qualities = [0.82, 0.72, 0.62, 0.5];
    for (const mime of ['image/webp', 'image/jpeg'] as const) {
      for (const quality of qualities) {
        const candidate = canvas.toDataURL(mime, quality);
        if (
          candidate.startsWith(`data:${mime};base64,`) &&
          candidate.length <= MAX_DATA_URL_LENGTH
        ) {
          return candidate;
        }
      }
    }

    throw new Error('Could not shrink that photo enough. Try a simpler image.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
