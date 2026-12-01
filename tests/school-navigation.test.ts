import test from "node:test";
import assert from "node:assert/strict";
import { getSchoolNavigation, isSchoolNavigationItemActive } from "../src/lib/school-navigation.ts";

test("school navigation uses distinct routes rather than anchors on one page", () => {
  const director = getSchoolNavigation("ucao", "director");
  assert.deepEqual(
    director.filter((item) => ["Élèves", "Classes & cours", "Présences", "Cartes QR"].includes(item.label))
      .map((item) => item.href),
    ["/ucao/students", "/ucao/classes", "/ucao/attendance", "/ucao/qr-cards"]
  );
  assert.ok(director.every((item) => !item.href.includes("#")));
});

test("school navigation respects each role's capabilities", () => {
  const accountant = getSchoolNavigation("ucao", "accountant");
  assert.deepEqual(accountant.map((item) => item.label), ["Vue générale", "Comptabilité", "Rapports"]);

  const registrar = getSchoolNavigation("ucao", "registrar");
  assert.ok(registrar.some((item) => item.label === "Cartes QR"));
  assert.ok(registrar.some((item) => item.label === "Élèves"));
  assert.ok(!registrar.some((item) => item.label === "Personnel"));

  const teacher = getSchoolNavigation("ucao", "teacher");
  assert.deepEqual(teacher.map((item) => item.label), ["Vue générale", "Mon espace pédagogique"]);
});

test("navigation highlights a page and its nested routes without hash state", () => {
  assert.equal(isSchoolNavigationItemActive("/ucao/students", "/ucao/students"), true);
  assert.equal(isSchoolNavigationItemActive("/ucao/students/new", "/ucao/students"), true);
  assert.equal(isSchoolNavigationItemActive("/ucao/attendance", "/ucao/students"), false);
});
