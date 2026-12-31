# lau.ren

The source for [lau.ren](https://lau.ren), Lauren Hitchon's portfolio: case studies, a resume,
writing on design systems and front-end practice, and a contact form.

## What it does

- **Case studies** at [/work](https://lau.ren/work): the problem, the decisions and the results
  for each project. They are data in [`src/app/work/projects.ts`](src/app/work/projects.ts),
  rendered by one page template.
- **Writing** at [/writing](https://lau.ren/writing): one folder per post, listed in
  [`src/app/writing/posts.ts`](src/app/writing/posts.ts).
- **How I build** at [/how-i-build](https://lau.ren/how-i-build): where AI fits in the work, the
  checks around it and what data the pull request feature sends to a model.
- **Contact form** at [/contact](https://lau.ren/contact): verified with Cloudflare Turnstile on
  the server, saved to PostgreSQL, then emailed. The message is stored before the email is sent,
  so a failed send does not lose it. See
  [`src/app/contact/actions.tsx`](src/app/contact/actions.tsx).
- **Search and AI crawlers**: the sitemap and an [llms.txt](https://lau.ren/llms.txt) index are
  generated from the same page, project and post lists, so they stay in step with the site. The
  robots rules allow every crawler and point to the sitemap.

## How it is built

- [Next.js](https://nextjs.org) App Router with React and TypeScript. Every page is rendered to
  HTML on the server, so the content reads without JavaScript.
- Tailwind CSS for base styles, with the site's own styles in
  [`src/app/globals.css`](src/app/globals.css).
- PostgreSQL through Drizzle for contact messages, and Resend for email.
- Each section generates its own social preview image.
- Deployed on Vercel. Releases are versioned from commit messages by semantic-release.

## Run it locally

Switch to the Node.js version in `.nvmrc`, install dependencies and start the development server:

```bash
nvm use
npm install
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).

npm refuses to install on any other Node.js major (`engine-strict=true`). See
[TOOLING.md](TOOLING.md#local-development).

The site reads these environment variables. The contact form needs the database, email and
Turnstile values to accept a message:

| Variable                                 | Used for                                      |
| ---------------------------------------- | --------------------------------------------- |
| `DATABASE_URL`                           | PostgreSQL connection for contact messages    |
| `RESEND_API_KEY`                         | Sending the notification email                |
| `CONTACT_EMAIL_FROM`, `CONTACT_EMAIL_TO` | Sender and recipient of that email            |
| `NEXT_PUBLIC_CONTACT_TURNSTILE_SITE_KEY` | Turnstile widget in the browser               |
| `CONTACT_TURNSTILE_SECRET_KEY`           | Verifying the Turnstile token on the server   |
| `NEXT_PUBLIC_ADOBE_FONTS_KIT_ID`         | Loading the site's fonts                      |
| `NEXT_PUBLIC_SITE_URL`                   | Canonical URLs. Defaults to `https://lau.ren` |

## Checks

```bash
npm test
npm run lint
npm run type-check
npm run format:check
npm run build
```

The same checks run in GitHub Actions on every pull request and must pass before a merge to
`main`. One exception: the workflow skips the production build when the repository's Actions
variable `CI_SKIP_BUILD` is `true`. [TOOLING.md](TOOLING.md) covers the workflows, Renovate and
the commit scripts.
