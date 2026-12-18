/** Resolve bundled files under both local hosting and a GitHub Pages project path. */
export function assetUrl(path: string, base = import.meta.env?.BASE_URL ?? '/') {
  return (base.endsWith('/') ? base : base + '/') + path.replace(/^\/+/, '');
}
