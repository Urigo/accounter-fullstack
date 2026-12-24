export const writeToClipboard = (text: string): void => {
  navigator.clipboard.writeText(text).catch((error: unknown) => {
    console.error('Copying to the clipboard failed:', error);
  });
};
