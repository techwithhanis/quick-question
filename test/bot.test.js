import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS, visit, wordCount } from "../src/bot.js";

const DAY = 86_400_000;
const START = Date.parse("2026-12-01T10:00:00Z");
const files = [{ filename: "src/net.js", patch: "@@ -1 +1 @@\n-const retries = 3;\n+const retries = 5;" }];

/** A pretend GitHub with one pull request in it. */
function world(change = {}) {
  let clock = START;
  let id = 0;
  const pull = { number: 7, state: "open", draft: false, merged_at: null, created_at: new Date(START).toISOString(), author_association: "FIRST_TIME_CONTRIBUTOR", user: { login: "sam", type: "User" }, labels: [], ...change };
  const comments = [];
  const say = (body, user, association = "NONE", type = "User") => comments.push({ id: ++id, body, user: { login: user, type }, author_association: association, created_at: new Date(clock).toISOString() });
  const api = {
    files: async () => files,
    comments: async () => [...comments],
    reviewComments: async () => [],
    comment: async (_, body) => say(body, "github-actions[bot]", "NONE", "Bot"),
    addLabel: async (_, name) => pull.labels.push({ name }),
    removeLabel: async (_, name) => (pull.labels = pull.labels.filter((label) => label.name !== name)),
    setState: async (_, state) => (pull.state = state),
  };
  return {
    pull, comments, say,
    later: (days) => (clock += days * DAY),
    visit: (settings) => visit(api, { ...pull, labels: [...pull.labels] }, { ...DEFAULTS, ...settings }, clock),
    labels: () => pull.labels.map((label) => label.name),
  };
}

test("asks once, waits, and lets it through on an answer", async () => {
  const w = world();
  assert.equal(await w.visit(), "asked");
  assert.match(w.comments[0].body, /Why `5`\? It was `3` before\./);
  assert.deepEqual(w.labels(), ["waiting for an answer"]);
  assert.equal(await w.visit(), "still waiting");
  w.say("Two retries were not enough on slow phones.", "sam");
  assert.equal(await w.visit(), "answered");
  assert.deepEqual(w.labels(), ["question answered"]);
  assert.equal(await w.visit(), "already answered");
  assert.equal(w.comments.length, 2);
});

test("'done', a quote or pasted code is not an answer, and nor is someone else's", async () => {
  const w = world();
  await w.visit();
  w.say("Fixed!", "sam");
  w.say("> Why 5? It was 3 before. One quick question\n\nok", "sam");
  w.say("```js\nconst retries = 5; // one two three four five\n```", "sam");
  w.say("I think five is what the server team wants.", "alex");
  assert.equal(await w.visit(), "still waiting");
});

test("closes when nobody answers, and opens again on a late answer", async () => {
  const w = world();
  await w.visit();
  w.later(13);
  assert.equal(await w.visit(), "still waiting");
  w.later(2);
  assert.equal(await w.visit(), "closed, no answer");
  assert.equal(w.pull.state, "closed");
  w.say("Sorry, I was away. Slow phones needed more tries.", "sam");
  assert.equal(await w.visit(), "answered, opened again");
  assert.equal(w.pull.state, "open");
});

test("never reopens what a maintainer closed", async () => {
  const w = world();
  await w.visit();
  w.pull.state = "closed";
  w.say("Slow phones needed more tries than three.", "sam");
  assert.equal(await w.visit(), "nothing to do");
  assert.equal(w.pull.state, "closed");
});

test("a maintainer can /skip, the author cannot", async () => {
  const w = world();
  await w.visit();
  w.say("/skip", "sam");
  assert.equal(await w.visit(), "still waiting");
  w.say("/skip", "owner", "OWNER");
  assert.equal(await w.visit(), "skipped by a maintainer");
  assert.deepEqual(w.labels(), ["question answered"]);
});

test("the author cannot dodge the question by faking the bot's comment", async () => {
  const w = world();
  w.say("<!-- quick-question --> asked", "sam");
  assert.equal(await w.visit(), "asked");
});

test("leaves the team, regulars, bots, drafts and old pull requests alone", async () => {
  const old = new Date(START - 3 * DAY).toISOString();
  for (const change of [{ author_association: "MEMBER" }, { author_association: "CONTRIBUTOR" }, { user: { login: "renovate[bot]", type: "Bot" } }, { draft: true }, { created_at: old }]) {
    assert.equal(await world(change).visit(), "nothing to do", JSON.stringify(change));
  }
  assert.equal(await world({ author_association: "CONTRIBUTOR" }).visit({ ask: "outside" }), "asked");
  assert.equal(await world({ author_association: "OWNER" }).visit({ ask: "everyone" }), "asked");
});

test("a dry run changes nothing", async () => {
  const w = world();
  assert.equal(await w.visit({ dryRun: true }), "would have asked");
  assert.deepEqual([w.comments.length, w.labels().length], [0, 0]);
});

test("counts words in languages that don't use spaces", () => {
  assert.ok(wordCount("古い携帯電話では三回では足りませんでした。") >= 5);
  assert.ok(wordCount("पुराने फ़ोन पर तीन बार काफ़ी नहीं था") >= 5);
  assert.equal(wordCount("done"), 1);
});
