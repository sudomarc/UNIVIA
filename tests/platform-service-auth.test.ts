import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { NextRequest } from "next/server";
import { isServiceTokenValid } from "../src/lib/service-token.ts";
import { parsePlatformSchoolPatch } from "../src/lib/platform-school-validation.ts";

function requestWithAuthorization(authorization: string): NextRequest {
  return {
    headers: {
      get(name: string) {
        return name.toLowerCase() === "authorization" ? authorization : null;
      },
    },
  } as unknown as NextRequest;
}

test("admin service token requires a long exact Bearer credential and fails closed", () => {
  const previous = process.env.UNIVIA_ADMIN_SERVICE_TOKEN;
  try {
    process.env.UNIVIA_ADMIN_SERVICE_TOKEN = "s".repeat(32);
    assert.equal(isServiceTokenValid(requestWithAuthorization(`Bearer ${"s".repeat(32)}`)), true);
    assert.equal(isServiceTokenValid(requestWithAuthorization(`Bearer ${"s".repeat(31)}`)), false);
    assert.equal(isServiceTokenValid(requestWithAuthorization(`bearer ${"s".repeat(32)}`)), false);
    assert.equal(isServiceTokenValid(requestWithAuthorization(`Basic ${"s".repeat(32)}`)), false);

    process.env.UNIVIA_ADMIN_SERVICE_TOKEN = "too-short";
    assert.equal(isServiceTokenValid(requestWithAuthorization("Bearer too-short")), false);
    delete process.env.UNIVIA_ADMIN_SERVICE_TOKEN;
    assert.equal(isServiceTokenValid(requestWithAuthorization(`Bearer ${"s".repeat(32)}`)), false);
  } finally {
    if (previous === undefined) delete process.env.UNIVIA_ADMIN_SERVICE_TOKEN;
    else process.env.UNIVIA_ADMIN_SERVICE_TOKEN = previous;
  }
});

test("school patch accepts only a safe name and active/suspended status", () => {
  assert.deepEqual(parsePlatformSchoolPatch({ name: "  Institut Horizon  " }), {
    ok: true,
    value: { name: "Institut Horizon" },
  });
  assert.deepEqual(parsePlatformSchoolPatch({ status: "suspended" }), {
    ok: true,
    value: { status: "suspended" },
  });
  assert.deepEqual(parsePlatformSchoolPatch({ name: "Nouvelle école", status: "active" }), {
    ok: true,
    value: { name: "Nouvelle école", status: "active" },
  });
  assert.equal(parsePlatformSchoolPatch({ name: "x" }).ok, false);
  assert.equal(parsePlatformSchoolPatch({ status: "deleted" }).ok, false);
  assert.equal(parsePlatformSchoolPatch({ name: "Nom", slug: "nouveau-slug" }).ok, false);
  assert.equal(parsePlatformSchoolPatch({}).ok, false);
  assert.equal(parsePlatformSchoolPatch([]).ok, false);
});

test("service authorization is limited to the requested school/accounts endpoints", () => {
  const schools = readFileSync("src/app/api/platform/schools/route.ts", "utf8");
  const schoolItem = readFileSync("src/app/api/platform/schools/[schoolId]/route.ts", "utf8");
  const accounts = readFileSync("src/app/api/platform/accounts/route.ts", "utf8");
  const accountItem = readFileSync("src/app/api/platform/accounts/[userId]/route.ts", "utf8");

  assert.match(schools, /export async function GET[\s\S]*requirePlatformApiActor/);
  assert.match(schools, /export async function POST[\s\S]*requirePlatformApiActor/);
  assert.match(schoolItem, /export async function PATCH[\s\S]*requirePlatformApiActor/);
  assert.match(accounts, /export async function GET[\s\S]*requirePlatformApiActor/);
  assert.doesNotMatch(accountItem, /requirePlatformApiActor|isServiceTokenValid/);
  assert.match(schools, /actor_role:\s*guard\.actor\.role/);
  assert.match(schoolItem, /actor_role:\s*guard\.actor\.role/);
  assert.match(accounts, /actor_role:\s*guard\.actor\.role/);
  assert.doesNotMatch(schoolItem, /export async function DELETE/);
});
