// What a message asks for, decided by the model and not by word rules: a picture, something to build, or a chat.
// For a picture the model also writes what the image model is given, so "a happy bday image" is a cake with
// candles and not a happy face (8 Dec 2026). Scored on tests/scenarios/user-asks.json with tests/tools/sort-eval.py.
import { answerOf, quietChat } from "./quiet.ts";

const LLM = (process.env.NEXY_LLM_URL ?? "http://127.0.0.1:8080").replace(/\/+$/, "");
const MODEL = process.env.NEXY_MODEL ?? "txt2txt";

export const SORT = [
  "You sort one message a person sent to an assistant called Nexy, which can chat, make pictures, and build web pages.",
  "Decide what the person wants made, in any language and despite typos:",
  '- "image": they want a picture made: a photo, drawing, illustration, logo, card, poster, meme, avatar, wallpaper, banner.',
  '- "build": they want a web page, website, app, tool, game, calculator, dashboard or store built, something that runs in a browser.',
  '- "chat": everything else: questions, greetings, explanations, advice, how-to questions, and text to write (emails, plans, lists, schedules, messages, code, scripts, poems, names, recipes). Asking HOW to make something, or whether Nexy CAN, is "chat". Talking about a picture or a site that exists is "chat".',
  'For "image", also write "prompt": one English sentence describing the picture itself for an image model: the subject, the setting and the style, concrete and visual. Describe objects and scenes, not feelings: a birthday image is a cake with lit candles, balloons and confetti. Add a person only if the message asks for one. Never ask for words or letters in the picture.',
  'Reply with one JSON object and nothing else: {"kind":"image","prompt":"..."} or {"kind":"build"} or {"kind":"chat"}.',
].join("\n");

export type Sorted = { kind: "image"; prompt: string } | { kind: "build" } | { kind: "chat" };

// the model's reply as a decision, or null when it is not one
export function readSort(reply: string): Sorted | null {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) return null;
  let j: any;
  try { j = JSON.parse(m[0]); } catch { return null; }
  if (j?.kind === "build" || j?.kind === "chat") return { kind: j.kind };
  const prompt = typeof j?.prompt === "string" ? j.prompt.replace(/\s+/g, " ").trim().slice(0, 600) : "";
  return j?.kind === "image" && prompt.length >= 8 ? { kind: "image", prompt } : null;
}

// null: the model is busy, away or did not decide; the caller keeps what its own rules said
// last: what the picture Nexy made just before this message showed, when there was one
export const AFTER = (last: string) =>
  `Nexy has just made a picture for this person. It showed: "${last.replace(/["\n]/g, " ").slice(0, 600)}". ` +
  'If the message asks to change, correct, redo or vary that picture, or describes what they wanted instead, it is "image", and "prompt" describes the whole new picture with the change made, not only the change. ' +
  'If it asks for a different, new picture, describe that one alone and carry nothing over. If they have moved on to something else, sort it as usual.';

// Room for a model that thinks anyway: a shared computer whose server ignores the request's thinking fields
// spent all of a 160-token limit thinking and wrote no decision (NEXY-WIN, 9 Dec 2026), and the person's raw
// sentence went to the image model. With thinking left on, qwen3:8b decides within about 190 tokens; "/no_think"
// is qwen3's own switch and is kept for the servers that read it (it changed nothing on this one).
export async function sortAsk(text: string, ticket?: string | null, last?: string): Promise<Sorted | null> {
  const res = await quietChat(LLM, {
    model: MODEL, max_tokens: 400, temperature: 0,
    messages: [{ role: "system", content: last ? `${SORT}\n${AFTER(last)}` : SORT }, { role: "user", content: `${text.slice(0, 1500)}\n\n/no_think` }],
  }, AbortSignal.timeout(25_000), ticket);
  if (!res.ok) return null;
  return readSort(answerOf(await res.json()));
}
