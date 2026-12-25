// Vendored Rockbite BiteTrace browser SDK 0.1.0 (first-party, not on npm); same source as the other Rockbite games.
export const BITE_TRACE_LEVELS = [
  "debug",
  "info",
  "warning",
  "error",
  "fatal",
] as const;

export type BiteTraceLevel = (typeof BITE_TRACE_LEVELS)[number];

export const BITE_TRACE_LANGUAGES = [
  "typescript",
  "javascript",
  "java",
  "kotlin",
  "csharp",
  "cpp",
  "python",
  "go",
  "rust",
  "other",
] as const;

export type BiteTraceLanguage = (typeof BITE_TRACE_LANGUAGES)[number];

export interface StackFrame {
  filename?: string;
  function?: string;
  module?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
}

export interface BiteTraceException {
  type: string;
  value: string;
  mechanism?: string;
  handled?: boolean;
  stacktrace?: {
    frames?: StackFrame[];
    raw?: string;
  };
}

export interface BiteTraceBreadcrumb {
  timestamp: string;
  category: string;
  message?: string;
  level?: BiteTraceLevel;
  data?: Record<string, unknown>;
}

export interface BiteTraceUser {
  id?: string;
  email?: string;
  username?: string;
}

export interface BiteTraceEvent {
  event_type?: "error";
  event_id?: string;
  timestamp?: string;
  level?: BiteTraceLevel;
  platform?: string;
  runtime?: {
    name: string;
    version?: string;
  };
  release?: string;
  environment?: string;
  message?: string;
  exception?: BiteTraceException;
  user?: BiteTraceUser;
  session_id?: string;
  tags?: Record<string, string>;
  contexts?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  breadcrumbs?: BiteTraceBreadcrumb[];
  fingerprint?: string[];
  request?: {
    url?: string;
    method?: string;
  };
  sdk?: {
    name: string;
    version: string;
  };
}

export interface BiteTraceLog {
  event_type: "log";
  event_id?: string;
  timestamp?: string;
  level?: BiteTraceLevel;
  message: string;
  platform?: string;
  release?: string;
  environment?: string;
  user?: BiteTraceUser;
  session_id?: string;
  tags?: Record<string, string>;
  contexts?: Record<string, unknown>;
  sdk?: {
    name: string;
    version: string;
  };
}

export type BiteTraceEnvelope = BiteTraceEvent | BiteTraceLog;

export interface AcceptedEvent {
  eventId: string;
  accepted: true;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}

export type IssueStatus = "unresolved" | "resolved" | "ignored";

export interface IssueListItem {
  id: string;
  title: string;
  culprit: string | null;
  kind: string;
  level: BiteTraceLevel;
  status: IssueStatus;
  firstSeen: string;
  lastSeen: string;
  eventCount: number;
  userCount: number;
  release: string | null;
  environment: string | null;
}

export const MAX_TIMELINE_RANGE_MS = 90 * 24 * 60 * 60 * 1_000;

const relativeTimeUnits = {
  ms: 1,
  s: 1_000,
  m: 60 * 1_000,
  h: 60 * 60 * 1_000,
  d: 24 * 60 * 60 * 1_000,
  w: 7 * 24 * 60 * 60 * 1_000,
} as const;

/**
 * Resolves Grafana-style relative values such as `now-4h` as well as ISO
 * timestamps. The supplied reference keeps paired from/to expressions stable.
 */
export function resolveTimeExpression(
  value: string,
  reference = new Date(),
): Date | null {
  const expression = value.trim().toLowerCase();
  if (expression === "now") return new Date(reference);

  const relative = /^now([+-])(\d+)(ms|s|m|h|d|w)$/.exec(expression);
  if (relative) {
    const amount = Number(relative[2]);
    const unit = relative[3] as keyof typeof relativeTimeUnits;
    const direction = relative[1] === "-" ? -1 : 1;
    return new Date(
      reference.getTime() + direction * amount * relativeTimeUnits[unit],
    );
  }

  const absolute = new Date(value);
  return Number.isNaN(absolute.getTime()) ? null : absolute;
}

export function timelineBucketSeconds(durationMs: number): number {
  const candidates = [
    1,
    5,
    10,
    30,
    60,
    5 * 60,
    15 * 60,
    60 * 60,
    3 * 60 * 60,
    6 * 60 * 60,
    12 * 60 * 60,
    24 * 60 * 60,
  ];
  return (
    candidates.find((seconds) => durationMs / 1_000 / seconds <= 240) ??
    24 * 60 * 60
  );
}
