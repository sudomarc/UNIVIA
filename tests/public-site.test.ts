import { test } from "node:test";
import assert from "node:assert/strict";
import { PUBLIC_SITE_URL, publicSiteUrl } from "../src/lib/public-site.ts";

test("the public canonical domain is consistent", () => {
  assert.equal(PUBLIC_SITE_URL, "https://univiaschool.vercel.app");
  assert.equal(publicSiteUrl("/"), "https://univiaschool.vercel.app/");
  assert.equal(publicSiteUrl("/robots.txt"), "https://univiaschool.vercel.app/robots.txt");
  assert.equal(publicSiteUrl("/sitemap.xml"), "https://univiaschool.vercel.app/sitemap.xml");
});

test("the obsolete domain is not used by public site helpers", () => {
  assert.doesNotMatch(publicSiteUrl(), /verify-check-one\.vercel\.app/);
});
