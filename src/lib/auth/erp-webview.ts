import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { InAppBrowser } from '@capgo/capacitor-inappbrowser';
import { loadUaxState, saveUaxState } from '../storage';
import {
  saveErpSession,
  type ErpCapturedSession,
  type RedirectTraceEntry,
} from './session-store';
import {
  collectAllPlatformCookies,
  type CapturedCookieJar,
} from './cookie-collector';

export const ERP_HOST = 'erp.uandina.edu.pe';
export const ERP_ORIGIN = `https://${ERP_HOST}`;
export const ERP_LOGIN_URL = `${ERP_ORIGIN}/login.php`;
const TIMEOUT_MS = 90000;

export type ErpAuthPhase = 'idle' | 'login' | 'google' | 'retorno';
export type LogLevel = 'info' | 'warn' | 'error';

export interface ErpAuthCredentials {
  codigo: string;
  password: string;
}

export interface ErpAuthCallbacks {
  onPhase?: (phase: ErpAuthPhase, overlayText: string, progress: number) => void;
  onLocation?: (locationLabel: string, url: string) => void;
  onLog?: (line: string, level: LogLevel) => void;
  onOverlayVisibility?: (visible: boolean) => void;
  onError?: (message: string) => void;
  onCancelled?: () => void;
  onSuccess?: (session: ErpCapturedSession) => void;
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

function construirScriptErp(
  generacion: number,
  codigo: string,
  password: string,
  allowUserSubmit: boolean,
  allowPassSubmit: boolean
): string {
  return `
    (function () {
      var href = window.location.href;
      var payload = {
        tipo: 'scraping-erp',
        generacion: ${generacion},
        url: href,
        enLogin: href.indexOf('login.php') !== -1,
        errorMsg: '',
        userSubmittedNow: false,
        passwordSubmittedNow: false,
        logueado: false,
        domCookies: ''
      };

      try { payload.domCookies = document.cookie || ''; } catch (e) {}

      try {
        var msgBox = document.getElementById('msgUser');
        if (msgBox) {
          var cs = window.getComputedStyle(msgBox);
          var txt = (msgBox.textContent || '').trim();
          if (cs.display !== 'none' && txt) {
            payload.errorMsg = txt;
          }
        }
      } catch (e) {}

      try {
        var hostOk = window.location.hostname.indexOf('${ERP_HOST}') !== -1;
        var userInput = document.querySelector('input#username[name="username"], input#username');
        var googleBtn = document.querySelector('button.google-button[type="submit"], button.google-button');

        if (hostOk && payload.enLogin && userInput && googleBtn && !payload.errorMsg) {
          if (${allowUserSubmit ? 'true' : 'false'} && (typeof window.xajax !== 'undefined' || document.readyState === 'complete')) {
            userInput.focus();
            userInput.value = ${JSON.stringify(codigo)};
            userInput.dispatchEvent(new Event('input', { bubbles: true }));
            userInput.dispatchEvent(new Event('change', { bubbles: true }));
            googleBtn.removeAttribute('disabled');
            googleBtn.click();
            payload.userSubmittedNow = true;
          }
        }

        if (hostOk && !payload.userSubmittedNow && !payload.errorMsg) {
          var passInput = document.querySelector('input[type="password"]');
          if (passInput && ${allowPassSubmit ? 'true' : 'false'}) {
            passInput.focus();
            passInput.value = ${JSON.stringify(password)};
            passInput.dispatchEvent(new Event('input', { bubbles: true }));
            passInput.dispatchEvent(new Event('change', { bubbles: true }));
            var form = passInput.closest('form');
            var submitBtn = form ? form.querySelector('button[type="submit"], input[type="submit"]') : null;
            if (submitBtn) submitBtn.click();
            else if (form) form.submit();
            payload.passwordSubmittedNow = true;
          }
        }

        if (hostOk && !payload.enLogin && !document.getElementById('frmlogin')) {
          payload.logueado = true;
        }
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

export function classifyErpLocation(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('accounts.google.com') || lower.includes('google.com')) {
    return 'Google (OAuth)';
  }
  if (lower.includes(ERP_HOST)) {
    if (lower.includes('login.php')) return 'ERP UAC (Login)';
    return 'ERP UAC (Panel)';
  }
  if (lower === 'about:blank') return 'Limpieza interna';
  return 'Redirección externa';
}

function parseErpCookies(cookies: unknown): { phpSessId: string; summary: string } {
  const pairs: string[] = [];
  let phpSessId = '';

  if (cookies && typeof cookies === 'object' && !Array.isArray(cookies)) {
    const rec = cookies as Record<string, unknown>;
    if (Array.isArray(rec.cookies)) {
      for (const c of rec.cookies) {
        if (c && typeof c === 'object') {
          const obj = c as Record<string, unknown>;
          const name = typeof obj.name === 'string' ? obj.name : '';
          const value = typeof obj.value === 'string' ? obj.value : '';
          if (name) {
            pairs.push(`${name}=${value}`);
            if (name === 'PHPSESSID' && value) phpSessId = value;
          }
        }
      }
    } else {
      for (const [k, v] of Object.entries(rec)) {
        if (typeof v === 'string') {
          pairs.push(`${k}=${v}`);
          if (k === 'PHPSESSID' && v) phpSessId = v;
        }
      }
    }
  }

  if (!phpSessId) {
    try {
      const str = JSON.stringify(cookies);
      const m =
        str.match(/PHPSESSID=([^;"]+)/) ||
        str.match(/"PHPSESSID"\s*:\s*"([^"]+)"/) ||
        str.match(/"name"\s*:\s*"PHPSESSID"[^}]*"value"\s*:\s*"([^"]+)"/);
      if (m?.[1]) phpSessId = m[1];
    } catch {
      // Ignorar
    }
  }

  return {
    phpSessId,
    summary: pairs.join('; '),
  };
}

let activeAttempt = false;
let listenersMounted = false;
let currentCallbacks: ErpAuthCallbacks = {};
let currentCreds: ErpAuthCredentials = { codigo: '', password: '' };

let fase: ErpAuthPhase = 'idle';
let timeoutId: number | null = null;
let pollingId: number | null = null;

let ultimaUrlProcesada = '';
let lastTrackedUrl = '';
let userSubmitted = false;
let passwordSubmitted = false;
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

function setPhaseUI(nextPhase: ErpAuthPhase, text: string, pct: number) {
  fase = nextPhase;
  currentCallbacks.onPhase?.(nextPhase, text, pct);
  currentCallbacks.onOverlayVisibility?.(true);
}

function trackLocation(url: string) {
  if (!url || url === 'about:blank' || url === lastTrackedUrl) return;
  lastTrackedUrl = url;
  const location = classifyErpLocation(url);
  redirectTrace.push({
    time: nowTime(),
    phase: fase,
    location,
    url,
  });
  currentCallbacks.onLocation?.(location, url);
  emitLog(`Ubicación ERP: ${location} → ${url}`);
}

function resetState() {
  fase = 'idle';
  ultimaUrlProcesada = '';
  lastTrackedUrl = '';
  lastDomCookies = '';
  userSubmitted = false;
  passwordSubmitted = false;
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
    failFlow('La conexión con Erp UAC tardó demasiado. Intenta de nuevo.');
  }, TIMEOUT_MS);
}

function stopPolling() {
  if (pollingId !== null) {
    window.clearInterval(pollingId);
    pollingId = null;
  }
}

async function injectScript(code: string, label?: string) {
  try {
    await InAppBrowser.executeScript({ code });
    if (label) emitLog(`Script ERP inyectado: ${label}`);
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
    emitLog(`Aviso al cerrar WebView ERP: ${String(e)}`, 'warn');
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
  emitLog(`Abriendo WebView ERP (${webViewGeneration}): ${url}`);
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
    // Ignorar
  }
}

async function clearErpCookies() {
  try {
    await openHiddenWebView('about:blank');
  } catch {
    // Ignorar
  }
  try {
    await InAppBrowser.clearCookies({ url: ERP_ORIGIN } as never);
    emitLog('Cookies previas de Erp UAC limpiadas');
  } catch {
    // Ignorar
  }
}

function startPolling() {
  stopPolling();
  pollingId = window.setInterval(() => {
    if (!activeAttempt || capturaHecha || fase === 'idle' || fase === 'retorno') {
      stopPolling();
      return;
    }
    injectScript(
      construirScriptErp(
        webViewGeneration,
        currentCreds.codigo,
        currentCreds.password,
        !userSubmitted,
        !passwordSubmitted
      )
    );
  }, 1500);
}

async function revealWebView() {
  if (webViewVisible) return;
  webViewVisible = true;
  emitLog('Mostrando WebView para validar acceso Erp UAC');

  try {
    await (InAppBrowser as unknown as { show?: () => Promise<void> }).show?.();
  } catch {
    // Ignorar
  }

  await injectScript(SCRIPT_FORZAR_VIEWPORT, 'viewport móvil (ERP/Google)');
  currentCallbacks.onPhase?.('google', 'Completando acceso institucional...', 78);

  window.setTimeout(() => {
    if (fase === 'google') currentCallbacks.onOverlayVisibility?.(false);
  }, 1200);
}

async function failFlow(message: string) {
  clearWatchdog();
  stopPolling();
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
  capturaHecha = true;
  stopPolling();
  clearWatchdog();
  setPhaseUI('retorno', 'Capturando todas las cookies de Erp UAC...', 95);

  let phpSessId = '';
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
          `${ERP_ORIGIN}/`,
          `${ERP_ORIGIN}/index.php`,
          ERP_LOGIN_URL,
          'https://uandina.edu.pe/',
        ],
        redirectUrls: [...redirectTrace.map((r) => r.url), lastTrackedUrl],
        allowedHostSuffix: 'uandina.edu.pe',
        domCookieString: lastDomCookies,
        domUrl: lastTrackedUrl || `${ERP_ORIGIN}/index.php`,
      });
      phpSessId = jar.cookieMap.PHPSESSID || parseErpCookies(jar.rawByUrl).phpSessId;
      if (jar.count > 0) break;
    } catch (e) {
      emitLog(`Error leyendo cookies ERP (intento ${attempt + 1}): ${String(e)}`, 'warn');
    }
    await new Promise((r) => window.setTimeout(r, 450));
  }

  const captured: ErpCapturedSession = {
    id: 'erp',
    codigo: currentCreds.codigo,
    PHPSESSID: phpSessId,
    allCookiesSummary: jar.cookieHeader,
    dominio: ERP_HOST,
    lastUrl: lastTrackedUrl || `${ERP_ORIGIN}/index.php`,
    redirectTrace: [...redirectTrace],
    cookiesExtra: jar.rawByUrl,
    cookies: jar.cookies,
    cookieMap: jar.cookieMap,
    cookieHeader: jar.cookieHeader,
    cookieCount: jar.count,
    queriedUrls: jar.queriedUrls,
    guardadoEn: Date.now(),
  };

  await saveErpSession(captured);
  const prevState = await loadUaxState();
  await saveUaxState({ connections: { ...prevState.connections, erp: true } });

  emitLog(
    `${jar.count} cookies de Erp UAC capturadas y guardadas en UAX_CacheDB ✓`
  );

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
  if (!activeAttempt) return;
  if (typeof d.generacion === 'number' && d.generacion !== webViewGeneration) return;

  if (typeof d.url === 'string') {
    trackLocation(d.url);
  }
  if (typeof d.domCookies === 'string' && d.domCookies) {
    lastDomCookies = d.domCookies;
  }

  if (typeof d.errorMsg === 'string' && d.errorMsg.trim()) {
    await failFlow(`Erp UAC rechazó el código: ${d.errorMsg.trim()}`);
    return;
  }

  if (d.userSubmittedNow === true) {
    userSubmitted = true;
    setPhaseUI('google', 'Código enviado · Iniciando sesión con Google...', 68);
    emitLog(`Código ${currentCreds.codigo} ingresado y clic automático en Iniciar Sesión`);
    window.setTimeout(() => {
      if (activeAttempt && fase === 'google' && !webViewVisible && !capturaHecha) {
        revealWebView();
      }
    }, 3500);
  }

  if (d.passwordSubmittedNow === true) {
    passwordSubmitted = true;
    emitLog('Contraseña ingresada automáticamente en Erp UAC');
  }

  const urlStr = typeof d.url === 'string' ? d.url : '';
  if (d.logueado === true || (urlStr.includes(ERP_HOST) && !urlStr.includes('login.php'))) {
    emitLog('Ingreso confirmado en panel de Erp UAC');
    fase = 'retorno';
    window.setTimeout(() => {
      captureAndClose();
    }, 450);
  }
}

async function handleUrlChange(url: string) {
  if (!activeAttempt || !url) return;
  const base = url.split('#')[0];
  if (base === ultimaUrlProcesada) return;
  ultimaUrlProcesada = base;

  trackLocation(url);

  if (url === 'about:blank') return;

  if (url.includes(ERP_HOST) && !url.includes('login.php')) {
    fase = 'retorno';
    window.setTimeout(() => {
      captureAndClose();
    }, 550);
    return;
  }

  const onErp = url.includes(ERP_HOST);
  if (!onErp) {
    fase = 'google';
    await revealWebView();
    return;
  }

  await injectScript(SCRIPT_FORZAR_VIEWPORT, 'viewport móvil');
  await injectScript(
    construirScriptErp(
      webViewGeneration,
      currentCreds.codigo,
      currentCreds.password,
      !userSubmitted,
      !passwordSubmitted
    ),
    'inyección login Erp UAC'
  );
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
    if (d && d.tipo === 'scraping-erp') {
      handleScrapingResult(d);
    }
  });

  browserAny.addListener('browserPageLoaded', () => {
    if (!activeAttempt) return;
    injectScript(SCRIPT_FORZAR_VIEWPORT, 'viewport móvil');
    if (fase === 'idle' || fase === 'retorno') return;
    if (fase === 'google' && webViewVisible) {
      currentCallbacks.onOverlayVisibility?.(false);
    }
    injectScript(
      construirScriptErp(
        webViewGeneration,
        currentCreds.codigo,
        currentCreds.password,
        !userSubmitted,
        !passwordSubmitted
      ),
      'carga Erp UAC'
    );
  });

  browserAny.addListener('pageLoadError', () => {
    if (!activeAttempt) return;
    if (fase === 'login') {
      failFlow('No se pudo cargar Erp UAC (erp.uandina.edu.pe).');
    }
  });

  browserAny.addListener('closeEvent', () => {
    if (!activeAttempt) return;
    webViewVisible = false;
    emitLog('WebView ERP cerrado por el sistema o usuario');
    if (cierreProgramado) return;
    stopPolling();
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

export async function resetErpWebViewCookies(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await clearErpCookies();
  await closeWebViewScheduled();
}

export async function startErpWebViewAuth(
  credentials: ErpAuthCredentials,
  callbacks: ErpAuthCallbacks
): Promise<void> {
  if (activeAttempt) return;
  const codigo = credentials.codigo.trim();
  const password = credentials.password;

  if (!codigo || codigo.includes('@') || !password) {
    callbacks.onError?.('Ingresa tu código universitario válido (sin @) y tu contraseña.');
    return;
  }

  currentCreds = { codigo, password };
  currentCallbacks = callbacks;

  if (!Capacitor.isNativePlatform()) {
    callbacks.onError?.(
      'El WebView nativo de Erp UAC se ejecuta dentro del APK en Android. Actualiza el APK para probarlo en tu celular.'
    );
    return;
  }

  activeAttempt = true;
  resetState();
  webViewVisible = false;
  stopPolling();
  emitLog(`Iniciando supervisión WebView para Erp UAC (código ${codigo})...`);

  mountListeners();
  armWatchdog();

  try {
    setPhaseUI('login', 'Preparando Erp UAC...', 22);
    await clearErpCookies();
    setPhaseUI('login', 'Abriendo erp.uandina.edu.pe/login.php...', 45);
    await openHiddenWebView(ERP_LOGIN_URL);
    startPolling();
  } catch {
    await failFlow('No se pudo abrir el entorno WebView de Erp UAC.');
  }
}
