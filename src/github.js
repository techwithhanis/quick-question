// The few GitHub calls the bot needs.
export function github({ repo, token, base = "https://api.github.com" }) {
  const call = async (method, path, body) => {
    const response = await fetch(path.startsWith("http") ? path : `${base}/repos/${repo}${path}`, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "quick-question",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      const error = new Error(`GitHub said ${response.status} to ${method} ${path}: ${detail.message ?? response.statusText}`);
      error.status = response.status;
      throw error;
    }
    return response;
  };
  const list = async (path) => {
    const all = [];
    let next = `${path}${path.includes("?") ? "&" : "?"}per_page=100`;
    while (next) {
      const response = await call("GET", next);
      all.push(...(await response.json()));
      next = response.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
    }
    return all;
  };
  return {
    pull: async (n) => (await call("GET", `/pulls/${n}`)).json(),
    openPulls: () => list("/pulls?state=open&sort=created&direction=desc"),
    files: (n) => list(`/pulls/${n}/files`),
    comments: (n) => list(`/issues/${n}/comments`),
    reviewComments: (n) => list(`/pulls/${n}/comments`),
    comment: (n, body) => call("POST", `/issues/${n}/comments`, { body }),
    addLabel: (n, name) => call("POST", `/issues/${n}/labels`, { labels: [name] }),
    removeLabel: (n, name) =>
      call("DELETE", `/issues/${n}/labels/${encodeURIComponent(name)}`).catch((error) => {
        if (error.status !== 404) throw error;
      }),
    setState: (n, state) => call("PATCH", `/pulls/${n}`, { state }),
  };
}
