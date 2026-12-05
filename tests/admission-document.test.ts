import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_ADMISSION_DOCUMENT_SIZE,
  admissionDocumentExtension,
  detectAdmissionDocumentMimeType,
  isValidAdmissionDocumentContent,
} from "../src/lib/admission-document.ts";

const bytes = (...values: number[]) => new Uint8Array(values);

const PDF = bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50);
const DOC = bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const DOCX = bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00);

test("admission document MIME detection recognizes the allow-listed formats", () => {
  assert.equal(detectAdmissionDocumentMimeType(PDF), "application/pdf");
  assert.equal(detectAdmissionDocumentMimeType(JPEG), "image/jpeg");
  assert.equal(detectAdmissionDocumentMimeType(PNG), "image/png");
  assert.equal(detectAdmissionDocumentMimeType(WEBP), "image/webp");
  assert.equal(detectAdmissionDocumentMimeType(DOC), "application/msword");
  assert.equal(
    detectAdmissionDocumentMimeType(DOCX),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );
});

test("admission document validation rejects spoofed MIME types and unknown content", () => {
  assert.ok(isValidAdmissionDocumentContent(PDF, "application/pdf"));
  assert.ok(!isValidAdmissionDocumentContent(PDF, "image/png"));
  assert.ok(!isValidAdmissionDocumentContent(PNG, "application/pdf"));
  assert.ok(!isValidAdmissionDocumentContent(bytes(0x4d, 0x5a), "application/pdf"));
  assert.ok(!isValidAdmissionDocumentContent(PDF, "application/zip"));
});

test("admission document extensions are derived from the validated MIME type", () => {
  assert.equal(admissionDocumentExtension("application/pdf"), "pdf");
  assert.equal(admissionDocumentExtension("image/jpeg"), "jpg");
  assert.equal(admissionDocumentExtension("image/png"), "png");
  assert.equal(admissionDocumentExtension("image/webp"), "webp");
  assert.equal(admissionDocumentExtension("application/msword"), "doc");
  assert.equal(
    admissionDocumentExtension("application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    "docx"
  );
  assert.equal(admissionDocumentExtension("text/plain"), "bin");
});

test("the admitted document size ceiling stays at 10 MiB", () => {
  assert.equal(MAX_ADMISSION_DOCUMENT_SIZE, 10 * 1024 * 1024);
});
