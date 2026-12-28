#!/usr/bin/env node
import { questions } from "../src/ask.js";
import { github } from "../src/github.js";
import { execFileSync } from "node:child_process";
import { parseDiff } from "../src/diff.js";

const HELP = `Quick Question: the one thing to ask about a pull request.

  quick-question owner/repo#123     ask about a pull request on GitHub
  quick-question https://github.com/owner/repo/pull/123
  quick-question                    ask about your own changes since the main branch
  quick-question --base develop     the same, against another branch
  quick-question --all              show every question, best first

Private repositories: set GITHUB_TOKEN.`;

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const git = (...rest) => execFileSync("git", rest, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }).trim();

function localFiles() {
  const at = args.indexOf("--base");
  const bases = at >= 0 ? [args[at + 1]] : ["origin/HEAD", "origin/main", "origin/master", "main", "master"];
  for (const base of bases) {
    if (!base || base.startsWith("-")) continue;
    let from;
    try {
      from = git("merge-base", base, "HEAD");
    } catch {
      continue;
    }
    return parseDiff(git("diff", "--no-color", "--no-ext-diff", from));
  }
  throw new Error("I can't find a branch to compare with. Run this inside a git repository, or name one with --base.");
}

async function main() {
  if (flag("--help") || flag("-h")) return console.log(HELP);
  const target = args.find((arg, i) => !arg.startsWith("-") && args[i - 1] !== "--base");
  let files;
  if (target) {
    const found = target.match(/^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:#|\/pull\/)(\d+)/);
    if (!found) throw new Error(`"${target}" is not a pull request. Try owner/repo#123.`);
    files = await github({ repo: found[1], token: process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN }).files(found[2]);
  } else {
    files = localFiles();
  }
  const found = questions(files);
  if (!found.length) return console.log("Nothing in this change to ask about.");
  for (const q of flag("--all") ? found : found.slice(0, 1)) {
    console.log(`\n${q.path}:${q.line}`);
    if (q.removed !== null) console.log(`- ${q.removed.trim()}`);
    if (q.added !== null) console.log(`+ ${q.added.trim()}`);
    console.log(`\n  ${q.question.replaceAll("`", "")}\n`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
