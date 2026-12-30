import { describe, expect, it } from 'vitest';
import { ToolInputError } from '../../errors/taxonomy.js';
import {
  extractFiles,
  FILE_MARKER,
  MAX_FILE_BYTES,
  MAX_FILES_PER_CALL,
  MAX_TOTAL_FILE_BYTES,
} from '../files.js';

/**
 * A file travels inside the variables as a `$file` marker and leaves them as a part of a
 * multipart request. What is checked here is what the server depends on: the path each upload
 * is mapped to, `null` in its place, the bytes as they were, and the limits.
 */

const base64Of = (content: string | Uint8Array) => Buffer.from(content).toString('base64');

/** A marker for a file of `bytes` bytes. */
const fileOf = (bytes: number, name = 'scan.pdf') => ({
  [FILE_MARKER]: { name, type: 'application/pdf', base64: base64Of(new Uint8Array(bytes).fill(7)) },
});

const marker = (file: unknown) => ({ [FILE_MARKER]: file });

const errorOf = (run: () => unknown): Error => {
  try {
    run();
  } catch (error) {
    return error as Error;
  }
  throw new Error('nothing was thrown');
};

describe('extractFiles', () => {
  it('returns variables that hold no file as they are, and no files', () => {
    const variables = {
      id: 'c1',
      filters: { tags: ['rent', null], range: { from: '2026-01-01', to: null } },
      amounts: [1, 2.5],
      flag: false,
    };

    expect(extractFiles(variables)).toEqual({ variables, files: [] });
    expect(extractFiles({})).toEqual({ variables: {}, files: [] });
  });

  it('takes a file out of the variables: null in its place, its bytes and where it goes', () => {
    const extracted = extractFiles({
      chargeId: 'c1',
      file: marker({
        name: 'invoice.pdf',
        type: 'application/pdf',
        base64: base64Of('%PDF-1.7 hello'),
      }),
    });

    expect(extracted.variables).toEqual({ chargeId: 'c1', file: null });
    expect(extracted.files).toEqual([
      {
        variablePath: 'variables.file',
        filename: 'invoice.pdf',
        contentType: 'application/pdf',
        content: Buffer.from('%PDF-1.7 hello'),
      },
    ]);
  });

  it('finds files inside lists and objects, in order, each under its own path', () => {
    const extracted = extractFiles({
      documents: [
        {
          file: marker({ name: 'a.pdf', type: 'application/pdf', base64: base64Of('first') }),
          note: 'keep me',
        },
        { file: marker({ name: 'b.png', type: 'image/png', base64: base64Of('second') }) },
      ],
      nested: {
        deeper: [
          [
            {
              attachment: marker({ name: 'c.txt', type: 'text/plain', base64: base64Of('third') }),
            },
          ],
        ],
      },
    });

    expect(extracted.variables).toEqual({
      documents: [{ file: null, note: 'keep me' }, { file: null }],
      nested: { deeper: [[{ attachment: null }]] },
    });
    expect(
      extracted.files.map(file => [
        file.variablePath,
        file.filename,
        Buffer.from(file.content).toString(),
      ]),
    ).toEqual([
      ['variables.documents.0.file', 'a.pdf', 'first'],
      ['variables.documents.1.file', 'b.png', 'second'],
      ['variables.nested.deeper.0.0.attachment', 'c.txt', 'third'],
    ]);
  });

  it('keeps the bytes exactly, whatever they are', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);

    const [file] = extractFiles({
      file: marker({ name: 'all-bytes.bin', base64: base64Of(bytes) }),
    }).files;

    expect(Buffer.from(file!.content).equals(Buffer.from(bytes))).toBe(true);
  });

  it('does not change the variables it was given', () => {
    const variables = { documents: [{ file: marker({ name: 'a.pdf', base64: base64Of('x') }) }] };
    const before = structuredClone(variables);

    extractFiles(variables);

    expect(variables).toEqual(before);
  });

  it('accepts base64 with line breaks, and base64 without its padding', () => {
    const wrapped = `${base64Of('a longer text, wrapped').slice(0, 10)}\r\n  ${base64Of('a longer text, wrapped').slice(10)}\n`;

    const { files } = extractFiles({
      wrapped: marker({ name: 'w.txt', base64: wrapped }),
      // "hi" is `aGk=`.
      unpadded: marker({ name: 'u.txt', base64: 'aGk' }),
    });

    expect(files.map(file => Buffer.from(file.content).toString())).toEqual([
      'a longer text, wrapped',
      'hi',
    ]);
  });

  it('trims the name and the type, and falls back to application/octet-stream', () => {
    const base64 = base64Of('x');
    const { files } = extractFiles({
      a: marker({ name: '  spaced.pdf ', type: ' application/pdf ', base64 }),
      b: marker({ name: 'no-type.bin', base64 }),
      c: marker({ name: 'blank-type.bin', type: '  ', base64 }),
      d: marker({ name: 'odd-type.bin', type: 7, base64 }),
    });

    expect(files.map(file => [file.filename, file.contentType])).toEqual([
      ['spaced.pdf', 'application/pdf'],
      ['no-type.bin', 'application/octet-stream'],
      ['blank-type.bin', 'application/octet-stream'],
      ['odd-type.bin', 'application/octet-stream'],
    ]);
  });

  it('cuts a file name at 255 characters', () => {
    const [file] = extractFiles({
      file: marker({ name: 'n'.repeat(300), base64: base64Of('x') }),
    }).files;

    expect(file!.filename).toBe('n'.repeat(255));
  });

  describe('refuses', () => {
    const SHAPE = `"${FILE_MARKER}" takes { "name": "invoice.pdf", "type": "application/pdf", "base64": "…" }.`;

    it('a marker with another key next to it', () => {
      const error = errorOf(() =>
        extractFiles({
          file: { [FILE_MARKER]: { name: 'a.pdf', base64: 'aGk=' }, description: 'x' },
        }),
      );

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(
        `variables.file: an object with "${FILE_MARKER}" must have no other key. Put the file where the Upload value goes.`,
      );
    });

    it.each<[string, unknown]>([
      ['a string', 'aGk='],
      ['null', null],
      ['a list', [{ name: 'a.pdf', base64: 'aGk=' }]],
      ['no name', { base64: 'aGk=' }],
      ['a blank name', { name: '   ', base64: 'aGk=' }],
      ['a name that is not text', { name: 7, base64: 'aGk=' }],
      ['no base64', { name: 'a.pdf', type: 'application/pdf' }],
      ['base64 that is not text', { name: 'a.pdf', base64: [97, 71] }],
    ])('a marker that is %s, showing the shape it takes', (_name, file) => {
      const error = errorOf(() =>
        extractFiles({ documents: [{ file: 'ok' }, { file: marker(file) }] }),
      );

      expect(error).toBeInstanceOf(ToolInputError);
      // The path says which of several files is the wrong one.
      expect(error.message).toBe(`variables.documents.1.file: ${SHAPE}`);
    });

    it.each<[string, string]>([
      ['empty', ''],
      ['only whitespace', ' \n '],
      ['not base64', 'not base64!'],
      ['a data URL', `data:application/pdf;base64,${base64Of('x')}`],
      ['base64url', 'a-_k'],
      ['one character too long', 'aGk=a'],
      ['padded three times', 'a==='],
      ['padded in the middle', 'aG=k'],
    ])('base64 that is %s', (_name, base64) => {
      const error = errorOf(() => extractFiles({ file: marker({ name: 'a.pdf', base64 }) }));

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe('variables.file: "base64" is not valid base64.');
    });
  });

  describe('limits', () => {
    it('takes a file of exactly the largest size', () => {
      const [file] = extractFiles({ file: fileOf(MAX_FILE_BYTES) }).files;

      expect(file!.content.byteLength).toBe(MAX_FILE_BYTES);
    });

    it('refuses a file one byte larger, and does not report it as the size of the limit', () => {
      const error = errorOf(() => extractFiles({ file: fileOf(MAX_FILE_BYTES + 1, 'big.pdf') }));

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(
        'variables.file: "big.pdf" is 257KB, over the 256KB a file sent through a tool call may be. ' +
          'Do not shrink or re-encode it: a stored document must keep its original quality. ' +
          'With a shell, upload a file from disk instead: createDocumentUploadTarget returns a curl command, ' +
          'and its fileUrl then attaches the file through batchUploadDocumentsFromUrls. ' +
          'Otherwise use a mutation that takes a URL, so the server fetches the file itself.',
      );
    });

    it('measures the file, not its base64', () => {
      // 200KB of bytes is 267KB of base64: under the limit by what counts.
      expect(extractFiles({ file: fileOf(200 * 1024) }).files).toHaveLength(1);
    });

    it('takes files that add up to exactly the total', () => {
      expect(MAX_TOTAL_FILE_BYTES).toBe(2 * MAX_FILE_BYTES);
      expect(
        extractFiles({ a: fileOf(MAX_FILE_BYTES), b: fileOf(MAX_FILE_BYTES) }).files,
      ).toHaveLength(2);
    });

    it('refuses files that add up to more than the total', () => {
      const error = errorOf(() =>
        extractFiles({ a: fileOf(MAX_FILE_BYTES), b: fileOf(MAX_FILE_BYTES), c: fileOf(1) }),
      );

      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(
        'The files of this call add up to more than 512KB. Send fewer per call. ' +
          'With a shell, upload a file from disk instead: createDocumentUploadTarget returns a curl command, ' +
          'and its fileUrl then attaches the file through batchUploadDocumentsFromUrls. ' +
          'Otherwise use a mutation that takes a URL, so the server fetches the file itself.',
      );
    });

    it('takes as many files as a call may carry, and refuses one more', () => {
      const files = (count: number) => ({ list: Array.from({ length: count }, () => fileOf(10)) });

      expect(extractFiles(files(MAX_FILES_PER_CALL)).files).toHaveLength(MAX_FILES_PER_CALL);

      const error = errorOf(() => extractFiles(files(MAX_FILES_PER_CALL + 1)));
      expect(error).toBeInstanceOf(ToolInputError);
      expect(error.message).toBe(`At most ${MAX_FILES_PER_CALL} files per call.`);
    });
  });
});
