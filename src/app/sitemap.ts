import type { MetadataRoute } from "next";
import { publicSiteUrl } from "@/lib/public-site";

/** Only the public landing page is indexed; authenticated workspaces are excluded. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: publicSiteUrl("/"),
      changeFrequency: "monthly",
      priority: 1,
    },
  ];
}
