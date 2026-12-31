import { describe, expect, it } from 'vitest';
import { makeUUID, uuidV5 } from '../deterministic-uuid.js';

// Expected values come from Python's `uuid.uuid5`, an implementation independent of this one and
// of the `uuid` package it replaces. Every id a demo seed or a migration ever derived must stay the
// same, so these pin the exact bytes.
const URL_NAMESPACE = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
const DNS_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

describe('uuidV5', () => {
  it.each([
    ['legacy:abc', 'b4f105cd-a88c-5beb-b36b-d08560519b31'],
    ['business:ACME Ltd', '9e9b4832-a3b9-5234-9e51-700e203243f1'],
    ['tax-category:שכר', '28fcd44e-96b2-5bdc-8583-102f273a5391'],
    ['', '4ebd0208-8328-5d69-8c44-ec50939c0967'],
    [':::', '8708ba06-5f5e-5970-969b-f77c4ee9e491'],
    ['emoji:🧾', '5080bf49-a4b1-5319-b205-2fce363d430a'],
  ])('derives %j in the DNS namespace', (name, expected) => {
    expect(uuidV5(name, DNS_NAMESPACE)).toBe(expected);
  });

  it('uses the namespace it is given', () => {
    expect(uuidV5('https://example.com/', URL_NAMESPACE)).toBe(
      'dd2c1780-811a-5296-81c5-178a0ef488bc',
    );
  });

  it('accepts an upper-case namespace', () => {
    expect(uuidV5('legacy:abc', DNS_NAMESPACE.toUpperCase())).toBe(
      'b4f105cd-a88c-5beb-b36b-d08560519b31',
    );
  });
});

describe('makeUUID', () => {
  it('joins namespace and name with a colon', () => {
    expect(makeUUID('business', 'ACME Ltd')).toBe('9e9b4832-a3b9-5234-9e51-700e203243f1');
    expect(makeUUID('legacy', 'abc')).toBe('b4f105cd-a88c-5beb-b36b-d08560519b31');
  });
});
