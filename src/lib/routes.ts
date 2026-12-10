export function routePath(path: string): string {
  if (!import.meta.env.PROD) return path;
  const [rawPath, query = ''] = path.split('?');
  const clean = rawPath.replace(/\/+$/, '');
  const resolved =
    !clean || clean === '/'
      ? '/index.html'
      : clean.endsWith('.html')
        ? clean
        : `${clean}/index.html`;
  return query ? `${resolved}?${query}` : resolved;
}
