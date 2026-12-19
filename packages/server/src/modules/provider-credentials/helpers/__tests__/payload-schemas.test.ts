import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DeelPayloadSchema,
  GreenInvoicePayloadSchema,
  NetSuitePayloadSchema,
} from '../payload-schemas.js';

describe('GreenInvoicePayloadSchema', () => {
  it('rejects an empty object', () => {
    expect(GreenInvoicePayloadSchema.safeParse({}).success).toBe(false);
  });

  it('rejects when id is empty string', () => {
    expect(GreenInvoicePayloadSchema.safeParse({ id: '', secret: 'sec' }).success).toBe(false);
  });

  it('rejects when secret is missing', () => {
    expect(GreenInvoicePayloadSchema.safeParse({ id: 'x' }).success).toBe(false);
  });

  it('rejects when secret is empty string', () => {
    expect(GreenInvoicePayloadSchema.safeParse({ id: 'x', secret: '' }).success).toBe(false);
  });

  it('accepts a valid payload', () => {
    expect(GreenInvoicePayloadSchema.safeParse({ id: 'my-id', secret: 'my-secret' }).success).toBe(
      true,
    );
  });
});

describe('DeelPayloadSchema', () => {
  it('rejects an empty object', () => {
    expect(DeelPayloadSchema.safeParse({}).success).toBe(false);
  });

  it('rejects when apiToken is empty string', () => {
    expect(DeelPayloadSchema.safeParse({ apiToken: '' }).success).toBe(false);
  });

  it('accepts a valid payload', () => {
    expect(DeelPayloadSchema.safeParse({ apiToken: 'my-token' }).success).toBe(true);
  });
});

describe('NetSuitePayloadSchema', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const valid = {
    accountId: '1234567_sb1',
    clientId: 'client-id',
    certificateId: 'certificate-id',
    privateKey: `\n${privateKey}\n`,
  };

  it('accepts a valid payload, normalizing the account ID and trimming the key', () => {
    const result = NetSuitePayloadSchema.safeParse(valid);
    expect(result.success).toBe(true);
    expect(result.data?.accountId).toBe('1234567_SB1');
    expect(result.data?.privateKey.startsWith('-----BEGIN PRIVATE KEY-----')).toBe(true);
  });

  it('rejects an account ID that is not one', () => {
    expect(NetSuitePayloadSchema.safeParse({ ...valid, accountId: 'acme.netsuite.com' }).success).toBe(
      false,
    );
  });

  it('rejects a public key or certificate in place of the private key', () => {
    expect(NetSuitePayloadSchema.safeParse({ ...valid, privateKey: publicKey }).success).toBe(false);
    expect(NetSuitePayloadSchema.safeParse({ ...valid, privateKey: 'not a key' }).success).toBe(false);
  });

  it('rejects missing ids', () => {
    expect(NetSuitePayloadSchema.safeParse({ ...valid, clientId: ' ' }).success).toBe(false);
    expect(NetSuitePayloadSchema.safeParse({ ...valid, certificateId: '' }).success).toBe(false);
  });
});
