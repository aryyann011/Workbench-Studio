import { prisma } from '@/lib/db';
import { auth } from '@clerk/nextjs/server';
import { Workspace, WorkspaceRole } from '@prisma/client';

export type AccessResult = {
  success: boolean;
  workspace?: Workspace;
  role?: WorkspaceRole;
  canAccess: boolean;
  canEdit: boolean;
  error?: string;
};

/**
 * Single source of truth for "may this user open/edit this workspace?".
 * Order of checks: owner -> share token -> direct user invite.
 */
export async function getAccessibleWorkspace(
  workspaceId: string,
  shareToken?: string
): Promise<AccessResult> {
  try {
    const { userId } = await auth();

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId }
    });

    if (!workspace) {
      return { success: false, error: "Workspace not found", canAccess: false, canEdit: false };
    }

    if (workspace.userId === userId) {
      return {
        success: true,
        workspace,
        role: WorkspaceRole.OWNER,
        canAccess: true,
        canEdit: true
      };
    }

    if (shareToken) {
      const share = await prisma.workspaceShare.findUnique({
        where: { shareToken }
      });

      if (!share || share.workspaceId !== workspaceId) {
        return { success: false, error: "Invalid share link", canAccess: false, canEdit: false };
      }

      if (share.expiresAt && new Date() > share.expiresAt) {
        return { success: false, error: "Share link has expired", canAccess: false, canEdit: false };
      }

      return {
        success: true,
        workspace,
        role: share.role,
        canAccess: true,
        canEdit: share.role === WorkspaceRole.COLLABORATOR
      };
    }

    if (userId) {
      const share = await prisma.workspaceShare.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId
          }
        }
      });

      if (share && (!share.expiresAt || new Date() <= share.expiresAt)) {
        return {
          success: true,
          workspace,
          role: share.role,
          canAccess: true,
          canEdit: share.role === WorkspaceRole.COLLABORATOR
        };
      }
    }

    return {
      success: false,
      error: "Access denied",
      canAccess: false,
      canEdit: false
    };
  } catch (error) {
    console.error('Error accessing workspace:', error);
    return { success: false, error: "Failed to access workspace", canAccess: false, canEdit: false };
  }
}
