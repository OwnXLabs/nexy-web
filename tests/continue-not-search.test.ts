// "Continue" after a cut answer carries the answer on; it is never taken as a yes to a search the
// answer mentioned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { wantsResearch } from "../src/lib/agent-turn.ts";

const guide = [{ role: "assistant", content: "Here is a guide with current prices from online suppliers…" }];

test("Continue is not a search, whatever the last answer said", () => {
  assert.equal(wantsResearch("Continue from where you stopped.", guide), false);
  assert.equal(wantsResearch("continue", guide), false);
});

test("a short yes to an offered search still searches", () => {
  assert.equal(wantsResearch("yes please", [{ role: "assistant", content: "Want me to search the web for current prices?" }]), true);
  // what people really typed on Nexy Cloud and got "I cannot provide real-time news" for
  for (const said of ["tell me what happened with Nvidea yesterday", "do a reseacrh on elecrti cars and give me a detailed report, show tables also",
    "Who won the most recent Formula 1 race?", "What is the weather in Manila today?", "Show me the news", "what are the headlines"])
    assert.equal(wantsResearch(said, []), true, said);
  // a short message after a searched answer is not a yes to anything
  const news = [{ role: "assistant", content: "Here are today's headlines from the search results, with links and sources." }];
  for (const said of ["Write a 4-line poem about a lighthouse", "Hi", "thanks", "make it shorter"]) assert.equal(wantsResearch(said, news), false, said);
  for (const said of ["yes", "ok go ahead", "sure, do it"]) assert.equal(wantsResearch(said, [{ role: "assistant", content: "Want me to look up the latest figures?" }]), true, said);
  // plain writing and chat are not searched for
  for (const said of ["Write a 4-line poem about a lighthouse", "Hi how are you?", "Explain what a heat pump is in three sentences", "tell me what is bitcoin"])
    assert.equal(wantsResearch(said, []), false, said);
});
