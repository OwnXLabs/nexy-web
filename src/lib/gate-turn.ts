// Nexy Cloud's GPU credits: the gate puts each chat turn in a lane, "paid" while the person has credits, and
// gives it a ticket that goes untouched with the turn to the engine, which passes it to the model network.
// Read only behind the trusted gate (NEXY_TRUST_GATE_USER, as x-nexy-user in owner.ts), which drops any copy a
// visitor sends.
const TRUST_GATE_USER = process.env.NEXY_TRUST_GATE_USER === "1";

export function gateLane(request: Request): "paid" | "free" | null {
  const l = TRUST_GATE_USER ? request.headers.get("x-nexy-lane") : null;
  return l === "paid" || l === "free" ? l : null;
}

export function gateTicket(request: Request): string | null {
  const t = TRUST_GATE_USER ? request.headers.get("x-nexy-ticket") : null;
  return t && /^[A-Za-z0-9_.-]{1,512}$/.test(t) ? t : null;
}

// may this person keep memory and routines: the gate knows who is a guest and whether it is switched on
export function gateKeeps(request: Request): "yes" | "signin" | "no" {
  const k = TRUST_GATE_USER ? request.headers.get("x-nexy-keeps") : null;
  return k === "yes" || k === "signin" ? k : "no";
}

// may this person run a team of agents: their plan says, and the gate knows it. "plan": with one, they may;
// "clock": the gate itself, keeping their team at work
export function gateTeams(request: Request): "yes" | "plan" | "clock" | "no" {
  const k = TRUST_GATE_USER ? request.headers.get("x-nexy-teams") : null;
  return k === "yes" || k === "plan" || k === "clock" ? k : "no";
}
