/**
 * Guards the redaction every diff passes through before it is sent to a model.
 * The script is Bash, so each case runs it in a shell and reads the output.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../scripts/secret-redaction.sh', import.meta.url))

const redact = (input) =>
  execFileSync('bash', ['-c', 'source "$1"; redact_sensitive_diff "$2"', 'bash', script, input], {
    encoding: 'utf8',
  })

describe('secret redaction', () => {
  it('redacts key and value pairs in any letter case', () => {
    const cases = [
      ['password: hunter2', 'password: [REDACTED]'],
      ['PASSWORD=hunter2', 'PASSWORD=[REDACTED]'],
      ['api_key=abc123', 'api_key=[REDACTED]'],
      ['TOKEN=abcdef', 'TOKEN=[REDACTED]'],
      ['Secret = shh', 'Secret = [REDACTED]'],
    ]

    for (const [input, expected] of cases) {
      assert.equal(redact(input), expected)
    }
  })

  it('redacts a secret name inside a longer variable name', () => {
    assert.equal(redact('RESEND_API_KEY=re_abc123'), 'RESEND_API_KEY=[REDACTED]')
    assert.equal(
      redact('AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMIK7MDENG'),
      'AWS_SECRET_ACCESS_KEY=[REDACTED]',
    )
  })

  it('redacts quoted values', () => {
    assert.equal(redact('PASSWORD="hunter2"'), 'PASSWORD="[REDACTED]"')
    assert.equal(redact('  "clientSecret": "shh",'), '  "clientSecret": "[REDACTED]",')
  })

  it('redacts the password in a connection URL and leaves a plain URL alone', () => {
    assert.equal(
      redact('DATABASE_URL=postgres://app:hunter2@db.internal/prod'),
      'DATABASE_URL=postgres://app:[REDACTED]@db.internal/prod',
    )
    assert.equal(redact('const url = "https://lau.ren/work"'), 'const url = "https://lau.ren/work"')
  })

  it('redacts bearer tokens, provider tokens and private key blocks', () => {
    assert.equal(redact('Authorization: Bearer abc.def'), 'Authorization: Bearer [REDACTED]')
    // Built at run time so no token-shaped literal sits in the repository.
    assert.equal(redact(`ghp_${'a'.repeat(30)}`), '[REDACTED_GITHUB_TOKEN]')
    assert.equal(redact(`AKIA${'A'.repeat(16)}`), '[REDACTED_AWS_KEY]')
    assert.equal(
      redact('-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----\nafter'),
      '[REDACTED_PRIVATE_KEY_BLOCK]\nafter',
    )
  })

  it('leaves ordinary lines unchanged', () => {
    assert.equal(redact('+plain line: value'), '+plain line: value')
  })

  it('leaves words that only start with a secret name unchanged', () => {
    const lines = [
      '  tokens: colourTokens,',
      'const tokenSet = loadTokens()',
      '  "tokens": "./dist/tokens.json",',
    ]

    for (const line of lines) {
      assert.equal(redact(line), line)
    }
  })
})
