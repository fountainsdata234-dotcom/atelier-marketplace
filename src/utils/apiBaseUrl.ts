const firstPartySiteHosts = new Set(['fabsattire.com', 'www.fabsattire.com']);
const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function resolveApiBaseUrl(hostname: string, origin: string, configuredUrl?: string): string {
  const normalizedHostname = hostname.toLowerCase();
  if (firstPartySiteHosts.has(normalizedHostname)) return origin;

  const configuredBaseUrl = configuredUrl?.trim().replace(/\/+$/, '');
  if (configuredBaseUrl) return configuredBaseUrl;

  if (localHosts.has(normalizedHostname)) return 'http://localhost:8787';
  return origin;
}
