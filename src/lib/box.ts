import { boxOwner, gateUser, identityOwner } from "./owner";
import { gateKeeps, gateLane, gateTicket } from "./gate-turn";
import { networkModel } from "./own1";
import { ENGINES, type NexyEngine } from "./engine";

// Whole-box features (the agent's memory across every chat, its scheduled routines) belong to the
// box's owner, not to whoever reached the page. Off unless the deployment says who the owner is:
//   NEXY_BOX_FEATURES=owner  a signed-in xnode-auth identity (needs NEXY_TRUST_XNODE_AUTH=1)
//   NEXY_BOX_FEATURES=open   single-user installs already gated in front (the Nexy app, loopback Docker)
export function boxAllowed(request: Request): boolean {
  const mode = process.env.NEXY_BOX_FEATURES;
  if (mode === "open") return true;
  // a gate user is one of many people, never the owner
  if (mode === "owner") return boxOwner(request) !== null;
  return false;
}

// memory and routines: the box's owner's, or on Nexy Cloud a signed-in person's own, where the gate says each
// person has an engine of their own. "signin": theirs once they make an account.
export type Keeps = "yes" | "signin" | "no";
export function keeps(request: Request): Keeps {
  if (boxAllowed(request)) return "yes";
  return gateUser(request) ? gateKeeps(request) : "no";
}
// the engine as this person's own: it then reads and writes nobody else's
export function engineAs(e: NexyEngine, request: Request): NexyEngine {
  const user = gateUser(request);
  if (!user || !e.as) return e;
  return e.as({ user, ticket: gateTicket(request) ?? undefined, model: networkModel(user, gateLane(request) === "paid") });
}

// an engine pick is one person's own: anyone signed in may make theirs, or the box's owner
export const pickAllowed = (request: Request): boolean => boxAllowed(request) || identityOwner(request) !== null;
// an engine id reaches the client only where the picker shows: more than one engine, and a caller who may pick
export const enginesShown = (request: Request): boolean => ENGINES.length > 1 && pickAllowed(request);

export const boxRefused = () =>
  new Response(JSON.stringify({ error: "Only the owner of this machine can do this." }), {
    status: 403,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
