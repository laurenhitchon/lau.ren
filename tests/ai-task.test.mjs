/**
 * Guards scripts/ai-task.sh, which turns a folder in prompts/ into a model
 * request, and the task folders themselves. The script is Bash, so each case
 * runs it in a shell. No case reaches the network: `curl` is replaced by a stub
 * that records the request and returns a canned reply.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadEvals } from '../scripts/ai-eval.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const library = join(root, 'scripts/ai-task.sh')
const promptsDir = join(root, 'prompts')
const taskNames = readdirSync(promptsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)

const scratch = mkdtempSync(join(tmpdir(), 'ai-task-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

/** Calls one function from the library and returns what it printed. */
const call = (fn, args, { env = {}, input } = {}) =>
  execFileSync(
    'bash',
    ['-c', 'set -euo pipefail; source "$1"; shift; "$@"', 'bash', library, fn, ...args],
    {
      encoding: 'utf8',
      env: { ...process.env, ...env },
      input,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )

const template = (text) => {
  const file = join(mkdtempSync(join(scratch, 'template-')), 'template.md')
  writeFileSync(file, text)
  return file
}

const placeholders = (text) => [...text.matchAll(/\{\{([^{}]*)\}\}/g)].map((match) => match[1])

describe('ai_task_render', () => {
  it('fills every placeholder and drops trailing newlines', () => {
    const file = template('Title: {{title}}\n\nFiles:\n{{files}}\n\n')

    assert.equal(
      call('ai_task_render', [file, 'title=add a page', 'files=a.ts\nb.ts']),
      'Title: add a page\n\nFiles:\na.ts\nb.ts\n',
    )
  })

  it('keeps a value exactly, including = & \\ and quotes', () => {
    const value = 'a=b & c \\1 \\n "quoted" $HOME `date`'

    assert.equal(call('ai_task_render', [template('{{diff}}'), `diff=${value}`]), `${value}\n`)
  })

  it('does not fill a placeholder that arrives inside a value', () => {
    assert.equal(
      call('ai_task_render', [template('{{diff}} / {{title}}'), 'diff={{title}}', 'title=real']),
      '{{title}} / real\n',
    )
  })

  it('accepts an empty value', () => {
    assert.equal(call('ai_task_render', [template('[{{commits}}]'), 'commits=']), '[]\n')
  })

  it('fails when a placeholder has no value', () => {
    assert.throws(
      () => call('ai_task_render', [template('{{title}} {{files}}'), 'title=x']),
      /no value for \{\{files\}\}/,
    )
  })

  it('fails on anything else in double braces, so a misspelt placeholder is never sent as text', () => {
    for (const text of ['{{Title}}', '{{ title }}', '{{file2}}', '{{commit-messages}}', '{{}}']) {
      assert.throws(() => call('ai_task_render', [template(text), 'title=x']), /no value for/, text)
    }
  })

  it('fails on an argument that is not name=value', () => {
    assert.throws(() => call('ai_task_render', [template('x'), 'title']), /expected name=value/)
  })
})

describe('ai_first_line', () => {
  it('takes the first non-blank line and strips backticks, quotes and edge spaces', () => {
    const reply = '\n```\n  "feat: add a page"  \n```\nsecond line\n'

    assert.equal(call('ai_first_line', [], { input: reply }), 'feat: add a page\n')
  })
})

describe('ai_task_run', () => {
  // A stand-in for curl. It appends each request (address, headers, body) to
  // a log, one JSON line per call, and answers like the service addressed.
  const bin = join(scratch, 'bin')
  mkdirSync(bin)
  writeFileSync(
    join(bin, 'curl'),
    [
      '#!/usr/bin/env bash',
      'url=""; headers=""; format=""',
      'while [[ $# -gt 0 ]]; do',
      '  case "$1" in',
      '    -H) value="$2"; [[ "$value" == @* ]] && value="$(cat "${value#@}")"',
      '        headers+="$value"$\'\\n\'; shift ;;',
      '    -w) format="$2"; shift ;;',
      '    --max-time|--data-binary) shift ;;',
      '    http*) url="$1" ;;',
      '  esac',
      '  shift',
      'done',
      'body="$(cat)"',
      'jq -cn --arg url "$url" --arg headers "$headers" --arg body "$body" \\',
      '  \'{url: $url, headers: $headers, body: $body}\' >> "$STUB_LOG"',
      'if [[ "$url" == *openrouter* ]]; then',
      '  reply="$STUB_FALLBACK_BODY"; status="${STUB_FALLBACK_STATUS:-200}"',
      'else',
      '  [[ -n "${STUB_EXIT:-}" ]] && { echo "curl: (28) timed out" >&2; exit "$STUB_EXIT"; }',
      '  reply="$STUB_BODY"; status="${STUB_STATUS:-200}"',
      'fi',
      '[[ -n "${STUB_WARNING:-}" ]] && echo "$STUB_WARNING" >&2',
      '# Like curl: the body, then the -w format with the status filled in.',
      'printf \'%s%s\' "$reply" "${format//%\\{http_code\\}/$status}"',
      '',
    ].join('\n'),
  )
  chmodSync(join(bin, 'curl'), 0o755)

  /** A reply in the shape the Anthropic Messages API returns. */
  const reply = (text, extra = {}) =>
    JSON.stringify({
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text },
      ],
      stop_reason: 'end_turn',
      ...extra,
    })

  /** A reply in the shape OpenRouter returns. */
  const fallbackReply = (text) =>
    JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] })

  const error = (type, message) => JSON.stringify({ type: 'error', error: { type, message } })

  const task = (config, { system = 'System for {{types}}', user = 'Title: {{title}}' } = {}) => {
    const dir = mkdtempSync(join(scratch, 'tasks-'))
    mkdirSync(join(dir, 'demo'))
    writeFileSync(join(dir, 'demo/task.json'), JSON.stringify(config))
    writeFileSync(join(dir, 'demo/system.md'), `${system}\n`)
    writeFileSync(join(dir, 'demo/user.md'), `${user}\n`)
    return dir
  }

  const newLog = () => join(mkdtempSync(join(scratch, 'log-')), 'requests.jsonl')

  /** Every request the stub saw, oldest first, with its body parsed. */
  const requests = (log) =>
    existsSync(log)
      ? readFileSync(log, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
          .map((request) => ({ ...request, payload: JSON.parse(request.body) }))
      : []

  // Made up for each run; the stub never checks them.
  const primaryKey = randomUUID()
  const fallbackKey = randomUUID()

  const run = (tasksDir, args, { text = 'ok', env = {}, log = newLog() } = {}) => {
    const output = call('ai_task_run', args, {
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        AI_TASKS_DIR: tasksDir,
        PERSONAL_ANTHROPIC_API_KEY: primaryKey,
        // Off unless a case turns it on.
        PERSONAL_OPENROUTER_API_KEY: '',
        STUB_LOG: log,
        STUB_BODY: reply(text),
        ...env,
      },
    })
    const sent = requests(log)
    return { output, sent, payload: sent[0].payload }
  }

  /** Runs a task that is expected to fail and returns what the stub saw. */
  const failing = (config, env, pattern) => {
    const log = newLog()
    assert.throws(() => run(task(config), ['demo', 'types=x', 'title=y'], { log, env }), pattern)
    return requests(log)
  }

  const valid = {
    model: 'claude-test-1',
    fallbackModel: 'anthropic/claude-test-1',
    effort: 'low',
    maxOutputTokens: 200,
    output: 'text',
  }

  it('sends the pinned model, effort, output limit and rendered prompts to Anthropic', () => {
    const { output, sent, payload } = run(
      task(valid),
      ['demo', 'types=feat, fix', 'title=add a page'],
      { text: 'the reply' },
    )

    assert.equal(output, 'the reply')
    assert.equal(sent.length, 1)
    assert.equal(sent[0].url, 'https://api.anthropic.com/v1/messages')
    assert.match(sent[0].headers, new RegExp(`^x-api-key: ${primaryKey}$`, 'm'))
    assert.match(sent[0].headers, /^anthropic-version: \d{4}-\d{2}-\d{2}$/m)
    assert.deepEqual(payload, {
      model: 'claude-test-1',
      max_tokens: 200,
      system: 'System for feat, fix',
      messages: [{ role: 'user', content: 'Title: add a page' }],
      output_config: { effort: 'low' },
    })
  })

  it('ignores AI_MODEL, AI_FALLBACK_MODEL and AI_EFFORT from the environment', () => {
    const { payload } = run(task(valid), ['demo', 'types=x', 'title=y'], {
      env: { AI_MODEL: 'other-model', AI_FALLBACK_MODEL: 'other/model', AI_EFFORT: 'high' },
    })

    assert.equal(payload.model, 'claude-test-1')
    assert.equal(payload.output_config.effort, 'low')
  })

  it('never reads a key exported under a standard name', () => {
    const sent = failing(
      valid,
      {
        PERSONAL_ANTHROPIC_API_KEY: '',
        ANTHROPIC_API_KEY: randomUUID(),
        OPENROUTER_API_KEY: randomUUID(),
      },
      /PERSONAL_ANTHROPIC_API_KEY is not set/,
    )

    assert.equal(sent.length, 0)
  })

  it('reduces the reply to its first line when the task asks for it', () => {
    const { output } = run(
      task({ ...valid, output: 'first-line' }),
      ['demo', 'types=x', 'title=y'],
      {
        text: '`feat: add a page`\nwith an explanation',
      },
    )

    assert.equal(output, 'feat: add a page\n')
  })

  it('fails when Anthropic returns an error and no fallback key is set', () => {
    const sent = failing(
      valid,
      { STUB_STATUS: '529', STUB_BODY: error('overloaded_error', 'boom') },
      /Anthropic error \(HTTP 529, overloaded_error\): boom/,
    )

    assert.equal(sent.length, 1)
  })

  it('falls back to OpenRouter with the pinned fallback model when Anthropic fails', () => {
    const failures = [
      { STUB_STATUS: '402', STUB_BODY: error('billing_error', 'no credit') },
      { STUB_STATUS: '429', STUB_BODY: error('rate_limit_error', 'slow down') },
      { STUB_STATUS: '529', STUB_BODY: error('overloaded_error', 'busy') },
      { STUB_STATUS: '500', STUB_BODY: error('api_error', 'oops') },
      { STUB_STATUS: '502', STUB_BODY: '<html>bad gateway</html>' },
      { STUB_STATUS: '408', STUB_BODY: error('timeout_error', 'too slow') },
      { STUB_EXIT: '28' },
    ]

    for (const failure of failures) {
      const { output, sent } = run(task(valid), ['demo', 'types=feat', 'title=add a page'], {
        env: {
          ...failure,
          PERSONAL_OPENROUTER_API_KEY: fallbackKey,
          STUB_FALLBACK_BODY: fallbackReply('from the fallback'),
        },
      })
      const label = JSON.stringify(failure)

      assert.equal(output, 'from the fallback', label)
      assert.equal(sent.length, 2, label)
      assert.equal(sent[1].url, 'https://openrouter.ai/api/v1/chat/completions', label)
      assert.match(sent[1].headers, new RegExp(`^Authorization: Bearer ${fallbackKey}$`, 'm'))
      assert.doesNotMatch(sent[1].headers, new RegExp(primaryKey), label)
      assert.deepEqual(
        sent[1].payload,
        {
          model: 'anthropic/claude-test-1',
          max_completion_tokens: 200,
          reasoning: { effort: 'low' },
          messages: [
            { role: 'system', content: 'System for feat' },
            { role: 'user', content: 'Title: add a page' },
          ],
        },
        label,
      )
    }
  })

  it('does not fall back on a setup mistake, so it stays visible', () => {
    const mistakes = [
      ['401', error('authentication_error', 'invalid x-api-key'), /authentication_error/],
      ['403', error('permission_error', 'not allowed'), /permission_error/],
      ['404', error('not_found_error', 'model: claude-typo'), /not_found_error/],
      ['400', error('invalid_request_error', 'bad field'), /invalid_request_error/],
      ['401', '<html>sign in</html>', /other than a JSON object \(HTTP 401\)/],
      ['200', '"just a string"', /other than a JSON object \(HTTP 200\)/],
      ['404', JSON.stringify({ error: 'Not found' }), /HTTP 404, unknown\): Not found/],
    ]

    for (const [status, body, pattern] of mistakes) {
      const sent = failing(
        valid,
        {
          STUB_STATUS: status,
          STUB_BODY: body,
          PERSONAL_OPENROUTER_API_KEY: fallbackKey,
          STUB_FALLBACK_BODY: fallbackReply('should not be used'),
        },
        pattern,
      )

      assert.equal(sent.length, 1, `${status} ${body}`)
    }
  })

  it('does not fall back when the model declines, is cut off or returns no text', () => {
    const replies = [
      [reply('', { stop_reason: 'refusal', stop_details: { category: 'cyber' } }), /declined/],
      [reply('partial', { stop_reason: 'refusal' }), /declined/],
      // A title cut off part-way is not a title.
      [reply('feat: add a pa', { stop_reason: 'max_tokens' }), /output limit of 200 tokens/],
      [JSON.stringify({ content: [{ type: 'thinking', thinking: '' }] }), /returned no text/],
      [JSON.stringify({ content: 'not a list' }), /returned no text/],
    ]

    for (const [body, pattern] of replies) {
      const sent = failing(
        valid,
        {
          STUB_BODY: body,
          PERSONAL_OPENROUTER_API_KEY: fallbackKey,
          STUB_FALLBACK_BODY: fallbackReply('should not be used'),
        },
        pattern,
      )

      assert.equal(sent.length, 1, body)
    }
  })

  it('reads the reply when curl also prints a warning', () => {
    const { output } = run(task(valid), ['demo', 'types=x', 'title=y'], {
      text: 'the reply',
      env: { STUB_WARNING: 'Warning: something curl wanted to say' },
    })

    assert.equal(output, 'the reply')
  })

  it('never prints a key in its error output', () => {
    for (const env of [
      { STUB_STATUS: '401', STUB_BODY: error('authentication_error', 'bad key') },
      { STUB_EXIT: '28' },
    ]) {
      try {
        run(task(valid), ['demo', 'types=x', 'title=y'], {
          env: {
            ...env,
            PERSONAL_OPENROUTER_API_KEY: fallbackKey,
            STUB_FALLBACK_STATUS: '500',
            STUB_FALLBACK_BODY: 'x',
          },
        })
        assert.fail('expected the request to fail')
      } catch (failure) {
        const printed = `${failure.stdout ?? ''}${failure.stderr ?? ''}`
        assert.match(printed, /❌/)
        assert.ok(!printed.includes(primaryKey) && !printed.includes(fallbackKey))
      }
    }
  })

  it('does not fall back when the task pins no fallback model', () => {
    const sent = failing(
      { ...valid, fallbackModel: null },
      {
        STUB_STATUS: '529',
        STUB_BODY: error('overloaded_error', 'busy'),
        PERSONAL_OPENROUTER_API_KEY: fallbackKey,
        STUB_FALLBACK_BODY: fallbackReply('should not be used'),
        // Exported by a developer for the local scripts; a task ignores it.
        AI_FALLBACK_MODEL: 'other/model',
      },
      /overloaded_error/,
    )

    assert.equal(sent.length, 1)
  })

  it('fails when the fallback fails too', () => {
    const fallbackFailures = [
      {
        STUB_FALLBACK_STATUS: '402',
        STUB_FALLBACK_BODY: JSON.stringify({
          error: { code: 402, message: 'Insufficient credits' },
        }),
        pattern: /OpenRouter error \(HTTP 402, 402\): Insufficient credits/,
      },
      {
        STUB_FALLBACK_BODY: JSON.stringify({ choices: [{ message: { content: null } }] }),
        pattern: /OpenRouter returned no text/,
      },
      {
        STUB_FALLBACK_BODY: JSON.stringify({
          choices: [{ message: { content: 'feat: add a pa' }, finish_reason: 'length' }],
        }),
        pattern: /OpenRouter stopped at the output limit/,
      },
      {
        STUB_FALLBACK_BODY: JSON.stringify({
          choices: [{ error: { code: 502, message: 'upstream is down' }, message: {} }],
        }),
        pattern: /from the model provider: upstream is down/,
      },
    ]

    for (const { pattern, ...env } of fallbackFailures) {
      const sent = failing(
        valid,
        {
          STUB_STATUS: '529',
          STUB_BODY: error('overloaded_error', 'busy'),
          PERSONAL_OPENROUTER_API_KEY: fallbackKey,
          ...env,
        },
        pattern,
      )

      assert.equal(sent.length, 2)
    }
  })

  it('refuses an invalid task.json', () => {
    const broken = [
      { ...valid, model: 'vendor/claude-test-1' },
      { ...valid, model: 'Not Valid' },
      { ...valid, fallbackModel: 'no-vendor' },
      { ...valid, fallbackModel: '' },
      { ...valid, effort: 'max' },
      { ...valid, effort: undefined },
      { ...valid, maxOutputTokens: 0 },
      { ...valid, maxOutputTokens: 1.5 },
      { ...valid, output: 'json' },
      { model: valid.model },
      // No fallbackModel key: a misspelt key must not quietly remove the pin.
      { model: valid.model, effort: 'low', maxOutputTokens: 200, output: 'text' },
      // A newline would shift the fields the script reads line by line.
      { ...valid, fallbackModel: 'anthropic/claude-test-1\n' },
      { ...valid, model: 'claude-test-1\n' },
      { ...valid, effort: 'low\n' },
    ]

    for (const config of broken) {
      assert.throws(
        () => run(task(config), ['demo', 'types=x', 'title=y']),
        /invalid task\.json/,
        JSON.stringify(config),
      )
    }
  })

  it('sends a whole number of output tokens however the number is written', () => {
    const dir = task(valid)
    writeFileSync(
      join(dir, 'demo/task.json'),
      JSON.stringify(valid).replace('"maxOutputTokens":200', '"maxOutputTokens":200.0'),
    )
    const { sent } = run(dir, ['demo', 'types=x', 'title=y'])

    assert.match(sent[0].body, /"max_tokens":\s*200[,}\s]/)
  })

  it('refuses a task that does not exist or is not a plain name', () => {
    assert.throws(() => run(task(valid), ['missing']), /has no task\.json/)
    assert.throws(() => run(task(valid), ['../demo']), /Invalid task name/)
  })

  it('sends nothing when a placeholder has no value', () => {
    const log = newLog()

    assert.throws(
      () => run(task(valid), ['demo', 'types=x'], { log }),
      /no value for \{\{title\}\}/,
    )
    assert.equal(existsSync(log), false)
  })

  it('refuses a task folder that is a symbolic link', () => {
    const dir = task(valid)
    symlinkSync(join(dir, 'demo'), join(dir, 'linked'))

    assert.throws(() => run(dir, ['linked', 'types=x', 'title=y']), /is a symbolic link/)
  })

  it('runs each task in prompts/, so an invalid task.json there fails a test', () => {
    for (const name of taskNames) {
      const [{ inputs }] = loadEvals(join(promptsDir, name)).cases
      const values = Object.entries({ types: 'feat, fix', ...inputs }).map(
        ([key, value]) => `${key}=${value}`,
      )
      const { payload } = run(promptsDir, [name, ...values])

      assert.match(payload.model, /^claude-[a-z0-9.-]+$/, name)
      assert.ok(Number.isInteger(payload.max_tokens), name)
    }
  })

  it('refuses a prompt file that is a symbolic link', () => {
    const dir = task(valid)
    const outside = join(mkdtempSync(join(scratch, 'outside-')), 'secret.txt')
    writeFileSync(outside, 'outside the task folder')
    rmSync(join(dir, 'demo/system.md'))
    symlinkSync(outside, join(dir, 'demo/system.md'))

    assert.throws(() => run(dir, ['demo', 'types=x', 'title=y']), /symbolic link for system\.md/)
  })
})

describe('the tasks in prompts/', () => {
  const read = (task, file) => readFileSync(join(promptsDir, task, file), 'utf8')

  it('has the two tasks the workflows run', () => {
    assert.deepEqual(taskNames.sort(), ['pr-description', 'pr-title'])
  })

  it('renders every eval case, so no case leaves a placeholder without a value', () => {
    for (const task of taskNames) {
      for (const { name, inputs } of loadEvals(join(promptsDir, task)).cases) {
        // The eval runner adds `types`, as the title workflow does.
        const values = Object.entries({ types: 'feat, fix', ...inputs }).map(
          ([key, value]) => `${key}=${value}`,
        )

        for (const file of ['system.md', 'user.md']) {
          const rendered = call('ai_task_render', [join(promptsDir, task, file), ...values])
          assert.ok(rendered.trim().length > 0, `${task} / ${name} / ${file}`)
        }
      }
    }
  })

  it('is given every value its prompts need by the workflow that runs it', () => {
    const workflows = {
      'pr-title': '.github/workflows/ai-pr-title.yml',
      'pr-description': '.github/workflows/openai-pr-description.yml',
    }

    for (const [task, workflow] of Object.entries(workflows)) {
      const source = readFileSync(join(root, workflow), 'utf8')
      const line = source.split('\n').find((text) => text.includes(`ai_task_run ${task} `))
      assert.ok(line, `${workflow} does not run ${task}`)

      const passed = [...line.matchAll(/"([^"=$]+)=/g)].map((match) => match[1]).sort()
      const needed = [
        ...new Set(placeholders(read(task, 'system.md') + read(task, 'user.md'))),
      ].sort()

      assert.deepEqual(passed, needed, workflow)
    }
  })
})
