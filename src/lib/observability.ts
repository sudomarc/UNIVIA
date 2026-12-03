export const OBSERVABILITY_EVENT_TYPES = [
  "api.request",
  "api.error",
  "scan.accepted",
  "scan.rejected",
  "scan.sync_failed",
  "job.failed",
  "job.stalled",
  "support.ticket_created",
  "support.incident_created",
] as const;

export type ObservabilityEventType = (typeof OBSERVABILITY_EVENT_TYPES)[number];
export type ObservabilitySeverity = "debug" | "info" | "warning" | "error" | "critical";

export type SyntheticObservabilityEvent = {
  event_type: ObservabilityEventType;
  category: "academic" | "finance" | "admin" | "security" | "system" | "communication" | "attendance" | "payment" | "enrollment" | "schedule" | "grade" | "document";
  severity: ObservabilitySeverity;
  school_id: string | null;
  correlation_id: string;
  request_id: string;
  message: string;
  details: Record<string, unknown>;
};

export type AlertRule = {
  name: string;
  event_type: ObservabilityEventType;
  severity: ObservabilitySeverity;
  threshold: number;
  window_minutes: number;
  owner: "proprietaire" | "technique" | "securite";
};

export const DEFAULT_SYNTHETIC_ALERT_RULES: readonly AlertRule[] = [
  {
    name: "api_errors_critique",
    event_type: "api.error",
    severity: "critical",
    threshold: 10,
    window_minutes: 5,
    owner: "technique",
  },
  {
    name: "scan_sync_failed",
    event_type: "scan.sync_failed",
    severity: "warning",
    threshold: 5,
    window_minutes: 15,
    owner: "technique",
  },
  {
    name: "job_stalled",
    event_type: "job.stalled",
    severity: "critical",
    threshold: 1,
    window_minutes: 30,
    owner: "technique",
  },
] as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isObservabilityEventType(value: unknown): value is ObservabilityEventType {
  return typeof value === "string" &&
    (OBSERVABILITY_EVENT_TYPES as readonly string[]).includes(value);
}

export function isSafeCorrelationId(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function sanitizeObservabilityDetails(
  details: Record<string, unknown>
): Record<string, unknown> {
  const forbidden = [
    "email",
    "telephone",
    "phone",
    "password",
    "secret",
    "token",
    "student_name",
    "student_email",
    "student_id",
    "code_qr",
    "photo_url",
  ];
  return Object.fromEntries(
    Object.entries(details).filter(([key]) =>
      !forbidden.includes(key.toLowerCase())
    )
  );
}

export function createSyntheticCorrelationId(seed = "test-observability"): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  const hex = hash.toString(16).padStart(8, "0");
  return `00000000-0000-4000-8000-${hex.padStart(12, "0").slice(0, 12)}`;
}

export function evaluateAlertRule(
  rule: AlertRule,
  matchingEventCount: number
): "triggered" | "not_triggered" {
  if (!Number.isSafeInteger(matchingEventCount) || matchingEventCount < 0) {
    throw new Error("matchingEventCount invalide");
  }
  return matchingEventCount >= rule.threshold ? "triggered" : "not_triggered";
}
