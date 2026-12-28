# Quick Question

**Did you read your own pull request?** A GitHub Action that asks new contributors one question about their own change, before you have to read it.

![The question it asks about a sample pull request: this test no longer runs, what happens when it does?](docs/preview.png)

It takes seconds to generate a pull request and far longer to review one. Quick Question evens that out a little. It finds the line in the diff most worth asking about and asks the author, once:

> **Why `50`? It was `3` before.**

Someone who made the change answers in a sentence. Someone who pasted it from a chatbot and left usually doesn't, and you never open it.

- **No AI and no API key.** Plain rules read the diff. Nothing is sent anywhere outside GitHub.
- **No accusations.** It doesn't guess who used AI. Everybody new gets the same polite question.
- **Never runs their code.** It doesn't check it out, and it doesn't use `pull_request_target`, which GitHub [blocks by default](https://github.blog/changelog/2026-11-02-pull_request_target-blocked-by-default-december-2) in public repositories since December 2026.
- **Small.** No dependencies.

[Try it on any public pull request](https://techwithhanis.github.io/quick-question/), on your phone too.

## Install

Save this as `.github/workflows/quick-question.yml`:

```yaml
name: Quick Question
on:
  schedule: [{ cron: "*/15 * * * *" }]
  issue_comment: { types: [created] }
permissions:
  contents: read
  issues: write
  pull-requests: write
concurrency: quick-question
jobs:
  ask:
    runs-on: ubuntu-latest
    steps:
      - uses: techwithhanis/quick-question@v0.1.0
```

Then read only what is ready:

```
is:pr is:open -label:"waiting for an answer"
```

Want to watch first? Add `with: { dry-run: true }` and it only writes to the log.

## What happens

1. Somebody new opens a pull request. Within about 15 minutes they get one question, and the pull request gets the label `waiting for an answer`.
2. They reply in their own words, in any language. The label changes to `question answered`. You see the answer before you read any code.
3. No reply in 14 days: it closes, politely. A later answer opens it again.

"Fixed!", a quote or a block of code doesn't count as an answer. Comment `/skip`, or add the label `question answered` yourself, to let someone through.

## What it asks

It picks the first of these it finds:

| In the diff | The question |
| --- | --- |
| A test was removed | This test is gone. What was it checking, and why is it safe to lose? |
| A test was skipped | This test no longer runs. What happens when it does? |
| A number changed | Why `50`? It was `3` before. |
| A new package | Why `left-pad`? What does it do here that would be hard to do without it? |
| A check was removed | This check is gone. What was it there to catch, and why is it safe to lose? |
| A warning was switched off | What was the warning, and why is it wrong here? |
| An error is swallowed | What error do you expect here, and who finds out when it happens? |
| A condition changed | Is there a case that behaves differently now, and which one? |
| A sleep or a timer | What is this waiting for, and what happens if it takes longer? |
| A function nothing mentions | What will call it? |
| A new condition | When is this true in real use? One example is enough. |
| Anything else | What would go wrong if this line were deleted? |

Lock files, generated files and code that only moved are ignored. If there is nothing to ask about, such as a one-letter typo fix, nobody is asked.

## Options

| Option | Default | |
| --- | --- | --- |
| `ask` | `new` | `new`: nothing merged here yet. `outside`: anyone not on the team. `everyone` |
| `close-after-days` | `14` | `0` never closes |
| `min-words` | `5` | The fewest words that count as an answer |
| `max-age-hours` | `48` | Older pull requests are left alone, so installing it doesn't comment on your backlog |
| `waiting-label`, `answered-label` | | Use your own label names |
| `dry-run` | `false` | Only log what it would do |

## Before you open your own

Run it on your changes and see if you can answer:

```
npx github:techwithhanis/quick-question
npx github:techwithhanis/quick-question owner/repo#123
```

## What it can't do

- **It can't tell a good answer from a bad one.** You can. It only makes sure there is one.
- **An AI can answer it too.** This stops people who don't come back, not someone determined.
- **It sometimes asks a dull question.** The rules read lines, not meaning. If one is silly, please [open an issue](https://github.com/techwithhanis/quick-question/issues) with the link.
- Members who keep their organization membership private look like outsiders to GitHub's API. Use `/skip` or the label.
- GitHub pauses schedules in public repositories after 60 days without activity. In a private repository each run uses Actions minutes, so run it hourly there.

## Contributing

`npm test` runs everything. New questions are welcome: add the rule in `src/ask.js`, a test, and a real diff it came from. Yes, you will be asked a question.

Made by Shilpa Rani, founder of [Tech With Hanish](https://techwithhanish.com), built with Claude. MIT licensed.
