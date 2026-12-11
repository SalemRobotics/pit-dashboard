import { compareMatches, matchLabel } from "./batteries";
import { mockNexusEnabled } from "./nexus";
import { mockNexus } from "./nexus-mock";
import { readBatteries, readSettings } from "./store";
import { getTeamMatches, resolveEventKey, type TbaMatchSimple } from "./tba";
import { TEAM_NUMBER, type BatteryStatus } from "./types";

async function ourMatches(): Promise<{ matches: TbaMatchSimple[]; error: string | null }> {
  if (mockNexusEnabled()) return { matches: mockNexus(Date.now()).teamMatches, error: null };
  const settings = await readSettings();
  if (!settings.tbaApiKey) return { matches: [], error: "Battery logging needs a Blue Alliance key in settings." };
  const resolved = await resolveEventKey(settings);
  if (!resolved.eventKey) return { matches: [], error: resolved.error ?? "Battery logging starts once there's an event." };
  try {
    return { matches: await getTeamMatches(resolved.eventKey, settings.tbaApiKey), error: null };
  } catch (e) {
    return { matches: [], error: e instanceof Error ? e.message : "Couldn't load our matches." };
  }
}

export async function getBatteryStatus(): Promise<BatteryStatus> {
  const [{ matches, error }, batteries] = await Promise.all([ourMatches(), readBatteries()]);
  const us = `frc${TEAM_NUMBER}`;
  return {
    matches: matches
      .filter((m) => [...m.alliances.red.team_keys, ...m.alliances.blue.team_keys].includes(us))
      .sort(compareMatches)
      .map((m) => ({ key: m.key, label: matchLabel(m), played: m.actual_time !== null })),
    batteries,
    error,
  };
}
