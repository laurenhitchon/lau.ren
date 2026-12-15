import Link from 'next/link'

import type { Project } from './projects'

/** One case study in a list: its result first, then the skills it used. */
export function ProjectCard({ project }: Readonly<{ project: Project }>) {
  return (
    <article className='work-item'>
      <h3>
        <Link href={`/work/${project.slug}`}>{project.title}</Link>
      </h3>
      <div>
        <p>{project.outcome}</p>
        <ul className='capability-list' aria-label={`Built with, ${project.title}`}>
          {project.stack.map((skill) => (
            <li key={skill}>{skill}</li>
          ))}
        </ul>
      </div>
    </article>
  )
}
