export function isValidPlatformAccountName(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 2 && value.trim().length <= 100;
}

/** Keep reset passwords bounded and compatible with common bcrypt byte limits. */
export function isValidPlatformAccountPassword(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 12 && value.length <= 72;
}
