import { Pool } from "pg";

// Cached per connection string (not per-process-forever) so a changed/cleared string in Settings
// doesn't keep using a stale pool. HMR-safe via a globalThis singleton, like the other monitors.
interface Cached {
  connectionString: string;
  pool: Pool;
  schemaReady: Promise<void> | null;
}
const g = globalThis as unknown as { __pitDbCache?: Cached | null };

function friendlyError(e: unknown): string {
  const code = (e as { code?: string })?.code;
  const message = e instanceof Error ? e.message : String(e);
  if (code === "28P01") return "The database rejected the username/password in the connection string.";
  if (code === "3D000") return "The database name in the connection string doesn't exist.";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "Couldn't resolve the database host — check the connection string.";
  if (code === "ECONNREFUSED") return "Couldn't connect to the database (connection refused).";
  if (code === "ETIMEDOUT" || code === "CONNECT_TIMEOUT") return "Timed out connecting to the database.";
  if (/self.signed certificate|certificate/i.test(message)) return "The database connection's TLS certificate couldn't be verified.";
  return `Couldn't reach the database: ${message}`;
}

function getPool(connectionString: string): Pool {
  if (g.__pitDbCache && g.__pitDbCache.connectionString === connectionString) return g.__pitDbCache.pool;
  // Swap in a fresh pool; let the old one drain in the background rather than blocking on end().
  void g.__pitDbCache?.pool.end().catch(() => undefined);
  const pool = new Pool({
    connectionString,
    // Neon (and most managed Postgres) require TLS; this still works against a plain local
    // Postgres used for testing since it just stops short of verifying the server cert chain.
    ssl: connectionString.includes("sslmode=disable") ? false : { rejectUnauthorized: false },
    max: 3,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 30000,
  });
  pool.on("error", (e) => console.error("[sync] idle connection error:", friendlyError(e)));
  g.__pitDbCache = { connectionString, pool, schemaReady: null };
  return pool;
}

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS survey_responses (
    id text PRIMARY KEY,
    submitted_at timestamptz NOT NULL,
    submitted_by text NOT NULL,
    event_name text NOT NULL DEFAULT '',
    answers jsonb NOT NULL,
    synced_at timestamptz NOT NULL DEFAULT now()
  )
`;

async function ensureSchema(connectionString: string, pool: Pool) {
  const cache = g.__pitDbCache;
  if (cache && cache.connectionString === connectionString && cache.schemaReady) return cache.schemaReady;
  const ready = pool.query(SCHEMA_SQL).then(() => undefined);
  if (cache && cache.connectionString === connectionString) cache.schemaReady = ready;
  await ready;
}

/** Throws a friendly Error on any failure. Idempotent: upserts by id, so re-syncing is safe. */
export async function upsertSurveyResponse(
  connectionString: string,
  row: { id: string; submittedAt: string; submittedBy: string; eventName: string; answers: unknown },
): Promise<void> {
  const pool = getPool(connectionString);
  try {
    await ensureSchema(connectionString, pool);
    await pool.query(
      `INSERT INTO survey_responses (id, submitted_at, submitted_by, event_name, answers, synced_at)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (id) DO UPDATE SET
         submitted_at = EXCLUDED.submitted_at,
         submitted_by = EXCLUDED.submitted_by,
         event_name = EXCLUDED.event_name,
         answers = EXCLUDED.answers,
         synced_at = now()`,
      [row.id, row.submittedAt, row.submittedBy, row.eventName, JSON.stringify(row.answers)],
    );
  } catch (e) {
    throw new Error(friendlyError(e));
  }
}

/** A cheap connectivity check for the Settings "Test connection" button. Throws a friendly Error. */
export async function testConnection(connectionString: string): Promise<void> {
  const pool = getPool(connectionString);
  try {
    await ensureSchema(connectionString, pool);
    await pool.query("SELECT 1");
  } catch (e) {
    throw new Error(friendlyError(e));
  }
}
