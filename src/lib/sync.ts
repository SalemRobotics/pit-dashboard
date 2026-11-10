import { upsertSurveyResponse } from "./db";
import { readResponses, readSettings, writeResponses } from "./store";
import type { SyncStatus } from "./types";

const POLL_MS = 2 * 60 * 1000;
const ERROR_BACKOFF_MS = 60 * 1000;
// Submitting a report should never wait on the database — this just makes the background poll
// notice a brand-new report sooner than the next scheduled tick, without the submit path awaiting it.
const SOON_MS = 1500;

interface Monitor {
  state: SyncStatus;
  started: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  soonTimer: ReturnType<typeof setTimeout> | null;
  /** Serializes pushes so overlapping triggers (submit + scheduled poll) don't race each other. */
  running: Promise<void> | null;
}

const g = globalThis as unknown as { __pitSyncMonitor?: Monitor };
const monitor: Monitor = (g.__pitSyncMonitor ??= {
  state: { configured: false, enabled: true, pending: 0, lastSyncAt: null, error: null },
  started: false,
  timer: null,
  soonTimer: null,
  running: null,
});

async function pushPending(): Promise<number> {
  const settings = await readSettings();
  if (!settings.dbConnectionString) {
    monitor.state = { configured: false, enabled: settings.syncEnabled, pending: 0, lastSyncAt: monitor.state.lastSyncAt, error: null };
    return POLL_MS;
  }
  if (!settings.syncEnabled) {
    const responses = await readResponses();
    monitor.state = {
      configured: true,
      enabled: false,
      pending: responses.filter((r) => !r.syncedAt).length,
      lastSyncAt: monitor.state.lastSyncAt,
      error: null,
    };
    return POLL_MS;
  }

  const responses = await readResponses();
  const pendingIdx = responses.map((r, i) => (r.syncedAt ? -1 : i)).filter((i) => i >= 0);
  if (pendingIdx.length === 0) {
    monitor.state = { configured: true, enabled: true, pending: 0, lastSyncAt: monitor.state.lastSyncAt, error: null };
    return POLL_MS;
  }

  let synced = 0;
  let lastError: string | null = null;
  for (const i of pendingIdx) {
    const r = responses[i];
    try {
      await upsertSurveyResponse(settings.dbConnectionString, {
        id: r.id,
        submittedAt: r.submittedAt,
        submittedBy: r.submittedBy,
        eventName: r.eventName,
        answers: r.answers,
      });
      responses[i] = { ...r, syncedAt: new Date().toISOString() };
      synced++;
    } catch (e) {
      lastError = e instanceof Error ? e.message : "Couldn't reach the database.";
      break; // stop on the first failure; the rest stay pending for the next attempt
    }
  }
  if (synced > 0) await writeResponses(responses);

  const stillPending = responses.filter((r) => !r.syncedAt).length;
  monitor.state = {
    configured: true,
    enabled: true,
    pending: stillPending,
    lastSyncAt: synced > 0 ? new Date().toISOString() : monitor.state.lastSyncAt,
    error: lastError,
  };
  return lastError ? ERROR_BACKOFF_MS : POLL_MS;
}

function loop() {
  if (monitor.timer) clearTimeout(monitor.timer);
  const run = monitor.running ?? pushPending().catch((e) => {
    monitor.state = { ...monitor.state, error: e instanceof Error ? e.message : "Couldn't reach the database." };
    return ERROR_BACKOFF_MS;
  });
  monitor.running = run.then(() => undefined).finally(() => {
    monitor.running = null;
  });
  run.then((delay) => {
    monitor.timer = setTimeout(loop, typeof delay === "number" ? delay : POLL_MS);
  });
}

export function startSyncMonitor() {
  if (monitor.started) return;
  monitor.started = true;
  loop();
}

export function getSyncStatus(): SyncStatus {
  return monitor.state;
}

/** Call right after saving a new report so it doesn't wait a full poll interval to sync — never awaited by the caller. */
export function syncSoon() {
  if (monitor.soonTimer) return;
  monitor.soonTimer = setTimeout(() => {
    monitor.soonTimer = null;
    if (!monitor.running) loop();
  }, SOON_MS);
}

export async function testSyncConnection(connectionString: string): Promise<{ ok: boolean; message: string }> {
  const { testConnection } = await import("./db");
  try {
    await testConnection(connectionString);
    return { ok: true, message: "Connected. The survey_responses table is ready." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "Couldn't reach the database." };
  }
}
