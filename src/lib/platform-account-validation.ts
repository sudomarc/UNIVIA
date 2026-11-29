export function isValidPlatformAccountName(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 2 && value.trim().length <= 100;
}

/** Keep reset passwords bounded to 72 UTF-8 bytes. */
export function isValidPlatformAccountPassword(value: unknown): value is string {
  return typeof value === "string" &&
    value.trim().length >= 12 &&
    Buffer.byteLength(value, "utf8") <= 72;
}
