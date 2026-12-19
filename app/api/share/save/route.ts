import { prisma } from '@/lib/db';
import { auth } from '@clerk/nextjs/server';
import { Prisma } from '@prisma/client';
import { NextRequest, NextResponse } from 'next/server';
import { getClientIp, rateLimit } from '@/lib/rateLimit';
import { tooManyRequests } from '@/lib/httpRateLimit';
import { validateWorkspacePayload } from '@/lib/validation';

/**
 * POST /api/share/save
 * Allows collaborators to save changes to a shared workspace
 * Requires: workspaceId, shareToken (for public), code, nodes, edges
 */
export async function POST(request: NextRequest) {
  try {
    const { userId } = await auth();
    const body = await request.json();
    const { workspaceId, code, nodes, edges } = body ?? {};
    const shareToken =
      typeof body?.shareToken === 'string' && body.shareToken ? body.shareToken : undefined;

    if (typeof workspaceId !== 'string' || !workspaceId) {
      return NextResponse.json(
        { success: false, error: 'Missing required fields' },
        { status: 400 }
      );
    }

    const identity = userId
      ? `user:${userId}`
      : shareToken
        ? `token:${shareToken}`
        : `ip:${getClientIp(request)}`;

    const limit = rateLimit(`share-save:${identity}:${workspaceId}`, 90, 60_000);
    if (!limit.success) {
      return tooManyRequests(limit);
    }

    const payloadResult = validateWorkspacePayload({ code, nodes, edges });
    if (!payloadResult.ok) {
      return NextResponse.json(
        { success: false, error: payloadResult.error },
        { status: 400 }
      );
    }

    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId }
    });

    if (!workspace) {
      return NextResponse.json(
        { success: false, error: 'Workspace not found' },
        { status: 404 }
      );
    }

    // Check permissions
    let hasEditPermission = false;

    // Owner always has permission
    if (workspace.userId === userId) {
      hasEditPermission = true;
    } else if (shareToken) {
      // Check share token
      const share = await prisma.workspaceShare.findUnique({
        where: { shareToken }
      });

      if (share && share.workspaceId === workspaceId) {
        // Check if expired
        if (share.expiresAt && new Date() > share.expiresAt) {
          return NextResponse.json(
            { success: false, error: 'Share link has expired' },
            { status: 401 }
          );
        }

        hasEditPermission = share.role === 'COLLABORATOR';
      }
    } else if (userId) {
      // Check direct user invite
      const share = await prisma.workspaceShare.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId
          }
        }
      });

      if (share && (!share.expiresAt || new Date() <= share.expiresAt)) {
        hasEditPermission = share.role === 'COLLABORATOR';
      }
    }

    if (!hasEditPermission) {
      return NextResponse.json(
        { success: false, error: 'Edit permission denied' },
        { status: 403 }
      );
    }

    // Update workspace
    await prisma.workspace.update({
      where: { id: workspaceId },
      data: {
        code: payloadResult.value.code,
        canvas_nodes: payloadResult.value.nodes as Prisma.InputJsonValue,
        canvas_edges: payloadResult.value.edges as Prisma.InputJsonValue,
        updatedAt: new Date()
      }
    });

    return NextResponse.json({
      success: true,
      message: 'Workspace updated successfully'
    });
  } catch (error) {
    console.error('Error saving shared workspace:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to save changes' },
      { status: 500 }
    );
  }
}
