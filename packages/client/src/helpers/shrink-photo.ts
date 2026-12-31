/** The longest side a photo of a receipt keeps: small print stays readable. */
const MAX_SIDE = 2200;
/** A file below this is sent as it is. */
const SMALL_ENOUGH_BYTES = 1_500_000;
const JPEG_QUALITY = 0.85;

/**
 * A phone's photo, made small enough to send over a weak connection: at most {@link MAX_SIDE}
 * pixels a side, as a JPEG. Whatever is not a large photo comes back untouched, and so does one the
 * browser cannot open or that would not get smaller: a big receipt is better than none.
 */
export async function shrinkPhoto(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= SMALL_ENOUGH_BYTES) {
    return file;
  }
  try {
    // turned the way it was taken, which the photo only says in its metadata
    const photo = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(photo.width, photo.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(photo.width * scale);
    canvas.height = Math.round(photo.height * scale);
    canvas.getContext('2d')?.drawImage(photo, 0, 0, canvas.width, canvas.height);
    photo.close();
    const smaller = await new Promise<Blob | null>(resolve => {
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY);
    });
    if (!smaller || smaller.size >= file.size) {
      return file;
    }
    return new File([smaller], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
