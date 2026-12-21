/**
 * Guards the lists the sitemap and the Work pages are built from.
 *
 * Posts are folders under `src/app/writing`, and the sitemap reads their names
 * from `posts.ts`. A new post that is not added there is published but missing
 * from the sitemap, and nothing else reports it.
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

import { buildLlmsTxt } from '../src/app/llms.ts'
import { createPostMetadata, pages, personDescription, siteName } from '../src/app/seo.ts'
import { projects } from '../src/app/work/projects.ts'
import { formatPublished, posts, postSlugs, requirePost } from '../src/app/writing/posts.ts'

const writingDir = new URL('../src/app/writing/', import.meta.url)

describe('writing posts', () => {
  it('lists every post folder, and only those', () => {
    const folders = readdirSync(writingDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()

    assert.deepEqual([...postSlugs].sort(), folders)
  })

  it('builds each post its own canonical and social card, keeping the section image', async () => {
    const images = [{ url: 'https://lau.ren/writing/opengraph-image' }]
    const parent = Promise.resolve({ openGraph: { images }, twitter: { images } })

    for (const post of posts) {
      const metadata = await createPostMetadata(post, parent)

      assert.equal(metadata.title, post.title)
      assert.equal(metadata.description, post.description)
      assert.equal(metadata.alternates.canonical, `/writing/${post.slug}`)
      assert.equal(metadata.openGraph.url, `/writing/${post.slug}`)
      assert.equal(metadata.openGraph.title, post.title)
      // A month alone is not a valid Open Graph date, so none is sent.
      assert.equal(metadata.openGraph.publishedTime, undefined)
      assert.equal(metadata.twitter.title, post.title)
      assert.deepEqual(metadata.openGraph.images, images)
      assert.deepEqual(metadata.twitter.images, images)
    }
  })

  it('refuses a post that is not listed', () => {
    assert.throws(() => requirePost('not-a-post'), /not-a-post/)
  })

  it('has every post page build its metadata for its own slug', () => {
    // A post without it inherits the home page's canonical and social card
    // from the layout. Comments are stripped so a disabled block cannot pass.
    for (const slug of postSlugs) {
      const source = readFileSync(new URL(`${slug}/page.tsx`, writingDir), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')

      assert.match(source, /^export (async )?function generateMetadata\b/m, slug)
      assert.ok(source.includes(`createPostMetadata(requirePost('${slug}'), parent)`), slug)
    }
  })

  it('gives every post a title, a description and a real month', () => {
    for (const post of posts) {
      assert.ok(post.title.length > 0, post.slug)
      assert.ok(post.description.length > 0, post.slug)
      assert.match(post.published, /^20\d\d-(0[1-9]|1[0-2])$/, post.slug)
    }
  })

  it('lists posts newest first, the order the Writing index shows them in', () => {
    const months = posts.map((post) => post.published)

    assert.deepEqual(months, [...months].sort().reverse())
  })

  it('shows the same title and month on each post page as the list holds', () => {
    for (const post of posts) {
      const source = readFileSync(new URL(`${post.slug}/page.tsx`, writingDir), 'utf8')
        .replace(/\s+/g, ' ')
        .replace(/> /g, '>')
        .replace(/ </g, '<')

      assert.ok(source.includes(`<h1 id='post-title'>${post.title}</h1>`), post.slug)
      assert.ok(
        source.includes(
          `<time className='post-date' dateTime='${post.published}'>${formatPublished(post.published)}</time>`,
        ),
        post.slug,
      )
    }
  })

  it('formats the published month for the Writing index', () => {
    assert.equal(formatPublished('2026-10'), 'October 2026')
    assert.equal(formatPublished('2025-12'), 'December 2025')
  })
})

describe('work case studies', () => {
  it('gives every project a unique, URL-safe slug', () => {
    const slugs = projects.map((project) => project.slug)

    assert.equal(new Set(slugs).size, slugs.length)
    for (const slug of slugs) {
      assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/)
    }
  })

  it('links every project to a live site over HTTPS', () => {
    for (const project of projects) {
      assert.match(project.live.href, /^https:\/\//, project.slug)
      if (project.source) {
        assert.match(project.source.href, /^https:\/\//, project.slug)
      }
    }
  })

  it('gives every project a summary and at least one section with content', () => {
    for (const project of projects) {
      assert.ok(project.summary.length > 0, project.slug)
      assert.ok(project.outcome.length > 0, project.slug)
      assert.notEqual(project.outcome, project.summary, project.slug)
      assert.ok(project.stack.length > 0, project.slug)
      assert.ok(project.sections.length > 0, project.slug)
      for (const section of project.sections) {
        const count = (section.paragraphs?.length ?? 0) + (section.items?.length ?? 0)
        assert.ok(count > 0, `${project.slug}: ${section.heading}`)
      }
    }
  })

  it('points related writing at posts that exist', () => {
    for (const project of projects) {
      for (const link of project.related ?? []) {
        if (link.href.startsWith('/writing/')) {
          assert.ok(postSlugs.includes(link.href.slice('/writing/'.length)), link.href)
        }
      }
    }
  })
})

describe('llms.txt', () => {
  const text = buildLlmsTxt({
    siteName,
    siteUrl: 'https://lau.ren/',
    summary: personDescription,
    pages: Object.values(pages),
    projects,
    posts,
  })

  it('opens with the site name and the one-line summary', () => {
    assert.ok(text.startsWith(`# ${siteName}\n\n> ${personDescription}\n`))
  })

  it('links every page, case study and post once, with no doubled or trailing slash', () => {
    const urls = [...text.matchAll(/\]\((.+?)\)/g)].map((match) => match[1])
    const expected = [
      ...Object.values(pages).map((page) => page.path),
      ...projects.map((project) => `/work/${project.slug}`),
      ...postSlugs.map((slug) => `/writing/${slug}`),
    ].map((path) => `https://lau.ren${path === '/' ? '' : path}`)

    assert.deepEqual(urls, expected)
  })

  it('describes every link', () => {
    for (const line of text.split('\n').filter((entry) => entry.startsWith('- '))) {
      assert.match(line, /^- \[.+\]\(https:.+\): .+/)
    }
  })
})

describe('how I build', () => {
  const root = new URL('../', import.meta.url)
  const read = (path) => readFileSync(new URL(path, root), 'utf8')
  // Comments are stripped so a disabled block cannot pass. JSX wraps prose
  // across lines, so compare on single-spaced text.
  const page = read('src/app/how-i-build/page.tsx')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s+/g, ' ')
  const description = read('.github/workflows/openai-pr-description.yml')
  const title = read('.github/workflows/ai-pr-title.yml')

  it('is linked from the primary navigation', () => {
    assert.ok(read('src/app/components/SiteHeader.tsx').includes(`href='${pages.howIBuild.path}'`))
  })

  it('quotes the limits the description workflow actually sets', () => {
    assert.ok(page.includes('at most 60,000 bytes of diff'))
    assert.match(description, /head -c 60000 "\$redacted_file"/)
    assert.ok(page.includes('at most 1,200 output tokens'))
    assert.match(description, /openai_responses_text "\$system" "\$user" 1200\)/)
  })

  it('quotes the limits the title workflow actually sets', () => {
    assert.ok(page.includes('The title request may write at most 200.'))
    assert.match(title, /openai_responses_text "\$system" "\$user" 200\)/)
  })

  it('quotes the job timeout both workflows set', () => {
    assert.ok(page.includes('Each job stops after 10 minutes.'))
    assert.match(description, /^ {4}timeout-minutes: 10$/m)
    assert.match(title, /^ {4}timeout-minutes: 10$/m)
  })

  it('names the events each workflow runs on', () => {
    assert.ok(page.includes('The description job runs once, when the pull request opens.'))
    assert.match(description, /^ {4}types: \[opened\]$/m)
    assert.ok(page.includes('The title job runs when it opens, reopens or is edited'))
    assert.match(title, /^ {4}types: \[opened, reopened, edited\]$/m)
  })

  it('says the fallback is off here exactly when no workflow passes an Azure key', () => {
    const passesAzureKey = [description, title].some((workflow) =>
      workflow.includes('AZURE_OPENAI_API_KEY'),
    )

    assert.equal(page.includes('so the fallback is switched off here'), !passesAzureKey)
  })

  it('redacts the diff before cutting it to size', () => {
    assert.ok(
      description.indexOf('redact_sensitive_diff') < description.indexOf('head -c 60000'),
      'the diff must be redacted before it is truncated',
    )
  })

  it('links only to repository files that exist', () => {
    const files = [...page.matchAll(/repoFile\(\s*'(.+?)',?\s*\)/g)].map((match) => match[1])

    assert.ok(files.length > 0)
    for (const file of files) {
      assert.doesNotThrow(() => read(file), file)
    }
  })
})
