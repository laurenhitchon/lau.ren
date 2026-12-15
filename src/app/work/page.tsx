import type { Metadata } from 'next'
import Link from 'next/link'

import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'
import { createPageMetadata, pages } from '../seo'
import { projects } from './projects'

export const metadata: Metadata = createPageMetadata(pages.work)

export default function WorkPage() {
  return (
    <main className='site-shell'>
      <SiteHeader />

      <div className='vertical-name' aria-hidden='true'>
        Work
      </div>

      <section className='page-intro' aria-labelledby='work-title'>
        <p className='availability'>Work</p>
        <h1 id='work-title'>Case studies from shipped work.</h1>
        <p className='lede'>
          Each one covers the problem, the decisions made and the results, with a link to the live
          site and the code where it is public.
        </p>
      </section>

      <section className='section-grid' aria-labelledby='projects-title'>
        <div className='section-heading'>
          <p>Projects</p>
          <h2 id='projects-title'>Selected</h2>
        </div>
        <div className='link-list'>
          {projects.map((project) => (
            <article className='work-item' key={project.slug}>
              <h3>
                <Link href={`/work/${project.slug}`}>{project.title}</Link>
              </h3>
              <p>{project.summary}</p>
            </article>
          ))}
        </div>
      </section>

      <SiteFooter />
    </main>
  )
}
