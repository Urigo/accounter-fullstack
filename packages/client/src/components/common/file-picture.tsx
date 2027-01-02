import { useState, type ComponentProps, type ReactNode } from 'react';

type Props = Omit<ComponentProps<'img'>, 'src' | 'onError'> & {
  src: string | null | undefined;
  /** What is shown where there is no picture, or where it does not load. */
  fallback: ReactNode;
};

/**
 * A picture of a page of a file. Some files have none, such as a PDF that is locked with a password,
 * and only the server finds that out. Then `fallback` takes its place, and not the broken picture of
 * the browser.
 */
export function FilePicture({ src, fallback, alt, ...props }: Props): ReactNode {
  const [broken, setBroken] = useState<string | null>(null);
  if (!src || src === broken) {
    return fallback;
  }
  return <img {...props} src={src} alt={alt} onError={() => setBroken(src)} />;
}
