// The model's say on what a message asks for: which messages it is asked about, how its reply is read, and how
// its decision replaces the rules'. The decision itself is scored with a real model: tests/tools/sort-eval.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clientModule } from "./client-module.ts";
import { readSort } from "../src/lib/sort.ts";

const { classify, asksSort, applySort } = await clientModule("src/client/intent.ts");
const cat = JSON.parse(readFileSync(new URL("./scenarios/user-asks.json", import.meta.url), "utf8"));

test("the model's reply is read as a decision, or as none", () => {
  assert.deepEqual(readSort('{"kind":"image","prompt":"A birthday cake with lit candles and balloons."}'), { kind: "image", prompt: "A birthday cake with lit candles and balloons." });
  assert.deepEqual(readSort('Sure!\n{"kind":"build"}'), { kind: "build" });
  assert.deepEqual(readSort('{"kind":"chat","prompt":"ignored"}'), { kind: "chat" });
  for (const bad of ["", "image", '{"kind":"image"}', '{"kind":"image","prompt":"cat"}', '{"kind":"video"}', "{not json}"]) assert.equal(readSort(bad), null, bad);
});

test("every picture and build in the catalogue is put to the model; a question or a long message is not", () => {
  const missed = [...cat.image, ...cat.build].filter((t: string) => !asksSort(classify(t), t));
  assert.deepEqual(missed, []);
  for (const t of ["What is the weather in Manila this week?", "Who won the last F1 race?", "hey", "is my chat private?", "line one\nline two"])
    assert.equal(asksSort(classify(t), t), false, t);
  const asked = (cat.chat as string[]).filter((t) => asksSort(classify(t), t)).length;
  console.log(`chat messages in the catalogue that wait for the model's say first: ${asked} of ${cat.chat.length}`);
});

test("the model's decision replaces the rules': its picture words, the rules' brief for a build, or the chat", () => {
  const card = "make me a birthday card";
  assert.deepEqual(applySort(classify(card), { kind: "image", prompt: "A birthday card with a cake." }, card), { kind: "generate", medium: "image", prompt: "A birthday card with a cake." });
  const plan = "create a workout plan for beginners";
  assert.deepEqual(applySort(classify(plan), { kind: "chat" }, plan), { kind: "chat" });
  const site = "bulid me a websit for my gym";
  assert.equal(applySort({ kind: "chat" }, { kind: "build" }, site).kind, "make");
  const made = classify("build me a website for my bakery");
  assert.equal(applySort(made, { kind: "build" }, "build me a website for my bakery"), made);
});

test("after a picture the model is told what it showed, so a follow-up becomes the whole new picture", async () => {
  const { AFTER, SORT } = await import("../src/lib/sort.ts");
  const told = AFTER('A smiling woman in a party hat "behind" a cake\nwith candles.');
  assert.match(told, /It showed: "A smiling woman in a party hat  behind  a cake with candles\."/, "the last picture, with nothing that could end the quote");
  assert.match(told, /the whole new picture/);
  assert.ok(!SORT.includes("has just made a picture"), "said only when there was one");
});

