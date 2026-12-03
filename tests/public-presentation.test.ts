import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = readFileSync("src/app/page.tsx", "utf8");

test("anonymous visitors are sent to the login form, not a public landing page", () => {
  assert.match(root, /if \(!accessToken && !refreshToken\) redirect\("\/login"\)/);
  assert.doesNotMatch(root, /PublicLanding|components\/landing/);
});

test("signed-in accounts keep role-based routing and invalid sessions return to login", () => {
  assert.match(root, /resolveSignedInAccount\(accessToken, refreshToken\)/);
  assert.match(root, /redirect\(accountHome\(account\)\)/);
  assert.match(root, /redirect\("\/login"\)/);
});
