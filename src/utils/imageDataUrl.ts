/**
 * Converts a user-selected image file into a compact JPEG data URL suitable for
 * Firestore persistence (staying well under workspaceFirestoreService's 240KB cap).
 * Returns undefined if the file cannot be read or compressed within the safe budget.
 */
export async function readImageAsCompactDataUrl(
  file: File,
  maxDimension = 960,
  maxChars = 180_000
): Promise<string | undefined> {
  if (!file.type.startsWith('image/')) return undefined;

  try {
    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error ?? new Error('Unable to read image.'));
      reader.readAsDataURL(file);
    });

    if (rawDataUrl.length <= maxChars) {
      return rawDataUrl;
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Unable to decode image.'));
      el.src = rawDataUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(img, 0, 0, width, height);

    const compressed = canvas.toDataURL('image/jpeg', 0.72);
    return compressed.length <= maxChars ? compressed : undefined;
  } catch {
    return undefined;
  }
}
