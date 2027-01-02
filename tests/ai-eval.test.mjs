/**
 * Guards the eval graders in scripts/ai-eval.mjs and the eval files beside
 * each task in prompts/. A grader that wrongly passes makes a worse prompt
 * look fine, so each check is tested both ways. No case calls a model.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  asCommandSubstitution,
  failureReason,
  grade,
  loadEvals,
  passRate,
  report,
} from '../scripts/ai-eval.mjs'

const promptsDir = fileURLToPath(new URL('../prompts', import.meta.url))
const scratch = mkdtempSync(join(tmpdir(), 'ai-eval-test-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

const context = { matchesCommitRule: (text) => /^(feat|fix)(\([^)]*\))?!?: .+/.test(text) }

describe('grade', () => {
  it('passes an output that has every expected property', () => {
    const expect = {
      commitHeader: true,
      maxLength: 72,
      types: ['feat'],
      mentions: ['llms'],
      avoids: ['#[0-9]+'],
    }

    assert.deepEqual(grade('feat(seo): add an llms.txt index', expect, context), [])
  })

  it('reports a header that breaks the commit rules', () => {
    assert.deepEqual(grade('Add a page', { commitHeader: true }, context), [
      'does not follow the commit rules',
    ])
  })

  it('reports an output over the length limit', () => {
    assert.match(grade('feat: 12345', { maxLength: 10 }, context)[0], /11 characters.*limit of 10/)
    assert.deepEqual(grade('feat: 1234', { maxLength: 10 }, context), [])
  })

  it('reports a type outside the acceptable ones, with or without a scope', () => {
    assert.deepEqual(grade('fix: stop the crash', { types: ['fix'] }, context), [])
    assert.deepEqual(grade('fix(contact)!: stop the crash', { types: ['fix'] }, context), [])
    assert.match(grade('feat: stop the crash', { types: ['fix'] }, context)[0], /type "feat"/)
    assert.match(grade('stop the crash', { types: ['fix'] }, context)[0], /type "none"/)
  })

  it('needs every mention, in any letter case', () => {
    assert.deepEqual(grade('Updates the README', { mentions: ['readme'] }, context), [])
    assert.deepEqual(grade('email and save', { mentions: ['email|send', 'sav|stor'] }, context), [])
    assert.match(grade('email only', { mentions: ['email', 'sav|stor'] }, context)[0], /sav\|stor/)
  })

  it('reports anything the output should avoid', () => {
    assert.match(grade('Closes #12', { avoids: ['#[0-9]+'] }, context)[0], /contains: #\[0-9\]\+/)
    assert.deepEqual(grade('No issue here', { avoids: ['#[0-9]+'] }, context), [])
  })

  it('needs each heading on a line of its own', () => {
    const expect = { headings: ['## Why', '## What changes'] }

    assert.deepEqual(grade('## Why\n\nBecause.\n\n## What changes\n\n- It.', expect, context), [])
    assert.match(grade('## Why\n\nSee ## What changes below', expect, context)[0], /What changes/)
  })

  it('returns one reason for each failed check', () => {
    const failures = grade('Add a page', { commitHeader: true, types: ['feat'] }, context)

    assert.equal(failures.length, 2)
  })

  it('refuses a check it does not know, so a misspelt one cannot pass silently', () => {
    assert.throws(() => grade('x', { mention: ['x'] }, context), /Unknown check "mention"/)
    assert.throws(() => grade('x', { constructor: 1 }, context), /Unknown check "constructor"/)
    assert.throws(() => grade('x', {}, context), /at least one property/)
  })

  it('refuses a value of the wrong shape, which would otherwise half-work', () => {
    const wrong = [
      // A string here would be matched as a substring, not as a list of types.
      { types: 'feat, fix' },
      { types: [] },
      { mentions: 'llms' },
      { avoids: [1] },
      { headings: '## Why' },
      { maxLength: '72' },
      { maxLength: 0 },
      { commitHeader: false },
    ]

    for (const expect of wrong) {
      assert.throws(() => grade('feat: x', expect, context), /must be/, JSON.stringify(expect))
    }
  })
})

describe('loadEvals', () => {
  const taskDir = (evals, files = {}) => {
    const dir = mkdtempSync(join(scratch, 'task-'))
    writeFileSync(join(dir, 'evals.json'), JSON.stringify(evals))
    mkdirSync(join(dir, 'cases'))
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(dir, name), text)
    }
    return dir
  }

  const one = { name: 'a', inputs: { title: 't' }, expect: { maxLength: 5 } }

  it('merges inline inputs with inputs read from files in the task folder', () => {
    const dir = taskDir(
      { minPassRate: 0.5, cases: [{ ...one, inputFiles: { diff: 'cases/a.diff' } }] },
      { 'cases/a.diff': '+line\n' },
    )

    assert.deepEqual(loadEvals(dir), {
      minPassRate: 0.5,
      cases: [{ name: 'a', inputs: { title: 't', diff: '+line\n' }, expect: { maxLength: 5 } }],
    })
  })

  it('refuses an input file outside the task folder', () => {
    const dir = taskDir({
      minPassRate: 1,
      cases: [{ ...one, inputFiles: { diff: '../../../etc/hosts' } }],
    })

    assert.throws(() => loadEvals(dir), /outside the task folder/)
  })

  it('refuses an input file that is a symbolic link to somewhere outside the task folder', () => {
    const outside = join(mkdtempSync(join(scratch, 'outside-')), 'secret.txt')
    writeFileSync(outside, 'outside the task folder')
    const dir = taskDir({
      minPassRate: 1,
      cases: [{ ...one, inputFiles: { diff: 'cases/a.diff' } }],
    })
    symlinkSync(outside, join(dir, 'cases/a.diff'))

    assert.throws(() => loadEvals(dir), /outside the task folder/)
  })

  it('refuses a bad case when it loads, before any model call is made', () => {
    const bad = [
      { ...one, expect: { mention: ['x'] } },
      { ...one, expect: { mentions: ['('] } },
      { ...one, expect: {} },
      { ...one, expect: { types: 'feat' } },
      { ...one, inputs: { files: { x: 1 } } },
    ]

    for (const item of bad) {
      assert.throws(
        () => loadEvals(taskDir({ minPassRate: 1, cases: [item] })),
        /case "a"/,
        JSON.stringify(item),
      )
    }
  })

  it('refuses a missing pass rate, an empty case list and a case with no expect block', () => {
    assert.throws(() => loadEvals(taskDir({ cases: [one] })), /minPassRate/)
    assert.throws(() => loadEvals(taskDir({ minPassRate: 2, cases: [one] })), /minPassRate/)
    assert.throws(() => loadEvals(taskDir({ minPassRate: 1, cases: [] })), /at least one case/)
    assert.throws(
      () => loadEvals(taskDir({ minPassRate: 1, cases: [{ name: 'a' }] })),
      /name and an expect block/,
    )
  })
})

describe('asCommandSubstitution', () => {
  it('drops trailing newlines only, as the workflow shell does', () => {
    assert.equal(asCommandSubstitution('  feat: x  \n\n'), '  feat: x  ')
    assert.equal(asCommandSubstitution('line one\n\nline two\n'), 'line one\n\nline two')
    assert.equal(asCommandSubstitution(''), '')
  })

  it('leaves padding in, so it counts towards maxLength', () => {
    const output = asCommandSubstitution(' feat: 1234\n')
    assert.match(grade(output, { maxLength: 10 }, context)[0], /11 characters/)
  })
})

describe('failureReason', () => {
  it('tells a timeout and a start failure apart from a failed task', () => {
    assert.match(failureReason({ code: 'ETIMEDOUT', status: null }), /timed out after \d+ seconds/)
    assert.match(failureReason({ status: 1 }), /the task failed/)
    assert.match(failureReason({ code: 'E2BIG', status: null }), /could not start: E2BIG/)
  })
})

describe('passRate and report', () => {
  const results = [
    { name: 'first', output: 'feat: a | b', failures: [] },
    { name: 'second', output: 'line one\nline two', failures: ['has type "x"', 'too long'] },
  ]

  it('scores the share of cases with no failed check', () => {
    assert.equal(passRate(results), 0.5)
  })

  it('writes one table row per case and keeps the table intact', () => {
    const text = report('pr-title', 'openai/test', 0.8, results)

    assert.match(text, /Passed 1 of 2 \(50%\); the task needs 80%\./)
    assert.match(text, /\| first \| Passed \| feat: a \\\| b \|/)
    assert.match(text, /\| second \| Failed: has type "x"; too long \| line one<br>line two \|/)
  })
})

describe('the eval files in prompts/', () => {
  const tasks = readdirSync(promptsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)

  it('gives every task cases that load and use only known checks', () => {
    for (const task of tasks) {
      const { cases } = loadEvals(join(promptsDir, task))
      const names = cases.map(({ name }) => name)

      assert.equal(new Set(names).size, names.length, `${task} has a repeated case name`)
      for (const { name, expect } of cases) {
        // Throws on an unknown check or a pattern that is not a valid regex.
        assert.doesNotThrow(() => grade('', expect, context), `${task} / ${name}`)
      }
    }
  })
})
