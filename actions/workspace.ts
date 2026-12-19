"use server"

import { prisma } from '../lib/db';
import { auth } from '@clerk/nextjs/server';
import { revalidatePath } from 'next/cache';
import type { Edge, Node } from '@xyflow/react';
import { Prisma } from '@prisma/client';
import { getAccessibleWorkspace as getAccessibleWorkspaceInternal } from '../lib/workspaceAccess';
import { validateWorkspacePayload } from '../lib/validation';


export async function getWorkspace(id: string) {
  const { userId } = await auth();
  if (!userId) return null;

  try {
    return await prisma.workspace.findUnique({
      where: { id: id, userId: userId }
    });
  } catch (error) {
    return null;
  }
}


export async function getAccessibleWorkspace(
  workspaceId: string,
  shareToken?: string
) {
  return getAccessibleWorkspaceInternal(workspaceId, shareToken);
}

export async function deleteArchitecture(Id : string){
  try {
    const {userId} = await auth();
    if(!userId) return { success : false, error : "Unauthorized"};

    await prisma.workspace.deleteMany({
      where: {
        id: Id,
        userId : userId
      }
    });
    revalidatePath("/dashboard")

    return {success : true}
  } catch (error) {
    return {success : false,  error : "failed to delete the file"}
  }
}

export async function saveArchitecture(code: string, nodes : Node[], edges : Edge[], existingId?: string, shareToken?: string, name?: string) {
  try {
    const { userId } = await auth();
    if (!userId) return { success: false, error: "Unauthorized" };

    const payloadResult = validateWorkspacePayload({ code, nodes, edges });
    if (!payloadResult.ok) {
      return { success: false, error: payloadResult.error };
    }
    const payload = payloadResult.value;

    if (existingId && existingId !== "new") {
      const workspace = await prisma.workspace.findUnique({
        where: { id: existingId }
      });

      if (!workspace) {
        return { success: false, error: "Workspace not found" };
      }

      const isOwner = workspace.userId === userId;
      
      let canEdit = isOwner;

      if (!isOwner && shareToken) {
        const share = await prisma.workspaceShare.findUnique({
          where: { shareToken }
        });
        canEdit = share?.role === 'COLLABORATOR' && (!share.expiresAt || new Date() <= share.expiresAt);
      } else if (!isOwner && userId) {
        const share = await prisma.workspaceShare.findUnique({
          where: {
            workspaceId_userId: {
              workspaceId: existingId,
              userId
            }
          }
        });
        canEdit = share?.role === 'COLLABORATOR' && (!share.expiresAt || new Date() <= share.expiresAt);
      }

      if (!canEdit) {
        return { success: false, error: "Edit permission denied" };
      }

      await prisma.workspace.update({
        where: { id: existingId },
        data: { 
          code: payload.code,
          canvas_nodes: payload.nodes as Prisma.InputJsonValue,
          canvas_edges: payload.edges as Prisma.InputJsonValue,
          updatedAt: new Date(),
          ...(name ? { name } : {})
        },
      });
      return { success: true, id: existingId };
    }
    
    const newWorkspace = await prisma.workspace.create({
      data: {
        userId: userId,
        code: payload.code,
        canvas_nodes: payload.nodes as Prisma.InputJsonValue,
        canvas_edges: payload.edges as Prisma.InputJsonValue,
        ...(name ? { name } : {})
      }
    });
    return { success: true, id: newWorkspace.id };

  } catch (error) {
    return { success: false, error: "Failed to save architecture" };
  }
}