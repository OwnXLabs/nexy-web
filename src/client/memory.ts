import { httpMsg, errText } from "./http";
import { renderMd } from "./md";
import { triggerChip, triggerText } from "./triggers";
import { inCloud, keepsHere, keepsOnceSignedIn, kept } from "./place";
import { MEMORY_ELSEWHERE, MEMORY_SIGNIN, ROUTINES_ELSEWHERE, ROUTINES_SIGNIN } from "../lib/routine-ask.ts";
export type MemCmd =
  | { kind: "memShow" } | { kind: "memForget" }
  | { kind: "routineMake"; cron: string; local: string; human: string; prompt: string; name: string }
  | { kind: "routineList" } | { kind: "routineStop"; what: string } | { kind: "routineRunLast" };

export interface MemUI {
  push(who: "ai", html: string): HTMLElement;
  block(el: HTMLElement): void;
  isPrivate(): boolean;
}

// the routine set in this page, so "run it now" right after means that routine; id: the agent's,
// unknown for one carried over from an example
let lastRoutine: { id?: string; name: string; prompt: string; human: string } | null = null;

/**
 * One run, now, by the agent itself: the routine's own run, as its schedule will run it, and its
 * result in the chat, never a chat turn about it that could refuse or make a second routine.
 */
async function runRoutine(r: { id?: string; name: string; prompt: string }, ui: MemUI): Promise<void> {
  let id = r.id;
  if (!id) {
    const { routines } = await call("/api/v1/routines");
    id = (routines as any[]).find((x) => !x.pending && !x.trigger && x.name === r.name && x.prompt === r.prompt)?.id;
    if (!id) { ui.push("ai", "That routine is not set any more. Say <b>show my routines</b> to see them."); return; }
  }
  try {
    const { run } = await call("/api/v1/routines", { method: "PATCH", body: JSON.stringify({ id, action: "run" }) });
    const reply = String(run?.reply ?? "").trim();
    ui.push("ai", reply ? renderMd(reply) : "It ran, and had nothing to report this time.");
  } catch (e) {
    ui.push("ai", `It could not run just now: ${esc(errText(e))} It still runs on its schedule.`);
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** The device's time zone, e.g. "Asia/Manila": routine times are read and shown in it. */
export const deviceZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

const LOCAL = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
/** A moment on this device's clock: "Fri 13 Nov, 8:00 am". */
export const localTime = (iso: string): string => LOCAL.format(new Date(iso));

const clock = (h: number, m: number) => `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;

/** A schedule in plain words. tz: the zone it runs in; null when the agent reads it in UTC. */
export function scheduleText(schedule: string, tz: string | null): string {
  const s = schedule.trim().toLowerCase();
  const every = /^every (\d+)([mhd])$/.exec(s);
  if (every) {
    const unit = { m: "minute", h: "hour", d: "day" }[every[2] as "m" | "h" | "d"];
    return every[1] === "1" ? `every ${unit}` : `every ${every[1]} ${unit}s`;
  }
  const daily = /^daily (\d{1,2}):(\d{2})$/.exec(s), cron = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|mon-fri)$/.exec(s);
  const text = daily ? `every day at ${clock(+daily[1], +daily[2])}`
    : cron ? `${cron[3] === "*" ? "every day" : "every weekday"} at ${clock(+cron[2], +cron[1])}`
    : schedule;
  return tz == null ? `${text} (UTC)` : tz === deviceZone() ? text : `${text} (${tz} time)`;
}

/** A schedule as a short chip label: "Weekdays 7:30 am", "Daily 8:00 am", "Every 2 hours". */
export function scheduleChip(schedule: string): string {
  const s = schedule.trim().toLowerCase();
  const every = /^every (\d+)([mhd])$/.exec(s);
  if (every) {
    const unit = { m: "minute", h: "hour", d: "day" }[every[2] as "m" | "h" | "d"];
    return every[1] === "1" ? `Every ${unit}` : `Every ${every[1]} ${unit}s`;
  }
  const daily = /^daily (\d{1,2}):(\d{2})$/.exec(s), cron = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|mon-fri)$/.exec(s);
  if (daily) return `Daily ${clock(+daily[1], +daily[2])}`;
  if (cron) return `${cron[3] === "*" ? "Daily" : "Weekdays"} ${clock(+cron[2], +cron[1])}`;
  return schedule;
}

export function parseSchedule(text: string, now = new Date()): { cron: string; local: string; human: string; prompt: string } | null {
  const m = /^\s*(?:please\s+)?(?:(?:every|each)\s+(day|morning|evening|night|weekday|hour|sunday|monday|tuesday|wednesday|thursday|friday|saturday)|(daily|hourly))(?:\s+at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?\s*[,:-]?\s+(.{4,})$/i.exec(text);
  if (!m) return null;
  const unit = (m[1] ?? (m[2]?.toLowerCase() === "hourly" ? "hour" : "day")).toLowerCase();
  const prompt = m[6].trim();
  if (unit === "hour") return { cron: "0 * * * *", local: "0 * * * *", human: "every hour", prompt };
  let h = m[3] ? Number(m[3]) : unit === "morning" ? 8 : unit === "evening" ? 18 : unit === "night" ? 21 : 9;
  const min = m[4] ? Number(m[4]) : 0;
  if (m[5]?.toLowerCase() === "pm" && h < 12) h += 12;
  if (m[5]?.toLowerCase() === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  const local = new Date(now); local.setHours(h, min, 0, 0);
  const uh = local.getUTCHours(), um = local.getUTCMinutes(), shift = local.getUTCDay() - local.getDay();
  const s = shift > 1 ? -1 : shift < -1 ? 1 : shift;
  const dow = (d: number) => (((d + s) % 7) + 7) % 7;
  const at = `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  // cron: the same in UTC, for an agent that reads schedules in UTC; local: on this device's clock
  const onClock = (days: string) => `${min} ${h} * * ${days}`;
  if (unit === "weekday") return { cron: `${um} ${uh} * * ${[1, 2, 3, 4, 5].map(dow).join(",")}`, local: onClock("1-5"), human: `every weekday at ${at}`, prompt };
  const d = DAYS.indexOf(unit);
  if (d >= 0) return { cron: `${um} ${uh} * * ${dow(d)}`, local: onClock(String(d)), human: `every ${unit[0].toUpperCase()}${unit.slice(1)} at ${at}`, prompt };
  return { cron: `${um} ${uh} * * *`, local: onClock("*"), human: `every day at ${at}`, prompt };
}

export function matchMemory(text: string): MemCmd | null {
  const t = text.trim();
  if (/^(?:what do you remember|what do you know about me|show (?:me )?(?:your|my) memory|what have you remembered)\b/i.test(t)) return { kind: "memShow" };
  if (/^(?:please\s+)?forget (?:everything|all of it|what you remember|our conversations|all our conversations)\b/i.test(t)) return { kind: "memForget" };
  if (/^(?:show|list|what are) (?:me )?(?:my|the) routines?\b|^my routines$/i.test(t)) return { kind: "routineList" };
  const stop = /^(?:stop|cancel|delete|remove) (?:the |my )?(.+?) routine\b/i.exec(t);
  if (stop) return { kind: "routineStop", what: stop[1] };
  const s = parseSchedule(t);
  if (s) return { kind: "routineMake", ...s, name: s.prompt.replace(/^(?:send me|give me|tell me|remind me to|remind me)\s+/i, "").slice(0, 60) };
  if (lastRoutine && /^(?:please\s+)?(?:run|do|try|test)\s+(?:it|that|this|the routine)(?:\s+(?:now|once|again))?\b/i.test(t)) return { kind: "routineRunLast" };
  return null;
}

/** Leaving an example that set a routine: "run it now" next means that routine, not "run what?" */
export function noteExampleRoutine(firstMessage: string): void {
  const s = parseSchedule(firstMessage.trim());
  if (s) lastRoutine = { name: s.prompt.slice(0, 60), prompt: s.prompt, human: s.human };
}

const EVAL = typeof location !== "undefined" && new URLSearchParams(location.search).get("eval") === "1";

async function call(path: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(path, { ...init, headers: { "content-type": "application/json", ...(EVAL ? { "x-nexy-eval": "1" } : {}), ...(init.headers ?? {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.note ?? d?.error ?? httpMsg(r.status));
  if (d?.available === false) throw new NotKept(String(d.note ?? "The agent engine picked in Settings does not keep this."));
  return d;
}
// the engine in use keeps no memory or routines: said plainly, never as a failure
class NotKept extends Error {}

function blockEl(title: string, right: string, rows: string, foot = "", cls = ""): HTMLElement {
  const el = document.createElement("div");
  el.className = cls ? `block ${cls}` : "block";
  el.innerHTML = `<div class="bh">${esc(title)}<span class="r">${esc(right)}</span></div>${rows}${foot}`;
  return el;
}
const row = (k: string, v: string, off = false) => `<div class="row"><span class="led${off ? " off" : " ok"}"></span><span>${esc(k)}</span><span class="v">${esc(v)}</span></div>`;

export async function playMemory(cmd: MemCmd, ui: MemUI): Promise<void> {
  // the server refuses these to this visitor: said plainly, never a card that fails
  if (!keepsHere) {
    const mem = cmd.kind === "memShow" || cmd.kind === "memForget";
    ui.push("ai", keepsOnceSignedIn ? (mem ? MEMORY_SIGNIN : ROUTINES_SIGNIN) : mem ? MEMORY_ELSEWHERE : ROUTINES_ELSEWHERE);
    return;
  }
  try {
    if (cmd.kind === "memShow") {
      const { items } = await call("/api/v1/memory");
      if (!items.length) { ui.push("ai", "I am not keeping any conversations right now. Nothing is stored for me to remember."); return; }
      const rows = items.slice(0, 8).map((x: any) => row(x.title, `${x.messages} messages${x.startedAt ? ` · ${new Date(x.startedAt).toLocaleDateString()}` : ""}`)).join("") +
        (items.length > 8 ? row(`and ${items.length - 8} more`, "", true) : "");
      const foot = `<div class="ba"><a class="btn small" href="/api/v1/memory?export=1" download="nexy-memory.json">Export</a> <button class="btn small" data-forget>Forget all</button></div>`;
      const el = blockEl("What I remember", `${items.length} conversation${items.length === 1 ? "" : "s"}, ${kept}`, rows, foot);
      wireForget(el, items.length, ui);
      ui.block(el);
      ui.push("ai", `These are the conversations I keep, all ${kept}. Export takes them with you to another engine; forget removes them for good.`);
      return;
    }
    if (cmd.kind === "memForget") {
      const { items } = await call("/api/v1/memory");
      if (!items.length) { ui.push("ai", "There is nothing to forget: I am not keeping any conversations."); return; }
      const el = blockEl("Forget everything?", "cannot be undone", row(`${items.length} conversation${items.length === 1 ? "" : "s"} I keep`, kept),
        `<div class="ba"><button class="btn small" data-forget>Forget all ${items.length}</button></div>`);
      wireForget(el, items.length, ui, true);
      ui.block(el);
      return;
    }
    if (cmd.kind === "routineMake") {
      if (ui.isPrivate()) { ui.push("ai", "A routine keeps its results, so I cannot set one up from an ultra-private chat. End the private session first."); return; }
      // the schedule on this device's clock, with the UTC one for an agent without time zones
      const { routine } = await call("/api/v1/routines", { method: "POST", body: JSON.stringify({ name: cmd.name, schedule: cmd.local, utcSchedule: cmd.cron, tz: deviceZone(), prompt: cmd.prompt }) });
      ui.block(blockEl(`Routine: ${cmd.name}`, cmd.human, row("What it does", cmd.prompt) + row("When", cmd.human) +
        row("Next run", routine.nextRunAt ? localTime(routine.nextRunAt) : "set by the scheduler"), "", "routine"));
      lastRoutine = { id: routine.id ? String(routine.id) : undefined, name: cmd.name, prompt: cmd.prompt, human: cmd.human };
      ui.push("ai", `Set. I will do this ${esc(cmd.human)}, ${inCloud ? "even when Nexy is closed" : "on this machine"}, and keep the result.${inCloud ? " Each run counts as one message." : ""} Say <b>show my routines</b> to see the latest one. Here is the first one now, so you can see what it looks like.`);
      // a first run straight away: what the owner will get, without waiting for the schedule
      await runRoutine(lastRoutine, ui);
      return;
    }
    if (cmd.kind === "routineRunLast") {
      if (!lastRoutine) { ui.push("ai", "There is no routine from this chat to run. Say <b>show my routines</b> to see them."); return; }
      await runRoutine(lastRoutine, ui);
      return;
    }
    if (cmd.kind === "routineList") {
      const { routines } = await call("/api/v1/routines");
      if (!routines.length) { ui.push("ai", "No routines yet. Try “every weekday at 8am, summarise what my projects need”."); return; }
      const waiting = routines.filter((r: any) => r.pending), live = routines.filter((r: any) => !r.pending);
      if (live.length) ui.block(listEl(live));
      for (const r of waiting) ui.block(pendingEl(r, (html) => ui.push("ai", html)));
      if (waiting.length) ui.push("ai", waitingText(waiting));
      const latest = routines.find((r: any) => r.lastResult);
      if (latest) ui.push("ai", `Latest from <b>${esc(latest.name)}</b>:${renderMd(String(latest.lastResult).slice(0, 700))}`);
      return;
    }
    if (cmd.kind === "routineStop") {
      const { routines } = await call("/api/v1/routines");
      const hit = routines.filter((r: any) => r.name.toLowerCase().includes(cmd.what.toLowerCase()));
      if (hit.length !== 1) { ui.push("ai", hit.length ? `More than one routine matches “${esc(cmd.what)}”: ${hit.map((r: any) => esc(r.name)).join(", ")}. Which one?` : `No routine matches “${esc(cmd.what)}”. Nothing was stopped.`); return; }
      await call(`/api/v1/routines?id=${encodeURIComponent(hit[0].id)}`, { method: "DELETE" });
      ui.push("ai", `Stopped <b>${esc(hit[0].name)}</b>. It will not run again.`);
    }
  } catch (e) {
    if (e instanceof NotKept) { ui.push("ai", esc(e.message)); return; }
    ui.push("ai", `That did not work: <code>${esc(errText(e))}</code>`);
  }
}

// what put outside content in front of the agent, in plain words
function originText(o: unknown): string {
  if (!o) return "not known";
  const plain: Record<string, string> = { read_page: "a web page", web_search: "a web search", run: "a command", list_files: "file names", read_file: "a file", recall: "saved notes" };
  return String(o).split(", ").map((p) => {
    if (p === "earlier in this chat") return p;
    if (p === "content passed in with the message") return "an attached file, mail or page";
    const [tool, ...rest] = p.split(" ");
    return `${plain[tool] ?? "outside content"}${rest.length ? ` (${rest.join(" ")})` : ""}`;
  }).join(", ");
}

// an event run holds someone else's words, so the agent runs it read-only, at most this often
const READ_ONLY = "read only: it can't reply, send or delete anything";
const EVENT_GAP = "at most once every 5 minutes";
const settled = (r: { trigger?: string | null }) => (r.trigger ? "Turned on" : "Confirmed");
// a card's header once answered: no longer "off until you turn it on"
const settledHead = (text: string, r: { trigger?: string | null }) =>
  text === "Discarded" ? "discarded" : r.trigger ? "on: runs when it arrives, read only" : "running on its schedule";

function waitingText(waiting: any[]): string {
  const one = waiting.length === 1, head = `${one ? "One routine is" : `${waiting.length} routines are`} waiting for you.`;
  if (!waiting.some((r) => r.trigger)) return `${head} I set ${one ? "it" : "them"} up while reading something from outside, so ${one ? "it" : "they"} will not run until you confirm.`;
  return `${head} A routine that starts when an email or a file arrives always waits for you to turn it on, and even then it can only read.`;
}

/** A routine waiting for the owner: made from outside content, or started by events. */
function pendingEl(r: any, say: (html: string) => void): HTMLElement {
  const buttons = r.trigger
    ? `<div class="ba"><button class="btn small" data-discard>Discard</button> <button class="btn small" data-confirm>Turn on</button></div>`
    : `<div class="ba"><button class="btn small" data-confirm>Confirm</button> <button class="btn small" data-discard>Discard</button></div>`;
  // a trigger made in chat waits by design; only outside content it was made from is worth naming
  const from = String(r.origin ?? "").split(", ").filter((p) => p && p !== "an event trigger made in chat").join(", ");
  // confirming sends this device's zone, so an agent with zones runs it on this clock
  const rows = r.trigger
    ? row("When", triggerText(r.trigger), true) + row("Does", r.prompt, true) + row("Can", READ_ONLY, true) + row("Limit", EVENT_GAP, true) + (from ? row("Came from", originText(from), true) : "")
    : row("What it will run", r.prompt, true) + row("When", scheduleText(r.schedule, r.tz == null ? null : deviceZone()), true) + row("Came from", originText(r.origin), true);
  const el = blockEl(`Waiting for you: ${r.name}`, r.trigger ? "off until you turn it on" : "not running yet", rows, buttons, "routine");
  // every card for this routine, earlier in the chat or in a saved copy, is settled with it
  el.dataset.routine = String(r.id);
  wireCard(el, r, say);
  return el;
}

const statusText = (s: unknown): string => {
  if (s == null || s === "") return "";
  const t = String(s);
  return t === "ok" ? "done" : t === "running" ? "running now" : /^error\b/i.test(t) ? "did not finish" : t.slice(0, 40);
};

/** One routine in the list: its chip, when it last ran and how that went, its result, Pause or Resume and Delete. */
function listRow(r: any): string {
  const chip = r.trigger ? `⚡ ${triggerChip(r.trigger)}` : `🕖 ${scheduleChip(r.schedule)}`;
  const zone = r.trigger ? "" : r.tz == null ? "in UTC" : r.tz === deviceZone() ? "" : `in ${r.tz} time`;
  const last = r.lastRunAt ? `last ${localTime(r.lastRunAt)}${statusText(r.lastStatus) ? ` · ${statusText(r.lastStatus)}` : ""}` : "not run yet";
  // on Nexy Cloud a run whose time has come may wait for a free computer, or for tomorrow's messages
  const late = inCloud && r.nextRunAt && Date.parse(r.nextRunAt) < Date.now() - 120_000;
  const next = r.enabled && !r.trigger && r.nextRunAt ? (late ? "waiting for its turn" : `next ${localTime(r.nextRunAt)}`) : "";
  const text = [r.enabled ? "" : "paused", r.trigger ? "read only" : "", zone, next, last].filter(Boolean).join(" · ");
  const acts = `${r.lastResult ? `<button class="btn small" type="button" data-result>See result</button> ` : ""}` +
    `<button class="btn small" type="button" data-pause>${r.enabled ? "Pause" : "Resume"}</button> <button class="btn small" type="button" data-delete>Delete</button>`;
  return `<div class="row" data-rid="${esc(String(r.id))}"><span class="led${r.enabled ? " ok" : " off"}"></span><span>${esc(r.name)}</span>` +
    `<span class="v"><span class="chip">${esc(chip)}</span> ${esc(text)} <span class="rb">${acts}</span></span></div>`;
}

function listEl(live: any[]): HTMLElement {
  const el = blockEl("Routines", `${live.length} ${kept}`, live.map(listRow).join(""), "", "routine");
  for (const r of live) wireRow(el, r);
  return el;
}

/**
 * See result opens the latest run's text under the row; Pause stops its runs until Resume, which
 * counts the next run from now; Delete asks once more, then removes it.
 */
function wireRow(root: ParentNode, r: any): void {
  const rowEl = root.querySelector<HTMLElement>(`.row[data-rid="${CSS.escape(String(r.id))}"]`);
  if (!rowEl) return;
  const see = rowEl.querySelector<HTMLButtonElement>("[data-result]"), del = rowEl.querySelector<HTMLButtonElement>("[data-delete]");
  const pause = rowEl.querySelector<HTMLButtonElement>("[data-pause]");
  live([see, del, pause]);
  // a saved copy shows the routine as it was (or predates Pause): redrawn as it stands now
  if (!pause || (pause.textContent === "Pause") !== Boolean(r.enabled)) {
    const open = rowEl.nextElementSibling;
    rowEl.outerHTML = listRow(r);
    if (open?.classList.contains("why") && !r.lastResult) open.remove();
    return wireRow(root, r);
  }
  if (pause) pause.onclick = async () => {
    pause.disabled = true;
    try {
      const d = await call("/api/v1/routines", { method: "PATCH", body: JSON.stringify({ id: r.id, action: r.enabled ? "pause" : "resume" }) });
      const now = { ...r, enabled: d?.routine?.enabled ?? !r.enabled, nextRunAt: d?.routine?.nextRunAt ?? null };
      rowEl.outerHTML = listRow(now);
      wireRow(root, now);
    } catch (e) {
      pause.disabled = false;
      rowEl.querySelector(".v")!.insertAdjacentHTML("beforeend", ` <span class="feednote bad">Nothing changed: ${esc(errText(e))}</span>`);
    }
  };
  // labels as the routine stands now, not as a saved copy left them
  if (del) del.textContent = "Delete";
  if (see) see.textContent = (rowEl.nextElementSibling as HTMLElement | null)?.dataset.result === String(r.id) ? "Hide result" : "See result";
  if (see && !r.lastResult) see.remove();
  else if (see) see.onclick = () => {
    const open = rowEl.nextElementSibling;
    if (open?.classList.contains("why") && (open as HTMLElement).dataset.result === String(r.id)) { open.remove(); see.textContent = "See result"; return; }
    const d = document.createElement("div");
    d.className = "why";
    d.dataset.result = String(r.id);
    // a model's answer: its markdown drawn by the shared safe renderer, never as raw ** and #
    d.innerHTML = `<b>${r.lastRunAt ? esc(localTime(r.lastRunAt)) : "Latest run"}</b>${renderMd(String(r.lastResult))}`;
    rowEl.after(d);
    see.textContent = "Hide result";
  };
  if (!del) return;
  let armed = false;
  del.onclick = async () => {
    if (!armed) { armed = true; del.textContent = "Yes, delete"; return; }
    del.disabled = true;
    try {
      await call(`/api/v1/routines?id=${encodeURIComponent(String(r.id))}`, { method: "DELETE" });
      rowEl.querySelector(".led")!.className = "led off";
      rowEl.querySelector(".v")!.textContent = "Deleted. It will not run again.";
      const open = rowEl.nextElementSibling;
      if (open?.classList.contains("why")) open.remove();
    } catch (e) {
      del.disabled = false;
      rowEl.querySelector(".v")!.insertAdjacentHTML("beforeend", ` <span class="feednote bad">Not deleted: ${esc(errText(e))}</span>`);
    }
  };
}

/**
 * After a reply that says a routine is waiting in Routines: its card, so the owner can answer
 * here. Only routines not already on a card in this chat.
 */
export async function showWaitingRoutines(ui: { block(el: HTMLElement): void; push(who: "ai", html: string): HTMLElement }, root: () => ParentNode): Promise<void> {
  if (!keepsHere) return;
  const { routines } = await call("/api/v1/routines");
  for (const r of (routines as any[]).filter((x) => x.pending)) {
    if (root().querySelector(`[data-routine="${CSS.escape(String(r.id))}"]`)) continue;
    ui.block(pendingEl(r, (html) => ui.push("ai", html)));
  }
}

// a saved chat comes back with its buttons disabled (shell.ts revive); these work again once wired
const live = (bs: (HTMLButtonElement | null)[]) => bs.forEach((b) => { if (b) { b.disabled = false; b.removeAttribute("title"); } });

/** Confirm and Discard on a card. `say` puts the outcome in the chat; without it, in the card. */
function wireCard(el: HTMLElement, r: { id: unknown; name: string; trigger?: string | null }, say?: (html: string) => void): void {
  const buttons = [...el.querySelectorAll<HTMLButtonElement>("[data-confirm], [data-discard]")];
  live(buttons);
  const tell = (html: string) => { if (say) say(html); else el.querySelector(".ba")!.innerHTML = html; };
  for (const b of buttons) b.onclick = async () => {
    const action = b.hasAttribute("data-confirm") ? "confirm" : "discard";
    buttons.forEach((x) => { x.disabled = true; });
    try {
      const d = await call("/api/v1/routines", { method: "PATCH", body: JSON.stringify({ id: r.id, action, tz: deviceZone() }) });
      settleCards(String(r.id), action === "confirm" ? settled(r) : "Discarded", r);
      tell(action === "confirm"
        ? r.trigger
          ? `Turned on <b>${esc(r.name)}</b>. It runs when ${esc(triggerText(r.trigger))}, ${esc(EVENT_GAP)}, and can only read.`
          : `Confirmed <b>${esc(r.name)}</b>. ${d?.routine?.nextRunAt ? `First run ${esc(localTime(d.routine.nextRunAt))}.` : "It runs on its schedule."}`
        : `Discarded <b>${esc(r.name)}</b>. It will not run.`);
    } catch (e) {
      buttons.forEach((x) => { x.disabled = false; });
      if (say) say(`Nothing changed: <code>${esc(errText(e))}</code>`);
      else cardNote(el, `Nothing changed: ${errText(e)}`);
    }
  };
}

const cardNote = (el: HTMLElement, text: string) => {
  const n = document.createElement("div");
  n.className = "feednote bad";
  n.textContent = text;
  el.querySelector(".ba")!.after(n);
};

function settleCards(id: string, text: string, r: { trigger?: string | null }): void {
  document.querySelectorAll<HTMLElement>(`[data-routine="${CSS.escape(id)}"]`).forEach((c) => {
    const ba = c.querySelector(".ba"), head = c.querySelector(".bh .r");
    if (ba) ba.textContent = text;
    if (head) head.textContent = settledHead(text, r);
  });
}

/**
 * Cards shown again, in a saved chat, are brought up to date: a routine confirmed or discarded
 * since loses its buttons, and one still waiting gets working ones (a saved copy has none).
 */
export async function refreshRoutineCards(root: ParentNode): Promise<void> {
  const cards = [...root.querySelectorAll<HTMLElement>("[data-routine]")].filter((c) => c.querySelector("[data-confirm]"));
  const rows = [...root.querySelectorAll<HTMLElement>(".row[data-rid]")].filter((c) => c.querySelector("[data-delete]"));
  if (!cards.length && !rows.length) return;
  // no routines for this visitor: a saved card keeps its words, without buttons that would fail
  if (!keepsHere) {
    for (const c of cards) c.querySelector(".ba")!.textContent = keepsOnceSignedIn ? "Routines need an account" : "Routines need your own Nexy";
    for (const c of rows) { c.querySelector(".rb")?.remove(); c.querySelector(".led")!.className = "led off"; }
    return;
  }
  const { routines } = await call("/api/v1/routines");
  const byId = (id: string | undefined) => (routines as any[]).find((x) => String(x.id) === id);
  for (const c of cards) {
    const r = byId(c.dataset.routine);
    if (r?.pending) wireCard(c, r);
    else if (r) settleCards(String(r.id), settled(r), r);
    else c.querySelector(".ba")!.textContent = "No longer waiting";
  }
  // a list shown again: its buttons work on the routine as it is now, or it says it is gone
  for (const c of rows) {
    const r = byId(c.dataset.rid);
    if (r && !r.pending) wireRow(c.parentElement ?? root, r);
    else { c.querySelector(".rb")?.remove(); c.querySelector(".led")!.className = "led off"; }
  }
}

function wireForget(el: HTMLElement, n: number, ui: MemUI, direct = false): void {
  const b = el.querySelector<HTMLButtonElement>("[data-forget]");
  if (!b) return;
  let armed = direct;
  b.onclick = async () => {
    if (!armed) { armed = true; b.textContent = `Yes, forget all ${n}`; return; }
    b.disabled = true;
    try {
      const { forgotten } = await call("/api/v1/memory?all=1", { method: "DELETE" });
      ui.push("ai", `Forgotten: ${forgotten} conversation${forgotten === 1 ? "" : "s"}, removed from ${inCloud ? "your Nexy Cloud account" : "this machine"}.`);
      b.textContent = "Forgotten";
    } catch (e) {
      b.disabled = false;
      ui.push("ai", `Nothing was forgotten: <code>${esc(errText(e))}</code>`);
    }
  };
}
