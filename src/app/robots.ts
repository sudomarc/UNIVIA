import type { MetadataRoute } from "next";

const siteUrl = "https://univiaschool.vercel.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      disallow: ["/"],
    },
    sitemap: siteUrl + "/sitemap.xml",
  };
}
