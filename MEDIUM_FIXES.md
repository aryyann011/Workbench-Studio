# Medium Fixes — Explained Simply

This document explains every change made for the **Medium (M1–M8)** findings in
`CODEBASE_AUDIT.md`. For each one you get: what was wrong, what changed, why it
matters, and how to check it. Code comments were avoided, so this file is the
reference.

**Status at time of writing:** `npx tsc --noEmit` passes, `npm run build` passes.
**One manual step remains:** apply the M1 database migration (see the end).

---

## M1 — Prompt cache was unique across the *whole app* instead of per user

### What was wrong
`PromptCache.promptHash` had `@unique` on it. A hash is derived only from the
prompt text, so if user A and user B typed the same sentence, both produced the
same hash. The second person's `create` hit the unique constraint, threw `P2002`,
and was silently reported as "already cached". Their generation was never saved
under their own account, so their cache never worked. The lookup also used
`findUnique({ where: { promptHash } })` and then checked `exactMatch.userId === userId`
*after* the fetch — a workaround, not a fix.

### What changed
| File | Change |
|---|---|
| `prisma/schema.prisma` | Removed `@unique` from `promptHash`. Removed the now-redundant `@@index([userId])` and `@@index([promptHash])`. Added `@@unique([userId, promptHash])`. |
| `prisma/migrations/20261202000000_promptcache_user_scoped_unique/migration.sql` | New migration: creates the table if it is missing, drops the old global unique index and the two single-column indexes, then adds a composite unique index `(userId, promptHash)`. |
| `actions/promptCache.ts` | Exact lookup is now `findUnique({ where: { userId_promptHash: { userId, promptHash } } })`, so the database itself enforces "one cached prompt per user". Removed the post-fetch `userId` comparison (no longer needed). |
| `actions/promptCache.ts` | Bonus bug in the same code: `canvas_nodes` / `canvas_edges` are `Json?` columns but were written with `JSON.stringify(...)`, storing a JSON *string inside* a JSON column (double encoding). They are now passed as objects and typed as `Prisma.InputJsonValue`. |

### Why it matters
- Each user gets their own cache. Same prompt, two accounts → two rows, two hits.
- The composite index starts with `userId`, so the existing "list this user's
  prompts" query still has an index. We did not lose performance.
- No more silent "saved" that didn't save.
- The JSON fix makes cache rows readable as JSON in the database instead of
  escaped strings.

### How to verify
1. Apply the migration (see bottom of this file).
2. Run the app, sign in as two different users, generate with the exact same
   prompt on both. In the DB you should see **two** rows with the same
   `promptHash` but different `userId`, and both users get a cache hit next time.
3. Duplicate save by the *same* user still returns `"Prompt already cached"`.

---

## M2 — Redo ignored which user made the change

### What was wrong
Undo checked `lastAction.userId !== userId` before reverting, but redo did not
have a `userId` parameter at all. In a shared workspace, pressing redo could
re-apply *another* user's action on your screen.

### What changed
| File | Change |
|---|---|
| `lib/store.tsx` | `RedoTheAction` now takes `userId: string \| null \| undefined` and returns early when `nextAction.userId !== userId`, mirroring undo exactly. |
| `components/reactFlow/diagramCanvas.tsx` | The redo handler calls `RedoTheAction(userId)` (the value was already available in that scope). |

### Why it matters
Undo and redo now follow the same ownership rule. You can only redo actions you
created yourself.

### How to verify
Two browsers on one workspace: user A moves node X, user B moves node Y. In
browser B, press redo — it must not move node X (that was A's action).

---

## M3 — Undo/redo history grew forever

### What was wrong
Every drag stored a `MOVE_NODE` entry in `past`, and nothing ever removed old
entries. After a long session (hundreds of drags) that array keeps full node
position data alive for the life of the tab — a slow memory leak, and undo could
travel back ridiculously far.

### What changed
| File | Change |
|---|---|
| `lib/store.tsx` | Added `const MAX_HISTORY = 50`. Every place that appends to `past` or `future` (`undo`, `redo`, `NodeMovementTracker`, `deleteNode`) now uses `.slice(-MAX_HISTORY)`, keeping only the newest 50 entries. |

### Why it matters
Bounded memory usage and predictable undo depth. 50 steps is more than enough
for diagram editing.

### How to verify
Drag a node 60 times, then click undo 60 times. It should stop changing after
the 50th undo (no crash, no freeze).

---

## M4 — Real-time "sync timeline" could silently do nothing

### What was wrong
After AI generation the page called `broadcastTimelineSync(workspaceId)` on a
`setTimeout(..., 100)`. That helper searched `supabase.getChannels()` for the
channel. If the channel had not finished subscribing yet, it found nothing and
returned — the sync message was simply lost. The 100 ms timer was a guess, so it
was a race that would fail at random (slow network = more failures).

### What changed
| File | Change |
|---|---|
| `hooks/useWorkspaceSocket.ts` | Added a module-level `workspaceChannels` map (workspace ID → live channel) and a `pendingTimelineSync` set. |
| `hooks/useWorkspaceSocket.ts` | `broadcastTimelineSync` now looks in the map. If the channel is not ready, it records the workspace in `pendingTimelineSync` instead of dropping the message. |
| `hooks/useWorkspaceSocket.ts` | On `SUBSCRIBED`, the channel is registered in the map, and if the workspace is pending we immediately send the **current** store state. On `CLOSED`/cleanup the map entry and pending flag are cleared. |
| `hooks/useWorkspaceSocket.ts` | `broadcastSync` (the connected-hook version) now reuses the same `sendTimelineState` helper. |

### Why it matters
No more lost broadcasts. If the channel is late, the newest state (not the stale
payload captured earlier) is sent as soon as it connects. Sending the *current*
state also avoids applying an outdated graph.

### How to verify
Throttle the network (Chrome DevTools → Network → Slow 3G), generate an
architecture immediately after opening a workspace, and check a second browser.
It should still receive the final diagram once subscription completes.

---

## M5 — Invalid and duplicate edges could be created

### What was wrong
`onConnect` passed the connection straight to React Flow's `addEdge` with no
checks. You could connect a node to itself, and you could add the same
source→target connection repeatedly (visually identical duplicate edges, data
bloat, confusing auto-save diffs).

### What changed
| File | Change |
|---|---|
| `lib/store.tsx` | `onConnect` now rejects: missing source/target, `source === target` (self-loop), and any existing edge with the same source, target, *and* handles (so genuine separate handles still work). |

### Why it matters
The canvas graph stays clean, which keeps parsing, layout, and saved payloads
small and predictable.

### How to verify
Try to drag a connection from a node back to itself — nothing appears. Try to
add the same connection twice — the second attempt is ignored.

---

## M6 — Switching workspaces could show the previous workspace's diagram

### What was wrong
The load effect only updated the store when **all** of `ws.code && ws.canvas_nodes
&& ws.canvas_edges` were truthy. A workspace with code but no canvas was skipped
entirely, and if a fetch was slow or failed, the previous workspace's code and
nodes stayed on screen. The graph was also applied through a
`setTimeout(..., 100)`, another guess.

### What changed
| File | Change |
|---|---|
| `app/dashboard/[id]/page.tsx` | The effect now clears state **first** on every workspace change: `setCode("")`, `SetTheGraph([], [])`, `setCanEdit(false)`, `setWorkspaceName("Untitled")`. |
| `app/dashboard/[id]/page.tsx` | Added a `cancelled` flag in the effect cleanup so a slow response for workspace A cannot overwrite workspace B after you navigate. |
| `app/dashboard/[id]/page.tsx` | Always applies `ws.code` and `ws.name`, even when the canvas is empty; the graph is applied only when there is at least one node or edge. |
| `app/dashboard/[id]/page.tsx` | Removed the `setTimeout` — the graph is applied directly. |
| `app/dashboard/[id]/page.tsx` | `JSON.parse` is wrapped in `try/catch`; corrupt saved canvas data falls back to the code view instead of throwing an unhandled rejection. |

### Why it matters
No cross-workspace data bleed, no "stale diagram while loading", and a workspace
that only has code still opens correctly. The cancellation flag also removes a
classic "fast clicking between workspaces" bug.

### How to verify
Open workspace A (with nodes), then quickly click workspace B from the sidebar.
You should briefly see an empty canvas, then B's content — never A's. Open a
workspace that was saved before canvas data existed; its code should load.

---

## M7 — Shared-workspace auto-save hid failures

### What was wrong
The collaborator save loop did `await fetch(...)` and never looked at the
response. If the server returned `403` (permission revoked), `401` (token
expired), or `500`, the UI showed nothing — edits were lost with no warning.

### What changed
| File | Change |
|---|---|
| `app/share/[token]/page.tsx` | Added `saveError` state. The response is parsed and checked: `!response.ok || !result?.success` sets the error message from the server (fallback: "Failed to save changes"). Network exceptions set the same message. A successful save clears it. |
| `app/share/[token]/page.tsx` | The header shows a red "Save failed" badge with the full message in its tooltip. |

### Why it matters
Collaborators immediately know their changes are not being saved (for example
after an invite expires), instead of silently losing work.

### How to verify
Open a share link as a collaborator, let it save successfully once, then revoke
or expire the share in the DB and edit the canvas. After ~3 seconds the red
"Save failed" badge should appear.

---

## M8 — A failed AI generation ended with no explanation

### What was wrong
`handleModeSelected` only handled the success case (`if (data.code)`). When
`/api/generate` returned `{ error: "Failed to generate architecture." }` with a
500, the spinner stopped and literally nothing was added to the chat. The user
assumed the app was broken.

### What changed
| File | Change |
|---|---|
| `app/dashboard/[id]/page.tsx` | After parsing the response, it now checks `!response.ok || data.error` first and posts the server's error message into the chat as an AI message. |
| `app/dashboard/[id]/page.tsx` | If the response is OK but has no `code`, it posts "The AI returned an empty design. Please try again." |

### Why it matters
Every failure path now produces a visible message, so users can retry instead of
staring at an unchanged screen.

### How to verify
Temporarily make both AI providers fail (e.g. set an invalid `GOOGLE_API_KEY`
and block network access to Groq), then generate. You should see "Failed to
generate architecture." in the chat.

---

## Files touched

- `prisma/schema.prisma`
- `prisma/migrations/20261202000000_promptcache_user_scoped_unique/migration.sql` (new)
- `actions/promptCache.ts`
- `lib/store.tsx`
- `components/reactFlow/diagramCanvas.tsx`
- `hooks/useWorkspaceSocket.ts`
- `app/dashboard/[id]/page.tsx`
- `app/share/[token]/page.tsx`
- `CODEBASE_AUDIT.md`, `MEDIUM_FIXES.md`

## Verification performed

- `npx prisma generate` — regenerated client with the composite unique key.
- `npx tsc --noEmit` — no type errors.
- `npm run build` — production build succeeds (all routes compiled).
- Manual checks still worth doing before deploy: the "How to verify" sections
  above (they need two browsers / real users).

---

## The one manual step: apply the migration

The migration file is ready, but it was **not applied** from this machine because
`prisma migrate status` timed out connecting to your database (the same TLS/ISP
issue that `lib/db.ts` currently works around). Choose one:

**Option A — Prisma (recommended, records it in `_prisma_migrations`):**
```powershell
npx prisma migrate deploy
```
It uses `DIRECT_URL` from `prisma.config.ts`.

**Option B — Supabase SQL Editor (if Prisma can't reach the DB):**
1. Open the Supabase dashboard → SQL Editor.
2. Paste the contents of
   `prisma/migrations/20261202000000_promptcache_user_scoped_unique/migration.sql`
   and run it.
3. Tell Prisma the migration is already applied so future migrations don't retry:
```powershell
npx prisma migrate resolve --applied 20261202000000_promptcache_user_scoped_unique
```

**Rollback (only if needed):**
```sql
DROP INDEX IF EXISTS "PromptCache_userId_promptHash_key";
CREATE UNIQUE INDEX "PromptCache_promptHash_key" ON "PromptCache"("promptHash");
```
Note: the rollback will fail if two users already share a prompt hash by then.
