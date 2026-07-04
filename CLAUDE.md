# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with this repository.

@AGENTS.md

## Commands

```bash
npm run dev       # Start development server
npm run build     # Production build/type check
npm run lint      # Run ESLint
npm run test:e2e  # Run Playwright
```

## Architecture

Stackd is a link-in-bio app. Users authenticate with Clerk, manage profile/link data stored in Neon Postgres, upload avatars to Vercel Blob, and share a public profile at `/<username>`.

### Stack

- Next.js App Router (v16; read `node_modules/next/dist/docs/` before writing Next.js code)
- React 19 + TypeScript, Tailwind CSS 4
- Clerk for auth
- Neon Postgres + Drizzle ORM
- Vercel Blob for avatar storage
- `@dnd-kit` for drag-to-reorder links

### Key routes

| Route | Type | Purpose |
|---|---|---|
| `/` | Server | Redirects authenticated users to `/dashboard`; renders landing page otherwise |
| `/login` | Client | Clerk Google OAuth, email/password sign-in, password sign-up with email-code verification |
| `/onboarding` | Client | Protected; creates or claims a profile by verified email, then chooses username |
| `/dashboard` | Client | Protected profile/link/avatar editor |
| `/[username]` | Server | Public profile SSR |
| `/api/dashboard/*` | API | Authenticated, server-owned dashboard reads/writes |
| `/api/account` | API | Authenticated self-serve account deletion |
| `/api/click/[linkId]` | API | Increments `click_count`, redirects to URL |
| `/api/webhooks/clerk` | API | Signed Clerk webhook handler for `user.deleted` cleanup |

`src/proxy.ts` is the Next 16 auth/rate-limit boundary. Do not add a legacy middleware file.

### Auth flows

- **Google OAuth**: Clerk OAuth completes through `/sso-callback`, then redirects to `/dashboard` or `/onboarding`.
- **Email/password sign-in**: Clerk password sign-in redirects to `/dashboard`; profile loading redirects to `/onboarding` when needed.
- **Password sign-up**: Clerk creates the account, sends email-code verification, then redirects to `/onboarding`.
- **Magic-link/OTP sign-in**: not currently exposed in the UI.

Existing migrated profiles are claimed by verified Clerk email. New profile rows are created only through server-owned onboarding/profile logic. Never trust client-provided user IDs, profile IDs, emails, or ownership fields.

### Data access

- `src/lib/db/schema.ts` defines Drizzle tables.
- `src/lib/db/profiles.ts` and `src/lib/db/links.ts` contain server-only DB helpers.
- Dashboard API routes use `requireDashboardProfile()` to resolve the authenticated Clerk user and owned profile before reading or writing.
- Browser code should call app API routes, not the database directly.

### Storage

Avatar uploads go through `/api/dashboard/avatar` and Vercel Blob. Avatars are public, limited to 2 MB, and restricted to JPEG/PNG/WebP. Blob deletion must ownership-check the URL against the current Clerk user before deleting.

### Account deletion

The dashboard delete-account flow calls `DELETE /api/account`. The route deletes the current Clerk user, deletes the Neon profile by Clerk user ID, performs best-effort owned Blob avatar cleanup, and remains safe if the Clerk `user.deleted` webhook later performs idempotent cleanup.

### Theming

Theme presets (`default`, `retro`, `noir`, `soft`, `terminal`) are CSS custom properties in `src/app/globals.css` via `[data-theme]`. The dashboard can persist a selected theme to `localStorage`; `ThemeInit` reapplies it on `/dashboard`.

### Environment

See `.env.example`. Required runtime variables:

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
NEXT_PUBLIC_SITE_URL=
```

E2E variables:

```bash
E2E_TEST_USER_EMAIL=
E2E_TEST_USER_PASSWORD=
CLERK_TESTING_TOKEN= # optional when CLERK_SECRET_KEY can fetch one
TEST_USERNAME=
```
