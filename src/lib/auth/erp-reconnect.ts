import { authConnectErp, authMe, clearErpLocalCache } from '../api';
import { startErpWebViewAuth } from './erp-webview';

/**
 * Reconecta la sesión ERP UAC desde cualquier módulo académico (Notas, Asistencia, Horario)
 * reutilizando el código del estudiante y el login Google activo en el WebView.
 */
export async function reconnectErpQuick(
  onProgress?: (label: string) => void
): Promise<boolean> {
  let codigo = '';
  try {
    codigo = (window.localStorage.getItem('uax_quick_login_code') || '').trim();
  } catch {
    // Ignorar
  }

  if (!codigo) {
    const me = await authMe(false).catch(() => null);
    codigo = String(me?.user?.codigo || '').trim();
  }
  if (!codigo) {
    throw new Error('No se encontró tu código universitario. Vuelve a vincular desde Configuración.');
  }

  return new Promise<boolean>((resolve, reject) => {
    startErpWebViewAuth(
      { codigo, password: '' },
      {
        onPhase: (_phase, text) => {
          onProgress?.(text);
        },
        onError: (msg) => {
          reject(new Error(msg || 'No se pudo reconectar tu sesión ERP UAC.'));
        },
        onCancelled: () => {
          reject(new Error('Reconexión ERP cancelada.'));
        },
        onSuccess: async (session) => {
          try {
            onProgress?.('Actualizando sesión ERP en servidor...');
            await authConnectErp({
              cookie: session.cookieHeader || session.PHPSESSID,
              user: codigo,
            });
            await clearErpLocalCache();
            resolve(true);
          } catch (err) {
            reject(err instanceof Error ? err : new Error('No se pudo sincronizar ERP con el servidor.'));
          }
        },
      }
    );
  });
}
