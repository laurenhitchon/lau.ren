export type Post = {
  /** The post's folder name under `src/app/writing`. */
  slug: string
  title: string
  description: string
  /** Year and month, as shown on the post. */
  published: `${number}-${number}`
}

/**
 * Every published post, newest first. The Writing index, each post's metadata
 * and the sitemap all read from this list.
 */
export const posts: readonly Post[] = [
  {
    slug: 'contrast-is-a-measurement',
    title: 'Contrast is a measurement',
    description:
      'Building the NSW Colour Contrast Checker: making WCAG numbers true, showing APCA beside them, and where the two models disagree across the NSW palette.',
    published: '2026-10',
  },
  {
    slug: 'one-pixel-of-page-colour',
    title: 'One pixel of page colour',
    description:
      'Debugging a 1px line under the footer logo in Windows Outlook, and what it taught about how Word measures a line box.',
    published: '2026-10',
  },
  {
    slug: 'say-the-nice-thing',
    title: 'Say the nice thing',
    description:
      'Software development has plenty of feedback and surprisingly little praise. On noticing good work and actually telling the person who did it.',
    published: '2026-09',
  },
  {
    slug: 'maintenance-should-be-a-system',
    title: 'Maintenance should be a system',
    description:
      'How shared configuration, reusable CI and Renovate keep a fleet of Next.js applications consistent without hiding risk.',
    published: '2026-08',
  },
  {
    slug: 'nsw-email-toolkit',
    title: 'What the NSW Email Toolkit gets right',
    description:
      'A short reflection on making government email more consistent, accessible and maintainable across teams.',
    published: '2026-04',
  },
  {
    slug: 'colour-pairing-tool',
    title: 'A colour pairing tool that does the hard part first',
    description:
      'The NSWDS tool does more than calculate contrast. It ranks usable foregrounds, guards the preview and keeps the selected state shareable.',
    published: '2026-02',
  },
  {
    slug: 'design-system-colour-tokens',
    title: 'Making colour tokens do the boring work',
    description:
      'How the NSWDS colour utilities keep palette data, generated scales, theme slices and exports from bleeding into component code.',
    published: '2025-12',
  },
]

export const postSlugs: readonly string[] = posts.map((post) => post.slug)

/** The listed post for a folder. Throws so a post missing from the list fails the build. */
export function requirePost(slug: string): Post {
  const post = posts.find((candidate) => candidate.slug === slug)

  if (!post) {
    throw new Error(`No post "${slug}" in src/app/writing/posts.ts`)
  }

  return post
}

/** `2026-10` as `October 2026`. */
export function formatPublished(published: Post['published']): string {
  const [year, month] = published.split('-')
  const name = new Intl.DateTimeFormat('en-AU', { month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(Number(year), Number(month) - 1, 1)),
  )

  return `${name} ${year}`
}
