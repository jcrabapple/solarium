import type { Status } from '../api/types';

export interface ThreadNode {
  status: Status;
  parent: Status | null;
  /** Logical nesting depth starting at 1 for direct replies to the focused post */
  depth: number;
  /** True when the same author continues a single-child chain (no extra indent needed) */
  isSelfContinuation: boolean;
  /** True when this reply's parent is NOT the immediately preceding visible post in flat order */
  needsExplicitParentCue: boolean;
  descendantCount: number;
  children: ThreadNode[];
}

/**
 * Converts Mastodon's flat `context.descendants` array into a proper parent-child
 * conversation tree anchored at `root`, preserving chronological order among siblings.
 */
export function buildDescendantTree(root: Status, descendants: Status[]): ThreadNode[] {
  const byId = new Map<string, Status>();
  byId.set(root.id, root);
  for (const st of descendants) {
    byId.set(st.id, st);
  }

  const childrenByParent = new Map<string, Status[]>();
  const addChild = (parentId: string, child: Status) => {
    const list = childrenByParent.get(parentId);
    if (list) list.push(child);
    else childrenByParent.set(parentId, [child]);
  };

  for (const st of descendants) {
    const parentId =
      st.in_reply_to_id && byId.has(st.in_reply_to_id) ? st.in_reply_to_id : root.id;
    addChild(parentId, st);
  }

  // Sort siblings chronologically (oldest first)
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }

  const buildBranch = (parentStatus: Status, depth: number): ThreadNode[] => {
    const kids = childrenByParent.get(parentStatus.id) ?? [];
    return kids.map((child, idx) => {
      const isSelfContinuation =
        kids.length === 1 && child.account.id === parentStatus.account.id && depth > 1;
      const nextDepth = isSelfContinuation ? depth : depth + 1;
      const subChildren = buildBranch(child, nextDepth);
      const descendantCount = subChildren.reduce((acc, n) => acc + 1 + n.descendantCount, 0);
      return {
        status: child,
        parent: parentStatus,
        depth,
        isSelfContinuation,
        // Always show explicit parent cue when branching (>1 sibling) or nested below depth 1
        needsExplicitParentCue: depth > 1 || idx > 0 || kids.length > 1,
        descendantCount,
        children: subChildren,
      };
    });
  };

  return buildBranch(root, 1);
}
