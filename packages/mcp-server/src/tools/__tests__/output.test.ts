import { describe, expect, it } from 'vitest';
import { mirroredResult } from '../output.js';

describe('mirroredResult', () => {
  /**
   * `structuredContent` is the field a client may ignore; a `content` text block is the one a
   * model is guaranteed to read. The payload has to be in both.
   */
  it('puts the payload in the text a model reads and in the structured content', () => {
    const result = mirroredResult('Not found.', { code: 'VALIDATION_ERROR', id: 'row-1' });

    expect(result.content).toHaveLength(2);
    expect(result.content[0].text).toBe('Not found.');
    expect(JSON.parse(result.content[1].text)).toEqual(result.structuredContent);
    expect(result.content[1].text).toContain('row-1');
  });
});
