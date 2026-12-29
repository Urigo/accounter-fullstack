import { describe, expect, it } from 'vitest';
import {
  buildProtectedResourceMetadata,
  MCP_RESOURCE_PATH,
  PROTECTED_RESOURCE_METADATA_PATH,
  protectedResourceMetadataPath,
  protectedResourceMetadataUrl,
  protectedResourceUrl,
} from '../metadata.js';

describe('buildProtectedResourceMetadata', () => {
  it('names the resource, who signs people in for it, and what a client can ask for there', () => {
    expect(
      buildProtectedResourceMetadata({
        resource: 'https://mcp.example.com/mcp',
        authorizationServer: 'https://api.example.com',
      }),
    ).toEqual({
      resource: 'https://mcp.example.com/mcp',
      authorization_servers: ['https://api.example.com'],
      scopes_supported: ['accounter:read', 'accounter:write'],
      // No query-param tokens.
      bearer_methods_supported: ['header'],
    });
  });
});

describe('protectedResourceUrl', () => {
  it('appends the MCP path to the public origin', () => {
    expect(protectedResourceUrl('https://mcp.example.com')).toBe(
      `https://mcp.example.com${MCP_RESOURCE_PATH}`,
    );
  });

  it('normalizes a trailing slash on the base URL', () => {
    expect(protectedResourceUrl('https://mcp.example.com/')).toBe(
      `https://mcp.example.com${MCP_RESOURCE_PATH}`,
    );
  });

  it('accepts another resource path', () => {
    expect(protectedResourceUrl('https://mcp.example.com', '/custom')).toBe(
      'https://mcp.example.com/custom',
    );
  });
});

describe('protectedResourceMetadataPath', () => {
  it('appends the resource path to the well-known root', () => {
    expect(protectedResourceMetadataPath()).toBe(
      `${PROTECTED_RESOURCE_METADATA_PATH}${MCP_RESOURCE_PATH}`,
    );
  });

  it('returns the root well-known path when the resource has no path', () => {
    expect(protectedResourceMetadataPath('')).toBe(PROTECTED_RESOURCE_METADATA_PATH);
  });
});

describe('protectedResourceMetadataUrl', () => {
  it('joins the public base URL with the path-suffixed well-known path', () => {
    expect(protectedResourceMetadataUrl('https://mcp.example.com')).toBe(
      `https://mcp.example.com${PROTECTED_RESOURCE_METADATA_PATH}${MCP_RESOURCE_PATH}`,
    );
  });

  it('normalizes a trailing slash on the base URL', () => {
    expect(protectedResourceMetadataUrl('https://mcp.example.com/')).toBe(
      `https://mcp.example.com${PROTECTED_RESOURCE_METADATA_PATH}${MCP_RESOURCE_PATH}`,
    );
  });
});
