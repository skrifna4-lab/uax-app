import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Preferences } from '@capacitor/preferences';
import { PushNotifications } from '@capacitor/push-notifications';
import { isAuthenticated, registerPushDevice } from '../api';
import { routePath } from '../routes';
import { APP_VERSION } from '../updater';

interface UaxFirebasePlugin {
  isConfigured(): Promise<{ configured: boolean; projectId?: string | null; reason?: string }>;
  getTokenSafe(): Promise<{ ok: boolean; configured: boolean; token?: string; reason?: string }>;
}

const UaxFirebase = registerPlugin<UaxFirebasePlugin>('UaxFirebase');

const FCM_TOKEN_KEY = 'uax_fcm_token_v1';

let pushListenersBound = false;
let lastPlayedEventId = '';

async function saveFcmTokenLocally(token: string): Promise<void> {
  try {
    await Preferences.set({ key: FCM_TOKEN_KEY, value: token });
  } catch {}
  try {
    window.localStorage.setItem(FCM_TOKEN_KEY, token);
  } catch {}
}

export async function getSavedFcmToken(): Promise<string | null> {
  try {
    const { value } = await Preferences.get({ key: FCM_TOKEN_KEY });
    if (value) return value;
  } catch {}
  try {
    return window.localStorage.getItem(FCM_TOKEN_KEY);
  } catch {
    return null;
  }
}

async function syncTokenToBackend(token: string): Promise<boolean> {
  const clean = token.trim();
  if (!clean) return false;
  await saveFcmTokenLocally(clean);
  if (!(await isAuthenticated())) return false;
  try {
    const res = await registerPushDevice({
      fcmToken: clean,
      platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android',
      deviceLabel: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 80) : 'Android',
      appVersion: APP_VERSION,
    });
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

function playForegroundUrls(urls: string[]): void {
  const queue = urls.filter((u) => /^https?:\/\//i.test(u));
  if (queue.length === 0) return;

  const playNext = () => {
    const next = queue.shift();
    if (!next) return;
    try {
      const audio = new Audio(next);
      audio.onended = () => playNext();
      audio.onerror = () => playNext();
      void audio.play().catch(() => {});
    } catch {
      playNext();
    }
  };
  playNext();
}

function bindPushListeners(): void {
  if (pushListenersBound || !Capacitor.isNativePlatform()) return;
  pushListenersBound = true;

  try {
    void PushNotifications.addListener('registration', (token) => {
      if (token?.value) {
        void syncTokenToBackend(token.value);
      }
    });

    void PushNotifications.addListener('registrationError', (err) => {
      console.warn('[uax-push] registrationError:', err);
    });

    void PushNotifications.addListener('pushNotificationReceived', (notification) => {
      const data = (notification?.data || {}) as Record<string, string>;
      const eventId = data.eventId || '';
      if (eventId && eventId === lastPlayedEventId) return;
      lastPlayedEventId = eventId;

      if (notification.title || data.title) {
        window.dispatchEvent(
          new CustomEvent('uax:toast', {
            detail: `${data.title || notification.title}: ${data.body || notification.body || ''}`.trim(),
          })
        );
      }

      // En Android nativo UaxMessagingService ya reproduce audioUrl/audioUrls en MediaPlayer (USAGE_ALARM);
      // en web/iOS o si solo vino payload JS sin UaxMessagingService reproducimos fallback web Audio.
      if (Capacitor.getPlatform() !== 'android') {
        const urls: string[] = [];
        if (data.audioUrl) urls.push(data.audioUrl);
        else if (data.audioUrls) {
          try {
            const parsed = JSON.parse(data.audioUrls);
            if (Array.isArray(parsed)) urls.push(...parsed.map(String));
          } catch {}
        }
        playForegroundUrls(urls);
      }
    });

    void PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = (action?.notification?.data || {}) as Record<string, string>;
      const targetRoute = data.route;
      if (targetRoute && targetRoute.startsWith('/')) {
        window.location.href = routePath(targetRoute);
      }
    });
  } catch {
    // Ignorar en entornos sin Firebase nativo
  }
}

async function checkNativeFirebaseConfigured(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return true;
  try {
    const res = await UaxFirebase.isConfigured();
    return Boolean(res?.configured);
  } catch {
    return false;
  }
}

export async function initPushNotifications(forcePrompt = false): Promise<{
  granted: boolean;
  registered: boolean;
  token: string | null;
  firebaseConfigured?: boolean;
}> {
  if (!Capacitor.isNativePlatform()) {
    return { granted: false, registered: false, token: await getSavedFcmToken(), firebaseConfigured: true };
  }

  bindPushListeners();

  try {
    let status = await PushNotifications.checkPermissions();
    if (status.receive !== 'granted' && forcePrompt) {
      status = await PushNotifications.requestPermissions();
    }
    const granted = status.receive === 'granted';

    const firebaseReady = await checkNativeFirebaseConfigured();
    if (!firebaseReady) {
      console.warn(
        '[uax-push] Firebase Android no configurado (falta google-services.json para com.skrifna.uax); omitiendo registro FCM para evitar crash.'
      );
      return {
        granted,
        registered: false,
        token: await getSavedFcmToken(),
        firebaseConfigured: false,
      };
    }

    if (!granted) {
      return {
        granted: false,
        registered: false,
        token: await getSavedFcmToken(),
        firebaseConfigured: true,
      };
    }

    if (Capacitor.getPlatform() === 'android') {
      const tokenRes = await UaxFirebase.getTokenSafe();
      if (tokenRes?.ok && tokenRes.token) {
        await syncTokenToBackend(tokenRes.token);
        return { granted: true, registered: true, token: tokenRes.token, firebaseConfigured: true };
      }
      const saved = await getSavedFcmToken();
      if (saved) {
        await syncTokenToBackend(saved);
      }
      return {
        granted: true,
        registered: Boolean(saved),
        token: saved,
        firebaseConfigured: Boolean(tokenRes?.configured ?? true),
      };
    }

    await PushNotifications.register();
    const saved = await getSavedFcmToken();
    if (saved) {
      await syncTokenToBackend(saved);
    }
    return { granted: true, registered: Boolean(saved), token: saved, firebaseConfigured: true };
  } catch {
    return { granted: false, registered: false, token: await getSavedFcmToken(), firebaseConfigured: false };
  }
}

export async function syncPushRegistrationIfAuthenticated(): Promise<void> {
  if (!(await isAuthenticated())) return;
  const saved = await getSavedFcmToken();
  if (saved) {
    void syncTokenToBackend(saved);
  }
  if (Capacitor.isNativePlatform()) {
    void initPushNotifications(false);
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  let localOk = true;
  try {
    const result = await LocalNotifications.requestPermissions();
    localOk = result.display === 'granted';
  } catch {
    if (typeof Notification !== 'undefined' && Notification.requestPermission) {
      try {
        const perm = await Notification.requestPermission();
        localOk = perm === 'granted';
      } catch {
        localOk = true;
      }
    }
  }

  if (Capacitor.isNativePlatform()) {
    try {
      const pushRes = await initPushNotifications(true);
      if (pushRes.granted) return true;
    } catch {
      // No bloquear onboarding si google-services.json aún no fue añadido
    }
  }

  return localOk;
}
