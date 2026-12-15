import type { PageSeo } from './seo'
import type { Project } from './work/projects'
import type { Post } from './writing/posts'

type LlmsSource = {
  siteName: string
  siteUrl: string
  summary: string
  pages: readonly PageSeo[]
  projects: readonly Project[]
  posts: readonly Post[]
}

/**
 * The site as a short Markdown index for language models, in the llms.txt
 * layout: a title, a one-line summary, then sections of described links.
 */
export function buildLlmsTxt(source: LlmsSource): string {
  const link = (path: string, label: string, description: string) =>
    `- [${label}](${new URL(path, source.siteUrl).toString().replace(/\/$/, '')}): ${description}`

  return [
    `# ${source.siteName}`,
    '',
    `> ${source.summary}`,
    '',
    '## Pages',
    '',
    ...source.pages.map((page) => link(page.path, page.imageTitle, page.description)),
    '',
    '## Case studies',
    '',
    ...source.projects.map((project) =>
      link(`/work/${project.slug}`, project.title, project.summary),
    ),
    '',
    '## Writing',
    '',
    ...source.posts.map((post) => link(`/writing/${post.slug}`, post.title, post.description)),
    '',
  ].join('\n')
}
