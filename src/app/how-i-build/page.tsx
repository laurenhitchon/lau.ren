import type { Metadata } from 'next'
import Link from 'next/link'

import { SiteFooter } from '../components/SiteFooter'
import { SiteHeader } from '../components/SiteHeader'
import { createPageMetadata, githubUrl, pages } from '../seo'

export const metadata: Metadata = createPageMetadata(pages.howIBuild)

const repoFile = (path: string) => `${githubUrl}/lau.ren/blob/main/${path}`

export default function HowIBuildPage() {
  return (
    <main className='site-shell'>
      <SiteHeader />

      <div className='vertical-name' aria-hidden='true'>
        Build
      </div>

      <article className='article' aria-labelledby='page-title'>
        <header className='article-header'>
          <p className='availability'>AI tooling and judgement</p>
          <h1 id='page-title'>How I build</h1>
          <p className='lede'>
            AI drafts a share of my code and my pull request text. Deciding what ships is still my
            job. This page covers where the tools fit, the checks around them, and what data the
            pull request feature sends to a model.
          </p>
        </header>

        <div className='article-body'>
          <h2>Where AI fits</h2>

          <p>
            Coding agents are good at first drafts, mechanical refactors and a second read of a
            diff. They are bad at knowing when they are wrong. So the rule is simple: the agent
            proposes, the pipeline checks, and a person approves.
          </p>

          <p>
            On this site that means every change a person or an agent makes arrives as a pull
            request. Five CI jobs have to pass before it can merge: build, lint, typecheck, format
            and tests. Every commit message is linted. The main branch is protected, with one
            exception: the release job pushes its own version commit. Two kinds of routine
            dependency update merge themselves once the checks pass. Everything else waits until I
            have read the diff and said yes. The whole setup is written down in{' '}
            <a href={repoFile('TOOLING.md')}>TOOLING.md</a>.
          </p>

          <p>
            The same standard applies to anything an agent tells me. A claim about what a command
            does or what a file contains gets checked before I act on it. A command that errors and
            prints nothing has failed. It has not found nothing.
          </p>

          <h2>An LLM feature in production</h2>

          <p>
            The repositories I maintain use a language model to write pull request titles and
            descriptions. The same scripts run on this site and across two dozen repositories at
            Digital NSW. It is a small feature, which makes it a good one to be strict about.
          </p>

          <h3>What it does</h3>

          <ul>
            <li>
              A pull request title that is not a valid Conventional Commit header gets rewritten. A
              valid title is never changed.
            </li>
            <li>
              A pull request opened with no description gets one. Existing text is never touched.
            </li>
          </ul>

          <h3>The checks around it</h3>

          <ul>
            <li>
              A generated title has to have an allowed commit type and the Conventional Commit
              header shape. If it does not, it is thrown away and the title stays as it was.
            </li>
            <li>
              The description prompt tells the model to describe only what the diff shows, and not
              to invent tests, issues or results.
            </li>
            <li>
              A failed model request leaves the pull request as it was and logs a warning. Neither
              job is a required check, so the model can never block a merge.
            </li>
            <li>
              The default model and provider are set in one file,{' '}
              <a href={repoFile('scripts/openai-config.sh')}>openai-config.sh</a>, so every script
              changes together and the reason for the choice sits beside it.
            </li>
          </ul>

          <h3>Fallback</h3>

          <p>
            Requests go through an AI gateway. When the gateway answers that the account is out of
            credit, the <a href={repoFile('scripts/openai-request.sh')}>request helper</a> retries
            once against Azure OpenAI, using the deployment named in the same helper. Nothing else
            triggers the fallback. An authentication error or a bad response is reported as an error
            and not retried, because a fallback that hides misconfiguration is worse than no
            fallback. On this site only the gateway key is configured, so the fallback is switched
            off here. It is switched on in the work repositories.
          </p>

          <h3>Cost and time limits</h3>

          <p>
            Spend is capped by limits, not by hope. The description request reads at most 60,000
            bytes of diff and may write at most 1,200 output tokens. The title request may write at
            most 200. Each job stops after 10 minutes. The description job runs once, when the pull
            request opens. The title job runs when it opens, reopens or is edited, and only calls
            the model while the title is not valid.
          </p>

          <h3>Known limits</h3>

          <ul>
            <li>
              A large pull request is summarised from a truncated diff, so its description can miss
              later files.
            </li>
            <li>
              Secret redaction is pattern matching. It catches common token and key shapes, not
              every possible secret.
            </li>
            <li>
              The commit-rule check proves a title is well formed. It does not prove the title is a
              fair summary. There is no evaluation set for that yet, so a person still reads it.
            </li>
          </ul>

          <h2>What the model sees</h2>

          <p>For those two features, the model is sent:</p>

          <ul>
            <li>the pull request title, its commit messages and the names of changed files</li>
            <li>
              the diff, after{' '}
              <a href={repoFile('scripts/secret-redaction.sh')}>secret-redaction.sh</a> has replaced
              the token, key, password and private key patterns it knows
            </li>
          </ul>

          <p>
            Pull requests from forks and from bots are skipped, and forks never receive the API key.
            The job that holds the key loads its helper scripts from the base branch. The workflow
            file itself still comes from the pull request, so this protects against a changed
            script, not against someone with write access editing the workflow.
          </p>

          <p>
            Nothing typed into the <Link href='/contact'>contact form</Link> on this site goes to a
            language model. It is checked for spam, saved to the site database and sent to me as an
            email.
          </p>

          <h2>What stays with me</h2>

          <p>
            Approving a merge. Anything that touches credentials. Accessibility calls that need a
            measurement or a person using the thing. And the decision about whether a piece of work
            was worth doing at all.
          </p>
        </div>
      </article>

      <SiteFooter />
    </main>
  )
}
