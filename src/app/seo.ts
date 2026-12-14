import type { Metadata } from 'next'

export const siteName = 'Lauren Hitchon'
export const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://lau.ren'
export const githubUrl = 'https://github.com/laurenhitchon'
export const linkedinUrl = 'https://www.linkedin.com/in/laurenhitchon'

export type PageSeo = {
  path: string
  title: Metadata['title']
  socialTitle: string
  description: string
  eyebrow: string
  imageTitle: string
  imageSubtitle: string
  imageAlt: string
}

export const pages = {
  home: {
    path: '/',
    title: {
      absolute: 'Lauren Hitchon - Senior Frontend Developer',
    },
    socialTitle: 'Lauren Hitchon - Senior Frontend Developer',
    description:
      'Portfolio of Lauren Hitchon, a senior frontend developer building accessible design systems and React applications for government.',
    eyebrow: 'Portfolio',
    imageTitle: 'Lauren Hitchon',
    imageSubtitle: 'Senior frontend developer. Accessible design systems and React applications.',
    imageAlt:
      'Lauren Hitchon portfolio preview: senior frontend developer building accessible design systems and React applications.',
  },
  resume: {
    path: '/resume',
    title: 'Resume - Senior Frontend Developer',
    socialTitle: 'Lauren Hitchon Resume - Senior Frontend Developer',
    description:
      'Career history, selected work and capabilities across frontend and full stack development, design systems, accessibility and technical leadership.',
    eyebrow: 'Resume',
    imageTitle: 'Resume',
    imageSubtitle:
      'Selected work, capabilities and career history across accessible digital products.',
    imageAlt: 'Lauren Hitchon resume preview with selected work, capabilities and career history.',
  },
  work: {
    path: '/work',
    title: 'Work - Case Studies',
    socialTitle: 'Lauren Hitchon Work - Case Studies',
    description:
      'Case studies by Lauren Hitchon: the problem, the decisions and the results behind shipped design systems, email tooling and web applications.',
    eyebrow: 'Work',
    imageTitle: 'Work',
    imageSubtitle: 'Case studies from shipped design systems, email tooling and web applications.',
    imageAlt: 'Lauren Hitchon work preview for case studies from shipped projects.',
  },
  writing: {
    path: '/writing',
    title: 'Writing on Design Systems and Front-End Practice',
    socialTitle: 'Lauren Hitchon Writing - Design Systems and Front-End Practice',
    description:
      'Notes by Lauren Hitchon on design systems, accessibility, front-end development and the decisions that make digital products easier to build.',
    eyebrow: 'Writing',
    imageTitle: 'Writing',
    imageSubtitle: 'Notes on design systems, accessibility and maintainable front-end practice.',
    imageAlt:
      'Lauren Hitchon writing preview for notes on design systems, accessibility and front-end practice.',
  },
  contact: {
    path: '/contact',
    title: {
      absolute: 'Contact Lauren Hitchon',
    },
    socialTitle: 'Contact Lauren Hitchon',
    description:
      'Contact Lauren Hitchon about frontend and full stack development, design systems and accessible web delivery work.',
    eyebrow: 'Contact',
    imageTitle: 'Contact',
    imageSubtitle: 'For frontend development, design systems and accessible web delivery work.',
    imageAlt:
      'Lauren Hitchon contact preview for frontend development, design systems and accessible web delivery work.',
  },
} as const satisfies Record<string, PageSeo>

export function createPageMetadata(page: PageSeo): Metadata {
  return {
    title: page.title,
    description: page.description,
    alternates: {
      canonical: page.path,
    },
    openGraph: {
      title: page.socialTitle,
      description: page.description,
      url: page.path,
      siteName,
      locale: 'en_AU',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: page.socialTitle,
      description: page.description,
    },
  }
}
