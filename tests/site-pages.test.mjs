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

import { createPostMetadata } from '../src/app/seo.ts'
import { projects } from '../src/app/work/projects.ts'
import { postSlugs } from '../src/app/writing/posts.ts'

const writingDir = new URL('../src/app/writing/', import.meta.url)

describe('writing posts', () => {
  it('lists every post folder, and only those', () => {
    const folders = readdirSync(writingDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()

    assert.deepEqual([...postSlugs].sort(), folders)
  })

  it('builds each post its own canonical and social URL, keeping the section image', async () => {
    const images = [{ url: 'https://lau.ren/writing/opengraph-image' }]
    const parent = Promise.resolve({ openGraph: { images }, twitter: { images } })

    for (const slug of postSlugs) {
      const metadata = await createPostMetadata({ slug, title: 'T', description: 'D' }, parent)

      assert.equal(metadata.alternates.canonical, `/writing/${slug}`)
      assert.equal(metadata.openGraph.url, `/writing/${slug}`)
      assert.equal(metadata.openGraph.title, 'T')
      assert.equal(metadata.twitter.title, 'T')
      assert.deepEqual(metadata.openGraph.images, images)
      assert.deepEqual(metadata.twitter.images, images)
    }
  })

  it('has every post export metadata built for its own slug', () => {
    // A post without it inherits the home page's canonical and social card
    // from the layout. Comments are stripped so a disabled block cannot pass.
    for (const slug of postSlugs) {
      const source = readFileSync(new URL(`${slug}/page.tsx`, writingDir), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')

      assert.match(
        source,
        new RegExp(
          `^export function generateMetadata\\([^)]*\\) \\{\\s+return createPostMetadata\\(\\s+\\{\\s+slug: '${slug}',`,
          'm',
        ),
        slug,
      )
    }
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
