import { questions } from "./src/ask.js";
import { github } from "./src/github.js";

const $ = (id) => document.getElementById(id);
const SAMPLE = [
  { filename: "src/upload.js", patch: "@@ -41,1 +41,1 @@\n-  const maxTries = 3;\n+  const maxTries = 50;" },
  { filename: "src/pay.js", patch: "@@ -88,2 +88,1 @@\n-  if (!order.paid) return refuse(order);\n   ship(order);" },
  { filename: "test/pay.test.js", patch: "@@ -12,1 +12,1 @@\n+  it.skip('refuses an unpaid order', async () => {" },
];
let found = [];
let at = 0;
let title = "";
let shared = "";

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function show() {
  const box = $("result");
  const q = found[at];
  box.replaceChildren(el("p", "where", `${title}${q.path}, line ${q.line}`));
  const diff = el("div", "diff");
  if (q.removed !== null) diff.append(el("div", "minus", `- ${q.removed.trim()}`));
  if (q.added !== null) diff.append(el("div", "plus", `+ ${q.added.trim()}`));
  const ask = el("p", "ask");
  q.question.split("`").forEach((part, i) => ask.append(i % 2 ? el("code", "", part) : part));
  box.append(diff, ask);
  $("more").hidden = found.length < 2;
  $("copy").hidden = false;
  $("share").hidden = !shared;
}

function say(text) {
  $("result").replaceChildren(el("p", "ask", text));
  $("more").hidden = $("copy").hidden = $("share").hidden = true;
}

function use(files, name) {
  // One question per kind and file, so "Another question" is a different one.
  const seen = new Set();
  found = questions(files).filter((q) => !seen.has(q.kind + q.path) && seen.add(q.kind + q.path));
  at = 0;
  title = name;
  if (found.length) show();
  else say("Nothing in this one to ask about.");
}

async function look() {
  const link = $("link").value.trim().match(/([\w.-]+\/[\w.-]+?)(?:\/pull\/|#)(\d+)/);
  if (!link) return say("That isn't a pull request link. It should look like github.com/owner/repo/pull/123");
  say("Reading it…");
  shared = `${location.origin}${location.pathname}?pr=${link[1]}/${link[2]}`;
  try {
    use(await github({ repo: link[1] }).files(link[2]), `${link[1]}#${link[2]}: `);
  } catch (error) {
    if (error.status === 404) say("I can't find that one. Is it private?");
    else if (error.status === 403 || error.status === 429) say("GitHub allows 60 looks an hour without signing in, and they are used up. Try again later.");
    else say("I couldn't reach GitHub. Check your connection and try again.");
  }
}
$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  look();
});
$("share").addEventListener("click", async () => {
  const text = `Quick question: ${found[at].question.replaceAll("`", "")}`;
  if (navigator.share) return navigator.share({ text, url: shared }).catch(() => {});
  open(`https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shared)}`, "_blank", "noopener");
});
$("more").addEventListener("click", () => {
  at = (at + 1) % found.length;
  show();
});
const copy = (id, text) =>
  $(id).addEventListener("click", async () => {
    const label = $(id).textContent;
    try {
      await navigator.clipboard.writeText(text());
      $(id).textContent = "Copied";
    } catch {
      $(id).textContent = "Couldn't copy";
    }
    setTimeout(() => ($(id).textContent = label), 1500);
  });
copy("copy", () => `Quick question about ${found[at].path}, line ${found[at].line}: ${found[at].question}`);
copy("copy-yaml", () => $("yaml").textContent + "\n");

use(SAMPLE, "Example: ");
// A shared link: ?pr=owner/repo/123
const asked = new URLSearchParams(location.search).get("pr")?.match(/^([\w.-]+\/[\w.-]+)\/(\d+)$/);
if (asked) {
  $("link").value = `github.com/${asked[1]}/pull/${asked[2]}`;
  look();
}
