import type { MetadataRoute } from "next";

/** UNIVIA is an authenticated application; its routes are not public search pages. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [];
}
