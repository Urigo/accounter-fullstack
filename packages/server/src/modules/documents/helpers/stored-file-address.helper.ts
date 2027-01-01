/**
 * Cloudinary serves every file over `http` as well, and its `http` address is what most rows hold.
 */
const WITHOUT_ENCRYPTION = /^http:(?=\/\/res\.cloudinary\.com\/)/i;

/**
 * The address at which to open or fetch a stored file. Always an encrypted one for a file that we
 * keep at Cloudinary, whichever address was recorded. Any other address stays as it is: somebody
 * may have typed it in, and the server behind it may know only `http`.
 */
export function storedFileAddress(recorded: string | null | undefined): string | null {
  return recorded?.replace(WITHOUT_ENCRYPTION, 'https:') ?? null;
}
