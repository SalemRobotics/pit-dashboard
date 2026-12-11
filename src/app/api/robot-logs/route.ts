import { batteryForLog } from "@/lib/batteries";
import { getRobotLogState, startRobotLogMonitor } from "@/lib/robot-logs";
import { readBatteries } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  startRobotLogMonitor();
  const state = getRobotLogState();
  const battery = state.lastPulled ? batteryForLog(await readBatteries(), state.lastPulled.fileName) : null;
  return Response.json({ ...state, battery }, { headers: { "Cache-Control": "no-store" } });
}
