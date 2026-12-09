import type { APIRoute } from "astro";
import { sortAsk } from "../../../lib/sort";
import { gateTicket } from "../../../lib/gate-turn";

export const prerender = false;

const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

// what one message asks for: a picture (with the words for the image model), a build or a chat
export const POST: APIRoute = async ({ request }) => {
  let body: any;
  try { body = await request.json(); } catch { return json({ error: "body must be JSON" }, 400); }
  const text = String(body?.text ?? "").trim();
  if (!text) return json({ error: "text is required" }, 400);
  if (body?.private === true) return json({ error: "private" }, 409);
  try {
    const last = typeof body?.last === "string" && body.last.trim() ? body.last.trim() : undefined;
    const s = await sortAsk(text, gateTicket(request), last);
    return s ? json(s) : json({ error: "not decided" }, 503);
  } catch (e) { return json({ error: `not decided: ${(e as Error).message}`.slice(0, 160) }, 503); }
};
