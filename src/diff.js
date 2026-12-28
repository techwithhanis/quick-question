/** Splits the output of `git diff` into the same shape GitHub's API gives. */
export function parseDiff(text) {
  return text
    .split(/^(?=diff --git )/m)
    .filter((part) => part.startsWith("diff --git "))
    .map((part) => {
      const at = part.search(/^@@ /m);
      const head = at < 0 ? part : part.slice(0, at);
      const named = head.match(/^\+\+\+ b\/(.+)$/m) ?? head.match(/^--- a\/(.+)$/m) ?? head.match(/ b\/(.+)$/m);
      return { filename: named?.[1].trim() ?? "", patch: at < 0 ? undefined : part.slice(at).replace(/\n$/, "") };
    });
}
