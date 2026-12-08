// What real people type (tests/scenarios/user-asks.json), each one sorted the way the app sorts it: a picture,
// something to build, or a question for the chat. The catalogue holds common wording, testers' own messages and
// the obscure. The messages that go the wrong way today are listed in "known_wrong": this fails when a new one
// goes wrong, and also when one of those starts to go right, so the list is taken down as it is fixed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clientModule } from "./client-module.ts";

const { classify } = await clientModule("src/client/intent.ts");
const cat = JSON.parse(readFileSync(new URL("./scenarios/user-asks.json", import.meta.url), "utf8"));
const KINDS = ["image", "build", "chat"] as const;
const sorted = (t: string): string => {
  const i = classify(t);
  return i.kind === "generate" ? i.medium : i.kind === "make" || i.kind === "build" ? "build" : i.kind;
};

test("every message in the catalogue is in one list only", () => {
  const all = KINDS.flatMap((k) => cat[k] as string[]);
  assert.equal(new Set(all).size, all.length);
  for (const t of cat.known_wrong as string[]) assert.ok(all.includes(t), `known_wrong has a message the catalogue does not: ${t}`);
});

test("what people type is sorted as a picture, a build or a chat; the ones that are not are the known list", () => {
  const wrong: string[] = [];
  let n = 0;
  for (const want of KINDS) for (const t of cat[want] as string[]) { n++; if (sorted(t) !== want) wrong.push(t); }
  const known = new Set(cat.known_wrong as string[]);
  const fresh = wrong.filter((t) => !known.has(t)), mended = [...known].filter((t) => !wrong.includes(t));
  console.log(`user asks: ${n - wrong.length} of ${n} sorted right (pictures ${cat.image.length - wrong.filter((t) => cat.image.includes(t)).length}/${cat.image.length}, builds ${cat.build.length - wrong.filter((t) => cat.build.includes(t)).length}/${cat.build.length}, chat ${cat.chat.length - wrong.filter((t) => cat.chat.includes(t)).length}/${cat.chat.length})`);
  assert.deepEqual(fresh, [], "these now go the wrong way");
  assert.deepEqual(mended, [], "these now go the right way: take them out of known_wrong");
});
