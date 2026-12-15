import type { MetadataRoute } from 'next'

import { pages, siteUrl } from './seo'
import { projects } from './work/projects'
import { postSlugs } from './writing/posts'

export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    ...Object.values(pages).map((page) => page.path),
    ...projects.map((project) => `/work/${project.slug}`),
    ...postSlugs.map((slug) => `/writing/${slug}`),
  ]

  // Built with URL so a trailing slash on the configured site URL cannot double up.
  return paths.map((path) => ({ url: new URL(path, siteUrl).toString().replace(/\/$/, '') }))
}
