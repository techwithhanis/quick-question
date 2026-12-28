# Contributing

Thank you for helping. Most changes here are one of two things.

## A question was silly

[Open an issue](https://github.com/techwithhanis/quick-question/issues/new/choose) with a link to the pull request. That is enough.

## A new question

1. Find a real diff where the author should be able to explain something and often doesn't.
2. Add the rule in `src/ask.js`. The score decides which question wins when several fit.
3. Add the diff to `test/ask.test.js`.
4. Run `npm test`. There is nothing to install.

To see what it asks about your own commits, run `node bin/quick-question.js --all`.

A good question:

- can be answered in a sentence by the person who wrote the change
- points at one line
- says only what the diff shows, and accuses nobody

Please keep it free of dependencies and AI calls.
