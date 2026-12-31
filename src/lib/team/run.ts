// The team's work on Nexy Cloud: a plan, or one task, as one turn of the person's own engine (its "planner" and
// "teammate" packs), paid by their plan: the gate gives each its own ticket. The engine keeps none of it; the work
// is on the project.
import { randomUUID } from "node:crypto";
import { keyFrom } from "../engine/key.ts";
import { refusal } from "../engine/plain-error.ts";
import { jsonIn } from "../swarm.ts";
import { PLAN_ASK, briefFor, claim, finish, planFrom, stop, type Project, type Task } from "./model.ts";
import { list, update } from "./store.ts";

const ENGINE = (process.env.NEXY_ENGINE_NEXY_ENGINE_URL ?? "").replace(/\/p\/[^/]+\/?$/, "").replace(/\/+$/, "");
const KEY = keyFrom("NEXY_ENGINE_NEXY_ENGINE_KEY_FILE", "NEXY_ENGINE_NEXY_ENGINE_KEY");
const MODEL = (process.env.NEXY_NETWORK_MODEL ?? "").trim();
export const teamsHere = (): boolean => process.env.NEXY_PLACE === "cloud" && process.env.NEXY_TEAMS === "1" && !!ENGINE;

export interface Asker { owner: string; account: string; ticket: string }
export class Busy extends Error {}

async function turn(bot: "planner" | "teammate", who: Asker, ask: string, system = ""): Promise<string> {
  const res = await fetch(`${ENGINE}/p/${bot}/v1/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(295_000),
    headers: { "content-type": "application/json", ...(KEY ? { authorization: `Bearer ${KEY}` } : {}), "x-nexy-user": who.account, "x-nexy-ticket": who.ticket,
      "x-session-id": `team-${randomUUID()}`, "x-nexy-keep": "no" },
    body: JSON.stringify({ model: bot, messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: ask }],
      ...(MODEL ? { upstream_model: `${MODEL}+boost` } : {}) }),
  });
  const text = await res.text();
  let body: any = null;
  try { body = JSON.parse(text); } catch { /* said below */ }
  const choice = body?.choices?.[0], reply = String(choice?.message?.content ?? "").trim();
  if (res.ok && reply && choice?.finish_reason !== "error") return choice.finish_reason === "length" ? `${reply}\n\n*(This answer reached its longest length.)*` : reply;
  const said = String(body?.nexy?.error ?? body?.error ?? `the engine answered ${res.status}`).slice(0, 400);
  // the lane's own words (the plan used up, the servers busy) are kept; anything else is a plain failure
  const r = refusal(said);
  if (r?.code === 402) throw new Error(r.message);
  if (res.status === 503 || res.status === 429 || /\b(?:429|502|503)\b/.test(said)) throw new Busy(r?.message ?? "Premium is busy right now.");
  console.warn(`[nexy] team ${bot}: ${said.slice(0, 200)}`);
  throw new Error(r?.message ?? "the work did not finish");
}

export async function plan(who: Asker, objective: string): Promise<Project> {
  const t0 = Date.now();
  for (let n = 1; ; n++) {
    const text = await turn("planner", who, PLAN_ASK(objective));
    try { return planFrom(jsonIn(text), objective); }
    catch (e) {
      console.warn(`[nexy] team plan ${n} unusable (${text.length} chars): ${(e as Error).message}`);
      // a second try only while the ask's ticket still pays for one
      if (n === 2 || Date.now() - t0 > 120_000) throw new Error("the plan came back unusable");
    }
  }
}

/** Runs a task that is already marked as started, and records how it went. */
export async function work(who: Asker, p: Project, id: string): Promise<{ project: Project | null; task: Task | null; busy: boolean; error: string }> {
  let end: { result: string } | { error: string; busy?: boolean };
  try {
    const { system, ask } = briefFor(p, id);
    end = { result: await turn("teammate", who, ask, system) };
  } catch (e) {
    const err = e as Error;
    end = { error: err.name === "TimeoutError" ? "the work took too long" : err.message, busy: err instanceof Busy };
  }
  const done = await update(who.owner, p.id, (q) => finish(q, id, end));
  return { project: done?.project ?? null, task: done?.out ?? null, busy: "busy" in end && !!end.busy, error: "error" in end ? end.error : "" };
}

/** The gate's clock: one task of whichever project's team is at work, longest waiting first. more: ask again; wait: not at once. */
export async function step(who: Asker): Promise<{ ran: boolean; more: boolean; wait?: number }> {
  const mine = (await list(who.owner)).filter((p) => p.autopilot?.state === "running").sort((a, b) => a.autopilot!.at - b.autopilot!.at);
  let waiting = false;
  for (const p of mine) {
    const got = await update(who.owner, p.id, (q) => claim(q));
    if (!got) continue;
    if ("task" in got.out) {
      const r = await work(who, got.project, got.out.task.id);
      return { ran: true, more: true, ...(r.busy ? { wait: 60 } : {}) };
    }
    waiting ||= got.out.wait;
  }
  return { ran: false, more: waiting, ...(waiting ? { wait: 15 } : {}) };
}

/** The gate says the team may not go on (the plan is used up, the day's runs are done): every team at work stops and says why. */
export async function halt(owner: string, why: string): Promise<void> {
  for (const p of await list(owner)) if (p.autopilot?.state === "running") await update(owner, p.id, (q) => stop(q, "stopped", why));
}
