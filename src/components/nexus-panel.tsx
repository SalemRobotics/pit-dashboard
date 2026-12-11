"use client";

import { CalendarX, CircleX, Radio, Settings } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClass } from "@/components/button-class";
import { Badge, EmptyState, type BadgeTone } from "@/components/ui";
import { TEAM_NUMBER, type Alliance, type NexusMatch, type QueueState } from "@/lib/types";
import { formatRelative, formatTime, useNow } from "@/lib/use-now";

const UPCOMING_SHOWN = 5;

const STATUS_TONES: Record<string, BadgeTone> = {
  "Queuing soon": "neutral",
  "Now queuing": "warning",
  "On deck": "accent",
  "On field": "success",
};

const other = (a: Alliance): Alliance => (a === "red" ? "blue" : "red");

export function NexusPanel({ state }: { state: QueueState | null }) {
  const now = useNow();

  if (!state) return <EmptyState icon={Radio} title="Checking Nexus…" />;
  if (!state.configured)
    return (
      <EmptyState
        icon={Settings}
        title="Nexus isn't set up"
        description="Add a Blue Alliance key in settings and our matches will show up here."
        action={
          <Link href="/settings" className={buttonClass({ variant: "secondary", size: "sm" })}>
            Open settings
          </Link>
        }
      />
    );
  if (state.error || !state.nexus)
    return (
      <EmptyState
        icon={CircleX}
        title="Nexus isn't available"
        description={state.error ?? "Waiting for the first update from The Blue Alliance."}
      />
    );

  const { nowQueueing, upcoming, dataAsOf } = state.nexus;
  const [next, ...later] = upcoming.slice(0, UPCOMING_SHOWN);

  return (
    <div className="@container flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-surface-2 px-4 py-2.5 text-base @lg:text-lg">
        <Radio className="size-5 text-ink-3" aria-hidden />
        <span className="text-ink-3">Field is queuing</span>
        <span className="font-semibold text-ink">{nowQueueing ?? "nothing yet"}</span>
      </div>
      {next ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <NextMatch match={next} now={now} />
          {later.length > 0 && <LaterMatches matches={later} now={now} />}
        </div>
      ) : (
        <EmptyState
          icon={CalendarX}
          title={`No upcoming matches for ${TEAM_NUMBER}`}
          description="Matches show up here once Nexus has them on the schedule."
        />
      )}
      <p className="shrink-0 border-t border-line px-4 py-2 text-xs text-ink-3">
        From Nexus via The Blue Alliance
        {dataAsOf && now ? `, updated ${formatRelative(dataAsOf, now)}` : ""}
      </p>
    </div>
  );
}

function timing(m: NexusMatch, now: number): string | null {
  if (!now) return null;
  if (m.queueTime && m.queueTime > now) return `Queues ${formatRelative(m.queueTime, now)} · ${formatTime(m.queueTime)}`;
  if (m.startTime && m.startTime > now) return `Starts ${formatRelative(m.startTime, now)} · ${formatTime(m.startTime)}`;
  return null;
}

function StatusBadge({ status, className }: { status: string | null; className?: string }) {
  if (!status) return null;
  return (
    <Badge tone={STATUS_TONES[status] ?? "neutral"} className={className}>
      {status}
    </Badge>
  );
}

function Teams({ teams, alliance, size }: { teams: number[]; alliance: Alliance; size: "lg" | "md" }) {
  return (
    <ul className={`@container grid grid-cols-3 ${size === "lg" ? "gap-1.5" : "gap-1"}`}>
      {teams.map((t) => (
        <li
          key={t}
          className={`min-w-0 overflow-hidden rounded-control text-center font-semibold leading-tight text-white tabular-nums ${
            alliance === "red" ? "bg-alliance-red" : "bg-alliance-blue"
          } ${t === TEAM_NUMBER ? "font-extrabold ring-[3px] ring-inset ring-ink" : ""} ${
            size === "lg" ? "py-1.5 text-[clamp(1rem,10cqi,4rem)]" : "py-1 text-[clamp(0.875rem,7.5cqi,2.25rem)]"
          }`}
        >
          {t}
        </li>
      ))}
    </ul>
  );
}

function AllianceLabel({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-sm font-medium text-ink-3 @lg:text-lg">{children}</p>;
}

function NextMatch({ match, now }: { match: NexusMatch; now: number }) {
  const ours = match.alliance;
  const when = timing(match, now);
  return (
    <section aria-label="Next match" className="space-y-5 p-4 @lg:space-y-7 @lg:p-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-ink-3 @lg:text-sm">Next match</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
          <h3 className="text-4xl font-bold tracking-tight text-ink tabular-nums @lg:text-6xl">{match.label}</h3>
          <StatusBadge status={match.status} className="px-3 py-1 text-base @lg:px-4 @lg:text-2xl" />
        </div>
        {when && <p className="mt-2 text-xl font-semibold text-ink-2 tabular-nums @lg:text-3xl">{when}</p>}
      </div>
      <div className="grid grid-cols-2 gap-4 @lg:gap-6">
        <div>
          <AllianceLabel>Our alliance ({ours})</AllianceLabel>
          <Teams teams={[TEAM_NUMBER, ...match.partners]} alliance={ours} size="lg" />
        </div>
        <div>
          <AllianceLabel>Against ({other(ours)})</AllianceLabel>
          <Teams teams={match.opponents} alliance={other(ours)} size="lg" />
        </div>
      </div>
    </section>
  );
}

function LaterMatches({ matches, now }: { matches: NexusMatch[]; now: number }) {
  return (
    <section aria-label="Later matches" className="border-t border-line">
      <h3 className="bg-surface-2 px-4 py-2 text-sm font-medium text-ink-3 @lg:px-6 @lg:text-base">After that</h3>
      <ol className="divide-y divide-line">
        {matches.map((m) => (
          <li key={m.key} className="space-y-2 px-4 py-3 @lg:px-6 @lg:py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <p className="text-lg font-semibold text-ink tabular-nums @lg:text-2xl">{m.label}</p>
              <p className="text-sm text-ink-2 tabular-nums @lg:text-lg">
                {timing(m, now) ?? <StatusBadge status={m.status} />}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-4 @lg:gap-6">
              <Teams teams={[TEAM_NUMBER, ...m.partners]} alliance={m.alliance} size="md" />
              <Teams teams={m.opponents} alliance={other(m.alliance)} size="md" />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
