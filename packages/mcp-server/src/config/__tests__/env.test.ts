import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnvValidationError, loadEnv, parseEnv } from '../env.js';

const validEnv: NodeJS.ProcessEnv = {
  MCP_PUBLIC_BASE_URL: 'https://mcp.example.com',
  AUTH_PUBLIC_URL: 'https://api.example.com',
  MCP_SERVER_SECRET: 'a-secret-of-at-least-32-characters',
  GRAPHQL_UPSTREAM_URL: 'http://localhost:4000/graphql',
};

describe('parseEnv — valid configuration', () => {
  it('parses required vars and applies secure defaults', () => {
    const config = parseEnv(validEnv);

    expect(config.server.port).toBe(3100);
    expect(config.server.enabled).toBe(true);
    expect(config.server.toolAllowlist).toEqual([]);
    // Writes are off unless an operator opts in, so upgrading a running
    // deployment never silently grants the model write access.
    expect(config.server.writeToolsEnabled).toBe(false);
    expect(config.auth).toEqual({
      issuerUrl: 'https://api.example.com',
      jwksUrl: 'https://api.example.com/oauth/jwks',
      serverSecret: 'a-secret-of-at-least-32-characters',
    });
    expect(config.upstream.graphqlUrl).toBe('http://localhost:4000/graphql');
    expect(config.upstream.timeoutMs).toBe(10_000);
    expect(config.rateLimit.raw).toBe('');
  });

  it('strips the trailing slash from the public base url', () => {
    const config = parseEnv({ ...validEnv, MCP_PUBLIC_BASE_URL: 'https://mcp.example.com/' });
    expect(config.server.publicBaseUrl).toBe('https://mcp.example.com');
  });

  it('writes the issuer as the API does, whatever follows the host', () => {
    // Another spelling would refuse every token: the `iss` of a token is compared as text.
    const config = parseEnv({ ...validEnv, AUTH_PUBLIC_URL: 'https://API.example.com/' });
    expect(config.auth.issuerUrl).toBe('https://api.example.com');
  });

  it('coerces numeric vars and parses the tool allowlist', () => {
    const config = parseEnv({
      ...validEnv,
      MCP_SERVER_PORT: '8080',
      GRAPHQL_UPSTREAM_TIMEOUT_MS: '2500',
      MCP_TOOL_ALLOWLIST: 'charges_search, tags_lookup ,',
    });
    expect(config.server.port).toBe(8080);
    expect(config.upstream.timeoutMs).toBe(2500);
    expect(config.server.toolAllowlist).toEqual(['charges_search', 'tags_lookup']);
  });

  it('treats empty strings as unset and falls back to defaults', () => {
    const config = parseEnv({
      ...validEnv,
      MCP_SERVER_PORT: '',
      MCP_ENABLED: '',
      MCP_TOOL_ALLOWLIST: '',
    });
    expect(config.server.port).toBe(3100);
    expect(config.server.enabled).toBe(true);
    expect(config.server.toolAllowlist).toEqual([]);
  });

  it('supports disabling the server via MCP_ENABLED=0', () => {
    const config = parseEnv({ ...validEnv, MCP_ENABLED: '0' });
    expect(config.server.enabled).toBe(false);
  });
});

describe('parseEnv — invalid configuration', () => {
  it('throws when a required var is missing', () => {
    const { MCP_PUBLIC_BASE_URL: _omitted, ...rest } = validEnv;
    expect(() => parseEnv(rest)).toThrow(EnvValidationError);
  });

  it('reports every missing required var in the error', () => {
    try {
      parseEnv({});
      expect.unreachable('expected parseEnv to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const report = (error as EnvValidationError).report;
      expect(report).toContain('MCP_PUBLIC_BASE_URL');
      expect(report).toContain('AUTH_PUBLIC_URL');
      expect(report).toContain('MCP_SERVER_SECRET');
      expect(report).toContain('GRAPHQL_UPSTREAM_URL');
    }
  });

  it('rejects a malformed URL', () => {
    expect(() => parseEnv({ ...validEnv, GRAPHQL_UPSTREAM_URL: 'not-a-url' })).toThrow(
      EnvValidationError,
    );
  });

  it('rejects a non-numeric port', () => {
    expect(() => parseEnv({ ...validEnv, MCP_SERVER_PORT: 'abc' })).toThrow(EnvValidationError);
  });

  it('rejects an out-of-range port', () => {
    expect(() => parseEnv({ ...validEnv, MCP_SERVER_PORT: '70000' })).toThrow(EnvValidationError);
  });

});

describe('parseEnv — where people sign in', () => {
  it.each([
    ['no address', { AUTH_PUBLIC_URL: undefined }],
    ['an empty address', { AUTH_PUBLIC_URL: '' }],
    ['no secret', { MCP_SERVER_SECRET: undefined }],
    ['an empty secret', { MCP_SERVER_SECRET: '' }],
    ['a short secret', { MCP_SERVER_SECRET: 'short' }],
  ])('refuses %s', (_what, vars) => {
    expect(() => parseEnv({ ...validEnv, ...vars })).toThrow(EnvValidationError);
  });

  it('ignores what a server that used Auth0 may still have set', () => {
    const left = { AUTH0_ISSUER_URL: 'https://tenant.auth0.com/', AUTH0_AUDIENCE: 'an-audience' };
    expect(parseEnv({ ...validEnv, ...left })).toEqual(parseEnv(validEnv));
  });
});

describe('parseEnv — OpenTelemetry configuration', () => {
  it('defaults the deployment environment to the source NODE_ENV, then development', () => {
    expect(parseEnv(validEnv).otel.deploymentEnv).toBe('development');
    expect(parseEnv({ ...validEnv, NODE_ENV: 'production' }).otel.deploymentEnv).toBe('production');
    expect(
      parseEnv({ ...validEnv, NODE_ENV: 'production', OTEL_DEPLOYMENT_ENV: 'staging' }).otel
        .deploymentEnv,
    ).toBe('staging');
  });

  it('defaults OTEL to disabled with the MCP service identity', () => {
    const config = parseEnv(validEnv);
    expect(config.otel.enabled).toBe(false);
    expect(config.otel.serviceName).toBe('accounter-mcp-server');
    expect(config.otel.serviceNamespace).toBe('accounter');
    expect(config.otel.tracesSampler).toBe('always_on');
    expect(config.otel.exporterEndpoint).toBeUndefined();
    expect(config.otel.tracesSamplerArg).toBeUndefined();
    expect(config.otel.startupStrict).toBe(false);
  });

  it('requires an exporter endpoint when OTEL is enabled', () => {
    expect(() => parseEnv({ ...validEnv, OTEL_ENABLED: '1' })).toThrow(EnvValidationError);
  });

  it('parses an enabled configuration', () => {
    const config = parseEnv({
      ...validEnv,
      OTEL_ENABLED: '1',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318/v1/traces',
      OTEL_EXPORTER_OTLP_HEADERS: 'x-api-key=secret',
      OTEL_SERVICE_NAME: 'mcp-prod',
      OTEL_STARTUP_STRICT: 'true',
    });
    expect(config.otel.enabled).toBe(true);
    expect(config.otel.exporterEndpoint).toBe('http://localhost:4318/v1/traces');
    expect(config.otel.exporterHeaders).toBe('x-api-key=secret');
    expect(config.otel.serviceName).toBe('mcp-prod');
    expect(config.otel.startupStrict).toBe(true);
  });

  it('requires a valid ratio arg for ratio-based samplers', () => {
    expect(() =>
      parseEnv({
        ...validEnv,
        OTEL_ENABLED: '1',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318/v1/traces',
        OTEL_TRACES_SAMPLER: 'parentbased_traceidratio',
      }),
    ).toThrow(EnvValidationError);

    expect(() =>
      parseEnv({
        ...validEnv,
        OTEL_ENABLED: '1',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318/v1/traces',
        OTEL_TRACES_SAMPLER: 'traceidratio',
        OTEL_TRACES_SAMPLER_ARG: '2',
      }),
    ).toThrow(EnvValidationError);
  });

  it('coerces a valid ratio sampler arg to a number', () => {
    const config = parseEnv({
      ...validEnv,
      OTEL_ENABLED: '1',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318/v1/traces',
      OTEL_TRACES_SAMPLER: 'parentbased_traceidratio',
      OTEL_TRACES_SAMPLER_ARG: '0.25',
    });
    expect(config.otel.tracesSampler).toBe('parentbased_traceidratio');
    expect(config.otel.tracesSamplerArg).toBe(0.25);
  });
});

describe('loadEnv — fail-fast startup', () => {
  // Point the loader at a nonexistent file so no real .env leaks into the source.
  const missingEnvFile = resolve(tmpdir(), 'accounter-mcp-nonexistent.env');
  const originalTestEnvFile = process.env.TEST_ENV_FILE;

  afterEach(() => {
    if (originalTestEnvFile === undefined) {
      delete process.env.TEST_ENV_FILE;
    } else {
      process.env.TEST_ENV_FILE = originalTestEnvFile;
    }
    vi.restoreAllMocks();
  });

  it('reports the invalid variables and exits the process', () => {
    process.env.TEST_ENV_FILE = missingEnvFile;
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`process.exit:${code}`);
    }) as never);
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => loadEnv({})).toThrow('process.exit:1');
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(errorLog.mock.calls[0]?.[0])).toContain('Invalid environment variables');
  });

  it('takes the OTEL deployment default from a NODE_ENV the env file supplies', () => {
    const envFile = resolve(tmpdir(), `accounter-mcp-node-env-${process.pid}.env`);
    writeFileSync(
      envFile,
      Object.entries({ ...validEnv, NODE_ENV: 'production' })
        .map(([key, value]) => `${key}=${value}`)
        .join('\n'),
    );
    process.env.TEST_ENV_FILE = envFile;
    try {
      expect(loadEnv({}).otel.deploymentEnv).toBe('production');
    } finally {
      rmSync(envFile, { force: true });
    }
  });

  it('returns a validated config for a valid source without exiting', () => {
    process.env.TEST_ENV_FILE = missingEnvFile;
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('process.exit called unexpectedly');
    }) as never);

    const config = loadEnv({ ...validEnv });
    expect(config.server.port).toBe(3100);
    expect(config.upstream.graphqlUrl).toBe('http://localhost:4000/graphql');
    expect(exit).not.toHaveBeenCalled();
  });
});

describe('parseEnv — MCP_ENABLE_WRITE_TOOLS', () => {
  it('enables write tools only for the literal "1"', () => {
    expect(parseEnv({ ...validEnv, MCP_ENABLE_WRITE_TOOLS: '1' }).server.writeToolsEnabled).toBe(
      true,
    );
    expect(parseEnv({ ...validEnv, MCP_ENABLE_WRITE_TOOLS: '0' }).server.writeToolsEnabled).toBe(
      false,
    );
  });

  it('treats an empty value as unset (writes off)', () => {
    expect(parseEnv({ ...validEnv, MCP_ENABLE_WRITE_TOOLS: '' }).server.writeToolsEnabled).toBe(
      false,
    );
  });

  it.each(['true', 'yes', 'on', '2'])('rejects the ambiguous value %s', value => {
    // A value like "true" must fail loudly rather than being read as off — an
    // operator who meant to enable writes should not be silently ignored.
    expect(() => parseEnv({ ...validEnv, MCP_ENABLE_WRITE_TOOLS: value })).toThrow();
  });
});
