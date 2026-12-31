import type { IMastodonClient, RequestOptions } from './client';
import type { InstanceV2, MastodonCapabilities } from './types';

export function isGoToSocialInstance(instance?: InstanceV2 | null): boolean {
  if (!instance) return false;
  const source = instance.source_url?.toLowerCase() ?? '';
  const version = instance.version?.toLowerCase() ?? '';
  return source.includes('gotosocial') || version.includes('gotosocial');
}

function inferApiVersionFromSemver(version?: string): number {
  if (!version) return 1;
  const match = version.match(/(\d+)\.(\d+)/);
  if (!match) return 1;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  if (major >= 5) return 12;
  if (major === 4) {
    if (minor >= 6) return 10;
    if (minor >= 5) return 7;
    if (minor >= 4) return 4;
    if (minor >= 3) return 2;
  }
  return 1;
}

export interface DetectCapabilitiesOverrides {
  fullTextSearch?: boolean | null;
}

/**
 * Progressive capability detection driven by Mastodon's `api_versions.mastodon`
 * (API v12 = Mastodon 5.0, v10 = 4.6, v7 = 4.5, v4 = 4.4, v2 = 4.3).
 */
export function detectCapabilities(
  instance?: InstanceV2 | null,
  overrides?: DetectCapabilitiesOverrides,
): MastodonCapabilities {
  const apiVersion =
    instance?.api_versions?.mastodon ?? inferApiVersionFromSemver(instance?.version);

  const instanceSearchFlag =
    typeof instance?.configuration?.search?.enabled === 'boolean'
      ? instance.configuration.search.enabled
      : null;
  const fullTextSearch =
    overrides?.fullTextSearch !== undefined ? overrides.fullTextSearch : instanceSearchFlag;

  return {
    apiVersion,
    serverVersion: instance?.version ?? 'Unknown',
    isMastodon5: apiVersion >= 12,
    groupedNotifications: apiVersion >= 2,
    notificationRequests: apiVersion >= 2,
    quoteDisplay: apiVersion >= 4,
    quoteAuthoring: apiVersion >= 7,
    mediaRedraft: apiVersion >= 4,
    collections: apiVersion >= 10,
    oauthPromptCreate: apiVersion >= 12,
    accountState: apiVersion >= 12,
    timelineExclusions: apiVersion >= 12,
    translation: Boolean(instance?.configuration?.translation?.enabled),
    fullTextSearch,
    maxCharacters: instance?.configuration?.statuses?.max_characters ?? 500,
    charactersReservedPerUrl: instance?.configuration?.statuses?.characters_reserved_per_url ?? 23,
    maxMediaAttachments: instance?.configuration?.statuses?.max_media_attachments ?? 4,
    maxCollections: instance?.configuration?.collections?.max_collections ?? 10,
    maxItemsPerCollection: instance?.configuration?.collections?.max_items_per_collection ?? 25,
    maxPollOptions: instance?.configuration?.polls?.max_options ?? 4,
    minPollExpiration: instance?.configuration?.polls?.min_expiration ?? 300,
    maxPollExpiration: instance?.configuration?.polls?.max_expiration ?? 2629746,
    maxProfileFields: instance?.configuration?.accounts?.max_profile_fields ?? 4,
    vapidPublicKey: instance?.configuration?.vapid?.public_key ?? null,
  };
}

/**
 * Lightweight probe (modeled on Phanpy's `isSearchEnabled`) to determine whether
 * the current server & session support full-text post search via `/api/v2/search`.
 */
export async function probeFullTextSearch(
  client: Pick<IMastodonClient, 'isAuthenticated' | 'search'>,
  opts?: RequestOptions,
): Promise<boolean> {
  if (!client.isAuthenticated) {
    return false;
  }
  try {
    const res = await client.search('e', {
      type: 'statuses',
      limit: 1,
      signal: opts?.signal,
      timeoutMs: opts?.timeoutMs ?? 8000,
    });
    return Array.isArray(res.statuses) && res.statuses.length > 0;
  } catch {
    return false;
  }
}
