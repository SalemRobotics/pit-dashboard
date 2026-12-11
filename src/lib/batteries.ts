import type { Batteries } from "./types";

export const BATTERIES = Array.from({ length: 12 }, (_, i) => i + 1);

interface MatchId {
  comp_level: string;
  set_number: number;
  match_number: number;
}

export function matchLabel(m: MatchId): string {
  if (m.comp_level === "qm") return `Q${m.match_number}`;
  return `${m.comp_level.toUpperCase()} ${m.set_number}-${m.match_number}`;
}

const LEVEL_ORDER: Record<string, number> = { qm: 0, ef: 1, qf: 2, sf: 3, f: 4 };

export function compareMatches(a: MatchId, b: MatchId): number {
  return (
    (LEVEL_ORDER[a.comp_level] ?? 9) - (LEVEL_ORDER[b.comp_level] ?? 9) ||
    a.set_number - b.set_number ||
    a.match_number - b.match_number
  );
}

const LOG_PATTERNS: [RegExp, (n: string) => string][] = [
  [/\bQM?(\d+)\b/i, (n) => `qm${n}`],
  [/\bSF(\d+)\b/i, (n) => `sf${n}m1`],
  [/\bF(\d+)\b/i, (n) => `f1m${n}`],
];

export function logMatchSuffix(fileName: string): string | null {
  const name = fileName.replace(/_/g, " ");
  for (const [re, suffix] of LOG_PATTERNS) {
    const m = re.exec(name);
    if (m) return suffix(m[1]);
  }
  return null;
}

export function batteryForLog(batteries: Batteries, fileName: string): number | null {
  const suffix = logMatchSuffix(fileName);
  if (!suffix) return null;
  const hits = Object.entries(batteries)
    .filter(([key]) => key.endsWith(`_${suffix}`))
    .sort(([, a], [, b]) => b.updatedAt.localeCompare(a.updatedAt));
  return hits[0]?.[1].battery ?? null;
}
