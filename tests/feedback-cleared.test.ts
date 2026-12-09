// A thumb can be taken back: "cleared" is kept like up and down, so the last of the three for a reply is its rating.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clean } from "../src/lib/feedback/store.ts";

test("up, down and a thumb taken back are all kept; anything else is not", () => {
  for (const signal of ["up", "down", "cleared"]) assert.equal(clean({ signal, prompt: "hello", reply: "hi" })?.signal, signal);
  assert.equal(clean({ signal: "sideways", prompt: "hello" }), null);
  assert.equal(clean({ signal: "cleared" }), null, "needs the prompt it belongs to");
});
