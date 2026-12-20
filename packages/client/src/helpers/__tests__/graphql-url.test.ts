import { describe, expect, it } from 'vitest';
import { graphqlUrlFor } from '../graphql-url.js';

describe('graphqlUrlFor', () => {
  it('uses the configured URL, trimmed, in any mode', () => {
    expect(graphqlUrlFor(' https://api.example.test/graphql ', 'production')).toBe(
      'https://api.example.test/graphql',
    );
  });

  it.each([
    ['production', 'https://accounter.onrender.com/graphql'],
    ['staging', 'https://accounter-staging.onrender.com/graphql'],
    ['development', 'http://localhost:4000/graphql'],
  ])('falls back to the %s default when nothing is configured', (mode, url) => {
    expect(graphqlUrlFor(undefined, mode)).toBe(url);
    expect(graphqlUrlFor('  ', mode)).toBe(url);
  });
});
