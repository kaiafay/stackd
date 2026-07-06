# Stackd

A design-forward link-in-bio tool with a simple public URL, several typography-driven themes, and lightweight analytics.

## Overview

Most link-in-bio products settle on the same crowded layout and upsell-heavy flow. Stackd is built to feel more editorial—clear hierarchy, deliberate type, room for a bio and grouped links—without asking for a credit card.

You claim a username, curate your links (including section headers and optional subtitles), pick a theme, and share one URL in your bio or signature.

## Why I Built This

Most link-in-bio tools look the same, and I wanted something design-forward that stayed free to use. No tiered themes or nag screens, just a minimal page you actually want to send people to.

## Live Demo

[stackdlink.com](https://stackdlink.com/)

## Features

- **Auth** — Clerk-powered Google OAuth, email/password sign-in, and email-code verification for new password sign-ups; protected dashboard/onboarding routes; email-based claiming for migrated profiles.
- **Onboarding** — Pick a public username (normalized; reserved names rejected), or claim an existing profile when the signed-in Clerk email matches a migrated profile email.
- **Dashboard** — Edit display name, bio, avatar, username, theme, social icon row visibility, links, section rows, subtitles, enabled state, and persisted drag-to-reorder order.
- **Public profile** — SSR + Open Graph metadata; theme via `data-theme`; share helper; social icon row; links route through the click API for `click_count`.
- **Account deletion** — Self-serve dashboard deletion removes the Clerk user, deletes the Neon profile, cascades links, and performs best-effort avatar cleanup.
- **Analytics** — `@vercel/analytics` in the root layout.

## Tech Stack

### Frontend

- Next.js 16 (App Router) · React 19 · TypeScript
- Tailwind CSS 4
- `@dnd-kit` (sortable lists)
- `@fontsource/*` theme fonts (Metropolis, Playfair Display, Oswald, Petit Formal Script, Fira Code)
- `simple-icons` (+ inline SVG for LinkedIn paths not in the package)

### Backend / data

- Clerk for authentication
- Neon Postgres + Drizzle ORM for profiles, links, and click counts
- Vercel Blob for public avatar storage
- Signed Clerk webhook for idempotent `user.deleted` cleanup

### Quality / tooling

- ESLint
- Playwright — Clerk test-token setup project + public + authenticated specs

## Architecture / How It Works

**Auth boundary** — `src/proxy.ts` is the Next 16 proxy boundary. It protects `/dashboard` and `/onboarding`, allows public/API routes as appropriate, and applies a lightweight in-memory rate limit to public profile-style paths.

**Server-owned data access** — Browser code never talks directly to the database. Dashboard reads/writes go through authenticated API routes under `/api/dashboard/*`, which resolve the current Clerk user server-side and scope every profile/link operation to the owned Neon profile.

**Profile claiming** — Existing migrated profiles are claimed by verified Clerk email during onboarding. Ownership is stored in `profiles.user_id` as the Clerk user ID, and user-specific reads/writes are always resolved server-side from that ID.

**Profile creation** — New profile rows are created only through server-owned onboarding/profile logic after username validation. Reserved names and duplicate usernames are rejected before a public page is created.

**Public page** — `React.cache` wraps the profile fetch so `generateMetadata` and the page share one DB round-trip per request. Links include enabled rows and section rows (`kind === 'section'`) for layout; outbound URLs use `/api/click/[linkId]`.

**Click route** — Loads the link, rejects disabled links, non-http(s) URLs, and section rows, increments `click_count` in Neon, then redirects.

**Avatar storage** — Dashboard uploads go through `/api/dashboard/avatar`, enforce JPEG/PNG/WebP and a 2 MB max, and store public files in Vercel Blob. Replacement/deletion only targets Blob URLs owned by the current Clerk user.

## Technical Highlights

- **Application-level ownership checks** — Every dashboard mutation resolves ownership from the authenticated Clerk user through server routes and shared DB helpers instead of trusting client-supplied IDs.
- **Email-based claiming** — Imported profiles can be claimed without forcing users through a manual migration step; a verified Clerk email atomically claims the matching profile if it is still owned by a legacy user ID.
- **Optimistic reorder** — `useLinks` updates local order immediately; the server validates that the submitted link set exactly matches the owned profile before persisting order indices.
- **Theme continuity** — Dashboard preview persists the selected theme to `localStorage`; a small inline script on `/dashboard` reapplies `data-theme` before paint to avoid flash.
- **Social row** — `detectPlatform` maps known domains to icons; first match per platform in link order; gated by `show_social_icons` on the profile.
- **E2E** — Playwright covers public routes and authenticated dashboard smoke tests through Clerk test-token setup.

## Future Improvements

- [ ] Broader automated tests (unit/component; expand Playwright coverage).
- [ ] Distributed rate limiting if traffic justifies it.
- [ ] Link preview cards or an embedded gallery for richer public pages.
- [ ] Analytics beyond raw `click_count` if product direction needs it.
- [ ] Accessibility pass on dashboard and public profile (focus order, contrast audits).

## Screenshots

Coming soon.
