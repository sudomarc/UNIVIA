import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("the sitemap contains no public pages for the authenticated application", () => {
  const sitemap = read("src/app/sitemap.ts");
  assert.match(sitemap, /return \[\]/);
  assert.doesNotMatch(sitemap, /url:/);
});

test("robots.txt blocks crawling of the authenticated application", () => {
  const robots = read("src/app/robots.ts");
  assert.match(robots, /univiaschool\.vercel\.app/);
  assert.ok(robots.includes('sitemap: siteUrl + "/sitemap.xml"'));
  assert.match(robots, /disallow:\s*\["\/"\]/);
});

test("operational and auth routes are not indexable", () => {
  const rootLayout = read("src/app/layout.tsx");
  assert.match(rootLayout, /index:\s*false/);
  assert.match(rootLayout, /follow:\s*false/);

  for (const path of [
    "src/app/page.tsx",
    "src/app/login/page.tsx",
    "src/app/dashboard/page.tsx",
    "src/app/auth/complete/page.tsx",
  ]) {
    assert.match(read(path), /index:\s*false/);
    assert.match(read(path), /follow:\s*false/);
  }

  assert.match(read("public/scanner/index.html"), /name="robots" content="noindex,nofollow"/);
});
