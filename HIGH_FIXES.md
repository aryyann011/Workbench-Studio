# High Fixes — Explained Simply

This document explains every change made for the **High (H1–H5)** findings in
`CODEBASE_AUDIT.md`. Same format as `MEDIUM_FIXES.md`: what was wrong, what
changed, why it matters, how to check it.

**Status at time of writing:** `npx tsc --noEmit` passes and `npm run build`
passes. No database migration is required for these fixes.

---

## H1 — Share links were malformed

### What was wrong
Your `.env` contains:

```
NEXT_PUBLIC_APP_URL=workbench-studio.vercel.app
```

There is no `https://` at the front. Three places pasted that value in front of
`/share/<token>` with plain string concatenation, so the "copy link" button gave
people `workbench-studio.vercel.app/share/abc123` — which browsers treat as a
relative path or a search, not a website.

### What changed
| File | Change |
|---|---|
| `lib/appUrl.ts` | **New** helper. `getAppBaseUrl()` reads `NEXT_PUBLIC_APP_URL`, trims it, removes a trailing slash, and adds a scheme if one is missing. `https://` is used for normal hosts and `http://` for `localhost` / `127.0.0.1` / `[::1]`. If the variable is empty it falls back to the browser origin (client) or `VERCEL_URL` (server) or `http://localhost:3000`. `getShareUrl(token)` returns `${base}/share/${token}`. |
| `actions/share.ts` | `createShareLink` now returns `getShareUrl(share.shareToken)` instead of building the string by hand. If the token is somehow null it returns `null` instead of `"null/share/..."`. |
| `components/WorkspaceShare.tsx` | The "copy link" input uses `getShareUrl(activeShareToken)`. |
| `components/WorkspaceShare.tsx` | Bonus: removed two stray backticks (`` `` ``) that were literally rendering inside the Share button text. |

### Why it matters
The link works whether the env var includes a scheme or not, on localhost or in
production. That is what the copy button is for — it must produce a clickable URL.

### How to verify
Open a workspace → Share → create a Reader link → the input should show
`https://workbench-studio.vercel.app/share/<token>`; paste it in a new tab and
the shared page loads. Locally it should show `http://localhost:3000/share/...`.

---

## H2 — Permission logic existed twice (and could drift)

### What was wrong
`getAccessibleWorkspace` (owner → share token → direct invite → deny) was
copy-pasted in `actions/workspace.ts` and `actions/share.ts`. The two copies had
already drifted: one returned the string `'OWNER'`, the other used the Prisma
enum `WorkspaceRole.OWNER`. Fixing a permission rule in one place would silently
leave the other copy wrong — exactly the kind of bug that becomes an access
control hole later.

### What changed
| File | Change |
|---|---|
| `lib/workspaceAccess.ts` | **New** single implementation of `getAccessibleWorkspace`, plus an explicit `AccessResult` return type. It always returns `canEdit` (including on failures, as `false`), so callers cannot forget to handle it. All roles use the `WorkspaceRole` enum. |
| `actions/workspace.ts` | Deleted its 80-line copy. It now imports the shared function and exports a thin `async` wrapper, because a `"use server"` file must export async functions. `app/dashboard/[id]/page.tsx` keeps importing from `@/actions/workspace`, so no caller changed. |
| `actions/share.ts` | Deleted its duplicate. It was not imported anywhere; the shared helper is the only implementation now. |

### Why it matters
There is now one place where "can this person open/edit this workspace?" is
decided. A future rule change (for example, "expired invites are visible but
read-only") has exactly one location to change.

### How to verify
- Owner opens own workspace → can edit.
- Reader token opens share page → can view, cannot save.
- Collaborator token → can edit.
- Expired token → "Share link has expired".
- An unrelated signed-in user → "Access denied".

All of these now come from the same code path in `lib/workspaceAccess.ts`.

---

## H3 — Auto-save saved for viewers and on every open

### What was wrong
The dashboard auto-save effect had one guard: `workspaceId !== "new"`, plus
"has code" and "has nodes". It did **not** check `canEdit`, so a READER's browser
still POSTed a save every 2 seconds after any change; the server rejected it, and
the old code logged "permanently saved" anyway. It also fired on the very first
render after loading, so simply *opening* a workspace wrote to the database and
bumped `updatedAt` — which is why the dashboard ordering could change just from
viewing a file.

### What changed
| File | Change |
|---|---|
| `app/dashboard/[id]/page.tsx` | Added a `loadedSignatureRef` that stores `JSON.stringify({ code, nodes, edges })` of exactly what was loaded from the database (or reset to `null` when switching workspaces). |
| `app/dashboard/[id]/page.tsx` | Auto-save now requires `canEdit`. Readers never auto-save. |
| `app/dashboard/[id]/page.tsx` | Before scheduling a save it computes the current signature; if it equals the loaded signature, nothing changed, so it returns. Opening a workspace no longer writes. |
| `app/dashboard/[id]/page.tsx` | On success it updates the signature to the saved value, so one edit produces one save (not repeated saves of unchanged state). On rejection it logs the server error instead of claiming success. |
| `app/dashboard/[id]/page.tsx` | The manual Save dialog updates the signature on success too, so auto-save does not immediately save the same content again. |

### Why it matters
- Viewers cannot accidentally fire denied writes.
- `updatedAt` now only changes when someone really edits.
- Fewer unnecessary network writes and DB updates.
- No more misleading "permanently saved" log on failure.

### How to verify
1. Open a saved workspace as the owner and do nothing for 5 seconds. Its
   `updatedAt` must not change and no console auto-save log should appear.
2. Move a node → after ~2 seconds you should see one save, and `updatedAt`
   changes once.
3. Open the same workspace through a READER share link, edit the code, wait.
   No save request should be sent (Network tab), and no data should change.

---

## H4 — "Shared With Me" listed expired invites

### What was wrong
The dashboard query was `where: { userId }` only. Expired invites stayed in the
list forever, opening them led to "Share link has expired" / access denied, and
the list misrepresented what the user still had access to.

### What changed
| File | Change |
|---|---|
| `app/dashboard/page.tsx` | The shared-workspace query now filters: `OR: [{ expiresAt: null }, { expiresAt: { gt: now } }]` — permanent invites plus non-expired ones only. |

### Why it matters
The dashboard now matches the real permission state. No dead links.

### How to verify
Create an invite with `expiresInDays: 0` (or set `expiresAt` in the past in the
DB). It should not appear under "Shared With Me"; a future-dated invite should.

---

## H5 — Dashboard crashed if the database query failed

### What was wrong
`app/dashboard/page.tsx` is a Server Component that awaited two Prisma queries
with no `try/catch`. A transient database error (connection limit, network,
Supabase hiccup) threw during render and produced a full error page with no
context.

### What changed
| File | Change |
|---|---|
| `app/dashboard/page.tsx` | Both queries now run in `Promise.all` inside a `try/catch`. On failure the page still renders, with `workspaces`/`sharedWithMe` as empty arrays. |
| `app/dashboard/page.tsx` | A red banner explains "We couldn't load your workspaces right now. Please refresh the page." and the error is logged server-side. |

### Why it matters
A database blip degrades the dashboard instead of taking it down, and the user
gets an honest message plus an obvious recovery action. Also, running the two
queries in parallel makes the page slightly faster.

### How to verify
Temporarily set an invalid `DATABASE_URL` (or block network to the DB) and load
`/dashboard`. You should see the banner, not a crash page.

---

## Files touched

- `lib/appUrl.ts` (new)
- `lib/workspaceAccess.ts` (new)
- `actions/share.ts`
- `actions/workspace.ts`
- `components/WorkspaceShare.tsx`
- `app/dashboard/page.tsx`
- `app/dashboard/[id]/page.tsx`
- `CODEBASE_AUDIT.md`, `HIGH_FIXES.md`

## Verification performed

- `npx tsc --noEmit` — no type errors.
- `npm run build` — production build succeeds.
- Manual checks from the "How to verify" sections above are still recommended
  (they need a second browser / an expired invite / a DB failure).

## Deploy note

You no longer *need* to change `NEXT_PUBLIC_APP_URL`, because the helper adds
`https://` when missing. It is still worth setting it to the full
`https://workbench-studio.vercel.app` in Vercel for clarity and for any future
code that reads the variable directly.
