import type { Metadata } from 'next'
import Link from 'next/link'
import { SiteFooter } from './components/SiteFooter'
import { SiteHeader } from './components/SiteHeader'
import {
  createPageMetadata,
  githubUrl,
  linkedinUrl,
  pages,
  personDescription,
  siteName,
  siteUrl,
} from './seo'
import { ProjectCard } from './work/ProjectCard'
import { projects } from './work/projects'

export const metadata: Metadata = createPageMetadata(pages.home)

const personJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Person',
  name: siteName,
  url: siteUrl,
  description: personDescription,
  sameAs: [githubUrl, linkedinUrl],
}

const homeLinks = [
  {
    href: '/work',
    title: 'Work',
    description:
      'Case studies: the problem, the decisions and the results behind shipped projects.',
  },
  {
    href: '/resume',
    title: 'Resume',
    description: 'Career history, selected work, capabilities, education and credentials.',
  },
  {
    href: '/writing',
    title: 'Writing',
    description:
      'Notes on design systems, accessibility, front-end development and digital product work.',
  },
  {
    href: '/contact',
    title: 'Contact',
    description: 'Get in touch about frontend, design systems or accessible web delivery work.',
  },
]

export default function Home() {
  return (
    <main className='site-shell'>
      <script
        type='application/ld+json'
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(personJsonLd).replace(/</g, '\\u003c'),
        }}
      />
      <SiteHeader />

      <div className='vertical-name' aria-hidden='true'>
        Lauren Hitchon
      </div>

      <section className='home-hero' aria-labelledby='home-title'>
        <p className='availability'>Lauren Hitchon</p>
        <h1 id='home-title'>
          Senior frontend developer building accessible design systems and React applications for
          government.
        </h1>
        <p className='lede'>
          I build component libraries, design tokens and full stack Next.js applications, and the
          tests and CI that keep them accessible after launch.
        </p>
        <p className='hero-actions'>
          <Link className='action-link action-link-primary' href='/contact'>
            Get in touch
          </Link>
          <Link className='action-link' href='/work'>
            See the case studies
          </Link>
        </p>
      </section>

      <section className='section-grid' aria-labelledby='selected-work-title'>
        <div className='section-heading'>
          <p>Selected work</p>
          <h2 id='selected-work-title'>Case studies</h2>
        </div>
        <div className='link-list'>
          {projects.map((project) => (
            <ProjectCard key={project.slug} project={project} />
          ))}
        </div>
      </section>

      <section className='section-grid home-links' aria-label='Site sections'>
        <div className='section-heading'>
          <p>Start here</p>
          <h2>Explore</h2>
        </div>
        <div className='link-list'>
          {homeLinks.map((item) => (
            <article className='work-item' key={item.href}>
              <h3>
                <Link href={item.href}>{item.title}</Link>
              </h3>
              <p>{item.description}</p>
            </article>
          ))}
        </div>
      </section>

      <SiteFooter />
    </main>
  )
}
