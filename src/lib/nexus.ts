import { mockNexus } from "./nexus-mock";
import { TBA_BASE, getTeamMatches, type TbaMatchSimple } from "./tba";
import { TEAM_NUMBER, type Alliance, type Lineup, type NexusMatch, type NexusSnapshot } from "./types";

export interface QueueTrack {
  matchKey: string;
  label: string;
  alliance: Alliance;
}

export interface NexusMatchInfo {
  label?: string;
  status?: string;
  played?: boolean;
  times?: {
    estimated_queue_time_ms?: number | null;
    estimated_start_time_ms?: number | null;
  } | null;
}

export interface NexusInfo {
  data_as_of_ms?: number | null;
  now_queueing?: { match_key: string; match_name: string } | null;
  matches?: Record<string, NexusMatchInfo> | null;
}

const teamNumber = (key: string) => Number(key.replace(/^frc/, ""));

export function lineupFor(red: string[], blue: string[], team = TEAM_NUMBER): Lineup | null {
  const us = `frc${team}`;
  const alliance: Alliance | null = red.includes(us) ? "red" : blue.includes(us) ? "blue" : null;
  if (!alliance) return null;
  const [ours, theirs] = alliance === "red" ? [red, blue] : [blue, red];
  return { alliance, partners: ours.filter((k) => k !== us).map(teamNumber), opponents: theirs.map(teamNumber) };
}

export function ourUpcomingMatches(info: NexusInfo, teamMatches: TbaMatchSimple[]): NexusMatch[] {
  const lineups = new Map(
    teamMatches.map((m) => [m.key, lineupFor(m.alliances.red.team_keys, m.alliances.blue.team_keys)]),
  );
  const at = (m: NexusMatch) => m.queueTime ?? m.startTime ?? Number.MAX_SAFE_INTEGER;
  return Object.entries(info.matches ?? {})
    .flatMap(([key, m]) => {
      const lineup = m.played ? null : lineups.get(key);
      if (!lineup) return [];
      return [
        {
          key,
          label: m.label ?? key,
          status: m.status ?? null,
          ...lineup,
          queueTime: m.times?.estimated_queue_time_ms ?? null,
          startTime: m.times?.estimated_start_time_ms ?? null,
        },
      ];
    })
    .sort((a, b) => at(a) - at(b));
}

/**
 * Pure: decides which match's queue banner should be showing right now.
 * - If Nexus says we're now queuing, track that match (resolving our alliance via `teamMatches`).
 * - Otherwise, keep showing whatever match is already tracked (`current`) until TBA/Nexus marks it
 *   played, so the banner survives the gap between "now queuing" clearing and the match being scored.
 */
export function nextQueueTrack(
  nexusInfo: NexusInfo,
  teamMatches: TbaMatchSimple[],
  current: QueueTrack | null,
  team = TEAM_NUMBER,
): QueueTrack | null {
  const nq = nexusInfo.now_queueing;
  if (nq) {
    const us = `frc${team}`;
    const match = teamMatches.find((m) => m.key === nq.match_key);
    if (match?.alliances.red.team_keys.includes(us)) return { matchKey: nq.match_key, label: nq.match_name, alliance: "red" };
    if (match?.alliances.blue.team_keys.includes(us)) return { matchKey: nq.match_key, label: nq.match_name, alliance: "blue" };
  }
  if (current && !nexusInfo.matches?.[current.matchKey]?.played) return current;
  return null;
}

// Not cached like other TBA calls: queue status changes second-to-second, so every poll needs a live fetch.
async function fetchNexusInfo(eventKey: string, apiKey: string): Promise<NexusInfo> {
  let res: Response;
  try {
    res = await fetch(`${TBA_BASE}/event/${encodeURIComponent(eventKey)}/nexus_info`, {
      headers: { "X-TBA-Auth-Key": apiKey },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
  } catch {
    throw new Error("Couldn't reach The Blue Alliance.");
  }
  if (res.status === 401 || res.status === 403) throw new Error("The Blue Alliance rejected the API key.");
  if (res.status === 404) throw new Error("This event doesn't have a Nexus feed.");
  if (!res.ok) throw new Error("Couldn't reach The Blue Alliance.");
  try {
    // TBA's own spec documents this endpoint returning a 200 with a literal JSON `null` body
    // (not a 404) when it has no Nexus data cached for this event yet — treat that as "nobody
    // queuing" rather than crashing on `null.now_queueing` below.
    const body = (await res.json()) as NexusInfo | null;
    return body ?? { now_queueing: null, matches: {} };
  } catch {
    throw new Error("Couldn't reach The Blue Alliance.");
  }
}

export interface NexusPoll {
  track: QueueTrack | null;
  snapshot: NexusSnapshot;
}

function toPoll(nexusInfo: NexusInfo, teamMatches: TbaMatchSimple[], current: QueueTrack | null): NexusPoll {
  return {
    track: nextQueueTrack(nexusInfo, teamMatches, current),
    snapshot: {
      nowQueueing: nexusInfo.now_queueing?.match_name ?? null,
      upcoming: ourUpcomingMatches(nexusInfo, teamMatches),
      dataAsOf: nexusInfo.data_as_of_ms ?? null,
    },
  };
}

export const mockNexusEnabled = () => process.env.PIT_MOCK_NEXUS === "1" && process.env.NODE_ENV !== "production";

export function pollMockNexus(current: QueueTrack | null): NexusPoll {
  const { info, teamMatches } = mockNexus(Date.now());
  return toPoll(info, teamMatches, current);
}

export async function pollNexus(apiKey: string, eventKey: string, current: QueueTrack | null): Promise<NexusPoll> {
  const nexusInfo = await fetchNexusInfo(eventKey, apiKey);
  const nq = nexusInfo.now_queueing;
  let teamMatches = await getTeamMatches(eventKey, apiKey);
  // The match list is cached for 10 minutes; if the schedule just changed (e.g. the event moved from
  // quals into playoffs) a brand-new match key may not be in that stale list yet. Force one fresh fetch
  // before concluding it isn't ours, rather than silently missing the alert for up to 10 minutes.
  if (nq && !teamMatches.some((m) => m.key === nq.match_key)) {
    teamMatches = await getTeamMatches(eventKey, apiKey, { force: true });
  }
  return toPoll(nexusInfo, teamMatches, current);
}
