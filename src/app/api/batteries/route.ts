import { getBatteryStatus } from "@/lib/battery-status";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await getBatteryStatus(), { headers: { "Cache-Control": "no-store" } });
}
