// Nexy Teams' rules (src/lib/team/model.ts), with nothing around them: the plan, whose turn it is, how a run ends.
// node --experimental-strip-types --test tests/team.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { add, briefFor, claim, find, finish, patch, planFrom, review, start, stop, summary, tasksOf, MAX_TASKS, type Project } from "../src/lib/team/model.ts";

const task = (title: string, role = "Copywriter", owner = "ai") => ({ title, role, owner, priority: "high", subtasks: ["one"] });
const RAW = { title: "Bakery launch", goals: [{ title: "Open", milestones: [
  { title: "Learn", tasks: [task("Study rivals", "market researcher"), task("Draft the story"), task("Sign the lease", "You", "human")] },
  { title: "Tell", tasks: [task("Write the page", "Designer")] }] }] };
const plan = (): Project => planFrom(RAW, "Open a bakery", 1000);
const id = (p: Project, title: string) => tasksOf(p).find((t) => t.title === title)!.id;
const next = (p: Project, now = 2000): any => { const c: any = claim(p, now); return c.task ? c.task.title : c.wait; };

test("a plan is read from what the model wrote, and one with no task is refused", () => {
  const p = plan();
  assert.deepEqual(tasksOf(p).map((t) => [t.role, t.owner, t.status]), [["Market researcher", "ai", "todo"], ["Copywriter", "ai", "todo"], ["You", "human", "todo"], ["Designer", "ai", "todo"]]);
  assert.deepEqual([summary(p).taskCount, summary(p).doneCount, summary(p).goalCount], [4, 0, 1]);
  assert.equal(tasksOf(planFrom({ goals: [{ milestones: [{ tasks: [{ title: "x", role: "Chief Vibes Officer" }] }] }] }, "o"))[0].role, "Nexy", "no invented job titles");
  for (const bad of [null, {}, { goals: [] }, { goals: [{ title: "g", milestones: [{ title: "m", tasks: [] }] }] }, { goals: "x" }, { goals: [{ milestones: [{ tasks: [{}] }] }] }])
    assert.throws(() => planFrom(bad, "o"), /no tasks/);
  const big = { goals: Array.from({ length: 6 }, () => ({ title: "g", milestones: [{ title: "m", tasks: Array.from({ length: 12 }, (_, i) => task(`t${i}`)) }] })) };
  assert.equal(tasksOf(planFrom(big, "o")).length, MAX_TASKS, "a plan costs a known number of runs");
});

test("tasks of one milestone go side by side, the next milestone waits for them, the person's are left alone", () => {
  const p = plan();
  assert.equal(next(p), false, "not started: nothing is due");
  start(p, []);
  assert.equal(next(p), "Study rivals");
  assert.equal(next(p), "Draft the story");
  assert.equal(p.autopilot!.running!.length, 2);
  assert.equal(next(p), true, "both at work: wait");
  finish(p, id(p, "Study rivals"), { result: "Three rivals." });
  assert.equal(next(p), true, "the next milestone waits for the second");
  finish(p, id(p, "Draft the story"), { result: "A story." });
  assert.equal(next(p), "Write the page");
  assert.match(briefFor(p, id(p, "Write the page")).ask, /Three rivals\.[\s\S]*A story\./, "earlier work is handed on");
  finish(p, id(p, "Write the page"), { result: "A page." });
  assert.equal(next(p), false);
  assert.equal(p.autopilot!.state, "done");
  assert.equal(find(p, id(p, "Sign the lease"))!.task.status, "todo");
});

test("a role on pause is skipped; pause lets the task in hand finish; a run whose server died is done again", () => {
  const p = plan();
  start(p, ["copywriter"]);
  next(p);
  finish(p, id(p, "Study rivals"), { result: "ok" });
  assert.equal(next(p), "Write the page", "the copywriter is on pause");
  stop(p, "paused");
  assert.equal(next(p), false);
  finish(p, id(p, "Write the page"), { result: "ok" });
  assert.equal(p.autopilot!.state, "paused");
  const q = plan(); start(q, [], 0); next(q, 1000); next(q, 1000);
  assert.equal(next(q, 300_000), true, "still at work");
  assert.equal(next(q, 700_000), "Study rivals", "dropped: started again");
});

test("busy is tried again five times and then stops; a failure stops at once; both keep the task", () => {
  const p = plan(); start(p, ["Copywriter"]);
  for (let i = 1; i <= 5; i++) {
    assert.equal(next(p), "Study rivals");
    finish(p, id(p, "Study rivals"), { error: "Premium is busy right now.", busy: true });
    assert.equal(p.autopilot!.state, i < 5 ? "running" : "stopped", `try ${i}`);
  }
  assert.match(p.autopilot!.error!, /stayed busy/);
  start(p, []); next(p);
  finish(p, id(p, "Study rivals"), { error: "the work did not finish" });
  assert.deepEqual([p.autopilot!.state, p.autopilot!.error, find(p, id(p, "Study rivals"))!.task.status], ["stopped", "the work did not finish", "todo"]);
  stop(p, "stopped", "another reason");
  assert.equal(p.autopilot!.error, "the work did not finish", "the first reason stays");
});

test("work is approved, or sent back with a note the next run reads", () => {
  const p = plan(), t = id(p, "Study rivals");
  assert.match(review(p, t, "approve", ""), /no work/);
  start(p, []); next(p); finish(p, t, { result: "First draft." });
  assert.match(review(p, t, "redo", " "), /what to change/);
  assert.equal(review(p, t, "redo", "Add prices"), "");
  assert.equal(find(p, t)!.task.status, "todo");
  assert.match(briefFor(p, t).ask, /Add prices[\s\S]*First draft\./);
  next(p); finish(p, t, { result: "Second." });
  assert.equal(find(p, t)!.task.feedback, undefined);
  assert.equal(review(p, t, "approve", ""), "");
  assert.equal(find(p, t)!.task.review, "approved");
});

test("a task is changed only in the ways the page offers", () => {
  const p = plan(), t = id(p, "Draft the story");
  assert.match((patch(p, t, { result: "forged" }) as any).error, /cannot change result/);
  assert.match((patch(p, t, { status: "won" }) as any).error, /todo, doing or done/);
  assert.match((patch(p, "nope", { status: "done" }) as any).error, /no such task/);
  assert.deepEqual((patch(p, t, { owner: "human" }) as any).changed, ["owner", "role"]);
  assert.equal(find(p, t)!.task.role, "You");
  assert.deepEqual((patch(p, t, { role: "Designer" }) as any).changed, ["owner", "role"]);
  assert.deepEqual((patch(p, t, { status: "doing" }) as any).changed, ["status"]);
  start(p, []); next(p);
  assert.equal(next(p), true, "a card somebody moved to doing by hand is not a run, and is left to them");
  assert.equal(p.autopilot!.running!.length, 1);
  assert.equal((add(p, "Print flyers") as any).placement, "Learn");
  for (let i = tasksOf(p).length; i < 40; i++) add(p, `t${i}`);
  assert.match((add(p, "one too many") as any).error, /40 tasks/);
});
