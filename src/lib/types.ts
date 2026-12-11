export type QuestionType = "text" | "longtext" | "yesno" | "choice" | "parts";

export interface Question {
  id: string;
  label: string;
  type: QuestionType;
  required: boolean;
  /** Only used when type === "choice". */
  options: string[];
  /**
   * Only used when type === "parts": the id of another question (must be type "choice") whose
   * answer this field reacts to. The parts field only appears once that question is answered, and
   * its tag suggestions are scoped to the chosen option (see PartsTags).
   */
  linkedQuestionId?: string;
}

/**
 * Tag vocabulary for "parts" questions, so previously-typed part names are offered as suggestions
 * next time: partsTags[linkedQuestionId][subsystemValue] = ["roller", "belt", ...]. Grows as new
 * tags are typed on submission; admins can prune stray/misspelled entries from Settings.
 */
export type PartsTags = Record<string, Record<string, string[]>>;

/** Percentages: how much of the display the stream column / top row take up. */
export interface Layout {
  streamWidth: number;
  streamHeight: number;
}

export type ClockFormat = "12" | "24";

export interface Settings {
  eventName: string;
  streamUrl: string;
  nexusUrl: string;
  layout: Layout;
  questions: Question[];
  clockFormat: ClockFormat;
  /** Alarm volume, 0-100. */
  alarmVolume: number;
  /** Event key override, e.g. "2027casj". Blank = detect the event from The Blue Alliance. */
  eventKey: string;
  /** The Blue Alliance read API key (secret: server-side only, never send to the client). Also powers queue alerts via TBA's nexus_info. */
  tbaApiKey: string;
  /** Pick the live stream from The Blue Alliance's webcast list for today. Manual streamUrl is the fallback. */
  autoStream: boolean;
  queueAlertEnabled: boolean;
  /** Chime/voice volume, 0-100. */
  chimeVolume: number;
  /** Other audio is lowered to this percent of its volume while the alert plays, 0-100. */
  duckLevel: number;
  /** SystemCore/roboRIO address for pulling logs over SFTP. */
  robotHost: string;
  robotSshPort: number;
  robotSshUsername: string;
  /** SFTP password (secret: server-side only, never send to the client). */
  robotSshPassword: string;
  /** Remote directory to pull .wpilog files from. Blank = skip. */
  robotWpilogDir: string;
  /** Remote directory to pull .hoot files from. Blank = skip. */
  robotHootLogDir: string;
  /** Mirror survey reports to a Postgres database (e.g. Neon) in the background for visualization/history. */
  syncEnabled: boolean;
  /** Postgres connection string, e.g. a Neon one (secret: server-side only, never send to the client). */
  dbConnectionString: string;
}

export const TEAM_NUMBER = 6324;

export type Alliance = "red" | "blue";

/** What the server-side Nexus monitor currently knows. Safe to send to the client. */
export interface QueueState {
  configured: boolean;
  /** ISO time of the last successful poll. */
  lastChecked: string | null;
  error: string | null;
  /** Our next match if Nexus has it queuing; null otherwise. */
  match: { label: string; alliance: Alliance } | null;
  nexus: NexusSnapshot | null;
}

export interface Lineup {
  alliance: Alliance;
  partners: number[];
  opponents: number[];
}

export interface NexusMatch extends Lineup {
  key: string;
  label: string;
  status: string | null;
  queueTime: number | null;
  startTime: number | null;
}

export interface NexusSnapshot {
  nowQueueing: string | null;
  upcoming: NexusMatch[];
  dataAsOf: number | null;
}

export interface BatteryEntry {
  battery: number;
  updatedAt: string;
}

export type Batteries = Record<string, BatteryEntry>;

export interface BatteryMatch {
  key: string;
  label: string;
  played: boolean;
}

export interface BatteryStatus {
  matches: BatteryMatch[];
  batteries: Batteries;
  error: string | null;
}

export interface SurveyResponse {
  id: string;
  submittedAt: string;
  submittedBy: string;
  eventName: string;
  answers: { label: string; value: string }[];
  /**
   * ISO time this response was last confirmed written to the sync database, or null/absent if it
   * hasn't been yet. Local-only bookkeeping for the background sync job; never shown to the user.
   */
  syncedAt?: string | null;
}

/** What the background Neon/Postgres sync job currently knows. Safe to send to the client. */
export interface SyncStatus {
  configured: boolean;
  enabled: boolean;
  /** How many saved reports haven't been confirmed synced yet. */
  pending: number;
  /** ISO time of the last successful sync (of any row), or null if none yet. */
  lastSyncAt: string | null;
  error: string | null;
}

export const LAYOUT_LIMITS = {
  streamWidth: { min: 25, max: 80, default: 62 },
  streamHeight: { min: 30, max: 88, default: 80 },
} as const;

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  text: "Short answer",
  longtext: "Long answer",
  yesno: "Yes / no",
  choice: "Multiple choice",
  parts: "Parts (tags)",
};

export const PARTS_LIMITS = { maxTags: 15, maxTagLength: 40 } as const;

/** What the background robot-log monitor currently knows. Safe to send to the client. */
export interface RobotLogState {
  status: "idle" | "searching" | "connected" | "pulling" | "error";
  error: string | null;
  /** ISO time the robot was last successfully connected to. */
  lastSeen: string | null;
  lastPulled: { fileName: string; matchLabel: string | null; pulledAt: string } | null;
  battery?: number | null;
}

/**
 * The pit repair survey always asks for the reporter's name as its own fixed, required field
 * (see SurveyFields' hardcoded "Your name" input, which posts as `submittedBy` rather than a
 * `q_<id>` question). The question editor in Settings
 * only edits `Question[]`, so it has no way to know about that fixed field. Without
 * this check, an admin can add a configurable question that also asks for a name,
 * producing two "name" fields in the survey while Settings only shows the one they
 * added. Reject anything that normalizes to "name" / "your name" at question-save
 * time so the fixed field stays the only place name is asked.
 */
export function isNameLikeLabel(label: string): boolean {
  const normalized = label
    .toLowerCase()
    .replace(/\(optional\)/g, "")
    .replace(/[^a-z]/g, "");
  return normalized === "name" || normalized === "yourname" || normalized === "fullname";
}

/** What the server worked out for the stream panel and the settings status line. Safe to send to the client. */
export interface StreamStatus {
  /** URL to embed; "" when nothing is configured or detected. */
  url: string;
  source: "auto" | "manual" | "none";
  /** Human-readable, e.g. "Twitch: firstinspires (Fri, Mar 13)". Empty when source is "none". */
  label: string;
  eventKey: string | null;
  eventName: string | null;
  /** Whether eventKey was detected (true) or typed in settings (false). */
  eventAuto: boolean;
  error: string | null;
  /** ISO time of the last successful TBA fetch. */
  checkedAt: string | null;
}
