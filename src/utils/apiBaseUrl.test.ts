import { describe, expect, it } from 'vitest';
import { resolveApiBaseUrl } from './apiBaseUrl';

describe('resolveApiBaseUrl', () => {
  it('uses the first-party API proxy on the production website even when a direct API override exists', () => {
    expect(resolveApiBaseUrl(
      'www.fabsattire.com',
      'https://www.fabsattire.com',
      'https://atelier-marketplace.onrender.com',
    )).toBe('https://www.fabsattire.com');
    expect(resolveApiBaseUrl(
      'fabsattire.com',
      'https://fabsattire.com',
      'https://atelier-marketplace.onrender.com/',
    )).toBe('https://fabsattire.com');
  });

  it('keeps explicit API overrides for local development and non-production deployments', () => {
    expect(resolveApiBaseUrl('localhost', 'http://localhost:3000', 'http://localhost:8787/'))
      .toBe('http://localhost:8787');
    expect(resolveApiBaseUrl('preview.example.com', 'https://preview.example.com', 'https://api.example.com/'))
      .toBe('https://api.example.com');
  });

  it('uses the local API by default and same-origin APIs elsewhere', () => {
    expect(resolveApiBaseUrl('127.0.0.1', 'http://127.0.0.1:3000')).toBe('http://localhost:8787');
    expect(resolveApiBaseUrl('preview.example.com', 'https://preview.example.com')).toBe('https://preview.example.com');
  });
});
