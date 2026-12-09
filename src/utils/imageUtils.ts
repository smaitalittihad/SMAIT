export function hasUploadedPhoto(photoUrl?: string | null): boolean {
  return Boolean(photoUrl && photoUrl.trim().length > 0);
}

/**
 * Compresses an uploaded image file client-side via HTML5 Canvas
 * so the resulting JPEG DataURL stays compact for Firestore storage (~10-30 KB).
 */
export function compressProfilePhoto(
  file: File,
  maxSize = 280,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('Pilih file gambar yang valid (JPG, PNG, atau WEBP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file foto.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak dapat diproses.'));
      img.onload = () => {
        const largestDim = Math.max(img.width, img.height);
        const scale = largestDim > maxSize ? maxSize / largestDim : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
