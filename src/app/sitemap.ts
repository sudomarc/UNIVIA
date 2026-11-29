import type { MetadataRoute } from "next";

/** The root and login routes are private entry points, not public landing pages. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [];
}
