/** Largest file accepted before shrinking. */
export const MAX_PHOTO_FILE_BYTES = 8 * 1024 * 1024;

/**
 * Turns a chosen image file into a small passport-style photo: cropped to 4:5,
 * scaled to 300x375 and saved as JPEG (about 30-50 KB) as a data URL.
 * Used for student and staff photos (profile, forms and ID cards).
 * Rejects with a message the user can read.
 */
export function shrinkPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) { reject(new Error('Please choose an image file (JPG or PNG).')); return; }
    if (file.size > MAX_PHOTO_FILE_BYTES) { reject(new Error('This image is too large. Please choose one under 8 MB.')); return; }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const W = 300, H = 375, ratio = W / H;
      let sw = img.width, sh = img.height, sx = 0, sy = 0;
      // Keep the top part when trimming height (faces are usually in the upper half).
      if (sw / sh > ratio) { sw = sh * ratio; sx = (img.width - sw) / 2; } else { sh = sw / ratio; sy = (img.height - sh) / 4; }
      const c = document.createElement('canvas');
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) { reject(new Error('Could not read this image.')); return; }
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read this image. Please use a JPG or PNG photo.')); };
    img.src = url;
  });
}

/**
 * Turns a chosen logo file into a small image for the header and documents: keeps the shape,
 * fits inside 400x400, keeps transparency for PNG (JPEG stays JPEG). Returns a data URL.
 */
export function shrinkLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg)$/.test(file.type)) { reject(new Error('Please choose a PNG or JPG logo.')); return; }
    if (file.size > MAX_PHOTO_FILE_BYTES) { reject(new Error('This image is too large. Please choose one under 8 MB.')); return; }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const MAX = 400;
      const scale = Math.min(1, MAX / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      URL.revokeObjectURL(url);
      if (!ctx) { reject(new Error('Could not read this image.')); return; }
      const png = file.type === 'image/png';
      if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); }
      ctx.drawImage(img, 0, 0, w, h);
      resolve(png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read this image. Please use a PNG or JPG logo.')); };
    img.src = url;
  });
}
