
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isValidPlatformAccountName,
  isValidPlatformAccountPassword,
} from "../src/lib/platform-account-validation.ts";

test("platform account name is bounded", () => {
  assert.ok(isValidPlatformAccountName("Directeur UCAO"));
  assert.ok(!isValidPlatformAccountName(" "));
  assert.ok(!isValidPlatformAccountName("A".repeat(101)));
});

test("password reset requires 12 characters and at most 72 UTF-8 bytes", () => {
  assert.ok(isValidPlatformAccountPassword("LongSecurePass!26"));
  assert.ok(!isValidPlatformAccountPassword("short"));
  assert.ok(!isValidPlatformAccountPassword(" ".repeat(12)));
  assert.ok(!isValidPlatformAccountPassword("A".repeat(73)));
  assert.ok(!isValidPlatformAccountPassword("é".repeat(37)));
});
