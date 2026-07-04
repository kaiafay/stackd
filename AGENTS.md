<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Cursor Cloud specific instructions

### Services

| Service | Command | Notes |
|---|---|---|
| Next.js dev server | `npm run dev` | Runs on `localhost:3000`. All backend logic runs inside this process. |
| Clerk | External | Requires Clerk keys and route env vars from `.env.example`. |
| Neon Postgres | External | Requires `DATABASE_URL`. |
| Vercel Blob | External | Required for avatar uploads via `BLOB_READ_WRITE_TOKEN`. |

### Running the app

- `npm run dev` starts the Next.js dev server on `localhost:3000`.
- The app reads `.env`/`.env.local` values for Clerk, Neon, Blob, and site URL configuration.
- `NEXT_PUBLIC_SITE_URL` should be `http://localhost:3000` for local dev unless testing a deployed URL.
- `src/proxy.ts` is the Next 16 proxy boundary for auth protection and public-profile rate limiting. Do not add a legacy middleware file.

### Lint / Build / Test

- **Lint**: `npm run lint` (ESLint 9, flat config via `eslint-config-next`)
- **Build**: `npm run build` (verifies TypeScript + production output)
- **E2E tests**: `npm run test:e2e` (Playwright)

Playwright authenticated tests require:

```bash
E2E_TEST_USER_EMAIL=
E2E_TEST_USER_PASSWORD=
```

The Clerk E2E account must already have a Neon `profiles` row. `CLERK_TESTING_TOKEN` is optional if `CLERK_SECRET_KEY` can fetch one during global setup. Public profile tests that use `TEST_USERNAME` require that username to exist and have at least one enabled link.

### Creating test users for manual testing

Use the Clerk dashboard or Clerk API to create a development user. To exercise the dashboard, either:

- sign in and complete onboarding, or
- use an email that matches an existing migrated Neon profile so onboarding can claim it.

Do not create test users or sessions through Supabase; Supabase is no longer a runtime dependency.

### Gotchas

- The app uses Next.js 16 with Turbopack. Always check `node_modules/next/dist/docs/` before writing Next.js code.
- User-specific reads/writes must stay server-side and verify ownership through Clerk user ID and the owned Neon profile.
- Do not trust client-provided user IDs, profile IDs, emails, or ownership fields.
- Account deletion depends on the signed Clerk `user.deleted` webhook in deployed environments. Set `CLERK_WEBHOOK_SIGNING_SECRET` and register the webhook endpoint.
- Historical migration scripts may mention Supabase as source data, but app runtime and E2E auth should not depend on Supabase packages or env vars.
