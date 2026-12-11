"use client";

import { BatteryFull, CircleX } from "lucide-react";
import { useState } from "react";
import { logBattery } from "@/app/actions";
import { ActionForm } from "@/components/action-form";
import { EmptyState, selectClass } from "@/components/ui";
import { BATTERIES } from "@/lib/batteries";
import { TEAM_NUMBER, type BatteryStatus } from "@/lib/types";
import { formatRelative, useNow } from "@/lib/use-now";
import { usePolled } from "@/lib/use-polled";

const REFRESH_MS = 30_000;

interface Draft {
  next: string | null;
  matchKey: string | null;
  battery: string;
}

export function BatteryPanel({ nextMatchKey }: { nextMatchKey: string | null }) {
  const { data, refresh } = usePolled<BatteryStatus>("/api/batteries", REFRESH_MS);
  const now = useNow();
  const [draft, setDraft] = useState<Draft>({ next: nextMatchKey, matchKey: null, battery: "" });
  const { matchKey: picked, battery } = draft.next === nextMatchKey ? draft : { matchKey: null, battery: "" };
  const edit = (patch: Partial<Draft>) => setDraft({ next: nextMatchKey, matchKey: picked, battery, ...patch });

  if (!data) return <EmptyState icon={BatteryFull} title="Loading our matches…" />;
  const ours = data.matches;
  const match =
    ours.find((m) => m.key === picked) ??
    ours.find((m) => m.key === nextMatchKey) ??
    ours.find((m) => !m.played) ??
    ours.at(-1);
  if (data.error || !match)
    return (
      <EmptyState
        icon={CircleX}
        title="Battery logging isn't ready"
        description={data.error ?? `No matches for ${TEAM_NUMBER} yet. They show up once the schedule is out.`}
      />
    );

  const existing = data.batteries[match.key];

  return (
    <div className="flex h-full flex-col justify-center gap-3 p-4">
      <p aria-live="polite" className={`text-[13px] ${existing ? "text-warning-ink" : "text-ink-2"}`}>
        {existing
          ? `${match.label} already has battery ${existing.battery} · logged ${now ? formatRelative(Date.parse(existing.updatedAt), now) : ""}`
          : "Log the battery before the match starts."}
      </p>
      <ActionForm
        key={match.key}
        action={logBattery}
        submitLabel={existing ? "Yes, I'm changing the battery" : "Log battery"}
        submitVariant={existing ? "danger" : "primary"}
        pendingLabel="Logging…"
        onSuccess={() => {
          edit({ battery: "" });
          refresh();
        }}
      >
        <input type="hidden" name="matchKey" value={match.key} />
        <input type="hidden" name="matchLabel" value={match.label} />
        {existing && <input type="hidden" name="overwrite" value="1" />}
        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Match"
            className={`${selectClass} !w-28`}
            value={match.key}
            onChange={(e) => edit({ matchKey: e.target.value })}
          >
            {ours.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Battery"
            name="battery"
            required
            className={`${selectClass} !w-auto min-w-32 flex-1`}
            value={battery}
            onChange={(e) => edit({ battery: e.target.value })}
          >
            <option value="" disabled>
              Battery #
            </option>
            {BATTERIES.map((n) => (
              <option key={n} value={n}>
                Battery {n}
              </option>
            ))}
          </select>
        </div>
      </ActionForm>
    </div>
  );
}
