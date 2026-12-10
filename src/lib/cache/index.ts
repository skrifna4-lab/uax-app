import { Network } from '@capacitor/network';

export * from '../db/uax-db';

export interface NetworkInfo {
  connected: boolean;
  connectionType: string;
}

export async function getNetworkStatus(): Promise<NetworkInfo> {
  try {
    const status = await Network.getStatus();
    return {
      connected: status.connected,
      connectionType: status.connectionType,
    };
  } catch {
    return {
      connected: typeof navigator !== 'undefined' ? navigator.onLine : true,
      connectionType: 'unknown',
    };
  }
}
