import { getSyncStatus, startSyncMonitor } from "@/lib/sync";

export const dynamic = "force-dynamic";

export function GET() {
  startSyncMonitor();
  return Response.json(getSyncStatus(), { headers: { "Cache-Control": "no-store" } });
}
