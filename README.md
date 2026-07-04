# Stackd

A design-forward link-in-bio tool with a simple public URL, typography-driven themes, grouped links, avatars, and lightweight click counts.

## Overview

Stackd is built to feel more editorial than the usual crowded link-in-bio layout. Users claim a username, curate links and section headers, choose a theme, and share one public URL.

## Live Demo

[stackdlink.com](https://stackdlink.com/)

## Features

- **Auth**: Clerk Google OAuth, email/password sign-in, and email-code verification for new password sign-ups. Magic-link/OTP sign-in is not currently exposed in the UI.
- **Onboarding**: New users choose a public username; reserved names are rejected.
- **Dashboard**: Edit display name, bio, avatar, username, theme, social icon visibility, links, section rows, subtitles, enabled state, and persisted order.
- **Public profile**: SSR profile page with Open Graph metadata, profile theme, share helper, social icons, and click redirects.
- **Storage**: Public avatars stored in Vercel Blob.
- **Data**: Profiles, links, and click counts stored in Neon Postgres via Drizzle.
- **Analytics**: `@vercel/analytics` in the root layout.

## Tech Stack

- Next.js 16 App Router, React 19, TypeScript
- Tailwind CSS 4
- Clerk for authentication
- Neon Postgres + Drizzle ORM
- Vercel Blob for avatar storage
- `@dnd-kit` for sortable lists
- `@fontsource/*` theme fonts
- `simple-icons` for social icon detection
- Playwright for E2E tests

## Architecture

**Auth boundary**: `src/proxy.ts` is the Next 16 proxy boundary. It protects `/dashboard` and `/onboarding`, allows public/API routes as appropriate, and applies lightweight in-memory rate limiting to public profile-style paths.

**Server-owned data access**: Browser code does not talk directly to the database. Dashboard reads/writes go through authenticated API routes under `/api/dashboard/*`, which resolve the current Clerk user server-side and scope all profile/link operations to the owned profile.

**Profile claiming**: Existing migrated profiles are claimed by verified Clerk email during onboarding. Ownership is stored in `profiles.user_id` as the Clerk user ID.

**Public page**: `React.cache` wraps the public profile fetch so `generateMetadata` and the page share one DB round-trip per request. Public links include enabled link rows and section rows.

**Click route**: `/api/click/[linkId]` loads the link, rejects disabled/non-http(s)/section rows, increments `click_count`, and redirects.

**Avatars**: Dashboard avatar uploads go through `/api/dashboard/avatar`, enforce JPEG/PNG/WebP and 2 MB max, and store public files in Vercel Blob. Replacement/deletion only targets Blob URLs owned by the current Clerk user.

**Account deletion**: The dashboard includes a delete-account flow. It deletes the current Clerk user through a server route, performs best-effort Blob/avatar cleanup, deletes the Neon profile by Clerk user ID, and relies on `links.profile_id` cascade plus the signed Clerk `user.deleted` webhook as an idempotent cleanup path.

## Environment

Copy `.env.example` and fill in local/deployed values:

```bash
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=
CLERK_WEBHOOK_SIGNING_SECRET=
NEXT_PUBLIC_CLERK_SIGN_IN_URL=/login
NEXT_PUBLIC_CLERK_SIGN_UP_URL=/login
NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL=/dashboard
NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL=/onboarding
DATABASE_URL=
BLOB_READ_WRITE_TOKEN=
NEXT_PUBLIC_SITE_URL=http://localhost:3000
E2E_TEST_USER_EMAIL=
E2E_TEST_USER_PASSWORD=
CLERK_TESTING_TOKEN=
TEST_USERNAME=
```

`CLERK_WEBHOOK_SIGNING_SECRET` must be configured wherever the Clerk `user.deleted` webhook is registered. `CLERK_TESTING_TOKEN` is optional; Playwright can fetch one during global setup with `CLERK_SECRET_KEY`.

## Commands

```bash
npm run dev       # Start development server on localhost:3000
npm run lint      # ESLint
npm run build     # Production build/type check
npm run test:e2e  # Playwright
```

Authenticated E2E requires a Clerk test user whose email already maps to a Neon `profiles` row. Public profile E2E tests that use `TEST_USERNAME` require that username to exist and have at least one enabled link.

## Historical Migration Tooling

The remaining `migration:*` npm scripts are one-off helpers from the Supabase-to-Neon/Vercel Blob migration. They are not runtime or CI dependencies.
