import test from "node:test";
import assert from "node:assert/strict";
import { pick, questions, readPatch, snippet } from "../src/ask.js";
import { parseDiff } from "../src/diff.js";

const file = (filename, ...lines) => ({ filename, patch: ["@@ -10,3 +10,3 @@", ...lines].join("\n") });

test("line numbers follow the diff", () => {
  const [block] = readPatch("@@ -10,2 +20,3 @@ function x\n same\n-old\n+new\n+more\n\\ No newline at end of file");
  assert.deepEqual(block, { removed: [{ text: "old", line: 11 }], added: [{ text: "new", line: 21 }, { text: "more", line: 22 }] });
});

test("asks why a number changed", () => {
  const q = pick([file("src/net.js", "-const retries = 3;", "+const retries = 5;")]);
  assert.equal(q.question, "Why `5`? It was `3` before.");
  assert.equal(q.line, 10);
});

test("asks about a check that was removed, and points at the old line", () => {
  const q = pick([file("src/pay.js", " a", "-  if (!user) return;", " b")]);
  assert.equal(q.kind, "guard-removed");
  assert.deepEqual([q.line, q.side], [11, "old"]);
});

test("a check that only moved is not a removed check", () => {
  const found = questions([file("a.js", "-  if (!user) return;"), file("b.js", "+    if (!user) return;")]);
  assert.deepEqual(found, []);
});

test("a removed test comes before everything else", () => {
  const q = pick([
    file("src/a.js", "-const max = 3;", "+const max = 9;"),
    file("test/a.test.js", '-test("stops at max", () => {'),
  ]);
  assert.equal(q.kind, "test-removed");
});

test("a renamed test is not a removed test", () => {
  const found = questions([file("test/a.test.js", '-test("stops", () => {', '+test("stops at max", () => {')]);
  assert.ok(!found.some((q) => q.kind === "test-removed"));
});

test("asks about other things people leave without a word", () => {
  const cases = [
    ["test-skipped", "test/a.test.js", '+  it.skip("works", () => {'],
    ["hushed", "src/a.ts", "+  // @ts-ignore"],
    ["hushed", "src/a.py", "+import x  # noqa"],
    ["swallowed", "src/a.py", "+    except Exception:"],
    ["swallowed", "src/a.js", "+  } catch (e) {}"],
    ["wait", "src/a.py", "+    time.sleep(5)"],
    ["dependency", "package.json", '+    "left-pad": "^1.3.0",'],
    ["condition-added", "src/a.go", "+\tif v.IsNil() {"],
    ["unused", "src/a.js", "+export function helper(a) {"],
    ["test-added", "test/a.test.js", '+test("adds", () => {'],
    ["docs", "README.md", "+This section explains how to install it."],
  ];
  for (const [kind, name, line] of cases) assert.equal(pick([file(name, line)])?.kind, kind, line);
});

test("says nothing about lock files, blank lines, comments and version bumps", () => {
  assert.equal(pick([file("package-lock.json", '+"x": "1.0.0"')]), null);
  assert.equal(pick([file("src/a.js", "+", "+  // a note", "+  }")]), null);
  assert.equal(pick([file("package.json", '-    "a": "^1.0.0",', '+    "a": "^1.0.1",')]), null);
  assert.equal(pick([{ filename: "logo.png" }]), null);
  assert.equal(pick([]), null);
});

test("code cannot break out of the block it is shown in", () => {
  const q = pick([file("src/a.js", "+const x = run(`${a}`, '```\\n@everyone');")]);
  const text = snippet(q);
  assert.ok(text.startsWith("````diff\n") && text.endsWith("\n````"));
});

test("a very long line does not hang it", () => {
  const start = Date.now();
  pick([file("src/a.js", "+" + "a(".repeat(50_000)), file("src/b.js", "+const f = " + "(".repeat(50_000)), file("test/c.test.js", "+test(" + "'".repeat(50_000))]);
  assert.ok(Date.now() - start < 2000);
});

test("reads git's own diff", () => {
  const files = parseDiff("diff --git a/x.js b/x.js\nindex 1..2 100644\n--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-const n = 1;\n+const n = 2;\ndiff --git a/p.png b/p.png\nBinary files differ\n");
  assert.deepEqual(files.map((f) => f.filename), ["x.js", "p.png"]);
  assert.equal(pick(files).question, "Why `2`? It was `1` before.");
});
