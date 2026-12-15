import type { Metadata, ResolvingMetadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { SiteFooter } from '../../components/SiteFooter'
import { SiteHeader } from '../../components/SiteHeader'
import { siteName } from '../../seo'
import { getProject, projects } from '../projects'

type WorkPageProps = Readonly<{
  params: Promise<{ slug: string }>
}>

export const dynamicParams = false

export function generateStaticParams() {
  return projects.map((project) => ({ slug: project.slug }))
}

export async function generateMetadata(
  { params }: WorkPageProps,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const { slug } = await params
  const project = getProject(slug)

  if (!project) {
    return {}
  }

  // Setting openGraph or twitter here replaces the parent's, including the
  // Work section's generated image, so carry the images over.
  const resolvedParent = await parent
  const path = `/work/${project.slug}`
  const socialTitle = `${project.title} - Case Study by ${siteName}`

  return {
    title: `${project.title} Case Study`,
    description: project.summary,
    alternates: { canonical: path },
    openGraph: {
      title: socialTitle,
      description: project.summary,
      url: path,
      siteName,
      locale: 'en_AU',
      type: 'article',
      images: resolvedParent.openGraph?.images,
    },
    twitter: {
      card: 'summary_large_image',
      title: socialTitle,
      description: project.summary,
      images: resolvedParent.twitter?.images,
    },
  }
}

export default async function WorkCaseStudyPage({ params }: WorkPageProps) {
  const { slug } = await params
  const project = getProject(slug)

  if (!project) {
    notFound()
  }

  return (
    <main className='site-shell'>
      <SiteHeader />

      <div className='vertical-name' aria-hidden='true'>
        Work
      </div>

      <article className='article' aria-labelledby='project-title'>
        <header className='article-header'>
          <p className='availability'>{project.eyebrow}</p>
          <h1 id='project-title'>{project.title}</h1>
          <p className='lede'>{project.summary}</p>
        </header>

        <div className='article-body'>
          <p>
            <a href={project.live.href}>{project.live.label}</a>
            {project.source ? (
              <>
                {' · '}
                <a href={project.source.href}>{project.source.label}</a>
              </>
            ) : null}
          </p>

          <h2>My role</h2>
          <p>{project.role}</p>

          {project.sections.map((section) => (
            <section key={section.heading}>
              <h2>{section.heading}</h2>
              {section.paragraphs?.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
              {section.items ? (
                <ul>
                  {section.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}

          <h2>Built with</h2>
          <p>{project.stack.join(', ')}</p>

          {project.related ? (
            <>
              <h2>Related writing</h2>
              <ul>
                {project.related.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>

        <footer className='article-footer'>
          <Link href='/work'>All case studies</Link>
        </footer>
      </article>

      <SiteFooter />
    </main>
  )
}
