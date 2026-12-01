import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("the sitemap contains only the public homepage", () => {
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /publicSiteUrl\("\//);
  assert.doesNotMatch(sitemap, /login|dashboard|platform|scanner|\/api\//i);
  assert.equal((sitemap.match(/url:/g) ?? []).length, 1);
});

test("robots.txt references the verified production domain and excludes API crawling", () => {
  const robots = read("src/app/robots.ts");
  assert.doesNotMatch(robots, /verify-check-one\.vercel\.app/);
  assert.match(robots, /publicSiteUrl\("\/sitemap\.xml"/);
  assert.match(robots, /disallow:\s*\["\/api\/?"\]/);
});

test("operational and auth routes are not indexable", () => {
  const rootLayout = read("src/app/layout.tsx");
  assert.match(rootLayout, /index:\s*false/);
  assert.match(rootLayout, /follow:\s*false/);

  for (const path of [
    "src/app/login/page.tsx",
    "src/app/dashboard/page.tsx",
    "src/app/auth/complete/page.tsx",
  ]) {
    assert.match(read(path), /index:\s*false/);
    assert.match(read(path), /follow:\s*false/);
  }

  assert.match(read("public/scanner/index.html"), /name="robots" content="noindex,nofollow"/);
});

test("the root route serves the public homepage to anonymous visitors and preserves account routing", () => {
  const home = read("src/app/page.tsx");
  assert.match(home, /index:\s*true/);
  assert.match(home, /follow:\s*true/);
  assert.match(home, /canonical:\s*"\//);
  assert.match(home, /openGraph:\s*\{/);
  assert.match(home, /twitter:\s*\{/);
  assert.match(home, /if \(!accessToken && !refreshToken\) return <PublicLanding \/>/);
  assert.match(home, /resolveSignedInAccount\(accessToken, refreshToken\)/);
  assert.match(home, /redirect\(accountHome\(account\)\)/);
  assert.doesNotMatch(home, /redirect\("\/login"\)[\s\S]*if \(!accessToken && !refreshToken\)/);
});

test("the landing declares factual WebSite JSON-LD without invented statistics or testimonials", () => {
  const landing = read("src/components/landing/PublicLanding.tsx");
  assert.match(landing, /application\/ld\+json/);
  assert.match(landing, /"@type": "WebSite"/);
  assert.match(landing, /url: publicSiteUrl\("\/"/);
  assert.doesNotMatch(landing, /aggregateRating|review|ratingValue|Mamadou Diallo/);
});

