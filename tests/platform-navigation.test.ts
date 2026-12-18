import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  getCurrentPlatformNavigationItem,
  getPlatformNavigation,
  isPlatformNavigationItemActive,
} from "../src/lib/platform-navigation.ts";

test("platform navigation destinations all resolve to real App Router pages", () => {
  const navigation = getPlatformNavigation();
  assert.deepEqual(
    navigation.map((item) => item.href),
    ["/platform/schools", "/platform/establishments", "/platform/accounts", "/platform/plans", "/platform/operations", "/platform/activity"]
  );

  for (const item of navigation) {
    assert.equal(item.href.includes("#"), false);
    assert.ok(existsSync("src/app" + item.href + "/page.tsx"), "Missing page for " + item.href);
  }
});

test("platform routes share a server-side DEV-only layout guard", () => {
  const layout = readFileSync("src/app/platform/layout.tsx", "utf8");
  assert.ok(layout.includes("resolveSignedInAccount"));
  assert.ok(layout.includes('if (!account) redirect("/login")'));
  assert.ok(layout.includes('account.role !== "dev"'));
  assert.ok(layout.includes("redirect(accountHome(account))"));
});

test("platform shell uses the shared navigation and accessible current-page semantics", () => {
  const shell = readFileSync("src/components/platform/PlatformShell.tsx", "utf8");
  assert.ok(shell.includes("getPlatformNavigation()"));
  assert.ok(shell.includes("getCurrentPlatformNavigationItem(pathname)"));
  assert.ok(shell.includes('aria-label="Navigation Super Admin"'));
  assert.ok(shell.includes('aria-current={item.href === current.href ? "page" : undefined}'));
});

test("platform active-route matching does not let the overview steal nested routes", () => {
  assert.equal(isPlatformNavigationItemActive("/platform/schools", "/platform/schools"), true);
  assert.equal(isPlatformNavigationItemActive("/platform/schools/abc", "/platform/schools"), false);
  assert.equal(isPlatformNavigationItemActive("/platform/accounts/abc", "/platform/accounts"), true);
  assert.equal(isPlatformNavigationItemActive("/platform/activity/logs", "/platform/activity"), true);
  assert.equal(isPlatformNavigationItemActive("/platform/activity", "/platform/accounts"), false);
  assert.equal(getCurrentPlatformNavigationItem("/platform/activity/logs").href, "/platform/activity");
  assert.equal(getCurrentPlatformNavigationItem("/unknown").href, "/platform/schools");
});
