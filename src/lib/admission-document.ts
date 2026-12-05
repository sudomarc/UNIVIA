/**
 * Server-side validation of candidate document uploads.
 *
 * The browser-provided MIME type is untrusted. We only accept a small set of
 * formats and additionally require the file signature (magic bytes) to match
 * the declared type before anything reaches Storage.
 */

export const MAX_ADMISSION_DOCUMENT_SIZE = 10 * 1024 * 1024;

export const ALLOWED_ADMISSION_DOCUMENT_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const EXTENSION_BY_MIME_TYPE: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

/** Return the detected content family, or null when it is not allow-listed. */
export function detectAdmissionDocumentMimeType(bytes: Uint8Array): string | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "application/pdf"; // %PDF-
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return "application/msword";
  }
  // DOCX is a ZIP container. The MIME type cannot be distinguished from a
  // generic ZIP by magic bytes alone, so the declared DOCX type is required.
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  return null;
}

/** True when the bytes match the declared, allow-listed MIME type. */
export function isValidAdmissionDocumentContent(
  bytes: Uint8Array,
  declaredMimeType: string
): boolean {
  if (!ALLOWED_ADMISSION_DOCUMENT_MIME_TYPES.has(declaredMimeType)) return false;
  return detectAdmissionDocumentMimeType(bytes) === declaredMimeType;
}

/** Storage extension derived from the validated MIME type, never the file name. */
export function admissionDocumentExtension(mimeType: string): string {
  return EXTENSION_BY_MIME_TYPE[mimeType] ?? "bin";
}
