import { describe, expect, it } from 'vitest';
import { OCR_PROMPT } from '../anthropic.js';

describe('OCR_PROMPT', () => {
  it('reaches the model without indentation', () => {
    // The prompt used to go through `strip-indent`, which did nothing: its first line had no
    // indent, so every other line was sent with 24 leading spaces.
    for (const line of OCR_PROMPT.split('\n')) {
      expect(line).toBe(line.trimStart());
    }
  });

  it('asks for every field the parser reads', () => {
    for (const field of [
      'Document type',
      'Issuer and recipient details',
      'Monetary amounts',
      'Date and reference numbers',
      'Invoice number',
      'Allocation number',
      'Description or remarks',
      'INVOICE_RECEIPT',
      'Return only a JSON object',
    ]) {
      expect(OCR_PROMPT).toContain(field);
    }
  });
});
