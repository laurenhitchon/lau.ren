import type { Metadata } from 'next'
import Link from 'next/link'

import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'
import { createPageMetadata, pages } from '../seo'
import { formatPublished, posts } from './posts'

export const metadata: Metadata = createPageMetadata(pages.writing)

export default function WritingPage() {
  return (
    <main className='site-shell'>
      <SiteHeader />

      <div className='vertical-name' aria-hidden='true'>
        Writing
      </div>

      <section className='page-intro' aria-labelledby='writing-title'>
        <p className='availability'>Writing</p>
        <h1 id='writing-title'>Notes, essays and field observations.</h1>
        <p className='lede'>
          Writing about design systems, accessibility, front-end practice and the small decisions
          that make digital products easier to build and maintain.
        </p>
      </section>

      <section className='section-grid' aria-labelledby='posts-title'>
        <div className='section-heading'>
          <p>Posts</p>
          <h2 id='posts-title'>Latest</h2>
        </div>
        <div className='link-list'>
          {posts.map((post) => (
            <article className='work-item' key={post.slug}>
              <div>
                <time className='post-date' dateTime={post.published}>
                  {formatPublished(post.published)}
                </time>
                <h3>
                  <Link href={`/writing/${post.slug}`}>{post.title}</Link>
                </h3>
              </div>
              <p>{post.description}</p>
            </article>
          ))}
        </div>
      </section>

      <SiteFooter />
    </main>
  )
}
