import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { InAppBrowser } from '@capgo/capacitor-inappbrowser';
import { loadUaxState, saveUaxState } from '../storage';
import {
  saveMoodleSession,
  type MoodleCapturedSession,
  type RedirectTraceEntry,
} from './session-store';
import {
  collectAllPlatformCookies,
  type CapturedCookieJar,
} from './cookie-collector';

export const MOODLE_HOST = 'campus.uandina.edu.pe';
export const MOODLE_ORIGIN = `https://${MOODLE_HOST}`;
export const MOODLE_LOGIN_URL = `${MOODLE_ORIGIN}/login/index.php`;
export const MOODLE_PROBE_URL = `${MOODLE_ORIGIN}/my/`;
const TIMEOUT_MS = 90000;

export type MoodleAuthPhase = 'idle' | 'precheck' | 'login' | 'google' | 'retorno';
export type LogLevel = 'info' | 'warn' | 'error';

export interface MoodleAuthCallbacks {
  onPhase?: (phase: MoodleAuthPhase, overlayText: string, progress: number) => void;
  onLocation?: (locationLabel: string, url: string) => void;
  onLog?: (line: string, level: LogLevel) => void;
  onOverlayVisibility?: (visible: boolean) => void;
  onError?: (message: string) => void;
  onCancelled?: () => void;
  onSuccess?: (session: MoodleCapturedSession) => void;
}

const SCRIPT_FORZAR_VIEWPORT = `
  (function () {
    try {
      var vp = document.querySelector('meta[name="viewport"]');
      if (!vp) {
        vp = document.createElement('meta');
        vp.setAttribute('name', 'viewport');
        document.head.appendChild(vp);
      }
      vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
    } catch (e) {}
  })();
`;

function construirScriptScraping(generacion: number): string {
  return `
    (function () {
      var href = window.location.href;
      var payload = {
        tipo: 'scraping-moodle',
        generacion: ${generacion},
        url: href,
        logueado: false,
        enLogin: href.indexOf('/login/') !== -1,
        nombre: '',
        userId: '',
        linkGoogle: '',
        domCookies: ''
      };

      try { payload.domCookies = document.cookie || ''; } catch (e) {}

      try {
        var info = document.querySelector('.logininfo');
        if (info) {
          var perfil = info.querySelector('a[href*="/user/profile.php"]');
          var logout = info.querySelector('a[href*="logout.php"]');
          if (perfil || logout) {
            payload.logueado = true;
            if (perfil) {
              payload.nombre = (perfil.textContent || '').trim();
              var p = perfil.href.match(/id=(\\d+)/);
              if (p) payload.userId = p[1];
            }
          }
        }

        if (!payload.nombre) {
          var userElements = document.querySelectorAll('.usertext, .usermenu .text, [data-region="user-menu"] .userbutton');
          for (var i = 0; i < userElements.length; i++) {
            var txt = (userElements[i].textContent || '').trim();
            if (txt && txt.length > 2) {
              payload.nombre = txt;
              payload.logueado = true;
              break;
            }
          }
        }
      } catch (e) {}

      try {
        var a = document.querySelector(
          '.login-identityprovider-btn[href*="oauth2/login.php"], ' +
          '.login-identityproviders a[href*="oauth2/login.php"], ' +
          'a[href*="/auth/oauth2/login.php"]'
        );
        if (a) payload.linkGoogle = a.href;
      } catch (e) {}

      try { window.mobileApp.postMessage({ detail: payload }); } catch (e) {}
    })();
  `;
}

function nowTime(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function classifyLocation(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('accounts.google.com') || lower.includes('google.com')) {
    return 'Google (OAuth)';
  }
  if (lower.includes(MOODLE_HOST)) {
    if (lower.includes('/login/')) return 'Aula Virtual (Login)';
    if (lower.includes('/my/')) return 'Aula Virtual (/my/)';
    if (lower.includes('/auth/oauth2/')) return 'Aula Virtual (Callback OAuth)';
    return 'Aula Virtual (Moodle)';
  }
  if (lower === 'about:blank') return 'Limpieza interna';
  return 'Redirección externa';
}

function extractMoodleSessionCookie(cookies: unknown): string {
  if (!cookies) return '';
  if (typeof cookies === 'object' && !Array.isArray(cookies)) {
    const rec = cookies as Record<string, unknown>;
    if (typeof rec.MoodleSessionAVPregrado === 'string' && rec.MoodleSessionAVPregrado) {
      return rec.MoodleSessionAVPregrado;
    }
    if (Array.isArray(rec.cookies)) {
      for (const item of rec.cookies) {
        if (
          item &&
          typeof item === 'object' &&
          (item as Record<string, unknown>).name === 'MoodleSessionAVPregrado' &&
          typeof (item as Record<string, unknown>).value === 'string'
        ) {
          return (item as Record<string, string>).value;
        }
      }
    }
  }
  try {
    const str = JSON.stringify(cookies);
    const match =
      str.match(/MoodleSessionAVPregrado=([^;"]+)/) ||
      str.match(/"MoodleSessionAVPregrado"\s*:\s*"([^"]+)"/) ||
      str.match(/"name"\s*:\s*"MoodleSessionAVPregrado"[^}]*"value"\s*:\s*"([^"]+)"/);
    if (match?.[1]) return match[1];
  } catch {
    // Ignorar
  }
  return '';
}

let activeAttempt = false;
let listenersMounted = false;
let currentCallbacks: MoodleAuthCallbacks = {};

let fase: MoodleAuthPhase = 'idle';
let timeoutId: number | null = null;
let sondeoGoogleId: number | null = null;

let nombreUsuario = '';
let userIdDetectado = '';
let ultimaUrlProcesada = '';
let lastTrackedUrl = '';
let yaRedirigidoAGoogle = false;
let capturaHecha = false;
let cierreProgramado = false;
let webViewVisible = false;
let webViewGeneration = 0;
let lastDomCookies = '';
let redirectTrace: RedirectTraceEntry[] = [];

function emitLog(msg: string, level: LogLevel = 'info') {
  const line = `[${nowTime()}] ${level === 'error' ? '✖' : level === 'warn' ? '⚠' : '›'} ${msg}`;
  currentCallbacks.onLog?.(line, level);
}

function setPhaseUI(nextPhase: MoodleAuthPhase, text: string, pct: number) {
  fase = nextPhase;
  currentCallbacks.onPhase?.(nextPhase, text, pct);
  currentCallbacks.onOverlayVisibility?.(true);
}

function trackLocation(url: string) {
  if (!url || url === 'about:blank' || url === lastTrackedUrl) return;
  lastTrackedUrl = url;
  const location = classifyLocation(url);
  redirectTrace.push({
    time: nowTime(),
    phase: fase,
    location,
    url,
  });
  currentCallbacks.onLocation?.(location, url);
  emitLog(`Ubicación: ${location} → ${url}`);
}

function resetState() {
  fase = 'idle';
  nombreUsuario = '';
  userIdDetectado = '';
  ultimaUrlProcesada = '';
  lastTrackedUrl = '';
  lastDomCookies = '';
  yaRedirigidoAGoogle = false;
  capturaHecha = false;
  redirectTrace = [];
}

function clearWatchdog() {
  if (timeoutId !== null) {
    window.clearTimeout(timeoutId);
    timeoutId = null;
  }
}

function armWatchdog() {
  clearWatchdog();
  timeoutId = window.setTimeout(() => {
    if (fase === 'google') {
      armWatchdog();
      return;
    }
    failFlow('La conexión con el Aula Virtual tardó demasiado. Intenta de nuevo.');
  }, TIMEOUT_MS);
}

function stopGooglePolling() {
  if (sondeoGoogleId !== null) {
    window.clearInterval(sondeoGoogleId);
    sondeoGoogleId = null;
  }
}

async function injectScript(code: string, label?: string) {
  try {
    await InAppBrowser.executeScript({ code });
    if (label) emitLog(`Script inyectado: ${label}`);
  } catch {
    // WebView pudo haberse cerrado
  }
}

async function closeWebViewScheduled() {
  if (cierreProgramado) return;
  cierreProgramado = true;
  const genAtClose = webViewGeneration;

  try {
    await InAppBrowser.close();
  } catch (e) {
    emitLog(`Aviso al cerrar WebView: ${String(e)}`, 'warn');
  }

  window.setTimeout(async () => {
    if (webViewGeneration === genAtClose) {
      try {
        await InAppBrowser.close();
      } catch {
        // Ignorar
      }
    }
    cierreProgramado = false;
  }, 400);
}

async function openHiddenWebView(url: string) {
  webViewGeneration++;
  emitLog(`Abriendo WebView (${webViewGeneration}): ${url}`);
  const opciones: Record<string, unknown> = {
    url,
    toolbarType: 'blank',
    visibleTitle: false,
    showReloadButton: false,
    isPresentAfterPageLoad: false,
    backgroundColor: 'black',
    ignoreUntrustedSSLError: false,
  };
  await InAppBrowser.openWebView(opciones as never);
  try {
    await (InAppBrowser as unknown as { hide?: () => Promise<void> }).hide?.();
  } catch {
    // Ignorar si hide() no está disponible
  }
}

async function clearMoodleCookies() {
  try {
    await openHiddenWebView('about:blank');
  } catch {
    // Ignorar
  }
  try {
    await InAppBrowser.clearCookies({ url: MOODLE_ORIGIN } as never);
    emitLog('Cookies previas de Moodle limpiadas');
  } catch {
    // Ignorar
  }
}

function startGooglePolling() {
  stopGooglePolling();
  sondeoGoogleId = window.setInterval(() => {
    if (fase !== 'google' || capturaHecha) {
      stopGooglePolling();
      return;
    }
    injectScript(construirScriptScraping(webViewGeneration), 'sondeo activo');
  }, 1500);
}

async function revealWebView() {
  if (webViewVisible) return;
  webViewVisible = true;
  emitLog('Mostrando WebView para iniciar sesión en Google');

  try {
    await (InAppBrowser as unknown as { show?: () => Promise<void> }).show?.();
  } catch {
    // Ignorar
  }

  await injectScript(SCRIPT_FORZAR_VIEWPORT, 'viewport móvil (Google)');
  currentCallbacks.onPhase?.('google', 'Cargando pasarela de Google...', 78);

  window.setTimeout(() => {
    if (fase === 'google' && webViewVisible) {
      currentCallbacks.onPhase?.('google', 'Completa tu acceso institucional en Google...', 82);
    }
  }, 1400);

  window.setTimeout(() => {
    if (fase === 'google') currentCallbacks.onOverlayVisibility?.(false);
  }, 1200);

  startGooglePolling();
}

async function startPrecheck() {
  setPhaseUI('precheck', 'Verificando sesión en Aula Virtual...', 18);
  await openHiddenWebView(MOODLE_PROBE_URL);
}

async function startCleanLogin() {
  if (fase === 'login') return;
  yaRedirigidoAGoogle = false;
  ultimaUrlProcesada = '';
  setPhaseUI('login', 'Preparando entorno seguro...', 36);

  webViewVisible = false;
  await closeWebViewScheduled();
  await clearMoodleCookies();

  setPhaseUI('login', 'Conectando con el Aula Virtual...', 55);
  await openHiddenWebView(MOODLE_LOGIN_URL);
}

async function goToGoogle(linkGoogle: string) {
  if (yaRedirigidoAGoogle) return;
  yaRedirigidoAGoogle = true;
  setPhaseUI('google', 'Cargando pasarela de Google...', 74);
  await injectScript(`window.location.replace(${JSON.stringify(linkGoogle)});`, 'redirección a Google');

  window.setTimeout(() => {
    if (fase === 'google' && !webViewVisible) {
      emitLog('Failsafe: mostrando pasarela de Google tras espera', 'warn');
      revealWebView();
    }
  }, 4000);
}

async function failFlow(message: string) {
  clearWatchdog();
  stopGooglePolling();
  currentCallbacks.onOverlayVisibility?.(false);
  emitLog(message, 'error');
  webViewVisible = false;
  await closeWebViewScheduled();
  const cbError = currentCallbacks.onError;
  resetState();
  activeAttempt = false;
  cbError?.(message);
}

async function captureAndClose() {
  if (capturaHecha) return;

  if (!nombreUsuario || nombreUsuario === 'Usuario detectado') {
    emitLog('Esperando confirmación de usuario en DOM de Moodle...', 'warn');
    await injectScript(construirScriptScraping(webViewGeneration), 'reintento scraping usuario');
    await new Promise((r) => window.setTimeout(r, 550));
  }

  capturaHecha = true;
  stopGooglePolling();
  clearWatchdog();
  setPhaseUI('retorno', 'Capturando todas las cookies de Aula Virtual...', 95);

  let sessionCookie = '';
  let jar: CapturedCookieJar = {
    cookies: [],
    cookieMap: {},
    cookieHeader: '',
    queriedUrls: [],
    rawByUrl: {},
    count: 0,
  };

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      jar = await collectAllPlatformCookies({
        baseUrls: [
          `${MOODLE_ORIGIN}/`,
          MOODLE_PROBE_URL,
          MOODLE_LOGIN_URL,
          `${MOODLE_ORIGIN}/auth/oauth2/login.php`,
          'https://uandina.edu.pe/',
        ],
        redirectUrls: [...redirectTrace.map((r) => r.url), lastTrackedUrl],
        allowedHostSuffix: 'uandina.edu.pe',
        domCookieString: lastDomCookies,
        domUrl: lastTrackedUrl || MOODLE_PROBE_URL,
      });
      sessionCookie =
        jar.cookieMap.MoodleSessionAVPregrado || extractMoodleSessionCookie(jar.rawByUrl);
      if (sessionCookie) {
        if (jar.count <= 1 && attempt === 0) {
          await new Promise((r) => window.setTimeout(r, 250));
          continue;
        }
        break;
      }
    } catch (e) {
      emitLog(`Error leyendo cookies (intento ${attempt + 1}): ${String(e)}`, 'warn');
    }
    await new Promise((r) => window.setTimeout(r, 450));
  }

  if (!sessionCookie) {
    await failFlow(
      'No se pudo capturar la cookie MoodleSessionAVPregrado. Inicia sesión nuevamente en el Aula Virtual.'
    );
    return;
  }

  const captured: MoodleCapturedSession = {
    id: 'moodle',
    MoodleSessionAVPregrado: sessionCookie,
    nombre: nombreUsuario || 'Estudiante UAC',
    userId: userIdDetectado,
    dominio: MOODLE_HOST,
    lastUrl: lastTrackedUrl || MOODLE_PROBE_URL,
    redirectTrace: [...redirectTrace],
    cookiesExtra: jar.rawByUrl,
    cookies: jar.cookies,
    cookieMap: jar.cookieMap,
    cookieHeader: jar.cookieHeader,
    cookieCount: jar.count,
    queriedUrls: jar.queriedUrls,
    guardadoEn: Date.now(),
  };

  await saveMoodleSession(captured);
  const prevState = await loadUaxState();
  await saveUaxState({ connections: { ...prevState.connections, moodle: true } });
  emitLog(`${jar.count} cookies de Aula Virtual capturadas y guardadas en UAX_CacheDB ✓`);

  webViewVisible = false;
  await closeWebViewScheduled();
  await new Promise((r) => window.setTimeout(r, 350));

  currentCallbacks.onOverlayVisibility?.(false);
  try {
    navigator.vibrate?.(50);
  } catch {
    // Ignorar
  }

  const onDone = currentCallbacks.onSuccess;
  resetState();
  activeAttempt = false;
  onDone?.(captured);
}

async function handleScrapingResult(d: Record<string, unknown>) {
  if (typeof d.generacion === 'number' && d.generacion !== webViewGeneration) {
    emitLog(`Scraping obsoleto descartado (gen ${d.generacion} != ${webViewGeneration})`, 'warn');
    return;
  }

  if (typeof d.url === 'string') {
    trackLocation(d.url);
  }

  if (typeof d.nombre === 'string' && d.nombre && d.nombre !== 'Usuario detectado') {
    nombreUsuario = d.nombre;
  }
  if (typeof d.userId === 'string' && d.userId) {
    userIdDetectado = d.userId;
  }
  if (typeof d.domCookies === 'string' && d.domCookies) {
    lastDomCookies = d.domCookies;
  }

  const urlStr = typeof d.url === 'string' ? d.url : '';
  if (d.logueado === true || urlStr.includes('/my/')) {
    emitLog(`Sesión confirmada en Aula Virtual: ${nombreUsuario || 'Estudiante'}`);
    fase = 'retorno';
    window.setTimeout(() => {
      captureAndClose();
    }, 450);
    return;
  }

  if (d.enLogin === true) {
    if (fase === 'precheck') {
      await startCleanLogin();
      return;
    }
    if (fase === 'login') {
      if (typeof d.linkGoogle === 'string' && d.linkGoogle) {
        await goToGoogle(d.linkGoogle);
      }
      return;
    }
    if (fase === 'google') {
      await revealWebView();
    }
  }
}

async function handleUrlChange(url: string) {
  if (!url) return;
  const base = url.split('#')[0];
  if (base === ultimaUrlProcesada) return;
  ultimaUrlProcesada = base;

  trackLocation(url);

  if (url.includes(`${MOODLE_HOST}/my/`)) {
    fase = 'retorno';
    window.setTimeout(() => {
      injectScript(construirScriptScraping(webViewGeneration), 'scraping en /my/');
    }, 200);
    window.setTimeout(() => {
      captureAndClose();
    }, 650);
    return;
  }

  if (url === 'about:blank') return;

  const enMoodle = url.includes(MOODLE_HOST);
  if (!enMoodle) {
    if (fase === 'google') {
      await revealWebView();
    }
    return;
  }

  await injectScript(SCRIPT_FORZAR_VIEWPORT, 'viewport móvil');
  await injectScript(construirScriptScraping(webViewGeneration), 'scraping Moodle');
}

function mountListeners() {
  if (listenersMounted) return;
  listenersMounted = true;

  const browserAny = InAppBrowser as unknown as {
    addListener: (event: string, cb: (payload: Record<string, unknown>) => void) => void;
  };

  browserAny.addListener('urlChangeEvent', (e) => {
    if (!activeAttempt) return;
    handleUrlChange(typeof e?.url === 'string' ? e.url : '');
  });

  browserAny.addListener('messageFromWebview', (e) => {
    if (!activeAttempt) return;
    const d = (e?.detail || e?.data || e) as Record<string, unknown> | undefined;
    if (d && d.tipo === 'scraping-moodle') {
      handleScrapingResult(d);
    }
  });

  browserAny.addListener('browserPageLoaded', () => {
    if (!activeAttempt) return;
    injectScript(SCRIPT_FORZAR_VIEWPORT, 'viewport móvil');
    if (fase === 'idle' || fase === 'retorno') return;
    if (fase === 'login' && yaRedirigidoAGoogle) return;
    if (fase === 'google' && webViewVisible) {
      currentCallbacks.onOverlayVisibility?.(false);
    }
    injectScript(construirScriptScraping(webViewGeneration), 'scraping por carga');
  });

  browserAny.addListener('pageLoadError', () => {
    if (!activeAttempt) return;
    if (fase === 'precheck' || fase === 'login') {
      failFlow('No se pudo cargar el Aula Virtual (campus.uandina.edu.pe).');
    }
  });

  browserAny.addListener('closeEvent', () => {
    if (!activeAttempt) return;
    webViewVisible = false;
    emitLog('WebView cerrado por el sistema o usuario');
    if (cierreProgramado) return;
    stopGooglePolling();
    if (fase !== 'idle' && fase !== 'retorno') {
      clearWatchdog();
      currentCallbacks.onOverlayVisibility?.(false);
      resetState();
      activeAttempt = false;
      currentCallbacks.onCancelled?.();
    }
  });

  App.addListener('appUrlOpen', (e) => {
    if (!activeAttempt) return;
    handleUrlChange(e?.url || '');
  });
}

export async function resetMoodleWebViewCookies(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await clearMoodleCookies();
  await closeWebViewScheduled();
}

export async function startMoodleWebViewAuth(callbacks: MoodleAuthCallbacks): Promise<void> {
  if (activeAttempt) return;
  currentCallbacks = callbacks;

  if (!Capacitor.isNativePlatform()) {
    callbacks.onError?.(
      'El WebView nativo de Moodle UAC se ejecuta dentro del APK en Android. Descarga o actualiza el APK para probarlo en tu celular.'
    );
    return;
  }

  activeAttempt = true;
  resetState();
  webViewVisible = false;
  stopGooglePolling();
  emitLog('Iniciando supervisión WebView para Aula Virtual (Moodle UAC)...');

  mountListeners();
  armWatchdog();

  try {
    await startPrecheck();
  } catch {
    await failFlow('No se pudo abrir el entorno WebView del Aula Virtual.');
  }
}
