// Picks one question to ask about a pull request, from the diff alone.
// Works in Node and in the browser. No AI, no network, no dependencies.

const SKIP = /(^|\/)(node_modules|vendor|third_party|dist|build|__snapshots__)\/|(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock|composer\.lock|Cargo\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|go\.sum)$|\.(min\.(js|css)|map|snap|svg|lock)$/i;
const DOCS = /\.(md|mdx|rst|txt|adoc)$/i;
const DATA = /\.(json|ya?ml|toml|ini|cfg|xml|csv|html?|css|scss|less|po|properties)$/i;
const MANIFEST = /(^|\/)(go\.mod|Gemfile|Makefile|Dockerfile[^/]*|CMakeLists\.txt|requirements[^/]*\.txt|[^/]+\.gemspec)$/i;
const TEST = /(^|\/)(tests?|specs?|__tests__|testing|e2e)\/|(^|\/)test_[^/]+$|[._-](test|spec)s?\.[^/]+$|(Test|Tests|Spec)\.(java|kt|cs|swift|php|scala)$/;

const COMMENT = /^(\/\/|\/\*|\*|#(?!\[|include|define|if|endif)|--|<!--|"""|''')/;
const NOTHING = /^[\s{}()[\];,]*$/;
const TEST_NAME = [
  /^(?:it|test|describe)(?:\.\w+)*\s*\(\s*(['"`])(.+?)\1/,
  /^(?:async\s+)?def\s+(test_\w+)/,
  /^func\s+(?:\([^)]*\)\s*)?(Test\w+)/,
];
const SKIPPED = /^(?:x(?:it|describe|test)\s*\(|(?:it|test|describe)\.(?:skip|todo)\s*\(|@(?:pytest\.mark\.skip\b|unittest\.skip\b|Ignore\b|Disabled\b)|#\[ignore\b|t\.Skip(?:Now|f)?\()/;
const HUSH = /eslint-disable|@ts-ignore|@ts-nocheck|@ts-expect-error|#\s*noqa|#\s*type:\s*ignore|\/\/\s*nolint|#\[allow\(|@SuppressWarnings|rubocop:disable|pylint:\s*disable/;
const GUARD = /^(?:\}\s*)?(?:if|else if|elif|unless|guard|assert|raise|throw|catch|except|rescue)\b/;
const CONDITION = /^(?:\}\s*)?(?:if|else if|elif|unless|while|guard)\b/;
const SWALLOW = /^(?:except(?:\s+(?:Base)?Exception)?\s*:|(?:\}\s*)?catch\s*(?:\([^)]*\))?\s*\{\s*\})/;
const WAIT = /(?:\b(?:sleep|usleep|delay)\s*\(\s*[\w.]*\d|\bsetTimeout\s*\(.*,\s*\d+\s*\))/;
const FUNCTION = [
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+(\w+)/,
  /^(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>/,
  /^(?:async\s+)?def\s+(\w+)/,
  /^func\s+(?:\([^)]*\)\s*)?(\w+)\s*[([]/,
  /^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+(\w+)/,
];
// Lines that only open something: deleting them breaks the syntax, not the behaviour.
const DECLARES = /^(?:@|import\b|from\b|use\b|package\b|(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:class|interface|struct|enum|trait|impl|type|mod|module|namespace|def|func|fn)\b)|[[({,|&+=]$|^[)\]}]/;
const ORDINARY = /^(main|init|setup|teardown|render|index|default|constructor|toString|run|new|__\w+__|test_?\w*|Test\w*)$/;

/** Turns the `patch` text GitHub gives for a file into blocks of changed lines. */
export function readPatch(patch = "") {
  const blocks = [];
  let oldLine = 0;
  let newLine = 0;
  let block = null;
  const close = () => {
    if (block) blocks.push(block);
    block = null;
  };
  for (const raw of patch.split("\n")) {
    const head = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (head) {
      close();
      oldLine = Number(head[1]);
      newLine = Number(head[2]);
      continue;
    }
    const line = raw.replace(/\r$/, "");
    if (line[0] === "-") {
      if (block?.added.length) close();
      block ??= { removed: [], added: [] };
      block.removed.push({ text: line.slice(1), line: oldLine++ });
    } else if (line[0] === "+") {
      block ??= { removed: [], added: [] };
      block.added.push({ text: line.slice(1), line: newLine++ });
    } else if (line[0] !== "\\") {
      close();
      oldLine++;
      newLine++;
    }
  }
  close();
  return blocks;
}

const code = (text) => {
  const ticks = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
  const pad = ticks.length > 1 ? " " : "";
  return ticks + pad + text + pad + ticks;
};
const plain = (text) => text.replace(/\s+/g, " ").trim();
const isCode = (text) => !NOTHING.test(text) && !COMMENT.test(text);
const NUMBER = /(?<![\w.#])\d+(?:\.\d+)?(?![\w.])/g;

const testName = (text) => {
  for (const pattern of TEST_NAME) {
    const found = text.match(pattern);
    if (found) return found[2] ?? found[1];
  }
  return null;
};
const functionName = (text) => {
  for (const pattern of FUNCTION) {
    const found = text.match(pattern);
    if (found) return found[1];
  }
  return null;
};

/** One number changed and nothing else did: { from, to }. */
function numberChange(before, after) {
  if (before.replace(NUMBER, "0") !== after.replace(NUMBER, "0")) return null;
  const from = before.match(NUMBER) ?? [];
  const to = after.match(NUMBER) ?? [];
  const at = from.map((value, i) => (value === to[i] ? -1 : i)).filter((i) => i >= 0);
  return at.length === 1 ? { from: from[at[0]], to: to[at[0]] } : null;
}

/**
 * Every question worth asking about these files, best first.
 * `files` is what GitHub returns from /pulls/:number/files.
 */
export function questions(files) {
  const read = files
    .filter((file) => file.patch && !SKIP.test(file.filename))
    .map((file) => ({ ...file, blocks: readPatch(file.patch) }));

  // Code that only moved is not a change worth asking about.
  const allAdded = new Set();
  const allRemoved = new Set();
  let addedText = "";
  for (const file of read) {
    for (const block of file.blocks) {
      for (const { text } of block.added) {
        allAdded.add(plain(text));
        addedText += text + "\n";
      }
      for (const { text } of block.removed) allRemoved.add(plain(text));
    }
  }
  const removedTests = [...allRemoved].map(testName).filter(Boolean);
  const addedTests = new Set([...allAdded].map(testName).filter(Boolean));

  const found = [];
  for (const file of read) {
    const path = file.filename;
    const isTest = TEST.test(path);
    const isData = DATA.test(path) || MANIFEST.test(path);
    const isDocs = !isData && DOCS.test(path);
    const add = (score, kind, question, removed, added) =>
      found.push({
        score: isTest && !kind.startsWith("test") ? score - 45 : score,
        kind,
        question,
        path,
        side: added ? "new" : "old",
        line: (added ?? removed).line,
        removed: removed?.text ?? null,
        added: added?.text ?? null,
      });

    for (const block of file.blocks) {
      const paired = block.removed.length === block.added.length;

      block.removed.forEach((removed, i) => {
        const text = plain(removed.text);
        if (!isCode(text)) return;
        const added = paired ? block.added[i] : null;
        const after = added && plain(added.text);

        if (after && !isDocs && isCode(after)) {
          const change = path.endsWith("package.json") ? null : numberChange(text, after);
          if (change) {
            add(isData ? 55 : 90, "number", `Why ${code(change.to)}? It was ${code(change.from)} before.`, removed, added);
          } else if (!isData && CONDITION.test(text) && CONDITION.test(after) && !allAdded.has(text)) {
            add(80, "condition", "This condition changed. Is there a case that behaves differently now, and which one?", removed, added);
          }
        }
        if (isDocs || isData || allAdded.has(text)) return;

        const name = isTest && testName(text);
        // Fewer tests than before, and none with this name: it was dropped, not renamed.
        if (name && !addedTests.has(name) && removedTests.length > addedTests.size) {
          add(100, "test-removed", "This test is gone. What was it checking, and why is it safe to lose?", removed);
        } else if (GUARD.test(text) && !block.added.some((line) => GUARD.test(plain(line.text)))) {
          add(85, "guard-removed", "This check is gone. What was it there to catch, and why is it safe to lose?", removed);
        } else {
          add(20, "removed", "What used to need this line, and what happens to it now?", removed);
        }
      });

      block.added.forEach((added) => {
        const text = plain(added.text);
        if (!text || allRemoved.has(text)) return;

        if (/(^|\/)package\.json$/.test(path)) {
          const dep = text.match(/^"(@?[\w./-]+)":\s*"(?:[\^~]|>=)?\d[\w.+-]*",?$/);
          const known = dep && [...allRemoved].some((line) => line.startsWith(`"${dep[1]}":`));
          if (dep && !known && !/^(version|node|npm|yarn|pnpm|bun|vscode)$/.test(dep[1])) {
            add(88, "dependency", `Why ${code(dep[1])}? What does it do here that would be hard to do without it?`, null, added);
          }
          return;
        }
        if (isDocs) {
          if (!NOTHING.test(text) && text.length > 20) add(10, "docs", "What was wrong or missing here before this change?", null, added);
          return;
        }
        if (!isData && HUSH.test(text)) {
          add(84, "hushed", "This turns off a warning. What was the warning, and why is it wrong here?", null, added);
          return;
        }
        if (!isCode(text)) return;
        if (isData) {
          add(15, "data", "What goes wrong without this line?", null, added);
          return;
        }
        if (isTest && SKIPPED.test(text)) {
          add(98, "test-skipped", "This test no longer runs. What happens when it does?", null, added);
        } else if (SWALLOW.test(text)) {
          add(82, "swallowed", "What error do you expect here, and who finds out when it happens?", null, added);
        } else if (isTest && testName(text)) {
          add(29, "test-added", "What bug would make this test fail?", null, added);
        } else if (WAIT.test(text)) {
          add(78, "wait", "What is this waiting for, and what happens if it takes longer?", null, added);
        } else {
          const name = functionName(text);
          if (name && !ORDINARY.test(name) && !isTest) {
            const uses = addedText.match(new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$&")}(?![\\w$])`, "g"))?.length ?? 0;
            // Indented ones may be methods that a framework or a trait calls.
            if (uses <= 1 && !/^\s/.test(added.text)) add(70, "unused", `Nothing else in this pull request mentions ${code(name)}. What will call it?`, null, added);
            else add(50, "function", `When does ${code(name)} give the wrong answer, or no answer?`, null, added);
          } else if (CONDITION.test(text) && !block.removed.length) {
            add(isTest ? 45 : 65, "condition-added", "When is this true in real use? One example is enough.", null, added);
          } else if (!name && !DECLARES.test(text)) {
            add(30 + Math.min(text.length, 90) / 10, "line", "What would go wrong if this line were deleted?", null, added);
          }
        }
      });
    }
  }
  return found.sort((a, b) => b.score - a.score);
}

/** The one question to ask, or null when there is nothing in the diff to ask about. */
export function pick(files) {
  return questions(files)[0] ?? null;
}

/** The changed lines the question is about, as a Markdown diff block. */
export function snippet(question) {
  const lines = [];
  if (question.removed !== null) lines.push("-" + question.removed);
  if (question.added !== null) lines.push("+" + question.added);
  const text = lines.map((line) => (line.length > 300 ? line.slice(0, 300) + "…" : line)).join("\n");
  const fence = "`".repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((run) => run.length + 1)));
  return `${fence}diff\n${text}\n${fence}`;
}

export { code };
