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

  return paths.map((path) => ({ url: path === '/' ? siteUrl : `${siteUrl}${path}` }))
}
