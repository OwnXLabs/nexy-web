// How long the agent gets for a turn, and what of its reply reaches the person.
import { createHash } from "node:crypto";

// one agent session per chat, so its browser keeps the page between turns. The chat id comes
// from the browser and is guessable, so the key also binds the caller and their demo sign-in:
// nobody can name another visitor's chat and load its history.
export function agentSessionKey(who: string, sid: string | undefined, chat: unknown): string | undefined {
  if (typeof chat !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(chat)) return undefined;
  return createHash("sha256").update(`${who}\n${sid ?? ""}\n${chat}`).digest("hex").slice(0, 32);
}

// Research (search, read pages, cite sources) takes longer than a chat turn: at 90 s a "give me
// the links" follow-up timed out every time.
// (with the words people use for something that changed lately: "what happened with X yesterday" and "a report
// on electric cars" were answered from memory, as "I cannot provide real-time news"; and the commonest slips
// of "research")
const RESEARCH = /\b(search|research|rese[ae]?c?r?c?h|reasearch|look(?:ing)? up|google|latest|news|headlines?|today|tonight|tomorrow|yesterday|this (?:week|morning|month|year)|last (?:night|week|month|year)|what(?:'s| is| has)? happen(?:ed|ing)|who won|scores?|weather|forecast|stocks?|share price|market|reports?|current(?:ly)?|recent(?:ly)?|right now|sources?|links?|urls?|citations?|cite|internet|online|web|prices?|how much (?:is|does|are))\b/i;
// opening a page is the slowest thing the agent does
const BROWSING = /\b(open|pull (?:it |that |them )?up|browser|screen|web ?page|website|site|page|go to|visit|dig deeper|look into)\b/i;

// A short answer to an offer ("yes", "go on") carries the offer's weight: "yes" to "Want me to
// pull up the page?" gets the research budget, not the chat budget.
// a yes to an offer, as people type it
const YES = /^\s*(?:yes|yeah|yep|yup|ok(?:ay)?|sure|please|go (?:on|ahead)|do (?:it|that)|sounds good|why not)\b/i;
export function wantsResearch(said: string, history: { role: string; content: string }[]): boolean {
  if (RESEARCH.test(said) || BROWSING.test(said)) return true;
  if (said.trim().length > 40) return false;
  // "Continue" carries on the last answer; it is not a yes to a search that answer offered
  if (/^\s*continue\b/i.test(said)) return false;
  // only a yes takes the offer's weight: any short message after a news answer was searched for
  // ("Write a 4-line poem about a lighthouse" read two pages first)
  if (!YES.test(said)) return false;
  const offer = [...history].reverse().find((t) => t.role === "assistant")?.content ?? "";
  return RESEARCH.test(offer) || BROWSING.test(offer);
}

// The model answering alone, without tools, after the agent timed out. Told not to deny its
// tools, it may still say "I cannot browse live internet data… the previous figures were
// illustrative sample data" about figures the agent had just found.
const DENIES = /\b(?:cannot|can ?not|can't|unable to|do not have|don't have|no)\b[^.\n]{0,40}\b(?:browse|browsing|internet|real-time|live data|web access|access to (?:the )?(?:web|internet))\b|\billustrative\b|\bsample data\b/i;
export const deniesTools = (reply: string): boolean => DENIES.test(reply);

// The agent sometimes pastes a screenshot into its reply as a base64 data: image. Typed out by a
// model it is thousands of characters of noise, never a picture. The page is on its screen.
const INLINE_IMAGE = /!\[[^\]\n]*\]\(\s*data:[^)]*(?:\)|$)|data:image\/[a-z+]+;base64,[A-Za-z0-9+/=\s]{40,}/gi;
export function dropInlineImages(reply: string, browsed: boolean): string {
  const left = reply.replace(INLINE_IMAGE, "").replace(/\n{3,}/g, "\n\n").trim();
  if (left === reply.trim()) return reply;
  if (left) return left;
  return browsed
    ? "It's open on my screen, where you can watch it."
    : "I can't put pictures in the chat. Ask me to open the page and you can watch it on my screen.";
}
