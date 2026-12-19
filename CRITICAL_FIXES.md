# Critical Fixes — Explained Simply

This document explains every change made for the **Critical (C1–C9)** findings
in `CODEBASE_AUDIT.md`. Same format as `HIGH_FIXES.md`: what was wrong, what
changed, why it matters, how to verify.

**Status at time of writing:** `npx tsc --noEmit`, `npm run lint`,
`npm test` (22 tests), and `npm run build` all pass.

**Two items still need you (not code):**
- **C1** — rotate every leaked key in Clerk / Google AI Studio / Groq / Supabase.
- **C6** — switch Clerk to live keys in production.
- **C5** also needs two things in the Supabase dashboard / SQL editor (below).

---

## C1 — Rotate exposed secrets (manual)

### What was wrong
`.env` holds a live Clerk secret key, Google API key, Groq API key, and the
Supabase database password. The file was never committed to git, but the values
were pasted into chat sessions, so they must be treated as compromised.

### What to do
1. **Clerk** — Dashboard → API Keys → rotate the secret key.
2. **Google AI Studio** — delete the leaked API key and create a new one.
3. **Groq** — delete the leaked key and create a new one.
4. **Supabase** — Project Settings → Database → reset the database password.
5. Update `.env` locally **and** the environment variables in Vercel.
6. Redeploy.

### How to verify
Old keys no longer work; the app still starts and can call Gemini/Groq/DB.

---

## C2 — `/api/enrich` was open to anyone

### What was wrong
`app/api/enrich/route.ts` had no login check and no rate limit. Any anonymous
script could call it in a loop and burn your Gemini quota.

### What changed
| File | Change |
|---|---|
| `app/api/enrich/route.ts` | Requires a signed-in Clerk user (`auth()` → 401 if missing). Rate-limited to 120 requests/minute per user (`lib/rateLimit.ts`, `lib/httpRateLimit.ts`). Input validated with `validateEnrichLabel`; invalid/oversize labels return a safe fallback icon instead of calling Gemini. The label is JSON-stringified into the prompt to avoid prompt injection via quotes. Gemini's JSON response (`icon`, `color`) is validated before use; bad responses also get a fallback. |

### How to verify
Call `/api/enrich` signed out → `401`. Sign in and call it more than 120 times
in a minute → `429` with `Retry-After`. Normal requests still return an icon.

---

## C3 — Database TLS certificate checks were disabled

### What was wrong
`lib/db.ts` set `rejectUnauthorized: false`, which disables TLS certificate
verification for the Postgres connection. That makes a network attacker able to
impersonate the database.

### What changed
`lib/db.ts` now sets `rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false"`.
Verification is **on by default**. The env var is only an explicit, documented
escape hatch for local diagnostics.

### How to verify
Deploy with the env var unset and confirm workspaces load. If the connection
fails with a certificate error, fix the connection string (`sslmode=require`)
instead of setting the env var to `false`.

---

## C4 — No rate limiting or validation on API routes

### What was wrong
`/api/generate`, `/api/feedback`, `/api/share/save`, and `/api/share/validate`
had no abuse controls. Feedback was fully anonymous and stored whatever was
sent; share saves accepted arbitrary payloads.

### What changed
| File | Change |
|---|---|
| `lib/rateLimit.ts` | **New.** Fixed-window in-memory limiter (`rateLimit(key, limit, windowMs)`) with a 10,000-key cap and periodic sweep, plus `getClientIp` and `resetRateLimits` (used by tests). |
| `lib/httpRateLimit.ts` | **New.** `tooManyRequests(result)` returns JSON `{ success:false, error }` with status `429` and a `Retry-After` header. |
| `lib/validation.ts` | **New.** Shared limits and validators for prompts, labels, feedback, and workspace payloads (see C7/C9). |
| `app/api/feedback/route.ts` | Uses Clerk auth when present (keyed by user id, else client IP). Limit: 5 submissions per 10 minutes. Message/email/rating validated; only validated values are stored. |
| `app/api/share/validate/route.ts` | IP rate limit of 120 requests/minute; malformed tokens (not 32 hex chars) get `404` without a database lookup. |
| `app/api/generate/route.ts`, `app/api/share/save/route.ts` | Limits described in C9 and C7. |

**Limitation:** the limiter is per server instance. A multi-instance deployment
needs a shared store (Upstash Redis / Vercel KV). It is still effective against
single-instance floods and casual abuse.

### How to verify
Exceed any limit → `429`. Submit empty feedback → `400`. Hit
`/api/share/validate?token=bad` → `404`.

---

## C5 — Supabase Realtime channels were open to the public

### What was wrong
`hooks/useWorkspaceSocket.ts` subscribed to `workspace-{id}` with the public
anon key and no auth or database policy. Anyone who knew (or guessed) a
workspace UUID could join the channel, read live diagram data, or broadcast
`node-delete` / `sync-timeline` to grief other users.

### What changed
| File | Change |
|---|---|
| `hooks/useWorkspaceSocket.ts` | Before subscribing, gets the Clerk session token (`useAuth().getToken`) and calls `await supabase.realtime.setAuth(token)`. Channels are opened with `config.private: true`. A 50-second timer refreshes the token while connected. Signed-out users (or `share` links viewed anonymously) skip Realtime with a warning instead of joining an unauthenticated channel. Presence is keyed by the Clerk user id. Cleanup now also stops the refresh timer. |
| `supabase/realtime_policies.sql` | **New.** RLS policies on `realtime.messages` (select + insert) allowing only the workspace owner (`Workspace.userId = jwt.sub`) or a non-expired direct invite (`WorkspaceShare.userId = jwt.sub`) on topic `workspace-{workspaceId}`. |

### Required setup (one-time, manual)
1. **Supabase Dashboard → Authentication → Third-Party Auth** → add **Clerk**
   and enter your Clerk issuer domain (e.g. `https://your-app.clerk.accounts.dev`).
   This makes Supabase accept Clerk session tokens for Realtime.
2. Open **SQL Editor** and run the contents of `supabase/realtime_policies.sql`.
3. **Vercel env:** keep `NEXT_PUBLIC_REALTIME_PRIVATE` unset (default = private).

**Escape hatch:** setting `NEXT_PUBLIC_REALTIME_PRIVATE=false` reverts to public
channels. That reopens the original problem; use it only if the Supabase setup
cannot be completed, and treat it as temporary.

### What is intentionally not covered
- Anonymous users on `/share/<token>` do not get live collaboration; they see
  the saved diagram and must refresh. This avoids issuing workspace data to
  unauthenticated clients.
- The policy allows any permitted member to send any broadcast event on that
  channel. Per-event role rules (e.g. only `COLLABORATOR` can delete) would
  require routing edits through server-authenticated endpoints; persisted saves
  are already permission-checked server-side.

### How to verify
- Signed-in owner opens two tabs on the same workspace → node moves/deletes
  sync.
- Expired invite / signed-out user → no subscription; console shows the warning.
- With the policies applied, a raw anon-key client that has not called
  `setAuth` with a Clerk token cannot join the private channel.

---

## C6 — Clerk test keys used in production (manual)

### What was wrong
Production uses Clerk `pk_test_...` / `sk_test_...` keys, which run Clerk in
development mode (dev-only banner, looser behavior, not intended for prod).

### What to do
In Clerk Dashboard create production keys (`pk_live_...` / `sk_live_...`), set
`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` in Vercel, add the
production domain in Clerk, and redeploy.

### How to verify
Sign-in page no longer shows the Clerk dev banner; sessions work on the live
domain.

---

## C7 — No payload limits on saved workspaces

### What was wrong
Both save paths stored whatever `code`/`nodes`/`edges` they received, so a
malicious or buggy client could push huge or malformed JSON into the database.
`actions/workspace.ts` also stored `JSON.stringify(...)` strings into JSON
columns, causing double encoding.

### What changed
| File | Change |
|---|---|
| `lib/validation.ts` | `validateWorkspacePayload`: `code` must be non-empty text ≤ 200,000 chars; `nodes`/`edges` must be arrays of plain objects, ≤ 500 nodes and ≤ 1,000 edges; combined JSON ≤ 1,000,000 chars. |
| `app/api/share/save/route.ts` | Validates the payload before saving; stores `nodes`/`edges` as JSON values directly (no manual `JSON.stringify`). Rate-limited per user/IP + workspace (90/min). |
| `actions/workspace.ts` (`saveArchitecture`) | Uses the same validator and returns `{ success:false, error }` on bad input. Stores `Prisma.InputJsonValue` objects instead of stringified JSON. |

### How to verify
Save a workspace normally. Posting `{ code: "" }` or over-limit arrays to
`/api/share/save` returns `400` with an error message. Existing workspaces load
(normalizers in the store/page still accept previously stringified data).

---

## C8 — `inviteUser` accepted `OWNER` (and arbitrary roles)

### What was wrong
`actions/share.ts` only blocked `OWNER` in one function; `inviteUser` passed the
caller-supplied role straight to the database. Any string other than `OWNER`
could slip through, and the ACL invariant "only the creator is OWNER" was not
enforced consistently.

### What changed
`actions/share.ts` now has `isShareableRole(role)` (only `COLLABORATOR` or
`READER`). `createShareLink`, `inviteUser`, and `updateShareRole` all reject
`OWNER` with a clear error and reject anything outside the allowlist.

### How to verify
Call the share actions with `OWNER` or an invalid string → `{ success:false, error }`;
valid collaborator/reader invites still work.

---

## C9 — Unbounded prompt input to Gemini

### What was wrong
`/api/generate` only checked that `text` was truthy; an attacker could send a
multi-megabyte prompt or an arbitrary `mode` string and burn tokens.

### What changed
| File | Change |
|---|---|
| `lib/validation.ts` | `validatePrompt`: must be a string, trimmed non-empty, ≤ 4,000 characters. |
| `app/api/generate/route.ts` | Validates the prompt with `validatePrompt`; rate-limited to 20 requests/minute per user. `mode` is checked against the known keys with `Object.hasOwn(MODE_RULES, requestedMode)` and falls back to `"balanced"`. Returns `429` via `tooManyRequests` when limited. |

### How to verify
Send an empty prompt → `400 "No text provided"`; send >4,000 chars → `400`;
send an unknown `mode` → request still works using the balanced rules; send
>20 requests in a minute → `429`.
