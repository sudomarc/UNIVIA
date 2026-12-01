export const PUBLIC_SITE_URL = "https://univiaschool.vercel.app";

export function publicSiteUrl(path = "/"): string {
  if (!path.startsWith("/")) return `${PUBLIC_SITE_URL}/${path}`;
  return `${PUBLIC_SITE_URL}${path}`;
}
