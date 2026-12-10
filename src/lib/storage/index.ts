import { Preferences } from '@capacitor/preferences';

export interface UserProfile {
  firstName: string;
  lastName: string;
  name: string;
  voice: string;
  thinkingStyle: string;
  avatarDataUrl?: string;
}

export interface PlatformConnections {
  erp: boolean;
  moodle: boolean;
}

export interface UaxState {
  onboardingDone: boolean;
  permissionsGranted: boolean;
  profileDone: boolean;
  profile: UserProfile;
  connections: PlatformConnections;
  completedActivities: string[];
  submittedUrgent: boolean;
}

const STORAGE_KEY = 'uax_app_state_v1';

export const DEFAULT_STATE: UaxState = {
  onboardingDone: false,
  permissionsGranted: false,
  profileDone: false,
  profile: {
    firstName: 'Joseph Anthony',
    lastName: 'Quispe Condori',
    name: 'Joseph A.',
    voice: 'kumanta',
    thinkingStyle: 'analitico',
  },
  connections: {
    erp: false,
    moodle: false,
  },
  completedActivities: [],
  submittedUrgent: false,
};

async function readRaw(key: string): Promise<string | null> {
  try {
    const { value } = await Preferences.get({ key });
    if (value !== null) return value;
  } catch {
    // Fallback a localStorage en entorno web
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function writeRaw(key: string, value: string): Promise<void> {
  try {
    await Preferences.set({ key, value });
  } catch {
    // Ignorar si no está disponible
  }
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignorar si localStorage no está disponible
  }
}

export async function loadUaxState(): Promise<UaxState> {
  const raw = await readRaw(STORAGE_KEY);
  if (!raw) {
    return {
      ...DEFAULT_STATE,
      profile: { ...DEFAULT_STATE.profile },
      connections: { ...DEFAULT_STATE.connections },
    };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<UaxState>;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      profile: {
        ...DEFAULT_STATE.profile,
        ...(parsed.profile ?? {}),
      },
      connections: {
        ...DEFAULT_STATE.connections,
        ...(parsed.connections ?? {}),
      },
      completedActivities: Array.isArray(parsed.completedActivities) ? parsed.completedActivities : [],
    };
  } catch {
    return {
      ...DEFAULT_STATE,
      profile: { ...DEFAULT_STATE.profile },
      connections: { ...DEFAULT_STATE.connections },
    };
  }
}

export async function saveUaxState(patch: Partial<UaxState>): Promise<UaxState> {
  const current = await loadUaxState();
  const next: UaxState = {
    ...current,
    ...patch,
    profile: {
      ...current.profile,
      ...(patch.profile ?? {}),
    },
    connections: {
      ...current.connections,
      ...(patch.connections ?? {}),
    },
  };
  await writeRaw(STORAGE_KEY, JSON.stringify(next));
  return next;
}

export async function resetUaxState(): Promise<void> {
  try {
    await Preferences.remove({ key: STORAGE_KEY });
  } catch {
    // Ignorar
  }
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignorar
  }
}
