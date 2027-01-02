import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

/** Jeton de service admin Carbone : temps constant, absent = inactif. */
export function isServiceTokenValid(request: NextRequest): boolean {
  const expected = process.env.UNIVIA_ADMIN_SERVICE_TOKEN ?? "";
  if (expected.length < 32) return false;
  const header = request.headers.get("authorization") ?? "";
  const candidate = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!candidate) return false;
  const a = createHash("sha256").update(candidate).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
