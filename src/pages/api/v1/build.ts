import type { APIRoute } from "astro";
import { gateUser, owner } from "../../../lib/owner";
import { builderAvailable, busy, start, stream } from "../../../lib/local-build";
import { ERROR_MAX } from "../../../lib/chat-output";
import { BUILD_REFUSED, buildBlocked } from "../../../lib/caps";
import { gateTicket } from "../../../lib/gate-turn";

const CLOUD = process.env.NEXY_PLACE === "cloud";

export const prerender = false;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "content-type": "application/json", "cache-control": "no-store" },
});

// Build a website, app or game on this computer: { brief, fix?, kind? } → { id }. fix: why the last try failed.
// kind "diagram" (Nexy Cloud only): one drawing, not a website.
export const POST: APIRoute = async (ctx) => {
  if (!(await builderAvailable())) return json({ error: CLOUD ? "building isn't here yet" : "building isn't set up on this computer" }, 404);
  const body = await ctx.request.json().catch(() => null);
  const brief = String(body?.brief ?? "").trim().slice(0, 4000);
  if (!brief) return json({ error: "say what to build" }, 400);
  if (buildBlocked(brief)) return json({ error: BUILD_REFUSED }, 403);
  const who = owner(ctx);
  if (busy(who)) return json({ error: CLOUD ? "One build at a time: the last one is still being made." : "already building something on this computer" }, 429);
  // on Nexy Cloud a build runs in the asking account's own engine: no account name from the gate, no build
  const account = CLOUD ? gateUser(ctx.request) ?? "" : "";
  if (CLOUD && !account) return json({ error: "Sign in to build." }, 403);
  return json({ id: start(who, brief, String(body?.fix ?? "").slice(0, ERROR_MAX), gateTicket(ctx.request) ?? "", account, CLOUD && body?.kind === "diagram") });
};

// ?id=… streams progress, then the page (replayed after a dropped connection)
export const GET: APIRoute = (ctx) =>
  stream(ctx.url.searchParams.get("id") ?? "", owner(ctx)) ?? json({ error: "that build is no longer here" }, 404);
