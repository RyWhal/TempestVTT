import { validateMapUpload, getImageDimensions } from './validation';

const MAX_MAP_PX = 5000;
const SHRINK_ABOVE_BYTES = 4 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * Get a map image ready to upload. Every player downloads it, so a heavy file
 * is saved again as WebP, and one that is too large is scaled down to fit.
 * Whatever cannot be converted is uploaded as it is, if the limits allow it.
 */
export const prepareMapImage = async (
  file: File
): Promise<{ file: File; width: number; height: number } | { error: string }> => {
  if (!TYPES.includes(file.type)) return { error: 'Use a PNG, JPG or WEBP image' };

  let size: { width: number; height: number };
  try {
    size = await getImageDimensions(file);
  } catch {
    return { error: 'Could not read that image' };
  }

  const scale = Math.min(1, MAX_MAP_PX / Math.max(size.width, size.height));
  if (scale < 1 || file.size > SHRINK_ABOVE_BYTES) {
    try {
      const width = Math.round(size.width * scale);
      const height = Math.round(size.height * scale);
      const image = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No canvas');
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, width, height);
      image.close();
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
      // Safari answers with a PNG, which is only worth having if it is smaller.
      if (blob && blob.size > 0 && (scale < 1 || blob.size < file.size)) {
        const extension = blob.type === 'image/webp' ? 'webp' : 'png';
        const smaller = new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.${extension}`, { type: blob.type });
        const check = await validateMapUpload(smaller);
        if (check.valid) return { file: smaller, width, height };
      }
    } catch {
      // Too large for this browser to draw: fall through to the original.
    }
  }

  const check = await validateMapUpload(file);
  return check.valid ? { file, ...size } : { error: check.error ?? 'Invalid file' };
};
