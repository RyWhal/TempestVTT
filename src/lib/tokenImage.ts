/** Tokens are drawn small. Anything larger only slows the table down. */
const MAX_TOKEN_PX = 512;
const KEEP_AS_IS_BYTES = 300 * 1024;
/** Beyond this a phone could run out of memory opening the picture. */
const MAX_SOURCE_BYTES = 30 * 1024 * 1024;
const TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/**
 * Shrink a picture to token size before it is uploaded, so a photo straight
 * from a phone works and nobody downloads megabytes for a small circle.
 */
export const prepareTokenImage = async (file: File): Promise<{ file: File } | { error: string }> => {
  if (!TYPES.includes(file.type)) return { error: 'Use a PNG, JPG, WEBP or GIF image' };
  if (file.size > MAX_SOURCE_BYTES) return { error: 'That image is too large. Use one under 30 MB.' };

  try {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, MAX_TOKEN_PX / Math.max(image.width, image.height));
    if (scale === 1 && file.size <= KEEP_AS_IS_BYTES) {
      image.close();
      return { file };
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    if (!blob || blob.size >= file.size) return file.size <= 2 * 1024 * 1024 ? { file } : { error: 'Could not shrink that image' };
    // Safari cannot write WebP and answers with PNG, so name it by what it is.
    const extension = blob.type === 'image/webp' ? 'webp' : 'png';
    return { file: new File([blob], `${file.name.replace(/\.[^.]*$/, '')}.${extension}`, { type: blob.type }) };
  } catch {
    // The bucket takes up to 2 MB, so a smaller file can still go up unchanged.
    return file.size <= 2 * 1024 * 1024 ? { file } : { error: 'Could not read that image' };
  }
};
