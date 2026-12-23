import { describe, expect, it } from 'vitest';
import { describeAppEnvironment } from '../app-environment.js';

describe('describeAppEnvironment', () => {
  it('marks a local API, whatever the build mode', () => {
    expect(describeAppEnvironment('http://localhost:4000/graphql', 'development')?.label).toBe(
      'LOCAL',
    );
    expect(describeAppEnvironment('http://127.0.0.1:4000/graphql', 'production')?.label).toBe(
      'LOCAL',
    );
  });

  it('marks staging by its API host or its build mode', () => {
    expect(
      describeAppEnvironment('https://accounter-staging.onrender.com/graphql', 'production')?.label,
    ).toBe('STAGING');
    expect(describeAppEnvironment('https://api.example.com/graphql', 'staging')?.label).toBe(
      'STAGING',
    );
  });

  it('shows nothing for a production build against a deployed API', () => {
    expect(describeAppEnvironment('https://accounter.onrender.com/graphql', 'production')).toBeNull();
  });

  it('marks any other build as a preview', () => {
    expect(describeAppEnvironment('https://pr-12.example.com/graphql', 'development')?.label).toBe(
      'PREVIEW',
    );
  });
});
