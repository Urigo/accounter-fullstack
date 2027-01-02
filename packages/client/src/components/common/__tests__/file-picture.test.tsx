import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FilePicture } from '../file-picture.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('FilePicture', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  const render = (src: string | null | undefined): void =>
    act(() => root.render(<FilePicture src={src} alt="Scan" fallback="No picture" />));
  const picture = () => container.querySelector('img');
  const pictureFails = (): void => act(() => void picture()!.dispatchEvent(new Event('error')));

  it('shows something else in place of a picture that does not load', () => {
    render('https://example.com/1.jpg');
    expect(picture()?.alt).toBe('Scan');
    expect(container.textContent).toBe('');
    pictureFails();
    expect(picture()).toBeNull();
    expect(container.textContent).toBe('No picture');
  });

  it('tries the next picture', () => {
    render('https://example.com/1.jpg');
    pictureFails();
    render('https://example.com/2.jpg');
    expect(picture()?.getAttribute('src')).toBe('https://example.com/2.jpg');
  });

  it.each([null, undefined, ''])('shows it also where the picture is %j', src => {
    render(src);
    expect(picture()).toBeNull();
    expect(container.textContent).toBe('No picture');
  });
});
