# Low Fixes — Explained Simply

This document explains every change made for the **Low (L20–L26)** findings in
`CODEBASE_AUDIT.md`. Same format as the other fix docs: what was wrong, what
changed, why it matters, how to verify.

**Status at time of writing:** `npx tsc --noEmit`, `npm run lint` (0 errors),
`npm test` (22 tests), `npm audit` (0 vulnerabilities), and `npm run build` all
pass.

---

## L20 — Vulnerable dependencies

### What was wrong
`npm audit` reported 24+ advisories, including a **critical** Next.js batch
(self-hosted RCE/DoS/cache issues) plus high issues in `dompurify` (via
`monaco-editor`) and `effect` (via Prisma CLI).

### What changed
- Ran `npm audit fix` to pull safe transitive updates.
- Upgraded **`next` 16.1.4 → 16.5.3** and **`eslint-config-next` → 16.5.3**
  (same major; fixes the Next.js advisories and its bundled `postcss`/`sharp`).
- Added `overrides` in `package.json`:
  - `dompurify: ^3.5.1` — `monaco-editor@0.58.0` pins the vulnerable `3.4.17`
    exactly, so an override is the only non-breaking way to get the fix.
  - `effect: 3.22.6` — `@prisma/config` pins `3.20.0`; `3.22.6` is the patched
    release on the same 3.x line. `npx prisma generate` was re-run and works.

### How to verify
`npm audit` → `found 0 vulnerabilities`. `npm ci` + `prisma generate` + build
still succeed.

**Note:** `package.json` uses exact versions for `next`; keep it updated with
`npm install next@latest eslint-config-next@latest` when advisories appear.

---

## L21 — Two React Flow generations (`reactflow` v11 → `@xyflow/react` v12)

### What was wrong
`reactflow` v11 is the old package name and is no longer actively developed;
the current package is `@xyflow/react` v12. Keeping v11 means missing fixes and
fighting imports/docs that all reference v12.

### What changed
| File | Change |
|---|---|
| `package.json` | Removed `reactflow`; installed `@xyflow/react@^12`. |
| `lib/store.tsx`, `lib/layout.ts`, `actions/workspace.ts` | Imports switched to `@xyflow/react` (type imports where only types are used). |
| `lib/parser.ts` | Type-only import from `@xyflow/react`; arrow marker uses `'arrowclosed' as MarkerType` (no runtime dependency, so parser tests run in plain Node). |
| `components/reactFlow/diagramCanvas.tsx` | Named `ReactFlow` import (v12 has no default export), CSS import `@xyflow/react/dist/style.css`, `NodeTypes` typing, and `edgesUpdatable` → `edgesReconnectable` (renamed in v12). Node drag callbacks typed with the DOM event union v12 passes (`MouseEvent \| TouchEvent`). |
| `components/reactFlow/systemNode.tsx` | Typed `NodeProps<Node<SystemNodeData, 'system'>>` since v12 types `data` as `unknown` by default. |
| `components/reactFlow/systemGroupNode.tsx` | Added index signature so its data satisfies v12's node data constraint. |
| `lib/parser.ts`, `lib/layout.ts`, `lib/store.tsx`, tests | React Flow v12 renamed `parentNode` → `parentId` on nodes; all references updated (ELK grouping, generated-graph merge, parser, tests). |

### How to verify
`npm run build` passes. In the app: open a workspace, drag nodes, connect two
nodes, expand an AI group (`inside`), run Generate, and confirm the canvas and
group layout behave the same.

---

## L22 — Raw `<img>` tags for Clerk avatars

### What was wrong
`components/sidebar.tsx` and `app/dashboard/settings/page.tsx` used plain
`<img>` for Clerk profile images. That bypasses Next.js image optimization and
triggers `@next/next/no-img-element` hints.

### What changed
- Replaced both avatars (sidebar collapsed + expanded, settings) with
  `next/image`, with explicit `width`/`height` matching the existing CSS sizes.
- `next.config.ts` gained `images.remotePatterns` for `img.clerk.com` and
  `images.clerk.dev` (Clerk's avatar hosts). Without this, `next/image` refuses
  remote URLs.

### How to verify
Sidebar shows your avatar when expanded and collapsed; settings shows the
larger avatar; no console errors about image hostnames.

---

## L23 — Fake settings controls

### What was wrong
The Settings page showed dropdowns (layout engine, theme, export resolution,
auto-save delay) and a disabled "Custom API Token" input that were never wired
to anything. The Gemini section always said "Connected" regardless of
configuration — misleading.

### What changed
- Removed the entire non-persisting **Workspace Configuration** card and the
  disabled custom API key input, plus the unused `Sliders` import and an old
  commented-out block.
- The Gemini card now reflects the real server config:
  `isAiConfigured = Boolean(process.env.GOOGLE_API_KEY)` → shows **Connected**
  or **Not configured**, with a note that the key is server-managed.
- Page description updated to match what the page actually shows.

### How to verify
Settings only shows real information. With `GOOGLE_API_KEY` set, the badge says
Connected; remove it and restart → Not configured.

---

## L24 — No tests and no CI

### What was wrong
There was no test suite and no CI workflow, so regressions were only caught by
manual checking.

### What changed
- Added `tests/` using Node's built-in test runner with `tsx`:
  - `tests/parser.test.ts` — parsing, case-colliding IDs, self-loops, self/cyclic
    `inside`, parent-before-child ordering, dynamic group sizing.
  - `tests/validation.test.ts` — prompt/label/feedback/workspace payload limits.
  - `tests/rateLimit.test.ts` — allow/block, independent keys, window reset,
    client IP parsing.
  - `tests/appUrl.test.ts` — scheme normalization, trailing slashes, localhost
    HTTP, Vercel fallback, share URLs.
- `package.json`: `"test": "node --import tsx --test tests/*.test.ts"`.
- `.github/workflows/ci.yml`: on pushes to `main` and PRs, installs with
  `npm ci`, then runs `npm run lint`, `npx tsc --noEmit`, and `npm test` with
  dummy database env vars. The production build is intentionally left out of CI
  (it needs Clerk/app env and is verified locally); add it later if desired.

### How to verify
`npm test` → 22 passing tests. Push a branch/PR to see the CI check run.

---

## L25 — Undocumented required `/api` matcher in `proxy.ts`

### What was wrong
`proxy.ts` includes `'/(api|trpc)(.*)'` in the middleware matcher. It looks
redundant, but Clerk's `auth()` inside API route handlers only works because
this middleware runs on those routes. Someone "cleaning up" the matcher would
silently break auth in API routes.

### What changed
Added comments in `proxy.ts` explaining that the `/api` matcher runs Clerk
middleware so `auth()` works in route handlers and must not be removed.

### How to verify
No behavior change. Route handler auth (e.g. `/api/enrich` returning 401 when
signed out) keeps working.

---

## L26 — Parser edge cases

### What was wrong
`lib/parser.ts` had several issues:
- Labels were lowercased and used directly as React Flow IDs. Two differently
  capitalized labels (`[Cache]` and `[cache]`) produced duplicate IDs, corrupting
  the graph; edges couldn't reliably target the right node.
- Empty/whitespace labels created broken nodes/edges.
- `[A] inside [A]` set a node as its own parent, and `A inside B` + `B inside A`
  created a parent cycle — both break React Flow rendering.
- Self-loop edges (`[A] -> [A]`) were added.
- Every group got a fixed 400×400 fallback box; with many children the content
  overflowed.

### What changed
| Behavior | New implementation |
|---|---|
| Label normalization | Labels are trimmed; empty labels are ignored. |
| Unique IDs | IDs start from the lowercased label; on collision a suffix is added (`cache`, `cache-2`, …). Exact label lookup is tried first when resolving edges and `inside` references, with a case-insensitive canonical fallback. |
| Self-loops | `[A] -> [A]` edges are skipped. |
| Self/cyclic `inside` | `[A] inside [A]` is ignored; a candidate parent-child link is rejected if it would create a cycle (walks existing ancestors before assigning). |
| Group sizes | Group fallback width/height are computed from the number of direct children (grid cells + padding), so larger groups get larger boxes. |
| Ordering | Output is produced parent-before-child by repeatedly emitting nodes whose parent is absent or already emitted, rather than the previous "all groups, then all children, then standalone" split. |

### How to verify
`npm test` covers all of the above (`tests/parser.test.ts`). In the app, try
`[Cache] -> [cache]`, `[A] inside [A]`, `[A] inside [B]\n[B] inside [A]`,
`[A] -> [A]`, and a group with 6+ children inside.
