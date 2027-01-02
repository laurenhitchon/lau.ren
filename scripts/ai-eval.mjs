#!/usr/bin/env node
/**
 * Runs the eval cases beside each model task in prompts/ and reports how many
 * pass.
 *
 * Each case in prompts/<task>/evals.json gives the task's inputs and the
 * properties its output must have. Every case goes through ai_task_run in
 * scripts/ai-task.sh, the same function the AI workflows call, so the prompt,
 * the pinned model and the output clean-up are all the ones a pull request
 * gets.
 *
 *   node scripts/ai-eval.mjs
 *
 * Reads the tasks from AI_TASKS_DIR, or prompts/ when it is not set. Exits 1
 * when a task scores below its minPassRate. Needs PERSONAL_ANTHROPIC_API_KEY.
 * The graders are exported so tests/ai-eval.test.mjs can check them without a
 * network call.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptsDir = dirname(fileURLToPath(import.meta.url))
const taskLibrary = join(scriptsDir, 'ai-task.sh')
const commitConfig = join(scriptsDir, 'conventional-commit-config.sh')

/**
 * One case may take this long before it counts as failed. Ten cases at this
 * limit still fit inside the eval job's 15 minutes.
 */
const CALL_TIMEOUT_MS = 85_000

/**
 * Seconds one request may take (see scripts/ai-request.sh). Two fit inside
 * CALL_TIMEOUT_MS, so a request that hangs can still reach the fallback.
 */
const REQUEST_TIMEOUT_SECONDS = 40

/**
 * Each check takes the output, the value the case gave for it and the eval
 * context, and returns a reason when the output fails or null when it passes.
 */
const checks = {
  commitHeader: (output, _wanted, context) =>
    context.matchesCommitRule(output) ? null : 'does not follow the commit rules',

  maxLength: (output, limit) =>
    output.length > limit ? `is ${output.length} characters, over the limit of ${limit}` : null,

  types: (output, allowed) => {
    const type = /^([a-z]+)[(!:]/.exec(output)?.[1]
    return allowed.includes(type)
      ? null
      : `has type "${type ?? 'none'}", expected one of: ${allowed.join(', ')}`
  },

  mentions: (output, patterns) => {
    const missing = patterns.filter((pattern) => !new RegExp(pattern, 'i').test(output))
    return missing.length ? `does not mention: ${missing.join(', ')}` : null
  },

  avoids: (output, patterns) => {
    const found = patterns.filter((pattern) => new RegExp(pattern, 'i').test(output))
    return found.length ? `contains: ${found.join(', ')}` : null
  },

  headings: (output, headings) => {
    const lines = output.split('\n').map((line) => line.trim())
    const missing = headings.filter((heading) => !lines.includes(heading))
    return missing.length ? `is missing the heading: ${missing.join(', ')}` : null
  },
}

const isStrings = (value) =>
  Array.isArray(value) && value.length > 0 && value.every((item) => typeof item === 'string')

/** What each check's value must look like, so a mistyped case cannot half-work. */
const shapes = {
  commitHeader: [(value) => value === true, 'true'],
  maxLength: [(value) => Number.isInteger(value) && value > 0, 'a positive whole number'],
  types: [isStrings, 'a list of commit types'],
  mentions: [isStrings, 'a list of patterns'],
  avoids: [isStrings, 'a list of patterns'],
  headings: [isStrings, 'a list of headings'],
}

/**
 * Throws when an `expect` block names an unknown check, gives a value of the
 * wrong shape or holds a pattern that is not a valid regular expression.
 * loadEvals calls it, so a bad case stops the run before any model call.
 */
export function checkExpect(expect) {
  const names = Object.keys(expect)
  if (names.length === 0) {
    throw new Error('A case must expect at least one property.')
  }

  for (const name of names) {
    // Object.hasOwn: a check named "constructor" must not find Object's own.
    if (!Object.hasOwn(checks, name)) {
      throw new Error(`Unknown check "${name}". Known checks: ${Object.keys(checks).join(', ')}`)
    }
    const [fits, wanted] = shapes[name]
    if (!fits(expect[name])) {
      throw new Error(`The value of "${name}" must be ${wanted}.`)
    }
    if (name === 'mentions' || name === 'avoids') {
      expect[name].forEach((pattern) => new RegExp(pattern, 'i'))
    }
  }
}

/**
 * Reads a file of a task folder by its real path, so neither `..` nor a
 * symbolic link can lead the read out of the folder. The eval workflow reads
 * task folders from a pull request.
 */
function readInTask(taskDir, file, what) {
  const root = realpathSync(taskDir)
  const outside = new Error(`${taskDir}: ${what} reads a file outside the task folder.`)
  // Checked as written first, so a path that leaves the folder is refused
  // whether or not anything exists there.
  const named = resolve(root, file)
  if (!named.startsWith(root + sep)) throw outside
  const path = realpathSync(named)
  if (!path.startsWith(root + sep)) throw outside
  return readFileSync(path, 'utf8')
}

/**
 * Grades one output against a case's `expect` block.
 *
 * @returns {string[]} one reason per failed check; empty when the case passes.
 */
export function grade(output, expect, context) {
  checkExpect(expect)

  return Object.keys(expect).flatMap((name) => {
    const reason = checks[name](output, expect[name], context)
    return reason ? [reason] : []
  })
}

/**
 * Reads a task's eval file and resolves each case's inputs. `inputFiles` maps
 * an input name to a file inside the task folder, for inputs such as a diff
 * that would be unreadable as a JSON string.
 */
export function loadEvals(taskDir) {
  const read = (file, what) => readInTask(taskDir, file, what)

  const { minPassRate, cases } = JSON.parse(read('evals.json', 'evals.json'))

  if (typeof minPassRate !== 'number' || minPassRate < 0 || minPassRate > 1) {
    throw new Error(`${taskDir}: minPassRate must be a number from 0 to 1.`)
  }
  if (!Array.isArray(cases) || cases.length === 0) {
    throw new Error(`${taskDir}: evals.json needs at least one case.`)
  }

  return {
    minPassRate,
    cases: cases.map(({ name, inputs = {}, inputFiles = {}, expect }) => {
      if (typeof name !== 'string' || !name || typeof expect !== 'object' || expect === null) {
        throw new Error(`${taskDir}: every case needs a name and an expect block.`)
      }
      try {
        checkExpect(expect)
      } catch (error) {
        throw new Error(`${taskDir}: case "${name}": ${error.message}`)
      }
      if (Object.values(inputs).some((value) => typeof value !== 'string')) {
        throw new Error(`${taskDir}: case "${name}": every input must be a string.`)
      }

      const fromFiles = Object.entries(inputFiles).map(([input, file]) => [
        input,
        read(file, `case "${name}"`),
      ])

      return { name, inputs: { ...inputs, ...Object.fromEntries(fromFiles) }, expect }
    }),
  }
}

/** Share of results with no failed check, from 0 to 1. */
export function passRate(results) {
  return results.filter((result) => result.failures.length === 0).length / results.length
}

/** Renders one task's results as a Markdown section for the job summary. */
export function report(task, model, minPassRate, results) {
  const rate = passRate(results)
  const passed = results.filter((result) => result.failures.length === 0).length
  const cell = (text) => text.replaceAll('|', '\\|').replaceAll('\n', '<br>')
  const percent = (value) => `${Math.round(value * 100)}%`

  return [
    `### ${task}`,
    '',
    `Model: \`${model}\`. Passed ${passed} of ${results.length} (${percent(rate)}); the task needs ${percent(minPassRate)}.`,
    '',
    '| Case | Result | Output |',
    '| --- | --- | --- |',
    ...results.map(
      ({ name, output, failures }) =>
        `| ${cell(name)} | ${failures.length ? cell(`Failed: ${failures.join('; ')}`) : 'Passed'} | ${cell(output)} |`,
    ),
    '',
  ].join('\n')
}

/** Runs a function from scripts/ai-task.sh or a commit-config command. */
function bash(script, args, env = {}) {
  return execFileSync('bash', ['-c', script, 'bash', ...args], {
    encoding: 'utf8',
    env: { ...process.env, AI_REQUEST_TIMEOUT: String(REQUEST_TIMEOUT_SECONDS), ...env },
    timeout: CALL_TIMEOUT_MS,
    maxBuffer: 16 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
}

/**
 * The text a workflow step gets from `value="$(ai_task_run ...)"`: shell
 * command substitution drops trailing newlines and nothing else, so leading
 * and trailing spaces reach `gh pr edit` and are graded here too.
 */
export function asCommandSubstitution(text) {
  return text.replace(/\n+$/, '')
}

/** Says why a case produced no output, from the error execFileSync threw. */
export function failureReason(error) {
  if (error.code === 'ETIMEDOUT') {
    return `timed out after ${CALL_TIMEOUT_MS / 1000} seconds`
  }
  if (typeof error.status === 'number') {
    return 'the task failed (see the job log)'
  }
  return `could not start: ${error.code ?? error.message}`
}

function commitRule() {
  const regex = execFileSync(commitConfig, ['regex'], { encoding: 'utf8' }).trim()
  const types = execFileSync(commitConfig, ['csv'], { encoding: 'utf8' }).trim()

  return {
    types,
    // Tested in bash, as the title workflow does, so both read the pattern the
    // same way.
    matchesCommitRule: (text) => {
      try {
        bash('[[ "$1" =~ $2 ]]', [text, regex])
        return true
      } catch {
        return false
      }
    },
  }
}

function runTask(promptsDir, task, context) {
  const taskDir = join(promptsDir, task)
  const { model } = JSON.parse(readInTask(taskDir, 'task.json', 'task.json'))
  const { minPassRate, cases } = loadEvals(taskDir)

  const results = cases.map(({ name, inputs, expect }) => {
    // `types` is what the title workflow passes; a task that has no {{types}}
    // placeholder ignores it.
    const values = Object.entries({ types: context.types, ...inputs })
    let output
    try {
      output = asCommandSubstitution(
        bash(
          'source "$1"; shift; ai_task_run "$@"',
          [taskLibrary, task, ...values.map(([key, value]) => `${key}=${value}`)],
          { AI_TASKS_DIR: promptsDir },
        ),
      )
    } catch (error) {
      return { name, output: '', failures: [failureReason(error)] }
    }
    return { name, output, failures: grade(output, expect, context) }
  })

  return { task, model, minPassRate, results }
}

function main() {
  // The same variable scripts/ai-task.sh reads, so the runner and the request
  // code always look at one copy of the prompts.
  const promptsDir = resolve(process.env.AI_TASKS_DIR || join(scriptsDir, '..', 'prompts'))

  if (!process.env.PERSONAL_ANTHROPIC_API_KEY) {
    throw new Error('PERSONAL_ANTHROPIC_API_KEY is not set.')
  }

  const tasks = readdirSync(promptsDir, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && existsSync(join(promptsDir, entry.name, 'evals.json')),
    )
    .map((entry) => entry.name)

  if (tasks.length === 0) {
    throw new Error(`No task with an evals.json in ${promptsDir}.`)
  }

  const context = commitRule()
  let failed = false

  for (const task of tasks) {
    const { model, minPassRate, results } = runTask(promptsDir, task, context)
    const section = report(task, model, minPassRate, results)

    console.log(section)
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${section}\n`)
    }
    if (passRate(results) < minPassRate) {
      failed = true
    }
  }

  if (failed) {
    console.error('At least one task scored below its minPassRate.')
    process.exitCode = 1
  }
}

// Real paths on both sides: import.meta.url is already one, and a script
// started through a symbolic link would otherwise do nothing and exit 0.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main()
  } catch (error) {
    console.error(`ai-eval: ${error.message}`)
    process.exitCode = 1
  }
}
