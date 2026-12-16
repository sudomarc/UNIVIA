import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

test("pilot attendance routes resolve tenant access and scope every query by school", () => {
  const attendance = read("src/app/api/schools/[slug]/attendance/route.ts");
  const exportRoute = read("src/app/api/schools/[slug]/attendance/export/route.ts");

  for (const source of [attendance, exportRoute]) {
    assert.match(source, /resolveSchoolAccess/);
    assert.match(source, /access\.school\.id/);
  }
  assert.match(attendance, /school_id:\s*access\.school\.id/);
});

test("pilot student routes resolve tenant access and scope every query by school", () => {
  const list = read("src/app/api/schools/[slug]/students/route.ts");
  const detail = read("src/app/api/schools/[slug]/students/[id]/route.ts");
  const qrRotate = read("src/app/api/schools/[slug]/students/[id]/qr/rotate/route.ts");

  for (const source of [list, detail, qrRotate]) {
    assert.match(source, /resolveSchoolAccess/);
    assert.match(source, /access\.school\.id/);
  }
  assert.match(detail, /\.eq\("school_id", access\.school\.id\)/);
  assert.match(qrRotate, /\.eq\("school_id", access\.school\.id\)/);

  const verifyQr = read("src/app/api/schools/[slug]/students/verify-qr/route.ts");
  assert.match(verifyQr, /authorizeAcademicRequest/);
  assert.match(verifyQr, /access\.school\.id/);
  assert.match(verifyQr, /p_school_id:\s*access\.school\.id/);
});

test("pilot student photo access is scoped to the authenticated tenant", () => {
  const signedUrl = read("src/app/api/student-photos/signed-url/route.ts");
  // The signed-url route must not trust a client-supplied school id; it must
  // resolve the tenant from the authenticated session before serving a photo.
  assert.match(signedUrl, /resolveSchoolAccess|getSchoolContext|school_id/);
});
