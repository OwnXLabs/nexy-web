// A Premium member's message is never passed to a shared computer unasked: Nexy Cloud refuses it with
// "premium_ask" and says why (the allowance is used up, Premium can't answer, or a picture, which only shared
// computers make for now). The person's yes is for the chat they are in, for this tab's session, and goes
// with every call the page makes for that chat.
import { currentChatId } from "./shell";
import { PLANS } from "./usage";

export type Ask = "out" | "away" | "busy" | "picture";
export const isAsk = (v: unknown): v is Ask => v === "out" || v === "away" || v === "busy" || v === "picture";

const KEY = "nexy.shared.chats";
const chats = (): string[] => {
  try { const v = JSON.parse(sessionStorage.getItem(KEY) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; }
  catch (e) { console.warn("[nexy] shared choice not read", e); return []; }
};
const here = () => currentChatId() || "new";
export const sharedOk = (): boolean => chats().includes(here());
export function allowShared(): void {
  try { sessionStorage.setItem(KEY, JSON.stringify([...new Set([...chats(), here()])].slice(-50))); }
  catch (e) { console.warn("[nexy] shared choice not kept", e); }
}

// the refusal as the model network words it when a turn that had begun could not be finished on Premium
export function askOf(message: string): Ask | null {
  return /Premium allowance is used up/.test(message) ? "out" : /private servers are busy right now/.test(message) ? "busy"
    : /Premium can't answer right now/.test(message) ? "away" : null;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const SHARED = "Shared computers are slower, and they are not private.";

// The card in place of the answer; `said` is what the person asked, for the buttons that ask it again.
// An ultra-private chat is never offered the shared computers.
export function askCard(why: Ask, said: string, priv: boolean, purchases: boolean): string {
  const head = why === "out" ? "Your Premium allowance is used up." : why === "busy" ? "NEAR's private servers are busy right now."
    : why === "away" ? "Premium can't answer right now." : "Pictures are made on shared computers for now.";
  const top = purchases ? `<a class="btn small primary" href="${PLANS}">Get more Premium</a>` : `<a class="btn small" href="${PLANS}">See plans</a>`;
  const again = `<button type="button" class="btn small" data-ask-again="${esc(said)}">Try again</button>`;
  const go = (label: string) => `<button type="button" class="btn small" data-ask-again="${esc(said)}" data-shared-go>${esc(label)}</button>`;
  const body = priv
    ? (why === "picture" ? "An ultra-private chat never uses shared computers, so no picture can be made in it yet."
      : `${why === "out" ? "Get more to go on." : "Try again in a moment."} An ultra-private chat never uses shared computers.`)
    : why === "picture" ? "They are not private: the words for your picture go to a computer someone shares with Nexy Cloud."
    : `${why === "out" ? "Get more to keep this chat private and fast." : "Try again in a moment."} Or continue on shared computers for this chat. ${SHARED}`;
  const acts = (why === "out" ? top : why === "away" || why === "busy" ? again : "")
    + (priv ? "" : go(why === "picture" ? "Make it there" : "Continue on shared computers"));
  return `<div class="feednote ucap" data-premium-ask="${why}"><b>${esc(head)}</b><p>${esc(body)}</p>${acts ? `<div class="uacts">${acts}</div>` : ""}</div>`;
}

// The yes is noted before the button asks again (the page's own Ask again handler does the asking)
document.addEventListener("click", (e) => {
  if ((e.target as Element | null)?.closest?.("[data-shared-go]")) allowShared();
}, true);

// Every call this page makes to its own API for a chat the person said yes in carries that yes
const plain = window.fetch.bind(window);
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (typeof input === "string" && input.startsWith("/api/v1/") && sharedOk()) {
    const headers = new Headers(init?.headers);
    headers.set("x-nexy-shared", "1");
    return plain(input, { ...init, headers });
  }
  return plain(input, init);
};
