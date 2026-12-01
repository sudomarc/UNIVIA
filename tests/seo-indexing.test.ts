import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("the sitemap excludes the private application entry point", () => {
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /return\s*\[\s*\]/);
  assert.doesNotMatch(sitemap, /login|dashboard|platform|scanner|\/api\//i);
});

test("robots.txt references the current production domain and excludes API crawling", () => {
  const robots = read("src/app/robots.ts");
  assert.match(robots, /univiaschool\.vercel\.app/);
  assert.ok(robots.includes('sitemap: siteUrl + "/sitemap.xml"'));
  assert.match(robots, /disallow:\s*\["\/api\/"\]/);
});

test("operational and auth routes are not indexable", () => {
  const root = read("src/app/layout.tsx");
  assert.match(root, /index:\s*false/);
  assert.match(root, /follow:\s*false/);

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

test("the root route is a private login gateway, not a public homepage", () => {
  const home = read("src/app/page.tsx");
  assert.match(home, /index:\s*false/);
  assert.match(home, /follow:\s*false/);
  assert.match(home, /redirect\("\/login"\)/);
  assert.match(home, /resolveSignedInAccount\(accessToken, refreshToken\)/);
  assert.match(home, /redirect\(accountHome\(account\)\)/);
  assert.doesNotMatch(home, /canonical:\s*"\/"|index:\s*true|Super Admin|Platform Console/);
});
