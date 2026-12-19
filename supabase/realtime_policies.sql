-- Realtime Authorization policies for Workbench Studio workspace channels.
--
-- PREREQUISITES (Supabase dashboard):
--   1. Authentication -> Third-Party Auth -> add Clerk (set your Clerk issuer domain,
--      e.g. https://your-app.clerk.accounts.dev). This lets Supabase accept Clerk
--      session tokens; the Clerk user id arrives in the JWT "sub" claim.
--   2. Run this file in the Supabase SQL Editor.
--   3. The client already opens channels as private channels and sends the Clerk
--      token via supabase.realtime.setAuth(token) (see hooks/useWorkspaceSocket.ts).
--
-- WHO GETS ACCESS:
--   - The workspace owner (Workspace.userId = JWT sub)
--   - Users with a non-expired direct invite (WorkspaceShare.userId = JWT sub)
--   Anonymous share-token visitors and signed-out users are denied by these policies.

alter table "realtime"."messages" enable row level security;

drop policy if exists "workbench_workspace_members_receive" on "realtime"."messages";
create policy "workbench_workspace_members_receive"
on "realtime"."messages"
for select
to authenticated
using (
  exists (
    select 1
    from "Workspace" w
    where realtime.topic() = 'workspace-' || w.id
      and w."userId" = (select auth.jwt() ->> 'sub')
  )
  or exists (
    select 1
    from "WorkspaceShare" s
    where realtime.topic() = 'workspace-' || s."workspaceId"
      and s."userId" = (select auth.jwt() ->> 'sub')
      and (s."expiresAt" is null or s."expiresAt" > now())
  )
);

drop policy if exists "workbench_workspace_members_send" on "realtime"."messages";
create policy "workbench_workspace_members_send"
on "realtime"."messages"
for insert
to authenticated
with check (
  exists (
    select 1
    from "Workspace" w
    where realtime.topic() = 'workspace-' || w.id
      and w."userId" = (select auth.jwt() ->> 'sub')
  )
  or exists (
    select 1
    from "WorkspaceShare" s
    where realtime.topic() = 'workspace-' || s."workspaceId"
      and s."userId" = (select auth.jwt() ->> 'sub')
      and (s."expiresAt" is null or s."expiresAt" > now())
  )
);

-- NOTE: Owners and collaborators can broadcast events on a channel they can access.
-- Per-event checks (e.g. only COLLABORATOR may send node-delete) would require
-- routing mutations through a server-authenticated endpoint; the save endpoints
-- already enforce edit permissions for persisted changes.
