import type { PushAlertType, PushAlerts } from '../api/types';

export const DEFAULT_PUSH_ALERTS: Record<PushAlertType, boolean> = {
  mention: true,
  quote: true,
  quoted_update: true,
  reblog: true,
  favourite: true,
  follow: true,
  follow_request: true,
  status: true,
  poll: true,
  update: true,
  added_to_collection: true,
  collection_update: false,
  moderation_warning: true,
  severed_relationships: true,
  annual_report: false,
  'admin.sign_up': false,
  'admin.report': false,
};

export interface PushAlertDefinition {
  type: PushAlertType;
  label: string;
  description: string;
  group: 'activity' | 'system' | 'admin';
}

export const PUSH_ALERT_DEFINITIONS: PushAlertDefinition[] = [
  {
    type: 'mention',
    label: 'Mentions & private messages',
    description: 'When someone mentions you or sends a direct post',
    group: 'activity',
  },
  {
    type: 'quote',
    label: 'Quote posts',
    description: 'When someone quotes one of your posts',
    group: 'activity',
  },
  {
    type: 'quoted_update',
    label: 'Quoted post edits',
    description: 'When a post you quoted is edited',
    group: 'activity',
  },
  {
    type: 'reblog',
    label: 'Boosts',
    description: 'When someone boosts your post',
    group: 'activity',
  },
  {
    type: 'favourite',
    label: 'Favourites',
    description: 'When someone stars your post',
    group: 'activity',
  },
  {
    type: 'follow',
    label: 'New followers',
    description: 'When someone follows your account',
    group: 'activity',
  },
  {
    type: 'follow_request',
    label: 'Follow requests',
    description: 'When someone requests to follow your locked account',
    group: 'activity',
  },
  {
    type: 'status',
    label: 'Posts from notified accounts',
    description: 'New posts from people you turned post notifications on for',
    group: 'activity',
  },
  {
    type: 'poll',
    label: 'Poll results',
    description: 'When a poll you voted in or created finishes',
    group: 'activity',
  },
  {
    type: 'update',
    label: 'Boosted post edits',
    description: 'When a post you boosted is edited',
    group: 'activity',
  },
  {
    type: 'added_to_collection',
    label: 'Added to a collection',
    description: 'When someone invites or adds you to a curated collection',
    group: 'system',
  },
  {
    type: 'collection_update',
    label: 'Collection updates',
    description: 'When a collection you follow is updated',
    group: 'system',
  },
  {
    type: 'moderation_warning',
    label: 'Moderation notices',
    description: 'Official warnings or moderation notices from your server',
    group: 'system',
  },
  {
    type: 'severed_relationships',
    label: 'Severed relationships',
    description: 'When federation changes or domain blocks sever follows',
    group: 'system',
  },
  {
    type: 'annual_report',
    label: 'Annual report',
    description: 'When your yearly #Wrapstodon summary is ready',
    group: 'system',
  },
  {
    type: 'admin.sign_up',
    label: 'Admin: New sign-ups',
    description: 'Moderator alert when a new account registers on your server',
    group: 'admin',
  },
  {
    type: 'admin.report',
    label: 'Admin: New reports',
    description: 'Moderator alert when a report is filed on your server',
    group: 'admin',
  },
];

export function mergePushAlerts(serverAlerts?: PushAlerts | null): Record<PushAlertType, boolean> {
  return {
    ...DEFAULT_PUSH_ALERTS,
    ...(serverAlerts ?? {}),
  };
}

export function isBrowserPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return window.Notification.permission;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function extractPushKeys(sub: PushSubscription): {
  endpoint: string;
  keys: { p256dh: string; auth: string };
} {
  const json = typeof sub.toJSON === 'function' ? sub.toJSON() : {};
  const p256dh =
    json.keys?.p256dh ||
    arrayBufferToBase64Url(typeof sub.getKey === 'function' ? sub.getKey('p256dh') : null);
  const auth =
    json.keys?.auth ||
    arrayBufferToBase64Url(typeof sub.getKey === 'function' ? sub.getKey('auth') : null);
  if (!sub.endpoint || !p256dh || !auth) {
    throw new Error('Browser push subscription did not return encryption keys.');
  }
  return {
    endpoint: sub.endpoint,
    keys: { p256dh, auth },
  };
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!isBrowserPushSupported()) {
    throw new Error('Browser push notifications are not supported in this browser.');
  }
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  return reg;
}

export async function getExistingBrowserPushSubscription(): Promise<PushSubscription | null> {
  if (!isBrowserPushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  if (!reg) return null;
  return reg.pushManager.getSubscription();
}

export async function subscribeBrowserPush(vapidPublicKey: string): Promise<{
  endpoint: string;
  keys: { p256dh: string; auth: string };
}> {
  if (!isBrowserPushSupported()) {
    throw new Error('Browser push notifications require a browser with Service Worker and Push API support.');
  }
  const permission = await window.Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(
      permission === 'denied'
        ? 'Notification permission is blocked in your browser site settings.'
        : 'Notification permission was dismissed.',
    );
  }
  const reg = await registerPushServiceWorker();
  const existing = await reg.pushManager.getSubscription();
  if (existing) {
    return extractPushKeys(existing);
  }
  const keyBytes = urlBase64ToUint8Array(vapidPublicKey);
  const created = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes as unknown as BufferSource,
  });
  return extractPushKeys(created);
}

export async function unsubscribeBrowserPush(): Promise<void> {
  const existing = await getExistingBrowserPushSubscription();
  if (existing) {
    await existing.unsubscribe();
  }
}

export async function showLocalTestNotification(title: string, body: string): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    throw new Error('Browser notifications are not available.');
  }
  if (window.Notification.permission !== 'granted') {
    const perm = await window.Notification.requestPermission();
    if (perm !== 'granted') {
      throw new Error('Notification permission not granted.');
    }
  }
  if ('serviceWorker' in navigator) {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (reg?.showNotification) {
      await reg.showNotification(title, {
        body,
        icon: '/favicon.svg',
        badge: '/favicon.svg',
        tag: 'solarium-test-notification',
      });
      return;
    }
  }
  new window.Notification(title, { body, icon: '/favicon.svg' });
}
