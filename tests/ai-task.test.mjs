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
  execFileSync('bash', ['-c', 'source "$1"; shift; "$@"', 'bash', library, fn, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  })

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
  // A stand-in for curl: saves the request body and answers like the gateway.
  const bin = join(scratch, 'bin')
  mkdirSync(bin)
  writeFileSync(
    join(bin, 'curl'),
    [
      '#!/usr/bin/env bash',
      'printf "call\\n" >> "$STUB_PAYLOAD_FILE.calls"',
      'while [[ $# -gt 0 ]]; do',
      '  if [[ "$1" == "-d" ]]; then printf "%s" "$2" > "$STUB_PAYLOAD_FILE"; fi',
      '  shift',
      'done',
      'printf \'%s\\n__HTTP_STATUS__:%s\' "$STUB_BODY" "${STUB_STATUS:-200}"',
      '',
    ].join('\n'),
  )
  chmodSync(join(bin, 'curl'), 0o755)

  const reply = (text) =>
    JSON.stringify({ output: [{ type: 'message', content: [{ type: 'output_text', text }] }] })

  const task = (config, { system = 'System for {{types}}', user = 'Title: {{title}}' } = {}) => {
    const dir = mkdtempSync(join(scratch, 'tasks-'))
    mkdirSync(join(dir, 'demo'))
    writeFileSync(join(dir, 'demo/task.json'), JSON.stringify(config))
    writeFileSync(join(dir, 'demo/system.md'), `${system}\n`)
    writeFileSync(join(dir, 'demo/user.md'), `${user}\n`)
    return dir
  }

  const newPayloadFile = () => join(mkdtempSync(join(scratch, 'payload-')), 'payload.json')

  const run = (tasksDir, args, { text = 'ok', env = {}, payloadFile = newPayloadFile() } = {}) => {
    const output = call('ai_task_run', args, {
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        AI_TASKS_DIR: tasksDir,
        // Made up for each run; the stub never checks it.
        AI_GATEWAY_API_KEY: randomUUID(),
        STUB_PAYLOAD_FILE: payloadFile,
        STUB_BODY: reply(text),
        ...env,
      },
    })
    const sent = readFileSync(payloadFile, 'utf8')
    return { output, sent, payload: JSON.parse(sent) }
  }

  const calls = (payloadFile) => readFileSync(`${payloadFile}.calls`, 'utf8').split('\n').length - 1

  const valid = {
    model: 'openai/gpt-5-test',
    provider: 'azure',
    maxOutputTokens: 200,
    output: 'text',
  }

  it('sends the pinned model, provider, output limit and rendered prompts', () => {
    const { output, payload } = run(task(valid), ['demo', 'types=feat, fix', 'title=add a page'], {
      text: 'the reply',
    })

    assert.equal(output, 'the reply')
    assert.equal(payload.model, 'openai/gpt-5-test')
    assert.deepEqual(payload.providerOptions, { gateway: { only: ['azure'] } })
    assert.equal(payload.max_output_tokens, 200)
    assert.equal(payload.input[0].content[0].text, 'System for feat, fix')
    assert.equal(payload.input[1].content[0].text, 'Title: add a page')
  })

  it('ignores AI_MODEL and AI_PROVIDER from the environment', () => {
    const { payload } = run(task(valid), ['demo', 'types=x', 'title=y'], {
      env: { AI_MODEL: 'other/model', AI_PROVIDER: 'elsewhere' },
    })

    assert.equal(payload.model, 'openai/gpt-5-test')
    assert.deepEqual(payload.providerOptions, { gateway: { only: ['azure'] } })
  })

  it('lets the gateway route when the provider is null', () => {
    const { payload } = run(task({ ...valid, provider: null }), ['demo', 'types=x', 'title=y'])

    assert.equal(payload.providerOptions, undefined)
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

  it('fails when the gateway returns an error', () => {
    const body = JSON.stringify({ error: { type: 'server_error', message: 'boom' } })

    assert.throws(
      () => run(task(valid), ['demo', 'types=x', 'title=y'], { env: { STUB_BODY: body } }),
      /API error \(server_error\): boom/,
    )
  })

  it('does not fall back to Azure, which would answer with a model the task is not pinned to', () => {
    const payloadFile = newPayloadFile()

    assert.throws(
      () =>
        run(task(valid), ['demo', 'types=x', 'title=y'], {
          payloadFile,
          env: {
            STUB_STATUS: '402',
            AZURE_OPENAI_API_KEY: randomUUID(),
            AZURE_OPENAI_ENDPOINT: 'https://azure.invalid',
          },
        }),
      /out of credits/,
    )
    assert.equal(calls(payloadFile), 1)
  })

  it('refuses an invalid task.json', () => {
    const broken = [
      { ...valid, model: 'no-provider' },
      { ...valid, provider: 'Not Valid' },
      { ...valid, maxOutputTokens: 0 },
      { ...valid, maxOutputTokens: 1.5 },
      { ...valid, output: 'json' },
      { model: valid.model },
      // No provider key: a misspelt key must not quietly remove the pin.
      { model: valid.model, maxOutputTokens: 200, output: 'text' },
      // A newline would shift the fields the script reads line by line.
      { ...valid, provider: 'azure\n' },
      { ...valid, model: 'openai/gpt-5-test\n' },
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
      '{"model":"openai/gpt-5-test","provider":"azure","maxOutputTokens":200.0,"output":"text"}',
    )
    const { sent } = run(dir, ['demo', 'types=x', 'title=y'])

    assert.match(sent, /"max_output_tokens":\s*200[,}\s]/)
  })

  it('refuses a task that does not exist or is not a plain name', () => {
    assert.throws(() => run(task(valid), ['missing']), /has no task\.json/)
    assert.throws(() => run(task(valid), ['../demo']), /Invalid task name/)
  })

  it('sends nothing when a placeholder has no value', () => {
    const payloadFile = newPayloadFile()

    assert.throws(
      () => run(task(valid), ['demo', 'types=x'], { payloadFile }),
      /no value for \{\{title\}\}/,
    )
    assert.equal(existsSync(payloadFile), false)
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

      assert.match(payload.model, /^[^/\s]+\/\S+$/, name)
      assert.ok(Number.isInteger(payload.max_output_tokens), name)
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
