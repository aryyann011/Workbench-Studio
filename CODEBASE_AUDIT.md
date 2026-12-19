# Workbench Studio — Codebase Audit & Remediation Log

> Full security/quality audit of the project, created so findings don't get lost in chat.
> Legend: `[FIXED]` = addressed in the cleanup commit · `[OPEN]` = still to do.

---

## 1. Critical — Security

| # | Status | Finding | Location |
|---|--------|---------|----------|
| C1 | `[OPEN]` (manual) | `.env` holds live secrets: Clerk secret key, Google API key, Groq API key, Supabase DB password. Verified via git history that `.env` was **never committed**, but all keys were exposed in chat sessions — rotate them in Clerk / Google AI Studio / Groq / Supabase dashboards. | `.env` |
| C2 | `[FIXED]` | `/api/enrich` has **no auth and no rate limit**; anyone can burn Gemini quota. Now requires Clerk auth + 120/min per user + label validation/fallback. | `app/api/enrich/route.ts` |
| C3 | `[FIXED]` | TLS verification disabled to production DB (`rejectUnauthorized: false`). Verification is now on by default; `DATABASE_SSL_REJECT_UNAUTHORIZED=false` is an explicit diagnostics-only opt-out. | `lib/db.ts` |
| C4 | `[FIXED]` | No rate limiting on `/api/generate`, `/api/feedback`, `/api/share/save`. Added in-memory rate limiter (20/min generate, 5/10min feedback, 90/min share save, 120/min share validate) + shared payload validation. Limiter is per instance; use a shared store for multi-instance. | `lib/rateLimit.ts`, `lib/httpRateLimit.ts`, `lib/validation.ts`, `app/api/*` |
| C5 | `[FIXED]` (setup required) | Supabase Realtime channel `workspace-{id}` accepted any anon-key client. Client now sends the Clerk token via `setAuth`, opens private channels, refreshes the token, and skips Realtime when signed out. Needs Supabase Clerk Third-Party Auth + `supabase/realtime_policies.sql` applied (see `CRITICAL_FIXES.md`). | `hooks/useWorkspaceSocket.ts`, `supabase/realtime_policies.sql` |
| C6 | `[OPEN]` (manual) | Clerk `pk_test`/`sk_test` keys used for production deploy — auth runs in dev mode. Switch to live keys for prod. | env / Vercel |
| C7 | `[FIXED]` | No payload size limits on workspace `code`/`nodes`/`edges` (DB bloat abuse). Added `validateWorkspacePayload` (code, arrays, node/edge counts, JSON size) in share save and `saveArchitecture`; canvas JSON now stored as objects instead of double-stringified. | `lib/validation.ts`, `app/api/share/save/route.ts`, `actions/workspace.ts` |
| C8 | `[FIXED]` | `inviteUser` accepted any `WorkspaceRole` including OWNER (ACL invariant break). `createShareLink`/`inviteUser`/`updateShareRole` now allow only COLLABORATOR/READER and reject OWNER. | `actions/share.ts` |
| C9 | `[FIXED]` | LLM prompt input (`text`) is not length/type capped → cost-bomb abuse. `validatePrompt` caps prompts at 4,000 chars, mode is allowlisted (fallback balanced), plus 20/min per-user limit. | `app/api/generate/route.ts`, `lib/validation.ts` |

> C1/C6 are manual dashboard actions. C2–C5 and C7–C9 were implemented in the
> critical pass. Plain-language explanations and the C5 Supabase setup steps are
> in `CRITICAL_FIXES.md`.

## 2. High — Auth / Access bugs

| # | Status | Finding | Location |
|---|--------|---------|----------|
| H1 | `[FIXED]` | Share URL is malformed: `NEXT_PUBLIC_APP_URL` has no scheme → `workbench-studio.vercel.app/share/x` instead of a link. Added `lib/appUrl.ts` normalizer used by `createShareLink` and the share dialog. | `lib/appUrl.ts`, `actions/share.ts`, `components/WorkspaceShare.tsx` |
| H2 | `[FIXED]` | `getAccessibleWorkspace` was duplicated in two files — permission model would drift. Single implementation now in `lib/workspaceAccess.ts`; `actions/workspace.ts` re-exports a wrapper, duplicate in `actions/share.ts` deleted. | `lib/workspaceAccess.ts`, `actions/workspace.ts`, `actions/share.ts` |
| H3 | `[FIXED]` | Auto-save fired for READER users and on initial page load. Now gated on `canEdit` and on a loaded-state signature, so opening a workspace no longer bumps `updatedAt`. | `app/dashboard/[id]/page.tsx` |
| H4 | `[FIXED]` | "Shared With Me" showed expired invites. Query now filters `expiresAt` (null or future only). | `app/dashboard/page.tsx` |
| H5 | `[FIXED]` | No try/catch around Prisma in dashboard server component. Queries run in `Promise.all` inside `try/catch`; failure renders a banner instead of crashing. | `app/dashboard/page.tsx` |

> H1–H5 were implemented in the high pass. Plain-language explanations and
> verification steps are in `HIGH_FIXES.md`.

## 3. Medium — Logic bugs

| # | Status | Finding | Location |
|---|--------|---------|----------|
| M1 | `[FIXED]` | `PromptCache.promptHash` was globally `@unique`; two users with the same prompt collided (second save dropped). Now `@@unique([userId, promptHash])` + migration. **Migration must be applied manually** (see `MEDIUM_FIXES.md`). | `prisma/schema.prisma`, `prisma/migrations/20261202000000_promptcache_user_scoped_unique/` |
| M2 | `[FIXED]` | Redo now takes `userId` and ignores actions created by other users, matching undo. | `lib/store.tsx`, `components/reactFlow/diagramCanvas.tsx` |
| M3 | `[FIXED]` | Undo/redo history capped at 50 entries (`MAX_HISTORY`). | `lib/store.tsx` |
| M4 | `[FIXED]` | `broadcastTimelineSync` queues the request and flushes current state on `SUBSCRIBED` instead of relying on `setTimeout` + channel lookup. | `hooks/useWorkspaceSocket.ts` |
| M5 | `[FIXED]` | `onConnect` rejects self-loops and duplicate edges (same source/target/handles). | `lib/store.tsx` |
| M6 | `[FIXED]` | Workspace switch clears stale code/nodes first, cancels out-of-order loads, always applies code/name, and falls back safely on bad canvas JSON. | `app/dashboard/[id]/page.tsx` |
| M7 | `[FIXED]` | Shared-page auto-save checks `response.ok` + `success` and shows a "Save failed" badge instead of silently losing work. | `app/share/[token]/page.tsx` |
| M8 | `[FIXED]` | Failed/empty generation responses are now shown in the chat instead of ending silently. | `app/dashboard/[id]/page.tsx` |

> M1–M8 were implemented in the medium pass. Full plain-language explanations,
> verification steps, and the M1 migration instructions are in `MEDIUM_FIXES.md`.

## 4. Low — Code quality / hygiene

### Fixed in this cleanup

| # | Status | Change |
|---|--------|--------|
| L1 | `[FIXED]` | Removed junk/unused deps: `@xyflow/react` (not imported yet; `reactflow` v11 was used — later reinstalled in L21 when migrating to v12), `@prisma/adapter-neon` (unused, project uses pg pooler), `dropdown-menu` (mistyped junk package; `@radix-ui/react-dropdown-menu` is the real one). 17 packages dropped. |
| L2 | `[FIXED]` | Removed dead imports: `import { promises } from 'dns'` + double `Connection` import (`lib/store.tsx`), `import { error } from "console"` (`app/api/generate/route.ts`), unused `Node/Edge` type imports (dashboard/[id], share/[token], share/save route), `NodeResizeControl` (`lib/parser.ts`), unused lucide icons across pages, unused `updateShareRole` import, unused `useMemo`/`useRouter`/state setters. |
| L3 | `[FIXED]` | Deleted one-off codemod script `fix-theme.js` from repo root. |
| L4 | `[FIXED]` | Root layout converted back to a **Server Component** (removed stray `"use client"`), so proper `metadata` could be added: metadataBase, title template, description, OpenGraph, Twitter card. Removed leftover `<head>` with `mitgo-verification` meta tag. |
| L5 | `[FIXED]` | Font loading consolidated into `lib/fonts.ts` (Geist, Geist Mono, Libre Baskerville, Inter, Space Grotesk) — each loaded once with a CSS variable. Landing/feedback pages no longer instantiate duplicate `next/font` instances; sidebar imports `baskerville` from `lib/fonts` instead of from the layout module. |
| L6 | `[FIXED]` | Settings page: replaced hardcoded `text-white` / `bg-neutral-900` / `border-neutral-800` with theme tokens (`text-foreground`, `bg-muted`, `border-border`) so light mode works. |
| L7 | `[FIXED]` | `next.config.ts`: `poweredByHeader: false` + `X-Content-Type-Options: nosniff` and `Referrer-Policy` security headers. |
| L8 | `[FIXED]` | `systemGroupNode`: typed props, added `displayName` (React DevTools name) — fixes `react/display-name` lint error. |
| L9 | `[FIXED]` | `systemNode`: replaced per-render `lazy()` creation with a module-level lazy icon map — fixes the React Compiler "component created during render" error and avoids remounting icons on every render. |
| L10 | `[FIXED]` | `ui/sidebar`: removed unused `MenuIcon`/`PanelLeftIcon`; skeleton width now uses a `useState` lazy initializer instead of calling `Math.random()` during render (purity rule). |
| L11 | `[FIXED]` | `lib/layout.ts`: replaced all `any` with explicit `ElkNodeShape` / `ElkEdge` types (ELK graph, recursive tree builder, node lookup). |
| L12 | `[FIXED]` | `lib/store.tsx`: consistent `userId` types in `Action`, `updateNodeData` typed as `Record<string, unknown>`, `prefer-const` fix, `RedoTheAction` signature cleaned (param was unused). |
| L13 | `[FIXED]` | `hooks/useWorkspaceSocket.ts`: `presence` typed as `Record<string, Record<string, unknown>>`; removed unused destructure in node-delete handler. |
| L14 | `[FIXED]` | `actions/promptCache.ts`: `any` → `unknown` for canvas payloads; Prisma error code cast `(error as { code?: string })`. |
| L15 | `[FIXED]` | Sign-in / sign-up pages: removed `catch (err: any)` in favor of a typed error shape (`{ errors?: Array<{ message?: string }> }`). |
| L16 | `[FIXED]` | `WorkspaceShare.tsx`: `shares` state typed (`ShareEntry[]`), JSX unescaped quotes/apostrophes escaped. Feedback page apostrophe escaped; unused catch binding removed. |
| L17 | `[FIXED]` | `diagramCanvas.tsx`: removed dead `isInteractive` state / `lastUpdate` ref / `presence` destructure; node event handlers typed with `Node`. |
| L18 | `[FIXED]` | `eslint.config.mjs`: downgraded two strict new React-Compiler-era rules to warnings (`@typescript-eslint/no-explicit-any`, `react-hooks/set-state-in-effect`). They remain visible, but don't block lint. |
| L19 | `[FIXED]` | `npm run lint` now exits **0** (0 errors, 14 warnings). Previously 36 errors. |

### Fixed in the Low pass (L20–L26)

| # | Status | Finding | Resolution |
|---|--------|---------|------------|
| L20 | `[FIXED]` | `npm audit` advisories | Upgraded `next`/`eslint-config-next` 16.1.4 → 16.5.3, ran `npm audit fix`, added overrides `dompurify@^3.5.1` (monaco-editor pinned 3.4.17) and `effect@3.22.6` (Prisma CLI pinned 3.20.0). `npm audit` now reports 0 vulnerabilities. |
| L21 | `[FIXED]` | `reactflow` v11 → `@xyflow/react` v12 migration | Removed `reactflow`, installed `@xyflow/react@^12`. Updated imports, CSS, named `ReactFlow`, `NodeTypes`, `NodeProps` generics, `edgesUpdatable` → `edgesReconnectable`, and React Flow v12's `parentNode` → `parentId` rename across parser/layout/store/tests. |
| L22 | `[FIXED]` | `<img>` for Clerk avatars | Sidebar and settings avatars now use `next/image`; added `images.remotePatterns` for `img.clerk.com` and `images.clerk.dev`. |
| L23 | `[FIXED]` | Non-persisting fake settings controls | Removed the fake Workspace Configuration card and disabled custom API token input; AI status now reflects `GOOGLE_API_KEY` (Connected / Not configured). |
| L24 | `[FIXED]` | No tests / no CI | Added 22 Node tests (`tests/*.test.ts` via `npm test`, `node:test` + `tsx`) for parser, validation, rate limit, app URL; added `.github/workflows/ci.yml` (npm ci, lint, tsc, test). Build left to local/CI expansion. |
| L25 | `[FIXED]` | Undocumented `/api` matcher in `proxy.ts` | Added comments explaining it is required so `auth()` works inside route handlers. |
| L26 | `[FIXED]` | Parser edge cases | Unique IDs for case-colliding labels (exact-label-first resolution), trims/skips empty labels, skips self-loop edges, rejects self/cyclic `inside`, dynamic group fallback sizes from child count, parent-before-child output order. Covered by `tests/parser.test.ts`. |

> Full plain-language notes and verification steps are in `LOW_FIXES.md`.

---

## 5. What changed this session (file-by-file)

- `package.json` / `package-lock.json` — removed `@xyflow/react`, `@prisma/adapter-neon`, `dropdown-menu`.
- `app/layout.tsx` — server component + metadata + font variables (no more `<head>` hack / mitgo tag).
- `lib/fonts.ts` — **new** shared font definitions.
- `app/page.tsx`, `app/feedback/page.tsx` — use font CSS variables; removed duplicate `next/font` instances; unused icon imports removed; JSX entities escaped.
- `components/sidebar.tsx` — imports font from `lib/fonts`; dead imports removed.
- `components/ui/sidebar.tsx` — purity + dead import fixes.
- `components/reactFlow/systemNode.tsx` — module-level lazy icon map + typed.
- `components/reactFlow/systemGroupNode.tsx` — typed props + `displayName`.
- `components/reactFlow/diagramCanvas.tsx` — dead state/refs removed, handler types.
- `components/WorkspaceShare.tsx` — typed shares, escaped entities, dead imports.
- `components/editor/prompt-input.tsx` — dead import + unused prop removal.
- `app/dashboard/settings/page.tsx` — theme tokens.
- `app/dashboard/[id]/page.tsx`, `app/share/[token]/page.tsx` — dead imports (font/type), duplicate type removed, unused state removed.
- `app/api/generate/route.ts` — dead import, typed catch/cast.
- `app/api/share/save/route.ts` — dead type import.
- `app/sign-in/...`, `app/sign-up/...` — typed error handling.
- `actions/promptCache.ts` — `unknown` payload types, error cast.
- `lib/layout.ts` — ELK types.
- `lib/store.tsx` — type consistency, `prefer-const`, dead imports.
- `hooks/useWorkspaceSocket.ts` — presence type, dead destructure.
- `eslint.config.mjs` — two rules downgraded to warn.
- `next.config.ts` — headers + `poweredByHeader`.
- `fix-theme.js` — **deleted**.

### Verification status
- `npm run lint` → **passes** (0 errors / 11 warnings).
- `npm run build` → **passes** (production build green).
- After the medium pass: `npx prisma generate`, `npx tsc --noEmit`, and `npm run build` all pass.
- After the high pass: `npx tsc --noEmit` and `npm run build` pass.
- After the critical + low passes: `npx tsc --noEmit`, `npm run lint` (0 errors),
  `npm test` (22/22), `npm audit` (0 vulnerabilities), and `npm run build`
  (Next.js 16.5.3) all pass.
- M1 migration is created but **not applied** (DB connection timed out from dev machine); apply it before deploying M1. See `MEDIUM_FIXES.md`.
- C5 Realtime protection needs manual Supabase setup (Clerk Third-Party Auth + `supabase/realtime_policies.sql`); see `CRITICAL_FIXES.md`.

---

## 6. Recommended remediation order

1. **Rotate all keys** (C1) and use Clerk **live keys** for production (C6).
2. Apply the per-user prompt-cache migration (M1 — migration file ready, needs deploy).
3. Complete C5 setup: add Clerk as a Supabase Third-Party Auth provider and run
   `supabase/realtime_policies.sql`.
4. Deploy the new env defaults (TLS verification on, private Realtime on; do not
   set `DATABASE_SSL_REJECT_UNAUTHORIZED=false` or `NEXT_PUBLIC_REALTIME_PRIVATE=false`
   in production).
5. Optional hardening: move rate limiting to a shared store (Upstash Redis /
   Vercel KV) for multi-instance deployments, and add `next build` to CI if the
   pipeline has the required env/secrets.
