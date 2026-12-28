import { appendFileSync, readFileSync } from "node:fs";
import { DEFAULTS, visit } from "./bot.js";
import { github } from "./github.js";

const input = (name) => process.env[`INPUT_${name.toUpperCase()}`]?.trim();
const number = (name, fallback) => {
  const text = input(name);
  if (!text) return fallback;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) throw new Error(`"${name}" should be a number, 0 or more. It is "${text}".`);
  return value;
};

async function main() {
  const settings = {
    ask: input("ask") || DEFAULTS.ask,
    closeAfterDays: number("close-after-days", DEFAULTS.closeAfterDays),
    minWords: number("min-words", DEFAULTS.minWords),
    maxAgeHours: number("max-age-hours", DEFAULTS.maxAgeHours),
    waitingLabel: input("waiting-label") || DEFAULTS.waitingLabel,
    answeredLabel: input("answered-label") || DEFAULTS.answeredLabel,
    dryRun: input("dry-run") === "true",
  };
  if (!["new", "outside", "everyone"].includes(settings.ask)) {
    throw new Error(`"ask" should be new, outside or everyone. It is "${settings.ask}".`);
  }
  const api = github({ repo: process.env.GITHUB_REPOSITORY, token: input("token"), base: process.env.GITHUB_API_URL });
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));

  let pulls;
  if (process.env.GITHUB_EVENT_NAME === "issue_comment") {
    if (!event.issue.pull_request) return console.log("That comment is on an issue, not a pull request.");
    pulls = [await api.pull(event.issue.number)];
  } else {
    pulls = await api.openPulls();
  }

  const rows = [];
  let failed = 0;
  for (const pull of pulls) {
    try {
      const did = await visit(api, pull, settings);
      console.log(`#${pull.number}: ${did}`);
      if (!["nothing to do", "already answered"].includes(did)) rows.push(`| #${pull.number} | ${did} |`);
    } catch (error) {
      failed++;
      console.log(`::error::#${pull.number}: ${error.message}`);
    }
  }
  if (rows.length && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `| Pull request | What happened |\n| --- | --- |\n${rows.join("\n")}\n`);
  }
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.log(`::error::${error.message}`);
  process.exitCode = 1;
});
