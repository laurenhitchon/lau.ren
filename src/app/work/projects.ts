export type ProjectSection = {
  heading: string
  paragraphs?: readonly string[]
  items?: readonly string[]
}

export type ProjectLink = {
  href: string
  label: string
}

export type Project = {
  slug: string
  title: string
  eyebrow: string
  summary: string
  /** The result in one sentence, shown on cards in place of the summary. */
  outcome: string
  role: string
  live: ProjectLink
  source?: ProjectLink
  stack: readonly string[]
  sections: readonly ProjectSection[]
  related?: readonly ProjectLink[]
}

export const projects: readonly Project[] = [
  {
    slug: 'nsw-email-toolkit',
    title: 'NSW Email Toolkit',
    eyebrow: 'HTML email framework',
    summary:
      'A component framework, documentation site, email builder and signature generator for accessible NSW Government email.',
    outcome:
      'Cut median email HTML size by 16.1% across 94 templates, in a rebuild that gives NSW Government teams one tested set of email components.',
    role: 'Lead developer at Digital NSW. Built the original templates, then rebuilt the framework as a new major version.',
    live: { href: 'https://email.digital.nsw.gov.au', label: 'Current public site' },
    source: { href: 'https://www.npmjs.com/package/@nswds/email', label: 'npm package' },
    stack: ['React', 'TypeScript', 'react-email', 'Next.js', 'Playwright', 'GitHub Actions'],
    sections: [
      {
        heading: 'The problem',
        paragraphs: [
          'Government teams send a lot of email, and every team was solving the same rendering problems alone. Outlook for Windows, new Outlook, Gmail on Android and Samsung Email each break layouts in their own way, so a template that looks right in one client is no proof it works in the next.',
          'The toolkit gives those teams one tested foundation: brand-correct components, documented patterns, and tools for people who do not write code.',
          'The rebuild is published on npm. Its documentation site, email builder and signature generator sit behind sign-in, so the public link above goes to the earlier toolkit site.',
        ],
      },
      {
        heading: 'Decisions',
        items: [
          'Rebuilt the component library on react-email, replacing the earlier Maizzle build, so developers and non-technical authors work from the same building blocks.',
          'Shipped the rebuild as a new major version after a beta on a separate release channel, so existing users chose when to move.',
          'Treated each email client as its own target. Rendering defects were fixed and regression tested per client instead of assuming one passing preview covered the rest.',
          'Built the package once in CI, then split the browser and accessibility gates into parallel shards to keep pull requests moving.',
        ],
      },
      {
        heading: 'Results',
        items: [
          'Median generated HTML size reduced by 16.1% across 94 email templates.',
          '129 merged pull requests for the rebuild, 56 of them adding a primitive, block or template family.',
          'Visual regression tests and accessibility tests run on every pull request.',
        ],
      },
    ],
    related: [
      { href: '/writing/nsw-email-toolkit', label: 'What the NSW Email Toolkit gets right' },
      { href: '/writing/one-pixel-of-page-colour', label: 'One pixel of page colour' },
    ],
  },
  {
    slug: 'nsw-design-system',
    title: 'NSW Design System',
    eyebrow: 'Open source design system',
    summary:
      'Accessible components and front-end framework work for the design system used across NSW Government services.',
    outcome:
      'Shipped five accessible interactive components into the public design system used across NSW Government services.',
    role: 'Senior Front End Developer at Digital NSW, and an open source contributor since.',
    live: { href: 'https://designsystem.nsw.gov.au', label: 'Live site' },
    source: { href: 'https://github.com/NSWGTP/nsw-design-system', label: 'Code on GitHub' },
    stack: ['JavaScript', 'Sass', 'Handlebars', 'Design tokens', 'WCAG 2.2', 'WAI-ARIA'],
    sections: [
      {
        heading: 'What I built',
        items: [
          'Five interactive components: Popover, Tooltip, Toggletip, Back to top and Card carousel.',
          "The design system's utility classes, Sass theming model and design tokens, worked out with designers in Figma.",
          'A security fix that set Secure and SameSite attributes on the alert dismissal cookie.',
        ],
      },
      {
        heading: 'How it was tested',
        paragraphs: [
          'Each component was tested for keyboard operation, screen reader behaviour against WAI-ARIA patterns, responsive layout and cross-browser reliability before release. Accessibility was measured against WCAG 2.2.',
        ],
      },
      {
        heading: 'Results',
        paragraphs: [
          'The components shipped in the public design system, deployed at designsystem.nsw.gov.au and published for NSW Government teams to install.',
        ],
      },
    ],
    related: [
      {
        href: '/writing/design-system-colour-tokens',
        label: 'Making colour tokens do the boring work',
      },
      {
        href: '/writing/colour-pairing-tool',
        label: 'A colour pairing tool that does the hard part first',
      },
    ],
  },
  {
    slug: 'bastian-built',
    title: 'Bastian Built',
    eyebrow: 'Portfolio site and contact pipeline',
    summary:
      'An industrial design portfolio with a contact pipeline that stores, rate limits and retries every enquiry.',
    outcome:
      'No enquiry is lost when the email provider is down: each one is stored first, then retried daily for up to 14 days.',
    role: 'Sole developer.',
    live: { href: 'https://bastian.com.au', label: 'Live site' },
    source: { href: 'https://github.com/laurenhitchon/bastianbuilt', label: 'Code on GitHub' },
    stack: ['Next.js', 'TypeScript', 'PostgreSQL', 'Redis', 'Vitest', 'GitHub Actions', 'Vercel'],
    sections: [
      {
        heading: 'The problem',
        paragraphs: [
          'A contact form is the one part of a portfolio site that can lose money. If the email provider is down for an hour, an enquiry sent in that hour is gone, and nobody finds out.',
        ],
      },
      {
        heading: 'Decisions',
        items: [
          'Store first, send second. Every enquiry is written to PostgreSQL before the notification email is attempted, so a failed send never loses the message.',
          'Retry on a schedule. A daily job resends anything still unsent from the last 14 days, capped at 25 per run so a backlog cannot exhaust the email quota.',
          'Rate limit each sender to five enquiries an hour in Redis, and return Retry-After and rate limit headers so a blocked client knows when to try again.',
          'Bound every field and escape user input before it reaches the database or the email.',
          'Check the rate limiter in the same daily job. A limiter that fails open is silent otherwise, so the job sends an alert when it cannot reach Redis.',
        ],
      },
      {
        heading: 'Tests and CI',
        paragraphs: [
          'The contact endpoint and the retry job are covered by unit tests in Vitest. Tests, linting, type checking and the production build run in GitHub Actions on every pull request, and the site is deployed on Vercel.',
        ],
      },
    ],
  },
  {
    slug: 'lau-ren',
    title: 'lau.ren',
    eyebrow: 'This site',
    summary: 'My own site: writing on design practice, a resume and a spam-protected contact form.',
    outcome:
      'Every page reads without JavaScript, and every pull request must pass the build, lint, type, format and test checks.',
    role: 'Designer and sole developer.',
    live: { href: 'https://lau.ren', label: 'Live site' },
    source: { href: 'https://github.com/laurenhitchon/lau.ren', label: 'Code on GitHub' },
    stack: ['Next.js', 'React', 'TypeScript', 'PostgreSQL', 'GitHub Actions', 'Vercel'],
    sections: [
      {
        heading: 'Decisions',
        items: [
          'Every page is rendered to HTML on the server, so the content reads without JavaScript.',
          'The contact form is verified with Cloudflare Turnstile on the server before anything is stored or sent.',
          'Each message is saved to PostgreSQL before the email goes out, so a failed send does not lose it.',
          'Each section generates its own social preview image, so a shared link says which part of the site it leads to.',
        ],
      },
      {
        heading: 'Tests and CI',
        paragraphs: [
          'The production build, linting, type checking, formatting and tests run in GitHub Actions on every pull request. Releases are versioned automatically from commit messages, and the site is deployed on Vercel.',
        ],
      },
    ],
    related: [{ href: '/writing', label: 'Writing' }],
  },
]

export function getProject(slug: string): Project | undefined {
  return projects.find((project) => project.slug === slug)
}
