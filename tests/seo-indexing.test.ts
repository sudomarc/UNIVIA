import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("the sitemap contains only the public UNIVIA homepage", () => {
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /url:\s*siteUrl/);
  assert.match(sitemap, /univiaschool\.vercel\.app/);
  assert.doesNotMatch(sitemap, /login|dashboard|scanner|\/api\//i);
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

test("the homepage is canonical, indexable and declares truthful UNIVIA data", () => {
  const home = read("src/app/page.tsx");
  assert.match(home, /canonical:\s*"\/"/);
  assert.match(home, /index:\s*true/);
  assert.match(home, /https:\/\/univiaschool\.vercel\.app/);
  assert.match(home, /"@type":\s*"WebSite"/);
  assert.match(home, /name:\s*"UNIVIA"/);
});
