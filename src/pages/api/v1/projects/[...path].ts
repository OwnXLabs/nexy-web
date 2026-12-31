import type { APIContext, APIRoute } from "astro";
import { gateUser, owner } from "../../../../lib/owner";
import { gateTeams, gateTicket } from "../../../../lib/gate-turn";
import { add, find, patch, review, start, stop, summary } from "../../../../lib/team/model";
import { MAX_PROJECTS, get, list, remove, save, update } from "../../../../lib/team/store";
import { Busy, halt, plan, step, teamsHere, work, type Asker } from "../../../../lib/team/run";

// Nexy Teams on Nexy Cloud: a person's projects, with the calls the page makes to Own Startup on an Own1. The gate
// says who the person is and whether they may (x-nexy-teams), and gives a paid ticket to what asks the model.
export const prerender = false;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const gone = () => json({ error: "no such project" }, 404);

const handle = async (ctx: APIContext): Promise<Response> => {
  const { request, params } = ctx, account = gateUser(request), word = gateTeams(request);
  const clock = String(params.path ?? "") === "step";
  // the clock may ask for a step and nothing else; a person for anything but a step
  if (!teamsHere() || !account || word !== (clock ? "clock" : "yes")) return json({ error: "A team of agents comes with Premium." }, 403);
  const who = owner(ctx), method = request.method, [id = "", what = "", taskId = "", ...rest] = String(params.path ?? "").split("/").filter(Boolean);
  if (rest.length) return gone();
  const b: any = method === "GET" || method === "DELETE" ? {} : await request.json().catch(() => null);
  if (!b || typeof b !== "object" || Array.isArray(b)) return json({ error: "invalid json" }, 400);
  const asker = (): Asker | null => { const ticket = gateTicket(request); return ticket ? { owner: who, account, ticket } : null; };
  const unpaid = () => json({ error: "This needs a plan with something left." }, 403);

  if (!id) {
    if (method === "GET") return json({ projects: (await list(who)).map(summary) });
    if (method !== "POST") return json({ error: "not allowed" }, 405);
    const objective = String(b.objective ?? "").trim().slice(0, 4000), a = asker();
    if (!objective) return json({ error: "say what the project is for" }, 400);
    if (!a) return unpaid();
    if ((await list(who)).length >= MAX_PROJECTS) return json({ error: `You have ${MAX_PROJECTS} projects. Delete one first.` }, 409);
    try { const p = await plan(a, objective); await save(who, p); return json({ project: p }); }
    catch (e) { return json({ error: (e as Error).message }, e instanceof Busy ? 503 : 502); }
  }
  if (clock) {
    if (method !== "POST") return json({ error: "not allowed" }, 405);
    if (typeof b.halt === "string") { await halt(who, b.halt); return json({ ran: false, more: false }); }
    const a = asker();
    return a ? json(await step(a)) : unpaid();
  }

  const p = await get(who, id);
  if (!p) return gone();
  if (!what) {
    if (method === "GET") return json({ project: p });
    if (method === "DELETE") return (await remove(who, id)) ? json({ ok: true }) : gone();
    // the name only: tasks are changed one at a time
    if (method !== "PUT" && method !== "PATCH") return json({ error: "not allowed" }, 405);
    const title = String(b.title ?? "").trim().slice(0, 120);
    if (!title) return json({ error: "a project needs a name" }, 400);
    const r = await update(who, id, (q) => { q.title = title; });
    return r ? json({ project: r.project }) : gone();
  }
  if (what === "tasks" && taskId && method === "PATCH") {
    const r = await update(who, id, (q) => patch(q, taskId, b));
    return !r ? gone() : "error" in r.out ? json(r.out, 400) : json({ project: r.project, ...r.out });
  }
  if (method !== "POST") return json({ error: "not allowed" }, 405);
  if (what === "tasks" && !taskId) {
    const r = await update(who, id, (q) => add(q, b.title));
    return !r ? gone() : "error" in r.out ? json(r.out, 400) : json({ project: r.project, ...r.out }, 201);
  }
  if (what === "review") {
    const r = await update(who, id, (q) => review(q, String(b.taskId ?? ""), b.verdict, b.note));
    return !r ? gone() : r.out ? json({ error: r.out }, 400) : json({ project: r.project, task: find(r.project, String(b.taskId))?.task });
  }
  if (what === "autopilot") {
    if (b.action !== "start" && b.action !== "pause") return json({ error: "action must be start or pause" }, 400);
    const r = await update(who, id, (q) => (b.action === "start" ? start(q, b.skip) : stop(q, "paused")));
    return r ? json({ project: r.project }) : gone();
  }
  if (what === "run") {
    const a = asker(), want = String(b.taskId ?? "");
    if (!a) return unpaid();
    const r = await update(who, id, (q) => {
      const t = find(q, want)?.task;
      if (!t || t.owner !== "ai") return "that task is not the team's";
      if (t.status === "doing" && t.startedAt) return "that task is already being done";
      Object.assign(t, { status: "doing", startedAt: Date.now() });
      return "";
    });
    if (!r) return gone();
    if (r.out) return json({ error: r.out }, 409);
    const d = await work(a, r.project, want);
    return d.error ? json({ error: d.error, project: d.project, task: d.task }, d.busy ? 503 : 502) : json({ project: d.project, task: d.task });
  }
  return gone();
};

export const GET: APIRoute = handle;
export const POST: APIRoute = handle;
export const PUT: APIRoute = handle;
export const PATCH: APIRoute = handle;
export const DELETE: APIRoute = handle;
