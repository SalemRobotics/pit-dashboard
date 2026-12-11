import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { LAYOUT_LIMITS, PARTS_LIMITS, type Batteries, type Layout, type PartsTags, type Question, type Settings, type SurveyResponse } from "./types";

// The systemd service points this at /var/lib/pit-display so data survives redeploys.
const DATA_DIR = process.env.PIT_DATA_DIR ?? path.join(process.cwd(), "data");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const RESPONSES_FILE = path.join(DATA_DIR, "survey-responses.json");
const PARTS_TAGS_FILE = path.join(DATA_DIR, "parts-tags.json");
const BATTERIES_FILE = path.join(DATA_DIR, "batteries.json");
export const LOGS_DIR = path.join(DATA_DIR, "logs");

export const DEFAULT_QUESTIONS: Question[] = [
  { id: "what", label: "What needs repair?", type: "longtext", required: true, options: [] },
  {
    id: "area",
    label: "Which area is it in?",
    type: "choice",
    required: true,
    options: ["Drivetrain", "Mechanism", "Electrical", "Pneumatics", "Software", "Other"],
  },
  { id: "match", label: "Does it need to be fixed before the next match?", type: "yesno", required: true, options: [] },
];

export const DEFAULT_SETTINGS: Settings = {
  eventName: "",
  streamUrl: "",
  nexusUrl: "",
  layout: { streamWidth: LAYOUT_LIMITS.streamWidth.default, streamHeight: LAYOUT_LIMITS.streamHeight.default },
  questions: DEFAULT_QUESTIONS,
  clockFormat: "12",
  alarmVolume: 60,
  eventKey: "",
  tbaApiKey: "",
  autoStream: true,
  queueAlertEnabled: true,
  chimeVolume: 70,
  duckLevel: 20,
  robotHost: "10.63.24.2",
  robotSshPort: 22,
  robotSshUsername: "",
  robotSshPassword: "",
  robotWpilogDir: "",
  robotHootLogDir: "",
  syncEnabled: true,
  dbConnectionString: "",
};

const pct = (v: unknown, d: number) => {
  const n = Number(v ?? d);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : d;
};

export function clampLayout(l: Partial<Layout>): Layout {
  const clamp = (v: unknown, { min, max, default: d }: { min: number; max: number; default: number }) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.round(Math.min(max, Math.max(min, n)) * 10) / 10 : d;
  };
  return {
    streamWidth: clamp(l.streamWidth, LAYOUT_LIMITS.streamWidth),
    streamHeight: clamp(l.streamHeight, LAYOUT_LIMITS.streamHeight),
  };
}

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeJson(file: string, value: unknown) {
  await mkdir(DATA_DIR, { recursive: true });
  const tmp = `${file}.tmp`;
  // 0600: settings.json holds the Nexus API key
  await writeFile(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  await rename(tmp, file);
}

export async function readSettings(): Promise<Settings> {
  const stored = await readJson<Partial<Settings>>(SETTINGS_FILE);
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    layout: clampLayout({ ...DEFAULT_SETTINGS.layout, ...stored?.layout }),
    questions: Array.isArray(stored?.questions) ? stored.questions : DEFAULT_QUESTIONS,
    clockFormat: stored?.clockFormat === "24" ? "24" : "12",
    // nexusEventKey is the pre-rename name of eventKey
    eventKey:
      typeof stored?.eventKey === "string"
        ? stored.eventKey
        : typeof (stored as { nexusEventKey?: unknown })?.nexusEventKey === "string"
          ? (stored as { nexusEventKey: string }).nexusEventKey
          : "",
    tbaApiKey: typeof stored?.tbaApiKey === "string" ? stored.tbaApiKey : "",
    autoStream: stored?.autoStream !== false,
    queueAlertEnabled: stored?.queueAlertEnabled !== false,
    chimeVolume: pct(stored?.chimeVolume, DEFAULT_SETTINGS.chimeVolume),
    duckLevel: pct(stored?.duckLevel, DEFAULT_SETTINGS.duckLevel),
    alarmVolume: Math.min(100, Math.max(0, Math.round(Number(stored?.alarmVolume ?? DEFAULT_SETTINGS.alarmVolume)) || 0)),
    robotHost: typeof stored?.robotHost === "string" && stored.robotHost ? stored.robotHost : DEFAULT_SETTINGS.robotHost,
    robotSshPort: (() => {
      const n = Number(stored?.robotSshPort);
      return Number.isInteger(n) && n > 0 && n <= 65535 ? n : DEFAULT_SETTINGS.robotSshPort;
    })(),
    robotSshUsername: typeof stored?.robotSshUsername === "string" ? stored.robotSshUsername : "",
    robotSshPassword: typeof stored?.robotSshPassword === "string" ? stored.robotSshPassword : "",
    robotWpilogDir: typeof stored?.robotWpilogDir === "string" ? stored.robotWpilogDir : "",
    robotHootLogDir: typeof stored?.robotHootLogDir === "string" ? stored.robotHootLogDir : "",
    syncEnabled: stored?.syncEnabled !== false,
    dbConnectionString: typeof stored?.dbConnectionString === "string" ? stored.dbConnectionString : "",
  };
}

export async function writeSettings(settings: Settings) {
  await writeJson(SETTINGS_FILE, settings);
}

export async function readResponses(): Promise<SurveyResponse[]> {
  const stored = await readJson<SurveyResponse[]>(RESPONSES_FILE);
  return Array.isArray(stored) ? stored : [];
}

export async function writeResponses(responses: SurveyResponse[]) {
  await writeJson(RESPONSES_FILE, responses);
}

export async function readPartsTags(): Promise<PartsTags> {
  const stored = await readJson<PartsTags>(PARTS_TAGS_FILE);
  return stored && typeof stored === "object" ? stored : {};
}

export async function writePartsTags(tags: PartsTags) {
  await writeJson(PARTS_TAGS_FILE, tags);
}

export async function readBatteries(): Promise<Batteries> {
  const stored = await readJson<Batteries>(BATTERIES_FILE);
  return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
}

export async function writeBatteries(batteries: Batteries) {
  await writeJson(BATTERIES_FILE, batteries);
}

/** Case-insensitively merges newly-typed tags into the vocabulary for (linkedQuestionId, value). */
export async function addPartsTags(linkedQuestionId: string, value: string, newTags: string[]) {
  if (!value || newTags.length === 0) return;
  const tags = await readPartsTags();
  const existing = tags[linkedQuestionId]?.[value] ?? [];
  const seen = new Set(existing.map((t) => t.toLowerCase()));
  const merged = [...existing];
  for (const t of newTags) {
    const trimmed = t.trim().slice(0, PARTS_LIMITS.maxTagLength);
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    merged.push(trimmed);
  }
  if (merged.length === existing.length) return;
  tags[linkedQuestionId] ??= {};
  tags[linkedQuestionId][value] = merged;
  await writePartsTags(tags);
}

export async function deletePartsTag(linkedQuestionId: string, value: string, tag: string) {
  const tags = await readPartsTags();
  const existing = tags[linkedQuestionId]?.[value];
  if (!existing) return;
  tags[linkedQuestionId][value] = existing.filter((t) => t !== tag);
  if (tags[linkedQuestionId][value].length === 0) delete tags[linkedQuestionId][value];
  if (Object.keys(tags[linkedQuestionId]).length === 0) delete tags[linkedQuestionId];
  await writePartsTags(tags);
}
