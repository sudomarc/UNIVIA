const SCHOOL_ROUTES: Record<string, string> = {
  "/api/scan/context": "/scan/context",
  "/api/scan": "/scan",
  "/api/dashboard": "/scan/dashboard",
};

export function schoolScopedApiPath(path: string, slug: string | null): string {
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return path;

  const queryIndex = path.search(/[?#]/);
  const pathname = queryIndex < 0 ? path : path.slice(0, queryIndex);
  const suffix = queryIndex < 0 ? "" : path.slice(queryIndex);
  const route = SCHOOL_ROUTES[pathname];

  return route
    ? \`/api/schools/\${encodeURIComponent(slug)}\${route}\${suffix}\`
    : path;
}
