"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/action-form";
import {
  addPartsTags,
  clampLayout,
  deletePartsTag as deletePartsTagFromStore,
  readBatteries,
  readResponses,
  readSettings,
  writeBatteries,
  writeResponses,
  writeSettings,
} from "@/lib/store";
import { triggerTestAlert } from "@/lib/queue-monitor";
import { syncSoon, testSyncConnection } from "@/lib/sync";
import { isNameLikeLabel, LAYOUT_LIMITS, PARTS_LIMITS, type Layout, type Question, type QuestionType } from "@/lib/types";

const fail = (message: string): ActionState => ({ ok: false, message });
const ok = (message: string): ActionState => ({ ok: true, message });
const str = (v: FormDataEntryValue | null) => (typeof v === "string" ? v.trim() : "");

function validUrl(raw: string) {
  if (!raw) return true;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

export async function saveDisplaySettings(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const eventName = str(fd.get("eventName")).slice(0, 120);
  const streamUrl = str(fd.get("streamUrl"));
  const nexusUrl = str(fd.get("nexusUrl"));
  if (!validUrl(streamUrl)) return fail("The stream URL must start with http:// or https://.");
  if (!validUrl(nexusUrl)) return fail("The Nexus URL must start with http:// or https://.");
  const eventKey = str(fd.get("eventKey")).toLowerCase();
  if (eventKey && !/^[a-z0-9]{4,20}$/.test(eventKey))
    return fail("The event key should be letters and numbers only, like 2027casj.");
  const current = await readSettings();
  const tbaApiKey = str(fd.get("clearTbaApiKey")) === "on" ? "" : str(fd.get("tbaApiKey")) || current.tbaApiKey;
  await writeSettings({
    ...current,
    eventName,
    streamUrl,
    nexusUrl,
    eventKey,
    tbaApiKey,
    autoStream: fd.get("autoStream") !== null,
  });
  revalidatePath("/", "layout");
  return ok("Display settings saved.");
}

export async function saveLayoutSettings(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { streamWidth: w, streamHeight: h } = LAYOUT_LIMITS;
  const width = Number(fd.get("streamWidth"));
  const height = Number(fd.get("streamHeight"));
  if (!Number.isFinite(width) || width < w.min || width > w.max)
    return fail(`Stream width must be between ${w.min}% and ${w.max}%.`);
  if (!Number.isFinite(height) || height < h.min || height > h.max)
    return fail(`Stream height must be between ${h.min}% and ${h.max}%.`);
  await writeSettings({ ...(await readSettings()), layout: clampLayout({ streamWidth: width, streamHeight: height }) });
  revalidatePath("/", "layout");
  return ok("Layout saved.");
}

export async function saveClockSettings(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const clockFormat = str(fd.get("clockFormat"));
  if (clockFormat !== "12" && clockFormat !== "24") return fail("Pick a 12-hour or 24-hour clock.");
  const volume = Number(fd.get("alarmVolume"));
  if (!Number.isInteger(volume) || volume < 0 || volume > 100) return fail("Alarm volume must be between 0 and 100.");
  await writeSettings({ ...(await readSettings()), clockFormat, alarmVolume: volume });
  revalidatePath("/", "layout");
  return ok("Clock and alarm settings saved.");
}

export async function logBattery(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const matchKey = str(fd.get("matchKey"));
  const label = str(fd.get("matchLabel")).slice(0, 20) || matchKey;
  const battery = Number(fd.get("battery"));
  if (!/^[a-z0-9]+_[a-z0-9]+$/.test(matchKey)) return fail("Pick a match.");
  if (!Number.isInteger(battery) || battery < 1 || battery > 12) return fail("Pick a battery from 1 to 12.");
  const batteries = await readBatteries();
  const existing = batteries[matchKey];
  if (existing && existing.battery !== battery && fd.get("overwrite") !== "1")
    return fail(`${label} already has battery ${existing.battery}. Confirm you're changing it to overwrite.`);
  await writeBatteries({ ...batteries, [matchKey]: { battery, updatedAt: new Date().toISOString() } });
  return ok(`Battery ${battery} logged for ${label}.`);
}

/** Called directly from the display when a panel divider is dragged. */
export async function saveLayout(layout: Layout): Promise<void> {
  await writeSettings({ ...(await readSettings()), layout: clampLayout(layout) });
}

const QUESTION_TYPES: QuestionType[] = ["text", "longtext", "yesno", "choice", "parts"];

export async function saveSurveyQuestions(_prev: ActionState, fd: FormData): Promise<ActionState> {
  let raw: unknown;
  try {
    raw = JSON.parse(str(fd.get("questions")));
  } catch {
    return fail("Couldn't read the questions. Reload the page and try again.");
  }
  if (!Array.isArray(raw)) return fail("Couldn't read the questions. Reload the page and try again.");
  if (raw.length > 30) return fail("A survey can have at most 30 questions.");

  // Ids are resolved before validating links, so a "parts" field can reference a choice question
  // that was just added in this same save (which may not have a stable id yet).
  const ids = raw.map((q) => (typeof q?.id === "string" && /^[\w-]{1,40}$/.test(q.id) ? q.id : randomUUID()));
  if (new Set(ids).size !== ids.length) return fail("Duplicate question found. Reload the page and try again.");

  const questions: Question[] = [];
  for (const [i, q] of raw.entries()) {
    const label = typeof q?.label === "string" ? q.label.trim().slice(0, 200) : "";
    if (!label) return fail(`Question ${i + 1} needs some text.`);
    if (isNameLikeLabel(label))
      return fail(
        `Question ${i + 1} ("${label}") duplicates the survey's built-in "Your name" field. Remove it — every report already asks for the reporter's name.`,
      );
    const type: QuestionType = QUESTION_TYPES.includes(q.type) ? q.type : "text";
    const options: string[] =
      type === "choice" && Array.isArray(q.options)
        ? q.options.map((o: unknown) => String(o).trim().slice(0, 100)).filter(Boolean).slice(0, 20)
        : [];
    if (type === "choice" && options.length < 2) return fail(`Question ${i + 1} needs at least two options.`);

    let linkedQuestionId: string | undefined;
    if (type === "parts") {
      const linkIdx = raw.findIndex((_, j) => ids[j] === q.linkedQuestionId);
      // Must come earlier in the list so it's answered by the time the parts field would show up.
      if (linkIdx === -1 || linkIdx >= i || raw[linkIdx]?.type !== "choice")
        return fail(`Question ${i + 1} ("${label}") needs to be linked to a multiple-choice question above it.`);
      linkedQuestionId = ids[linkIdx];
    }

    questions.push({ id: ids[i], label, type, required: Boolean(q.required), options, linkedQuestionId });
  }
  await writeSettings({ ...(await readSettings()), questions });
  revalidatePath("/", "layout");
  return ok("Survey questions saved.");
}

export async function submitSurvey(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const settings = await readSettings();
  const submittedBy = str(fd.get("submittedBy")).slice(0, 80);
  if (!submittedBy) return fail("Please enter your name.");
  const answers: { label: string; value: string }[] = [];
  // Collected after validation passes, so a later required-field failure can't grow the
  // vocabulary with tags from a report that never actually got sent.
  const tagsToLearn: { linkedQuestionId: string; value: string; tags: string[] }[] = [];

  for (const q of settings.questions) {
    if (q.type === "parts") {
      // Contingent: only in play (and only required) once the question it depends on is
      // answered — if that question is itself optional and left blank, this field never showed.
      const linkedValue = str(fd.get(`q_${q.linkedQuestionId}`));
      if (!linkedValue) {
        answers.push({ label: q.label, value: "" });
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(str(fd.get(`q_${q.id}`)) || "[]");
      } catch {
        return fail(`Couldn't read “${q.label}”. Reload the page and try again.`);
      }
      const tags = Array.isArray(parsed)
        ? [...new Set(parsed.map((t) => String(t).trim().slice(0, PARTS_LIMITS.maxTagLength)).filter(Boolean))].slice(
            0,
            PARTS_LIMITS.maxTags,
          )
        : [];
      if (tags.length === 0 && q.required) return fail(`Please add at least one part for “${q.label}”.`);
      if (tags.length > 0 && q.linkedQuestionId) tagsToLearn.push({ linkedQuestionId: q.linkedQuestionId, value: linkedValue, tags });
      answers.push({ label: q.label, value: tags.join(", ") });
      continue;
    }

    const value = str(fd.get(`q_${q.id}`)).slice(0, 2000);
    if (!value) {
      if (q.required) return fail(`Please answer “${q.label}”.`);
    } else if (q.type === "yesno" && value !== "Yes" && value !== "No") {
      return fail(`Please answer “${q.label}” with yes or no.`);
    } else if (q.type === "choice" && !q.options.includes(value)) {
      return fail(`Please pick one of the options for “${q.label}”.`);
    }
    answers.push({ label: q.label, value });
  }
  if (!answers.some((a) => a.value)) return fail("Fill in at least one answer before sending.");

  const responses = await readResponses();
  responses.unshift({
    id: randomUUID(),
    submittedAt: new Date().toISOString(),
    submittedBy,
    eventName: settings.eventName,
    answers,
  });
  await writeResponses(responses.slice(0, 1000));
  for (const t of tagsToLearn) await addPartsTags(t.linkedQuestionId, t.value, t.tags);
  revalidatePath("/survey/responses");
  // Fire-and-forget: the report is already saved locally, so the slow part (writing to the
  // external database) never delays the "report sent" response the pit crew sees.
  syncSoon();
  return ok("Report sent. The pit crew will see it right away.");
}

export async function clearSurveyResponses(): Promise<ActionState> {
  await writeResponses([]);
  revalidatePath("/survey/responses");
  return ok("All reports deleted.");
}

export async function saveQueueSettings(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const chimeVolume = Number(fd.get("chimeVolume"));
  const duckLevel = Number(fd.get("duckLevel"));
  if (!Number.isInteger(chimeVolume) || chimeVolume < 0 || chimeVolume > 100)
    return fail("Chime volume must be between 0 and 100.");
  if (!Number.isInteger(duckLevel) || duckLevel < 0 || duckLevel > 100)
    return fail("Music level during alerts must be between 0 and 100.");

  await writeSettings({
    ...(await readSettings()),
    queueAlertEnabled: fd.get("queueAlertEnabled") !== null,
    chimeVolume,
    duckLevel,
  });
  revalidatePath("/", "layout");
  return ok("Queue alert settings saved.");
}

export async function testQueueAlert(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const alliance = str(fd.get("alliance"));
  if (alliance !== "red" && alliance !== "blue") return fail("Pick the red or blue alliance to test.");
  const result = await triggerTestAlert(alliance);
  return result.ok ? ok(result.message) : fail(result.message);
}

export async function saveRobotSettings(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const robotHost = str(fd.get("robotHost"));
  if (!robotHost) return fail("Enter the robot's IP address.");
  const port = Number(fd.get("robotSshPort"));
  if (!Number.isInteger(port) || port < 1 || port > 65535) return fail("The SSH port must be between 1 and 65535.");
  const robotSshUsername = str(fd.get("robotSshUsername"));
  const robotWpilogDir = str(fd.get("robotWpilogDir"));
  const robotHootLogDir = str(fd.get("robotHootLogDir"));

  const current = await readSettings();
  const newPassword = str(fd.get("robotSshPassword"));
  const robotSshPassword = str(fd.get("clearRobotSshPassword")) === "on" ? "" : newPassword || current.robotSshPassword;

  await writeSettings({
    ...current,
    robotHost,
    robotSshPort: port,
    robotSshUsername,
    robotSshPassword,
    robotWpilogDir,
    robotHootLogDir,
  });
  revalidatePath("/", "layout");
  return ok("Robot connection settings saved.");
}

export async function deletePartsTag(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const linkedQuestionId = str(fd.get("linkedQuestionId"));
  const value = str(fd.get("value"));
  const tag = str(fd.get("tag"));
  if (!linkedQuestionId || !value || !tag) return fail("Couldn't read which tag to remove. Reload the page and try again.");
  await deletePartsTagFromStore(linkedQuestionId, value, tag);
  revalidatePath("/settings");
  return ok(`Removed “${tag}”.`);
}

export async function saveSyncSettings(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const current = await readSettings();
  const newConnectionString = str(fd.get("dbConnectionString"));
  const dbConnectionString =
    str(fd.get("clearDbConnectionString")) === "on" ? "" : newConnectionString || current.dbConnectionString;
  await writeSettings({ ...current, syncEnabled: fd.get("syncEnabled") !== null, dbConnectionString });
  revalidatePath("/settings");
  return ok("Sync settings saved.");
}

export async function testDbConnection(): Promise<ActionState> {
  const settings = await readSettings();
  if (!settings.dbConnectionString) return fail("Paste a connection string and save before testing.");
  const result = await testSyncConnection(settings.dbConnectionString);
  return result.ok ? ok(result.message) : fail(result.message);
}
