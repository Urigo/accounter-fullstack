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
  it('sets resource to the resource identifier exactly', () => {
    const doc = buildProtectedResourceMetadata({
      resource: 'https://mcp.example.com/mcp',
      authorizationServers: ['https://tenant.auth0.com/'],
    });
    expect(doc.resource).toBe('https://mcp.example.com/mcp');
  });

  it('lists the authorization servers', () => {
    const doc = buildProtectedResourceMetadata({
      resource: 'https://mcp.example.com',
      authorizationServers: ['https://tenant.auth0.com/'],
    });
    expect(doc.authorization_servers).toEqual(['https://tenant.auth0.com/']);
  });

  it('declares header-only bearer methods (no query-param tokens)', () => {
    const doc = buildProtectedResourceMetadata({
      resource: 'https://mcp.example.com',
      authorizationServers: ['https://tenant.auth0.com/'],
    });
    expect(doc.bearer_methods_supported).toEqual(['header']);
  });

  it('names what a client can ask for, when that is known', () => {
    const doc = buildProtectedResourceMetadata({
      resource: 'https://mcp.example.com/mcp',
      authorizationServers: ['https://api.example.com'],
      scopes: ['accounter:read', 'accounter:write'],
    });
    expect(doc.scopes_supported).toEqual(['accounter:read', 'accounter:write']);
  });

  it('produces a stable document shape', () => {
    const doc = buildProtectedResourceMetadata({
      resource: 'https://mcp.example.com',
      authorizationServers: ['https://tenant.auth0.com/'],
    });
    expect(Object.keys(doc).sort()).toEqual([
      'authorization_servers',
      'bearer_methods_supported',
      'resource',
    ]);
  });

  it('copies the authorization servers (no shared reference)', () => {
    const servers = ['https://tenant.auth0.com/'];
    const doc = buildProtectedResourceMetadata({ resource: 'https://x', authorizationServers: servers });
    expect(doc.authorization_servers).not.toBe(servers);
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
