import { createPrivateKey } from 'node:crypto';
import { z } from 'zod';

export const GreenInvoicePayloadSchema = z.object({
  id: z.string().trim().min(1),
  secret: z.string().trim().min(1),
});

export const DeelPayloadSchema = z.object({
  apiToken: z.string().trim().min(1),
});

function isPrivateKeyPem(value: string): boolean {
  try {
    return createPrivateKey({ key: value, format: 'pem' }).type === 'private';
  } catch {
    return false;
  }
}

/**
 * Oracle NetSuite, reached with OAuth 2.0 client credentials (machine to machine). The account holds
 * an integration record (its client ID) and a certificate we uploaded and mapped to an entity and a
 * role (its certificate ID). We sign each token request with the matching private key, so there is
 * no client secret to keep.
 */
export const NetSuitePayloadSchema = z.object({
  /** The NetSuite account ID, e.g. `1234567` or `1234567_SB1` for a sandbox */
  accountId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]+(?:_[A-Z0-9]+)?$/, 'Not a NetSuite account ID'),
  /** The client ID (consumer key) of the integration record */
  clientId: z.string().trim().min(1),
  /** The certificate ID NetSuite assigned under OAuth 2.0 Client Credentials Setup */
  certificateId: z.string().trim().min(1),
  /** The private key matching the uploaded certificate, PEM encoded (PKCS#8 or PKCS#1) */
  privateKey: z.string().trim().refine(isPrivateKeyPem, 'Not a PEM private key'),
});

export type GreenInvoicePayload = z.infer<typeof GreenInvoicePayloadSchema>;
export type DeelPayload = z.infer<typeof DeelPayloadSchema>;
export type NetSuitePayload = z.infer<typeof NetSuitePayloadSchema>;
