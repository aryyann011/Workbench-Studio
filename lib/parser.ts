import type { Node, Edge, MarkerType } from '@xyflow/react';

const FALLBACK_CELL_WIDTH = 520;
const FALLBACK_CELL_HEIGHT = 200;
const FALLBACK_GROUP_PADDING = 80;
const ARROW_CLOSED = 'arrowclosed' as MarkerType;

function normalizeLabel(raw: string): string {
  return raw.trim();
}

function computeGroupSize(directChildCount: number) {
  const count = Math.max(1, directChildCount);
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  return {
    width: columns * FALLBACK_CELL_WIDTH + FALLBACK_GROUP_PADDING * 2,
    height: rows * FALLBACK_CELL_HEIGHT + FALLBACK_GROUP_PADDING * 2,
  };
}

export const parseCode = (input: string) => {
  const nodes: Node[] = [];
  const edges: Edge[] = [];
  const nodesById = new Map<string, Node>();
  const exactLabelToId = new Map<string, string>();
  const canonicalLabelToId = new Map<string, string>();
  const usedIds = new Set<string>();
  const existingEdgesId = new Set<string>();

  const getOrCreateNode = (rawLabel: string, column: number, row: number): Node | null => {
    const label = normalizeLabel(rawLabel);
    if (!label) return null;

    const existingId = exactLabelToId.get(label);
    if (existingId) return nodesById.get(existingId) ?? null;

    const canonical = label.toLowerCase();
    let id = canonical;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${canonical}-${suffix}`;
      suffix += 1;
    }

    usedIds.add(id);
    exactLabelToId.set(label, id);
    if (!canonicalLabelToId.has(canonical)) {
      canonicalLabelToId.set(canonical, id);
    }

    const node: Node = {
      id,
      type: 'system',
      position: { x: column * 200, y: row * 150 },
      data: { label },
    };
    nodesById.set(id, node);
    nodes.push(node);
    return node;
  };

  const resolveNodeId = (rawLabel: string): string | null => {
    const label = normalizeLabel(rawLabel);
    if (!label) return null;
    return exactLabelToId.get(label) ?? canonicalLabelToId.get(label.toLowerCase()) ?? null;
  };

  const wouldCreateCycle = (childId: string, parentId: string): boolean => {
    const seen = new Set<string>([parentId]);
    let current: string | undefined = nodesById.get(parentId)?.parentId ?? undefined;
    while (current) {
      if (current === childId) return true;
      if (seen.has(current)) return true;
      seen.add(current);
      current = nodesById.get(current)?.parentId ?? undefined;
    }
    return false;
  };

  const lines = input.split('\n');

  lines.forEach((line, index) => {
    const trimmedLine = line.trim();
    if (!trimmedLine) return;

    const nodeRegex = /\[(.*?)\]/g;
    const nodeMatches = [...trimmedLine.matchAll(nodeRegex)];

    nodeMatches.forEach((match, nodeIndex) => {
      getOrCreateNode(match[1], nodeIndex, index);
    });

    if (trimmedLine.includes('->')) {
      const parts = trimmedLine.split('->').map(part => part.trim());

      for (let i = 0; i < parts.length - 1; i++) {
        const sourceMatch = parts[i].match(/\[(.*?)\]/);
        const targetMatch = parts[i + 1].match(/\[(.*?)\]/);

        if (!sourceMatch || !targetMatch) continue;

        const sourceId = resolveNodeId(sourceMatch[1]);
        const targetId = resolveNodeId(targetMatch[1]);

        if (!sourceId || !targetId || sourceId === targetId) continue;

        const edgeId = `${sourceId}->${targetId}`.toLowerCase();
        if (existingEdgesId.has(edgeId)) continue;

        existingEdgesId.add(edgeId);
        edges.push({
          id: edgeId,
          source: sourceId,
          target: targetId,
          type: 'smoothstep',
          animated: false,
          markerEnd: {
            type: ARROW_CLOSED,
            width: 20,
            height: 20,
            color: '#94a3b8',
          },
          style: {
            strokeWidth: 2.5,
            stroke: '#94a3b8',
          },
        });
      }
    } else if (trimmedLine.includes('inside')) {
      const parts = trimmedLine.split('inside').map(part => part.trim());

      if (parts.length === 2) {
        const childMatch = parts[0].match(/\[(.*?)\]/);
        const parentMatch = parts[1].match(/\[(.*?)\]/);

        if (!childMatch || !parentMatch) return;

        const childId = resolveNodeId(childMatch[1]);
        const parentId = resolveNodeId(parentMatch[1]);

        if (!childId || !parentId || childId === parentId) return;

        const parentNode = nodesById.get(parentId);
        const childNode = nodesById.get(childId);
        if (!parentNode || !childNode) return;

        if (wouldCreateCycle(childId, parentId)) return;

        parentNode.type = 'group';
        parentNode.zIndex = 0;
        parentNode.draggable = true;

        childNode.parentId = parentId;
        childNode.extent = 'parent';
        childNode.zIndex = 10;
      }
    }
  });

  // Size groups from their direct children once all "inside" relations are known.
  const directChildCounts = new Map<string, number>();
  for (const node of nodes) {
    if (node.parentId) {
      directChildCounts.set(node.parentId, (directChildCounts.get(node.parentId) ?? 0) + 1);
    }
  }

  for (const node of nodes) {
    if (node.type !== 'group') continue;
    const size = computeGroupSize(directChildCounts.get(node.id) ?? 0);
    node.style = {
      backgroundColor: 'rgba(241, 245, 249, 0.05)',
      border: '2px dashed #64748b',
      width: size.width,
      height: size.height,
    };
  }

  // ReactFlow requires parent nodes to appear BEFORE their children in the array.
  const sortedNodes: Node[] = [];
  const emitted = new Set<string>();
  const remaining = [...nodes];

  while (remaining.length > 0) {
    let progressed = false;
    for (let i = 0; i < remaining.length; ) {
      const node = remaining[i];
      const parentId = node.parentId;
      if (!parentId || emitted.has(parentId)) {
        sortedNodes.push(node);
        emitted.add(node.id);
        remaining.splice(i, 1);
        progressed = true;
      } else {
        i += 1;
      }
    }
    if (!progressed) {
      sortedNodes.push(...remaining);
      break;
    }
  }

  return { nodes: sortedNodes, edges };
};
