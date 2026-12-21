/**
 * Guards scripts/ai-request.sh as the local scripts use it, with its own
 * defaults: the Anthropic API first, OpenRouter as the fallback.
 * tests/ai-task.test.mjs covers it as a task uses it. The script is Bash, so each case runs it in a shell. No
 * case reaches the network: `curl` is replaced by a stub that records the
 * request and returns a canned reply.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const library = join(root, 'scripts/ai-request.sh')

const scratch = mkdtempSync(join(tmpdir(), 'ai-request-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

// A stand-in for curl. It appends each request (address, headers, body) to a
// log, one JSON line per call, and answers like the service addressed.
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

// Variables a developer may have exported; a case sets the ones it tests.
const cleared = {
  AI_MODEL: '',
  AI_EFFORT: '',
  AI_REQUEST_TIMEOUT: '',
  ANTHROPIC_API_KEY: '',
  OPENROUTER_API_KEY: '',
}

/** Calls ai_text under the same shell options the callers use. */
const ask = ({
  args = ['the system', 'the user', '300'],
  text = 'ok',
  env = {},
  log = newLog(),
} = {}) => {
  // Unset, not empty: an empty value switches the fallback off.
  const inherited = { ...process.env }
  delete inherited.AI_FALLBACK_MODEL
  const output = execFileSync(
    'bash',
    ['-c', 'set -euo pipefail; source "$1"; shift; ai_text "$@"', 'bash', library, ...args],
    {
      encoding: 'utf8',
      env: {
        ...inherited,
        ...cleared,
        PATH: `${bin}:${process.env.PATH}`,
        PERSONAL_ANTHROPIC_API_KEY: primaryKey,
        // Off unless a case turns it on.
        PERSONAL_OPENROUTER_API_KEY: '',
        STUB_LOG: log,
        STUB_BODY: reply(text),
        ...env,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  return { output, sent: requests(log) }
}

/** Runs a request that is expected to fail and returns what the stub saw. */
const failing = (env, pattern, args) => {
  const log = newLog()
  assert.throws(() => ask({ args, env, log }), pattern)
  return requests(log)
}

const withFallback = {
  PERSONAL_OPENROUTER_API_KEY: fallbackKey,
  STUB_FALLBACK_BODY: fallbackReply('from the fallback'),
}

describe('ai_text', () => {
  it('sends the default model, effort, output limit and prompts to Anthropic', () => {
    const { output, sent } = ask({ text: 'the reply' })

    assert.equal(output, 'the reply')
    assert.equal(sent.length, 1)
    assert.equal(sent[0].url, 'https://api.anthropic.com/v1/messages')
    assert.match(sent[0].headers, new RegExp(`^x-api-key: ${primaryKey}$`, 'm'))
    assert.match(sent[0].headers, /^anthropic-version: \d{4}-\d{2}-\d{2}$/m)
    assert.deepEqual(sent[0].payload, {
      model: 'claude-sonnet-5-5',
      max_tokens: 300,
      system: 'the system',
      messages: [{ role: 'user', content: 'the user' }],
      output_config: { effort: 'low' },
    })
  })

  it('takes the model and effort from the environment', () => {
    const { sent } = ask({ env: { AI_MODEL: 'claude-haiku-5-5', AI_EFFORT: 'medium' } })

    assert.equal(sent[0].payload.model, 'claude-haiku-5-5')
    assert.equal(sent[0].payload.output_config.effort, 'medium')
  })

  it('never reads a key exported under a standard name', () => {
    const sent = failing(
      {
        PERSONAL_ANTHROPIC_API_KEY: '',
        ANTHROPIC_API_KEY: randomUUID(),
        OPENROUTER_API_KEY: randomUUID(),
      },
      /PERSONAL_ANTHROPIC_API_KEY is not set/,
    )

    assert.equal(sent.length, 0)
  })

  it('refuses an output limit or effort it cannot send', () => {
    assert.throws(() => ask({ args: ['s', 'u', '0'] }), /max_output_tokens/)
    assert.throws(() => ask({ args: ['s', 'u'] }), /max_output_tokens/)
    assert.throws(() => ask({ env: { AI_EFFORT: 'max' } }), /AI_EFFORT/)
  })

  it('fails when Anthropic returns an error and no fallback key is set', () => {
    const sent = failing(
      { STUB_STATUS: '529', STUB_BODY: error('overloaded_error', 'boom') },
      /Anthropic error \(HTTP 529, overloaded_error\): boom/,
    )

    assert.equal(sent.length, 1)
  })

  it('falls back to OpenRouter with the same model when Anthropic fails', () => {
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
      const { output, sent } = ask({ env: { ...failure, ...withFallback } })
      const label = JSON.stringify(failure)

      assert.equal(output, 'from the fallback', label)
      assert.equal(sent.length, 2, label)
      assert.equal(sent[1].url, 'https://openrouter.ai/api/v1/chat/completions', label)
      assert.match(sent[1].headers, new RegExp(`^Authorization: Bearer ${fallbackKey}$`, 'm'))
      assert.doesNotMatch(sent[1].headers, new RegExp(primaryKey), label)
      assert.deepEqual(
        sent[1].payload,
        {
          model: 'anthropic/claude-sonnet-5.5',
          max_completion_tokens: 300,
          reasoning: { effort: 'low' },
          messages: [
            { role: 'system', content: 'the system' },
            { role: 'user', content: 'the user' },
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
      const sent = failing({ STUB_STATUS: status, STUB_BODY: body, ...withFallback }, pattern)

      assert.equal(sent.length, 1, `${status} ${body}`)
    }
  })

  it('does not fall back when the model declines, is cut off or returns no text', () => {
    const replies = [
      [reply('', { stop_reason: 'refusal', stop_details: { category: 'cyber' } }), /declined/],
      // A title cut off part-way is not a title.
      [reply('feat: add a pa', { stop_reason: 'max_tokens' }), /output limit of 300 tokens/],
      [JSON.stringify({ content: [{ type: 'thinking', thinking: '' }] }), /returned no text/],
    ]

    for (const [body, pattern] of replies) {
      const sent = failing({ STUB_BODY: body, ...withFallback }, pattern)

      assert.equal(sent.length, 1, body)
    }
  })

  it('does not fall back to the default model when AI_MODEL is changed', () => {
    const busy = { STUB_STATUS: '529', STUB_BODY: error('overloaded_error', 'busy') }
    const sent = failing(
      { ...busy, AI_MODEL: 'claude-haiku-5-5', ...withFallback },
      /overloaded_error/,
    )
    assert.equal(sent.length, 1)

    const { sent: both } = ask({
      env: {
        ...busy,
        AI_MODEL: 'claude-haiku-5-5',
        AI_FALLBACK_MODEL: 'anthropic/claude-haiku-5.5',
        ...withFallback,
      },
    })
    assert.equal(both[1].payload.model, 'anthropic/claude-haiku-5.5')
  })

  it('reads the reply when curl also prints a warning', () => {
    const { output } = ask({ text: 'the reply', env: { STUB_WARNING: 'Warning: something' } })

    assert.equal(output, 'the reply')
  })

  it('fails when the fallback reply is cut off or carries an upstream error', () => {
    const busy = { STUB_STATUS: '529', STUB_BODY: error('overloaded_error', 'busy') }
    const replies = [
      [
        { choices: [{ message: { content: 'feat: add a pa' }, finish_reason: 'length' }] },
        /OpenRouter stopped at the output limit/,
      ],
      [
        { choices: [{ error: { code: 502, message: 'upstream is down' }, message: {} }] },
        /from the model provider: upstream is down/,
      ],
    ]

    for (const [body, pattern] of replies) {
      const sent = failing(
        {
          ...busy,
          PERSONAL_OPENROUTER_API_KEY: fallbackKey,
          STUB_FALLBACK_BODY: JSON.stringify(body),
        },
        pattern,
      )

      assert.equal(sent.length, 2)
    }
  })

  it('does not fall back when AI_FALLBACK_MODEL is set to an empty value', () => {
    const sent = failing(
      {
        STUB_STATUS: '529',
        STUB_BODY: error('overloaded_error', 'busy'),
        AI_FALLBACK_MODEL: '',
        ...withFallback,
      },
      /overloaded_error/,
    )

    assert.equal(sent.length, 1)
  })

  it('fails when the fallback fails too', () => {
    const sent = failing(
      {
        STUB_STATUS: '529',
        STUB_BODY: error('overloaded_error', 'busy'),
        PERSONAL_OPENROUTER_API_KEY: fallbackKey,
        STUB_FALLBACK_STATUS: '402',
        STUB_FALLBACK_BODY: JSON.stringify({
          error: { code: 402, message: 'Insufficient credits' },
        }),
      },
      /OpenRouter error \(HTTP 402, 402\): Insufficient credits/,
    )

    assert.equal(sent.length, 2)
  })

  it('never prints a key in its error output', () => {
    for (const env of [
      { STUB_STATUS: '401', STUB_BODY: error('authentication_error', 'bad key') },
      { STUB_EXIT: '28' },
    ]) {
      try {
        ask({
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
        assert.ok(printed.length > 0)
        assert.ok(!printed.includes(primaryKey) && !printed.includes(fallbackKey))
      }
    }
  })
})
