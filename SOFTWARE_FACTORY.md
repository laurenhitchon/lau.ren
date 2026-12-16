# Software factory plan

A plan for turning this repository's automation into a small software factory: work comes in as
signals, moves along lines that are written as code, passes fixed checks and human gates, and
leaves as pull requests, comments and releases.

This document is a plan, not a description of what exists. The "Current state" section is the only
part that describes the repository as it is today. Each step below lands as one pull request, and
this document is updated in the same pull request so it never claims more than has merged.

## What good looks like

The model comes from Neon's article
[Build your first software factory on Neon](https://neon.com/blog/build-your-first-software-factory).
The article is a product walkthrough, so it covers the moving parts and leaves out most of what
makes the output trustworthy. The table says which parts come from the article and which are added
here.

| Part               | What it means                                                                                                           | Source                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Signals in         | Work starts from an event: a prompt, a production error, an issue, a pull request.                                      | Article                                                                    |
| Lines as code      | Each kind of work is a line in the codebase with fixed steps, checks and human decisions, the same on every run.        | Article                                                                    |
| Review as stations | Every pull request passes the same reviewers. The article uses three agents: security, user experience and engineering. | Article                                                                    |
| Outputs            | Pull requests, review comments, resolved errors and closed issues.                                                      | Article                                                                    |
| Auto-merge         | The article merges agent fixes only behind an opt-in setting, and only on a demo app.                                   | Article. Not adopted here; see [Decisions](#decisions-already-made).       |
| Specs              | A written statement of what a task must produce, kept beside the task.                                                  | Added                                                                      |
| Evals              | A fixed set of inputs with expected properties, run when a prompt or model changes, so a change is measured.            | Added                                                                      |
| Test gates         | Named checks a change must pass before merge, including what the page does in a browser.                                | Added. The article says "checks" without naming any.                       |
| Observability      | A record for each model call: model, tokens, time taken and outcome.                                                    | Added                                                                      |
| Autonomy levels    | A written list of what may merge without a person and what always waits.                                                | Added. The article mentions the idea only when describing another product. |
| Decision records   | Short dated notes on why a choice was made, so it is not re-argued or silently reversed.                                | Added                                                                      |

GitHub Actions provides the three things the article builds on its own stack: the trigger, the job
record and the sandbox. A workflow run is the job, its log is the record, and the runner is the
sandbox.

## Decisions already made

- **Agent-written changes are never merged automatically.** A person merges them.
- **The Neon stack is not adopted.** GitHub Actions is the runtime.
- **Jobs that hold a secret load their scripts from the base commit.** A pull request cannot change
  the script that runs with the key. The workflow file itself still comes from the pull request,
  so this guards against a changed script, not against someone with write access.

## Current state

Checked on 16 December 2026 by reading the files on `main` and the repository's GitHub settings.
Items marked "not checked" were not verified.

### Signals

- **Pull requests** are the only signal that starts work. Seven workflows are in
  `.github/workflows/`; six run on pull requests.
- **Release failures** open an issue titled "Release failed on main" (`release.yml`). Nothing acts
  on the issue.
- **Dependency updates** arrive from Renovate on a schedule (`renovate.json`).
- **Production errors** have no signal. The site has no error tracking: no error tracking package
  is in `package.json`, and `src/` has no `instrumentation` file, `error.tsx` or `global-error.tsx`.
  Whether the hosting platform keeps runtime logs was not checked.
- **Issues** are enabled on the repository. No workflow reads them.

### Lines

Two lines call a model. Both skip forks and bots, time out after 10 minutes, load helper scripts
from the base commit and receive only the `AI_GATEWAY_API_KEY` secret.

| Line           | Workflow                    | Runs on                  | What the model is sent                                                          | Output limit        | Check on the output                                               |
| -------------- | --------------------------- | ------------------------ | ------------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------- |
| PR title       | `ai-pr-title.yml`           | opened, reopened, edited | The current title, commit messages (first 6,000 bytes), up to 100 changed paths | 200 output tokens   | Must match the regex from `scripts/conventional-commit-config.sh` |
| PR description | `openai-pr-description.yml` | opened                   | The title and the diff, cut to 60,000 bytes and then redacted                   | 1,200 output tokens | Must not be empty                                                 |

- The prompts are strings inside the two workflow files.
- The model and provider come from one default in `scripts/openai-config.sh`, shared with three
  local scripts (`git-commit.sh`, `pull-request.sh`, `suggest-branch-name.sh`). The repository has
  no Actions variables, so the workflows use that default.
- `scripts/openai-request.sh` reads only the output text from the response. Token counts and time
  taken are not recorded anywhere.
- The Azure fallback in `scripts/openai-request.sh` is not configured: the repository has no Azure
  secrets.
- Neither line is a required check.
- Both lines have been idle in practice: every recent pull request already had a valid title and a
  description, so no recent run called the model. On 16 December 2026 the gateway answered HTTP 402
  (out of credits) for the key in the local shell. Whether the repository's secret is on the same
  account was not checked.
- The description is written once, when the pull request opens. Later pushes do not update it.

### Checks and gates

- **Required checks** in the "Protect main" ruleset: `commitlint / commitlint`, `install / install`,
  `install / lint`, `install / typecheck`, `install / format` and `install / test`. Branches must be
  up to date before merging. The ruleset also blocks deletion and force pushes.
- **No review is required** by the ruleset. The only bypass actor is the release deploy key.
- **Tests** are `node --test` over two files: `tests/site-pages.test.mjs` (the post, project,
  sitemap and llms.txt lists) and `tests/npm-hold.test.mjs` (the Renovate npm hold). Pull request 75
  adds a third, `tests/secret-redaction.test.mjs`.
- **No browser, accessibility or visual checks** run anywhere. `install / install` runs a
  production build, which proves the pages compile.
- **Workflow and shell linting is manual.** `TOOLING.md` lists `actionlint` and `shellcheck` as
  commands to run before pushing. No workflow runs them, and ESLint ignores `scripts/`.

### Review and security

- **Code review and code security scanning are run by hand** in an assistant session. No workflow
  runs them.
- **Two outside apps report on each pull request.** A Snyk check tests dependency manifest changes
  (on pull request 76 it reported "No manifest changes detected"), and Vercel builds a preview
  deployment. Neither is a required check. What the Snyk check covers beyond manifests was not
  checked.
- **GitHub secret scanning and push protection are on.** Scanning for non-provider patterns is off.
  There are no open secret scanning alerts.
- **Code scanning has never run.** The API reports no analysis for the repository.
- **Dependabot alerts: 27 open** (1 critical, 20 high), in `cross-spawn`, `tar`, `glob` and
  `minimatch`. Dependabot security updates are off, and Renovate's vulnerability alerts are on.
  Where those packages sit in the dependency tree was not checked. This is listed under
  [Follow-ups](#follow-ups-outside-this-plan).

### Records

- There are no decision records. Reasons live in code comments and in `renovate.json`
  descriptions.
- Autonomy is implied by configuration and written nowhere as a policy.

## Autonomy levels

What may change `main` without Lauren, and what always waits for her.

| Level | Who acts                                 | What it may do                                                                                  | Status today |
| ----- | ---------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------ |
| 0     | Fixed automation, no model               | Merge the two Renovate classes below. Push the release commit, tag and changelog.               | In use       |
| 1     | Model writes pull request text           | Replace a title that breaks the commit rules. Fill in an empty description. Never touches code. | In use       |
| 2     | Model or tool comments on a pull request | Post review findings. Advisory only: it cannot approve, request changes or block.               | Step 7       |
| 3     | Agent opens a pull request               | Propose a change on a branch. The pull request waits for Lauren like any other.                 | Step 9       |
| 4     | Agent merges                             | Not allowed.                                                                                    | Decided      |

**Merges without Lauren today** (all level 0, all after the required checks pass):

- Renovate monthly lockfile maintenance (`renovate/lock-file-maintenance`).
- Renovate patch updates to devDependencies (`renovate/dev-patch`).
- The `chore(release)` commit that semantic-release pushes with the deploy key. It changes only
  `CHANGELOG.md`, `package.json` and `package-lock.json`.

**Always waits for Lauren:**

- Every pull request written by a person or an agent.
- Every other Renovate update, including all runtime dependencies, majors and Next.js.
- Any change to `.github/workflows/`, `scripts/`, `prompts/`, `renovate.json` or the ruleset.
- Any change to a prompt or a pinned model, after its eval has run.
- Turning on anything that costs money or sends data to a new service.

Step 2 adds a test that fails if `renovate.json` gains an automerge rule this section does not
list.

## Gaps and steps

Seven gaps, closed in ten steps. One pull request per step.

| Gap | What is missing                                                                   | Closed by step   |
| --- | --------------------------------------------------------------------------------- | ---------------- |
| 1   | Review is not a station: it runs by hand, not on every pull request.              | 6, 7             |
| 2   | Tasks are not code: prompts are inline strings and the model is a shared default. | 1                |
| 3   | No evals: nothing measures whether a prompt or model change helped.               | 1                |
| 4   | No intake line: no error tracking, and nothing turns an issue into a job.         | 9                |
| 5   | Thin verification: two test files, no browser, accessibility or visual checks.    | 8                |
| 6   | No cost or latency record per model call, and no decision records.                | 3                |
| 7   | Autonomy levels are implicit.                                                     | This document, 2 |

### Step 1: prompts as files, with evals

Closes gaps 2 and 3 and starts on known limit (c). Depends on nothing.

- **What changes.** Each model task gets a folder under `prompts/` holding its system prompt, its
  user prompt template, the model and provider it is pinned to, its output limit and its eval
  cases. A small shell library loads a task and runs it, and both workflows call that library
  instead of building prompts inline. A runner sends every eval case through the same code path
  the workflows use and grades the result.
- **Files.** `prompts/pr-title/`, `prompts/pr-description/`, `scripts/ai-task.sh`,
  `scripts/ai-eval.mjs`, `.github/workflows/ai-eval.yml`, the two existing AI workflows,
  `tests/ai-task.test.mjs`, `tests/ai-eval.test.mjs`, `TOOLING.md`.
- **How the eval grades.** Each case states properties the output must have. For a title: it
  matches the commit rule, it is within the length limit, its type is one of the acceptable types
  for that change, it mentions what the change is about and it avoids named wrong claims. For a
  description: both headings are present, each changed area is mentioned, and nothing listed as
  invented appears. The score is the share of cases that pass.
- **When it runs.** On a pull request that changes anything under `prompts/` (a prompt, a pinned
  model or an eval case), and on demand. The runner comes from the base commit and the prompts and
  cases from the pull request, which keeps the existing rule that code holding the key is never
  taken from the branch. A change to the scripts is therefore measured by a manual run on `main`
  after it merges. It is not a required check, because model output varies between runs.
- **No fallback.** A task never uses the Azure fallback, so a reply always comes from the pinned
  model. If the gateway is out of credits, the task fails.
- **Verified by.** Unit tests for template rendering, task loading and every grader, with no
  network. The eval job's summary table on the first pull request that changes a prompt.
- **Limits it leaves.** Property checks approximate "a fair summary"; they do not prove it. A
  person still reads the title. Because scripts load from the base commit, the eval job first runs
  for real on the pull request after this one merges.
- **Overlap.** Pull request 75 edits the same part of `openai-pr-description.yml`. Whichever merges
  second needs a rebase.

### Step 2: autonomy guard

Closes gap 7. Depends on nothing.

- **What changes.** A test reads `renovate.json` and fails if any rule enables automerge other than
  the two classes listed under [Autonomy levels](#autonomy-levels).
- **Files.** `tests/autonomy.test.mjs`, this document.
- **Verified by.** The test fails when an automerge rule is added in a scratch copy.

### Step 3: a record for every model call, and decision records

Closes gap 6. Depends on step 1, which gives each call a task name.

- **What changes.** `scripts/openai-request.sh` keeps the token counts the response already
  returns and times the request. Each workflow run writes one line to its job summary: task, model,
  provider, input tokens, output tokens, seconds and outcome. The eval runner reports the same per
  case. Decisions move from this document to `DECISIONS.md`, one dated entry each.
- **Files.** `scripts/openai-request.sh`, `scripts/ai-task.sh`, `scripts/ai-eval.mjs`,
  `DECISIONS.md`, tests for the record format.
- **Verified by.** A unit test against a recorded response. The summary line on a real run.
- **Open question for Lauren.** Tokens and time are recorded as counted. Turning tokens into a
  dollar figure needs the gateway's prices, which this plan does not assume. Whether to record
  cost, and from where, is her call.

### Step 4: a secret scanner in front of the model

Closes known limit (b). Depends on pull request 75, which rewrites the redaction script.

- **What changes.** Before the description job sends a diff, a dedicated secret scanner runs over
  it. If the scanner reports a finding, the job stops and sends nothing. Pattern redaction stays as
  a second layer.
- **Files.** `openai-pr-description.yml`, a scanner configuration file, tests with synthetic
  secrets built at run time.
- **Verified by.** A test diff containing a generated token is refused. A clean diff passes.
- **Open question for Lauren.** Which scanner. The candidates need their licence and usage terms
  checked before one is chosen; none is installed locally today.

### Step 5: describe the whole diff

Closes known limit (a). Depends on step 1, so the change is measured.

- **What changes.** The description input stops being "the first 60,000 bytes". Every changed file
  is represented: the full file list with line counts first, then each file's diff within a
  per-file budget, largest cuts taken from the largest files. When anything is cut, the prompt
  names the files that were cut, and the description says so.
- **Files.** A new script that builds the input, `openai-pr-description.yml`,
  `prompts/pr-description/`, tests.
- **Verified by.** A unit test with a diff larger than the budget shows every file named in the
  input. New eval cases with large diffs must mention the last file.

### Step 6: deterministic review stations

Closes the first half of gap 1. Depends on nothing.

- **What changes.** Three stations run on every pull request without a model: workflow and shell
  linting (`actionlint`, `shellcheck`, already the manual checklist in `TOOLING.md`), dependency
  review of the lockfile change, and code scanning.
- **Files.** New workflows under `.github/workflows/`, `TOOLING.md`.
- **Verified by.** A scratch pull request with a known-bad workflow line, and one that adds a
  dependency with a known advisory, each fail the matching station.
- **Before it starts.** `shellcheck` reports five warnings in the existing scripts today (all
  SC2337, `grep -q` in a pipeline under `pipefail`). They need fixing or an explicit exception
  first, or the new station fails on day one. The Snyk app already comments on manifest changes, so
  the dependency station should add to it, not repeat it.
- **Open question for Lauren.** Dependency review and code scanning are GitHub features whose
  availability for this repository must be confirmed in its settings before the step starts.
  Whether any station becomes a required check is a ruleset change only she makes.

### Step 7: a model review station

Closes the second half of gap 1. Depends on steps 1 and 3, so the reviewer is a versioned task with
evals and a call record.

- **What changes.** A reviewer task comments on each pull request. It is level 2: it posts
  findings and cannot approve or block. It starts with one engineering reviewer. Security and
  accessibility reviewers are added only if their findings prove useful.
- **Files.** `prompts/pr-review/`, a workflow, eval cases built from diffs with planted defects.
- **Verified by.** The eval: planted defects found, clean diffs left alone.
- **Open question for Lauren.** Which model and service does the review, and what it may spend.

### Step 8: browser and accessibility gates

Closes gap 5. Depends on nothing.

- **What changes.** A job builds the site, serves it and visits every page in the sitemap. It fails
  on a page error, a broken internal link or an automated accessibility violation. Visual
  comparison comes later, if at all: it needs stored baselines and a decision on where they live.
- **Files.** A browser test folder, a new CI job, `package.json`, `README.md`.
- **Verified by.** A scratch pull request that removes a form label fails the job.
- **Note.** The contact form needs environment values to accept a message, so the gate checks that
  the form renders and validates, not that it sends.

### Step 9: error tracking, then an intake line

Closes gap 4. Depends on step 7 for the review of what the line produces.

- **What changes, first half.** The site reports production errors: an error boundary, a request
  error hook and a place the reports go.
- **What changes, second half.** An issue form with a fixed shape, and a label Lauren applies to
  say "build this". The label starts a job that opens a pull request (level 3). Nothing starts
  without the label, and nothing merges without her.
- **Files.** `src/app/` error files, `.github/ISSUE_TEMPLATE/`, a workflow, `prompts/` for the
  task.
- **Open questions for Lauren.** Where error reports go, which is a new service and possibly a
  cost. Which agent runs the job and with what permissions.

### Step 10: update the how-I-build page

Depends on pull request 75 merging and on steps 1, 4 and 5.

- **What changes.** The "Known limits" section of `/how-i-build` becomes "How it is verified", each
  item linking to the check that covers it.
- **Files.** `src/app/how-i-build/page.tsx`, `tests/site-pages.test.mjs` if the page list changes.

### Order

```text
1 ── 3 ── 7 ── 9
1 ── 5 ── 10
PR 75 ── 4 ── 10
2, 6, 8: any time
```

## Closing the three known limits

The `/how-i-build` page in pull request 75 lists three limits. This is how each one is removed.

| Limit on the page                                                                                    | What closes it                                                                                                                                          | Step | What the page can then say                                                                                              |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ----------------------------------------------------------------------------------------------------------------------- |
| (a) A large pull request is summarised from a truncated diff, so later files can be missed.          | Every file is represented in the input, cuts are spread by file size, and the description states which files were cut.                                  | 5    | Every changed file is named to the model. An eval case with a large diff checks the last file is mentioned.             |
| (b) Secret redaction is pattern matching only.                                                       | A dedicated scanner runs before the model call and stops the job on a finding. Redaction stays as a second layer. GitHub push protection is already on. | 4    | A diff with a detected secret is never sent. Tests prove the refusal.                                                   |
| (c) The commit-rule check proves a title is well formed, not that it is a fair summary. No eval set. | An eval set states, for known changes, which types are acceptable and what the title must and must not say. It runs when the prompt or model changes.   | 1    | Title and description quality is measured on a fixed set whenever the prompt or model changes. A person still reads it. |

Limit (c) is narrowed, not removed: property checks catch a wrong type or a missing subject, and a
person remains the judge of fairness. The page should keep saying that.

## Follow-ups outside this plan

- **27 open Dependabot alerts.** Find where `cross-spawn`, `tar`, `glob` and `minimatch` sit in the
  tree and whether a fix is available.
- **Local scripts.** `git-commit.sh`, `pull-request.sh` and `suggest-branch-name.sh` also hold
  inline prompts. They can move to `prompts/` once step 1 has settled the shape.
- **`AGENTS.md` and `CLAUDE.md`** are tracked and also listed in `.gitignore`. One of the two is
  out of date.
