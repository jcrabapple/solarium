import type { Account, Status, StatusContext } from '../api/types';
import { safeExternalUrl } from './html';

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

export interface RemoteStatusRef {
  host: string;
  remoteId: string;
  originalUrl: string;
}

export interface MergedRemoteContextResult {
  context: StatusContext;
  addedAncestors: number;
  addedDescendants: number;
  remoteStatusIds: string[];
  originHost: string;
}

export interface UnrolledThread {
  author: Account;
  posts: Status[];
  otherRepliesCount: number;
  estimatedMinutes: number;
}

export function normalizeStatusKey(status: Pick<Status, 'uri' | 'url' | 'id'>): string {
  const raw = (status.uri || status.url || status.id).trim();
  return raw.replace(/\/+$/, '').toLowerCase();
}

function normalizeAcctForHost(acct: string, host: string): string {
  const clean = acct.trim().replace(/^@/, '');
  if (!clean) return clean;
  return clean.includes('@') ? clean : `${clean}@${host}`;
}

function normalizeAccountForOrigin(account: Account, originHost: string): Account {
  return {
    ...account,
    acct: normalizeAcctForHost(account.acct || account.username, originHost),
  };
}

function sameAuthor(a: Account, b: Account): boolean {
  if (a.id && b.id && a.id === b.id) return true;
  if (a.url && b.url && a.url.replace(/\/+$/, '').toLowerCase() === b.url.replace(/\/+$/, '').toLowerCase()) {
    return true;
  }
  if (a.acct && b.acct && a.acct.toLowerCase() === b.acct.toLowerCase()) return true;
  return false;
}

/**
 * Extracts origin host + remote status ID when a status lives on a different Mastodon server
 * than the user's home instance.
 */
export function parseRemoteStatusRef(
  status: Pick<Status, 'url' | 'uri'>,
  homeInstance: string,
): RemoteStatusRef | null {
  const home = homeInstance.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const safeStatusUrl = safeExternalUrl(status.url);
  const safeStatusUri = safeExternalUrl(status.uri);
  const candidates = [safeStatusUrl, safeStatusUri].filter((u): u is string => Boolean(u));

  for (const raw of candidates) {
    try {
      const parsed = new URL(raw);
      const host = parsed.hostname.toLowerCase();
      if (!host || host === home) continue;

      const originalUrl = safeStatusUrl || raw;
      const parts = parsed.pathname.split('/').filter(Boolean);
      // Mastodon canonical URL: /@username/{id}
      if (parts.length >= 2 && parts[0].startsWith('@')) {
        const remoteId = parts[1];
        if (remoteId && /^[a-zA-Z0-9_-]+$/.test(remoteId)) {
          return { host, remoteId, originalUrl };
        }
      }
      // Mastodon ActivityPub URI: /users/{username}/statuses/{id}
      if (parts.length >= 4 && parts[0] === 'users' && parts[2] === 'statuses') {
        const remoteId = parts[3];
        if (remoteId && /^[a-zA-Z0-9_-]+$/.test(remoteId)) {
          return { host, remoteId, originalUrl };
        }
      }
      // Pleroma / Akkoma / GoToSocial fallback: /notice/{id} or /statuses/{id}
      if (parts.length >= 2 && (parts[0] === 'notice' || parts[0] === 'statuses')) {
        const remoteId = parts[1];
        if (remoteId && /^[a-zA-Z0-9_-]+$/.test(remoteId)) {
          return { host, remoteId, originalUrl };
        }
      }
    } catch {
      // ignore invalid URL
    }
  }
  return null;
}

export const MAX_REMOTE_CONTEXT_ANCESTORS = 200;
export const MAX_REMOTE_CONTEXT_DESCENDANTS = 500;

/**
 * Merges a remote server's `/context` response into the local server's thread context,
 * deduplicating by ActivityPub URI/URL and remapping parent IDs so newly discovered
 * remote replies attach to the exact right local or remote parent node.
 */
export function mergeRemoteContext(
  root: Status,
  localContext: StatusContext,
  remoteContext: StatusContext,
  originHost: string,
  remoteRootId?: string,
): MergedRemoteContextResult {
  const boundedRemoteAncestors = remoteContext.ancestors.slice(-MAX_REMOTE_CONTEXT_ANCESTORS);
  const boundedRemoteDescendants = remoteContext.descendants.slice(0, MAX_REMOTE_CONTEXT_DESCENDANTS);

  const localByUri = new Map<string, Status>();
  const seenIds = new Set<string>();
  const registerLocal = (st: Status) => {
    seenIds.add(st.id);
    localByUri.set(normalizeStatusKey(st), st);
    if (st.url) localByUri.set(st.url.trim().replace(/\/+$/, '').toLowerCase(), st);
  };

  registerLocal(root);
  for (const a of localContext.ancestors) registerLocal(a);
  for (const d of localContext.descendants) registerLocal(d);

  // Map remote server status IDs -> canonical IDs in our merged tree
  const remoteIdToCanonical = new Map<string, string>();
  if (remoteRootId) {
    remoteIdToCanonical.set(remoteRootId, root.id);
  }

  const allRemote = [...boundedRemoteAncestors, ...boundedRemoteDescendants];
  for (const st of allRemote) {
    if (remoteIdToCanonical.has(st.id)) continue;
    const match =
      localByUri.get(normalizeStatusKey(st)) ??
      (st.url ? localByUri.get(st.url.trim().replace(/\/+$/, '').toLowerCase()) : undefined);
    if (match) {
      remoteIdToCanonical.set(st.id, match.id);
    } else {
      remoteIdToCanonical.set(st.id, `remote:${originHost}:${st.id}`);
    }
  }

  const cloneRemote = (st: Status): Status => {
    const canonicalId = remoteIdToCanonical.get(st.id) ?? `remote:${originHost}:${st.id}`;
    const mappedParent = st.in_reply_to_id
      ? remoteIdToCanonical.get(st.in_reply_to_id) ?? st.in_reply_to_id
      : null;
    return {
      ...st,
      id: canonicalId,
      in_reply_to_id: mappedParent,
      account: normalizeAccountForOrigin(st.account, originHost),
      mentions: (st.mentions ?? []).map((m) => ({
        ...m,
        acct: normalizeAcctForHost(m.acct || m.username, originHost),
      })),
    };
  };

  const addedRemoteIds: string[] = [];
  const seenKeys = new Set<string>(localByUri.keys());

  const mergedAncestors = [...localContext.ancestors];
  let addedAncestors = 0;
  for (const a of boundedRemoteAncestors) {
    const key = normalizeStatusKey(a);
    const urlKey = a.url ? a.url.trim().replace(/\/+$/, '').toLowerCase() : null;
    const canonicalId = remoteIdToCanonical.get(a.id) ?? `remote:${originHost}:${a.id}`;
    if (seenKeys.has(key) || (urlKey && seenKeys.has(urlKey)) || seenIds.has(canonicalId)) continue;
    const normalized = cloneRemote(a);
    mergedAncestors.push(normalized);
    seenKeys.add(key);
    if (urlKey) seenKeys.add(urlKey);
    seenIds.add(normalized.id);
    addedRemoteIds.push(normalized.id);
    addedAncestors += 1;
  }
  mergedAncestors.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  const mergedDescendants = [...localContext.descendants];
  let addedDescendants = 0;
  for (const d of boundedRemoteDescendants) {
    const key = normalizeStatusKey(d);
    const urlKey = d.url ? d.url.trim().replace(/\/+$/, '').toLowerCase() : null;
    const canonicalId = remoteIdToCanonical.get(d.id) ?? `remote:${originHost}:${d.id}`;
    if (seenKeys.has(key) || (urlKey && seenKeys.has(urlKey)) || seenIds.has(canonicalId)) continue;
    const normalized = cloneRemote(d);
    mergedDescendants.push(normalized);
    seenKeys.add(key);
    if (urlKey) seenKeys.add(urlKey);
    seenIds.add(normalized.id);
    addedRemoteIds.push(normalized.id);
    addedDescendants += 1;
  }
  mergedDescendants.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  return {
    context: {
      ancestors: mergedAncestors,
      descendants: mergedDescendants,
    },
    addedAncestors,
    addedDescendants,
    remoteStatusIds: addedRemoteIds,
    originHost,
  };
}

/**
 * Extracts a clean, chronological self-thread by a single author for Reader/Unroll mode.
 * If the focused post is part of a same-author chain, unrolls that contiguous chain;
 * otherwise unrolls the root OP's contiguous thread.
 */
export function extractUnrolledThread(
  focused: Status,
  ancestors: Status[],
  descendants: Status[],
): UnrolledThread {
  const allPosts: Status[] = [...ancestors, focused, ...descendants];
  const byId = new Map<string, Status>();
  for (const st of allPosts) byId.set(st.id, st);

  const childrenByParent = new Map<string, Status[]>();
  for (const st of allPosts) {
    if (!st.in_reply_to_id || !byId.has(st.in_reply_to_id)) continue;
    const list = childrenByParent.get(st.in_reply_to_id) ?? [];
    list.push(st);
    childrenByParent.set(st.in_reply_to_id, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }

  // Walk upward from `focused` while the parent is by the same author
  let anchor = focused;
  const visitedUp = new Set<string>([anchor.id]);
  while (anchor.in_reply_to_id) {
    const parent = byId.get(anchor.in_reply_to_id);
    if (!parent || visitedUp.has(parent.id) || !sameAuthor(parent.account, anchor.account)) {
      break;
    }
    visitedUp.add(parent.id);
    anchor = parent;
  }

  // Collect chronological self-thread starting at `anchor` using an explicit stack
  // so deeply nested same-author chains cannot overflow the JS call stack.
  const collectSelfChain = (start: Status): Status[] => {
    const out: Status[] = [];
    const seen = new Set<string>();
    const stack: Status[] = [start];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (seen.has(node.id)) continue;
      seen.add(node.id);
      out.push(node);
      const kids = childrenByParent.get(node.id);
      if (!kids || kids.length === 0) continue;
      for (let i = kids.length - 1; i >= 0; i -= 1) {
        const kid = kids[i];
        if (!seen.has(kid.id) && sameAuthor(kid.account, start.account)) {
          stack.push(kid);
        }
      }
    }
    return out;
  };

  let chain = collectSelfChain(anchor);

  // If `focused` had no self-thread (length 1) and there's a root OP with a longer self-thread, unroll OP's thread
  const rootOp = ancestors[0];
  if (chain.length === 1 && rootOp && !sameAuthor(rootOp.account, focused.account)) {
    const opChain = collectSelfChain(rootOp);
    if (opChain.length > 1) {
      chain = opChain;
    }
  }

  const chainIds = new Set(chain.map((s) => s.id));
  const otherRepliesCount = allPosts.filter((s) => !chainIds.has(s.id)).length;

  const totalWords = chain.reduce((acc, st) => {
    const text = st.content.replace(/<[^>]+>/g, ' ').trim();
    return acc + (text ? text.split(/\s+/).length : 0);
  }, 0);
  const estimatedMinutes = Math.max(1, Math.round(totalWords / 200));

  return {
    author: chain[0]?.account ?? focused.account,
    posts: chain,
    otherRepliesCount,
    estimatedMinutes,
  };
}

const MAX_DESCENDANT_DEPTH = 100;

/**
 * Converts Mastodon's flat `context.descendants` array into a proper parent-child
 * conversation tree anchored at `root`, preserving chronological order among siblings.
 */
export function buildDescendantTree(root: Status, descendants: Status[]): ThreadNode[] {
  const byId = new Map<string, Status>();
  byId.set(root.id, root);
  const uniqueDescendants: Status[] = [];
  for (const st of descendants) {
    if (st.id === root.id || byId.has(st.id)) continue;
    byId.set(st.id, st);
    uniqueDescendants.push(st);
  }

  const childrenByParent = new Map<string, Status[]>();
  const addChild = (parentId: string, child: Status) => {
    const list = childrenByParent.get(parentId);
    if (list) list.push(child);
    else childrenByParent.set(parentId, [child]);
  };

  for (const st of uniqueDescendants) {
    const parentId =
      st.in_reply_to_id && st.in_reply_to_id !== st.id && byId.has(st.in_reply_to_id)
        ? st.in_reply_to_id
        : root.id;
    addChild(parentId, st);
  }

  // Sort siblings chronologically (oldest first)
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }

  const buildBranch = (
    parentStatus: Status,
    depth: number,
    visited: Set<string>,
    recursionDepth: number,
  ): ThreadNode[] => {
    if (recursionDepth >= MAX_DESCENDANT_DEPTH) return [];
    const kids = (childrenByParent.get(parentStatus.id) ?? []).filter(
      (child) => !visited.has(child.id),
    );
    const result: ThreadNode[] = [];
    for (let idx = 0; idx < kids.length; idx += 1) {
      const child = kids[idx];
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      const isSelfContinuation =
        kids.length === 1 && sameAuthor(child.account, parentStatus.account) && depth > 1;
      const nextDepth = isSelfContinuation ? depth : depth + 1;
      const subChildren = buildBranch(child, nextDepth, visited, recursionDepth + 1);
      const descendantCount = subChildren.reduce((acc, n) => acc + 1 + n.descendantCount, 0);
      result.push({
        status: child,
        parent: parentStatus,
        depth,
        isSelfContinuation,
        // Always show explicit parent cue when branching (>1 sibling) or nested below depth 1
        needsExplicitParentCue: depth > 1 || idx > 0 || kids.length > 1,
        descendantCount,
        children: subChildren,
      });
    }
    return result;
  };

  return buildBranch(root, 1, new Set([root.id]), 0);
}
