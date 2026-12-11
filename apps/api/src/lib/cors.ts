/**
 * Origins allowed to call the API with credentials from another origin.
 * APP_URL is always allowed; add more (for example an Expo web dev server) in CORS_ALLOWED_ORIGINS, comma-separated.
 */
export function getAllowedCorsOrigins(): Set<string> {
  const origins = new Set<string>();
  const add = (value: string | undefined) => {
    if (!value) return;
    try {
      const url = new URL(value.trim());
      // Only web origins can be CORS origins; an app deep-link scheme such as bashabari:// is skipped.
      if (url.protocol === 'http:' || url.protocol === 'https:') origins.add(url.origin);
    } catch {
      // Ignore malformed entries
    }
  };
  add(process.env.APP_URL);
  for (const entry of (process.env.CORS_ALLOWED_ORIGINS || '').split(',')) {
    if (entry.trim()) add(entry);
  }
  return origins;
}
