// The bot: asks new contributors one question and keeps the pull request out
// of the review queue until they answer. It never checks out or runs their code.
import { pick, snippet, code } from "./ask.js";

export const MARK = "<!-- quick-question";
const CLOSED_MARK = "<!-- quick-question closed -->";
export const DEFAULTS = {
  ask: "new",
  closeAfterDays: 14,
  minWords: 5,
  maxAgeHours: 48,
  waitingLabel: "waiting for an answer",
  answeredLabel: "question answered",
  dryRun: false,
};

const TEAM = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const DAY = 86_400_000;

/** Words the person wrote themselves: quotes, code, links and an app's signature don't count. */
export function wordCount(body = "") {
  const own = body
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/(`{3,}|~{3,})[\s\S]*?(\1|$)/g, " ")
    .replace(/`[^`\n]*`/g, " code ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/^[^\p{L}\n]*(?:generated|created|written|made|sent|posted|co-authored)[ -](?:by|with|from|via|using)\b.*$/gimu, " ")
    .replace(/https?:\/\/\S+/g, " ");
  return [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(own)].filter((part) => part.isWordLike).length;
}

export function shouldAsk(pull, settings, now = Date.now()) {
  if (pull.draft || pull.state !== "open" || pull.user?.type === "Bot" || !pull.user) return false;
  if (TEAM.has(pull.author_association) && settings.ask !== "everyone") return false;
  if (settings.ask === "new" && pull.author_association === "CONTRIBUTOR") return false;
  // Installing this must not send a comment to every old pull request.
  return now - Date.parse(pull.created_at) < settings.maxAgeHours * 3_600_000;
}

export function questionComment(pull, question, settings) {
  const place = `${question.path}, line ${question.line}${question.side === "old" ? " before this change" : ""}`;
  const close =
    settings.closeAfterDays > 0
      ? `\n\nWith no answer in ${settings.closeAfterDays} days this closes by itself. Answering later opens it again.`
      : "";
  return `${MARK} -->
Hi @${pull.user.login}, thank you for this. One quick question before a person reviews it.

${code(place)}

${snippet(question)}

**${question.question}**

Reply here in your own words. A sentence or two is enough, in any language.${close}

<sub>Asked by [Quick Question](https://github.com/techwithhanis/quick-question). Your answer goes to the maintainers; no AI reads or marks it.</sub>`;
}

/** Looks at one pull request and does the next thing that is due. Returns what it did. */
export async function visit(api, pull, settings, now = Date.now()) {
  const act = (what, change) => (settings.dryRun ? `would have ${what}` : change().then(() => what));
  const labels = new Set(pull.labels.map((label) => label.name));
  if (labels.has(settings.answeredLabel)) return "already answered";

  const comments = await api.comments(pull.number);
  // Only trust the marker from a bot or the team, or anyone could fake one.
  const ours = (c) => c.user?.login !== pull.user?.login && (c.user?.type === "Bot" || TEAM.has(c.author_association));
  const asked = comments.find((c) => c.body?.startsWith(MARK) && !c.body.startsWith(CLOSED_MARK) && ours(c));

  const skipped = comments.some((c) => /^\/skip\b/.test(c.body?.trim() ?? "") && TEAM.has(c.author_association));
  if (skipped) {
    return act("skipped by a maintainer", async () => {
      if (labels.has(settings.waitingLabel)) await api.removeLabel(pull.number, settings.waitingLabel);
      await api.addLabel(pull.number, settings.answeredLabel);
    });
  }

  if (!asked) {
    if (!shouldAsk(pull, settings, now)) return "nothing to do";
    const question = pick(await api.files(pull.number));
    if (!question) return "nothing in the diff to ask about";
    return act("asked", async () => {
      await api.comment(pull.number, questionComment(pull, question, settings));
      await api.addLabel(pull.number, settings.waitingLabel);
    });
  }

  const since = Date.parse(asked.created_at);
  const replies = [...comments, ...(await api.reviewComments(pull.number))];
  const answer = replies.find(
    (c) =>
      c.id !== asked.id &&
      c.user?.login === pull.user?.login &&
      Date.parse(c.created_at) >= since &&
      !c.body?.startsWith(MARK) &&
      wordCount(c.body) >= settings.minWords,
  );
  // A pull request that a maintainer closed stays closed, whatever is answered.
  const closedByUs = pull.state === "closed" && !pull.merged_at && comments.some((c) => c.body?.startsWith(CLOSED_MARK) && ours(c));
  if (pull.state === "closed" && !closedByUs) return "nothing to do";

  if (answer) {
    return act(closedByUs ? "answered, opened again" : "answered", async () => {
      if (closedByUs) await api.setState(pull.number, "open");
      await api.addLabel(pull.number, settings.answeredLabel);
      if (labels.has(settings.waitingLabel)) await api.removeLabel(pull.number, settings.waitingLabel);
    });
  }
  if (pull.state === "open" && settings.closeAfterDays > 0 && now - since > settings.closeAfterDays * DAY && labels.has(settings.waitingLabel)) {
    return act("closed, no answer", async () => {
      await api.comment(
        pull.number,
        `${CLOSED_MARK}\nClosing this for now, as the question above has had no answer in ${settings.closeAfterDays} days. No hard feelings: answer it here whenever you like and this opens again.`,
      );
      await api.setState(pull.number, "closed");
    });
  }
  return "still waiting";
}
