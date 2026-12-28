# Changelog

## 0.1.0 (2026-12-28)

First version.

- Asks new contributors one question about their own pull request, chosen from the diff by plain rules
- Labels the pull request until they answer, closes it after 14 days, opens it again on a late answer
- `/skip` for maintainers, `dry-run` for trying it out
- Runs on a schedule and on comments, without `pull_request_target`
- A command for your own changes, and a [web page](https://techwithhanis.github.io/quick-question/) for any public pull request
