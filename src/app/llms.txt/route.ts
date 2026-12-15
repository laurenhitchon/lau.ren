import { buildLlmsTxt } from '../llms'
import { pages, personDescription, siteName, siteUrl } from '../seo'
import { projects } from '../work/projects'
import { posts } from '../writing/posts'

export const dynamic = 'force-static'

export function GET() {
  const body = buildLlmsTxt({
    siteName,
    siteUrl,
    summary: personDescription,
    pages: Object.values(pages),
    projects,
    posts,
  })

  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
