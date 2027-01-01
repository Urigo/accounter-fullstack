/** Resolves to whether it was copied: a browser can refuse. */
export const writeToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (error) {
    console.error('Copying to the clipboard failed:', error);
    return false;
  }
};
