import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { clearCacheNamespace, deleteCache, getCache, setCache } from '../db/uax-db';
import { loadUaxState, saveUaxState } from '../storage';
import {
  getApiBaseUrl,
  getAuthToken,
  setAuthToken,
  uaxCachedGet,
  uaxRequest,
  UaxApiError,
} from './client';

export * from './client';

// ============================================================
// Fallbacks estáticos (cuando no hay sesión activa todavía)
// ============================================================
export interface TaskCardItem {
  id: string;
  badge: string;
  dueTag: string;
  courseTag: string;
  title: string;
  dueDate: string;
  image: string;
  description: string;
}

export interface ActivityItem {
  id: string;
  accent: 'blue' | 'purple';
  typeBadge: string;
  statusDot: 'green' | 'amber';
  modality: string;
  title: string;
  date: string;
  timeRange: string;
  watermark: 'runner' | 'android';
}

export interface CourseItem {
  id: string;
  code: string;
  name: string;
  professor: string;
  progress: number;
  scheduleShort: string;
  theme: 'blue' | 'purple' | 'charcoal' | 'emerald';
  credits: number;
  room: string;
}

export const NEXT_CLASS = {
  label: 'Próxima Clases en 15 min',
  course: 'Cálculo Diferencial e Integral',
  room: 'B-402',
};

export const URGENT_TASK = {
  badge: 'URGENTE',
  dueText: 'Vence hoy 7:30',
  title: 'Ficha de Practica 4: limites y continuidad',
  subtitleCourse: 'Calculo II',
  subtitleFormat: 'Formato PDF',
};

export const RECENT_TASKS: TaskCardItem[] = [
  {
    id: 'tarea-ficha-4',
    badge: 'TAREA',
    dueTag: '2 Días',
    courseTag: 'CALCULO I',
    title: 'Desarrollar las actividades de aprendizaje de la ficha N° 4',
    dueDate: 'Prox. Lunes',
    image: '/images/tarea-banner.jpg',
    description:
      'Resuelve los ejercicios propuestos de límites laterales, continuidad y derivadas básicas en formato PDF.',
  },
  {
    id: 'tarea-estadistica-3',
    badge: 'TAREA',
    dueTag: '4 Días',
    courseTag: 'ESTADISTICA II',
    title: 'Distribución muestral e intervalos de confianza — Guía 3',
    dueDate: 'Mié. 24 May',
    image: '/images/tarea-banner.jpg',
    description:
      'Presentar informe técnico con cálculos de estimación puntual e intervalos al 95%.',
  },
  {
    id: 'tarea-fisica-lab',
    badge: 'INFORME',
    dueTag: '5 Días',
    courseTag: 'FISICA I',
    title: 'Informe de laboratorio: movimiento parabólico y vectores',
    dueDate: 'Jue. 25 May',
    image: '/images/tarea-banner.jpg',
    description:
      'Adjuntar tabla de mediciones experimentales y análisis de error porcentual.',
  },
];

export const ACTIVITIES: ActivityItem[] = [
  {
    id: 'act-examen-1',
    accent: 'blue',
    typeBadge: 'EXAMEN PARCIAL',
    statusDot: 'green',
    modality: 'Virtual',
    title: 'Examen de Calculo II',
    date: '22 May',
    timeRange: '10:00am - 1:00pm',
    watermark: 'runner',
  },
  {
    id: 'act-examen-2',
    accent: 'purple',
    typeBadge: 'EXAMEN PARCIAL',
    statusDot: 'amber',
    modality: 'Virtual',
    title: 'Examen de Calculo II',
    date: '22 May',
    timeRange: '10:00am - 1:00pm',
    watermark: 'android',
  },
];

export const COURSES: CourseItem[] = [
  {
    id: 'curso-calculo-ii',
    code: 'CA',
    name: 'CALCULO II',
    professor: 'SONCO CANDIA, WILBER',
    progress: 80,
    scheduleShort: '8 a 6',
    theme: 'blue',
    credits: 4,
    room: 'B-402',
  },
  {
    id: 'curso-estadistica-ii',
    code: 'ES',
    name: 'ESTADISTICA II',
    professor: 'SONCO CANDIA, WILBER',
    progress: 80,
    scheduleShort: '11 a 1',
    theme: 'purple',
    credits: 4,
    room: 'A-305',
  },
  {
    id: 'curso-fisica-i-a',
    code: 'FS',
    name: 'FISICA I',
    professor: 'SONCO CANDIA, WILBER',
    progress: 80,
    scheduleShort: '9 a 11',
    theme: 'charcoal',
    credits: 4,
    room: 'LAB-201',
  },
  {
    id: 'curso-fisica-i-b',
    code: 'FS',
    name: 'FISICA I',
    professor: 'SONCO CANDIA, WILBER',
    progress: 80,
    scheduleShort: '6 a 8',
    theme: 'emerald',
    credits: 4,
    room: 'C-104',
  },
];

// ============================================================
// Contratos y Tipos Backend UAX (REUMAP.md)
// ============================================================
export interface BackendUserSummary {
  id_user?: string;
  id?: string;
  codigo: string;
  nombres?: string | null;
  apellidos?: string | null;
  nombre_completo?: string | null;
  correo?: string | null;
  imagen_url?: string | null;
  sede?: string | null;
  escuela?: string | null;
  ciclo?: string | null;
  promedio_ppae?: string | null;
  promedio_psa?: string | null;
  plan_estudio?: string | null;
  condicion?: string | null;
  ultimo_semestre?: string | null;
  creditos?: string | null;
  grupo_version?: string | null;
  modalidad?: string | null;
  semestre_seleccionado?: string | null;
  etapa_registro?: number;
  identidad_verificada?: boolean;
  voice_model_id?: string;
  voice_enabled?: boolean;
  voice_notifications_enabled?: boolean;
  theme_id?: string;
  theme_mode?: 'light' | 'dark';
  thinking_style?: string;
  erp_estado?: string | null;
  aula_estado?: string | null;
  plataformas_completas?: boolean;
}

export interface AuthTokenResponse {
  ok: true;
  token: string;
  expiresAt: string;
  user: BackendUserSummary;
}

export interface AuthMeResponse {
  ok: true;
  user: BackendUserSummary;
  cache?: Record<string, unknown>;
}

export interface AulaCourseItem {
  id: number;
  name: string;
  raw_name?: string;
  shortname?: string;
  moodle_shortname?: string;
  course_code?: string;
  section?: string;
  cycle?: string;
  campus?: string;
  period?: string;
  teacher: string;
  teacher_raw?: string;
  teacher_email?: string | null;
  participants_count?: number;
  url: string;
  progress: number | null;
  progress_source?: string;
  assignments_total?: number;
  assignments_graded?: number;
  classification: 'inprogress' | 'past' | 'future' | 'unknown';
  startdate?: number | null;
  enddate?: number | null;
  image?: string | null;
}

export interface AulaCoursesResponse {
  ok: true;
  source: 'ws-fast' | 'web';
  cacheHit: boolean;
  warnings?: string[];
  courses: AulaCourseItem[];
}

export interface AulaRadarItem {
  course_id: number;
  course: string;
  course_raw?: string;
  course_code?: string;
  teacher?: string;
  activity_id: number;
  assign_id?: number | null;
  title: string;
  intro?: string;
  url: string;
  state: 'ready' | 'draft' | 'submitted' | 'closed_overdue' | 'closed_other' | 'unknown';
  urgency: 'critica' | 'alta' | 'media' | 'normal' | 'entregada' | 'cerrada';
  status: string;
  delivery_label?: string;
  due: string | null;
  due_iso?: string | null;
  due_12h?: string;
  due_time_12h?: string;
  due_timestamp?: number | null;
  remaining_seconds?: number | null;
  can_submit: boolean;
  can_edit_submission?: boolean;
  grade?: string | null;
  files_submitted?: Array<{ name?: string; url?: string } | string>;
  cover_image?: string | null;
  source?: string;
}

export interface AulaUpcomingEvent {
  id?: number | string;
  name?: string;
  title?: string;
  course?: string | { fullname?: string };
  coursename?: string;
  timestart?: number;
  formattedtime?: string;
  eventtype?: string;
  modulename?: string;
  url?: string;
}

export interface AulaRadarResponse {
  ok: true;
  cacheHit: boolean;
  course_count: number;
  checked_at: number;
  duration_ms: number;
  counts: {
    ready: number;
    draft: number;
    closed_overdue: number;
    unknown: number;
    closed_other: number;
    submitted: number;
  };
  upcoming_events: AulaUpcomingEvent[];
  items: AulaRadarItem[];
  errors: unknown[];
}

export interface AulaStructureActivityFile {
  name: string;
  url: string;
  mimetype?: string;
  filesize?: number;
}

export interface AulaStructureActivity {
  id: number;
  instance?: number | null;
  type: string;
  name: string;
  description?: string;
  url: string;
  dates?: string[];
  subsection?: string | null;
  due?: string | null;
  due_timestamp?: number | null;
  status?: string | null;
  grade?: string | null;
  files?: AulaStructureActivityFile[];
}

export interface AulaStructureSection {
  id?: string;
  section?: number;
  name: string;
  summary?: string;
  activities?: AulaStructureActivity[];
  modules?: AulaStructureActivity[];
}

export interface AulaCourseStructureResponse {
  ok: true;
  name?: string;
  raw_name?: string;
  teacher?: string;
  course?: string;
  sections: AulaStructureSection[];
  activity_count?: number;
  source?: string;
  cacheHit?: boolean;
}

export interface AulaCourseGradeItem {
  name: string;
  raw_name?: string;
  type?: string;
  module?: string;
  grade?: string | null;
  grade_num?: number | null;
  grademin?: number;
  grademax?: number;
  range?: string | null;
  percentage?: string | null;
  feedback?: string | null;
}

export interface AulaCourseGradesResponse {
  ok: true;
  source?: string;
  items?: AulaCourseGradeItem[];
  tables?: Array<{ headers: string[]; rows: string[][] }>;
  cacheHit?: boolean;
}

export interface AulaParticipant {
  id?: number;
  name: string;
  email?: string;
  roles: string[];
  groups?: string[];
  last_access?: string;
  avatar?: string;
}

export interface AulaCourseParticipantsResponse {
  ok: true;
  source?: string;
  teachers?: AulaParticipant[];
  students?: AulaParticipant[];
  participants?: AulaParticipant[];
  total?: number;
  pages?: number[];
  page?: number;
  tables?: Array<{ headers: string[]; rows: string[][] }>;
  cacheHit?: boolean;
}

export interface AulaCourseCompetenciesResponse {
  ok: true;
  text?: string;
  tables?: Array<{ headers: string[]; rows: string[][] }>;
  original?: string;
  cacheHit?: boolean;
}

export interface AulaActivityFile {
  name: string;
  url: string;
  kind?: 'instruction' | 'submission' | 'feedback' | string;
  date?: string | null;
}

export interface AulaRubricLevel {
  definition: string;
  score: string;
  checked: boolean;
}

export interface AulaRubricCriterion {
  criterion: string;
  remark?: string;
  max_points?: number;
  levels: AulaRubricLevel[];
}

export interface AulaAssignmentDetail {
  instructions: string;
  dates: string[];
  submission: Array<{ label: string; value: string }>;
  feedback: Array<{ label: string; value: string }>;
  rubric?: AulaRubricCriterion[];
  files: AulaActivityFile[];
  moodle_action: string | null;
  moodle_actions: string[];
  maxfiles?: number;
  maxbytes?: number;
  filetypes?: string;
  can_edit?: boolean;
  can_remove?: boolean;
}

export interface AulaActivityPreviewResponse {
  ok: true;
  title: string;
  type: string;
  text: string;
  files: AulaActivityFile[];
  assignment?: AulaAssignmentDetail;
  original: string;
  cacheHit?: boolean;
}

export interface AulaFileDownloadResult {
  blobUrl: string;
  mimeType: string;
  filename: string;
  sizeBytes: number;
  base64?: string;
  savedUri?: string;
}

export interface AulaAssignmentPrepResponse {
  ok: true;
  ticket: string;
  mode?: 'ws' | 'web';
  maxbytes: number;
  maxfiles: number;
  batchmax: number;
  filecount: number;
  existing_names: string[];
  existing_files?: Array<{ name: string; size?: number; mimetype?: string; date?: string | null }>;
  filetypes?: string;
  original: string;
}

export interface AulaSubmitAssignmentResponse {
  ok: true;
  verified: boolean;
  status: string;
  files: Array<string | { name: string; size?: number; url?: string }>;
  added?: string[];
  removed?: string[];
  kept?: string[];
  original: string;
}

export interface AulaWatchQueuedFile {
  name: string;
  size_bytes?: number;
  mime?: string;
}

export interface AulaWatchItem {
  id: string;
  course_id: number;
  activity_id: number;
  course?: string;
  title?: string;
  url?: string;
  source?: 'app' | 'mcp';
  file_names?: string[];
  files?: AulaWatchQueuedFile[];
  can_download?: boolean;
  state:
    | 'watching'
    | 'submitting'
    | 'sent'
    | 'submitted'
    | 'review'
    | 'already_submitted'
    | 'expired'
    | 'cancelled'
    | 'session_expired'
    | 'error';
  message?: string;
  checks?: number;
  created_at?: number;
  expires_at?: number;
  last_checked_at?: number;
}

export interface AulaGeneralNotificationsResponse {
  ok: true;
  unreadcount?: number;
  notifications?: Array<{
    id?: number | string;
    subject?: string;
    shortenedsubject?: string;
    smallmessage?: string;
    fullmessage?: string;
    timecreatedpretty?: string;
    read?: boolean;
    contexturl?: string;
  }>;
}

export interface ErpScheduleClass {
  day: string;
  start: string;
  end: string;
  start_24?: string;
  end_24?: string;
  time_range?: string;
  type: 'Clase' | 'Laboratorio' | string;
  course: string;
  course_raw?: string;
  course_code?: string;
  section?: string;
  teacher?: string;
  teacher_raw?: string;
  room?: string;
  room_raw?: string;
  pabellon?: string;
  salon_key?: string;
  school?: string;
}

export interface ErpScheduleResponse {
  ok: true;
  kind: 'schedule';
  title: string;
  semester: string;
  classes: ErpScheduleClass[];
  cacheHit?: boolean;
}

export interface ErpGradeCourse {
  code?: string;
  name: string;
  credits?: string | number;
  contributions?: Array<{ pa?: string | number; average?: string | number }>;
  notas_por_aporte?: {
    ap1?: { pa?: string; prom?: string };
    ap2?: { pa?: string; prom?: string };
    ap3?: { pa?: string; prom?: string };
  };
  formula?: string;
  final?: string | number;
  ap3_pending?: boolean;
  needed_ap3?: number | null;
  shift?: string;
  section?: string;
  teacher?: string;
}

export interface ErpGradesResponse {
  ok: true;
  kind: 'grades';
  title: string;
  semester: string;
  semesters?: string[];
  selected_semester?: string;
  courses: ErpGradeCourse[];
  cacheHit?: boolean;
}

export interface ErpAttendanceCourse {
  code?: string;
  name: string;
  section?: string;
  teacher?: string;
  classes: number | string;
  classes_count?: number;
  absences: number | string | null;
  justified: number | string | null;
  present: number | string | null;
  late: number | string | null;
  absences_pct?: number;
  justified_pct?: number;
  present_pct?: number;
  late_pct?: number;
  attended_pct?: number;
  absences_count?: number;
  justified_count?: number;
  present_count?: number;
  late_count?: number;
  risk_level?: 'ok' | 'warn' | 'danger';
}

export interface ErpAttendanceResponse {
  ok: true;
  kind: 'attendance';
  title: string;
  semester: string;
  semesters?: string[];
  selected_semester?: string;
  courses: ErpAttendanceCourse[];
  cacheHit?: boolean;
}

export interface ErpSurveyItem {
  nro: string;
  semestre: string;
  evaluado: string;
  nombre: string;
  estado: string;
  id_encuesta: string;
  id_poblacion: string;
  modo: string;
}

export interface ErpSurveysResponse {
  ok: true;
  total_encuestas: number;
  encuestas: ErpSurveyItem[];
}

export interface ErpSurveyRoomResponse {
  ok: true;
  mensaje: string;
  sala_id: string;
  total_preguntas: number;
  informacion_general: {
    encuestado: string;
    titulo: string;
    descripcion: string;
    semestre: string;
    imagen_base64?: string | null;
  };
}

export interface ErpSurveyOption {
  id_opcion: string;
  texto: string;
  valor: number;
}

export interface ErpSurveyQuestion {
  id_pregunta?: string;
  texto: string;
  opciones: ErpSurveyOption[];
  respuesta_seleccionada?: ErpSurveyOption;
}

export interface ErpSurveyQuestionsResponse {
  ok: true;
  sala_id: string;
  version_usada: string;
  total_preguntas: number;
  informacion_general: ErpSurveyRoomResponse['informacion_general'];
  secciones: Array<{
    titulo?: string;
    preguntas: ErpSurveyQuestion[];
  }>;
  respuestas_sugeridas?: Array<{ idOpt: string; value: number; comm?: string }>;
}

export interface ErpSurveyAnswer {
  idOpt: string | number;
  value: string | number;
  comm?: string;
}

export interface BackendVoiceModel {
  id: string;
  nombre_visible: string;
  descripcion?: string | null;
  activo: boolean;
  es_default: boolean;
  orden: number;
}

export interface VoicePackPiece {
  categoria: 'horario_bloque' | 'frase_sistema';
  clave: string;
  texto: string;
  durationMs?: number | null;
  url: string;
  sizeBytes: number;
  audioBase64?: string;
}

export interface VoicePackCourse {
  cursoKey: string;
  moodleCourseId?: string | null;
  nombreOficial: string;
  texto: string;
  url: string;
  durationMs?: number | null;
  sizeBytes: number;
  generatedNow?: boolean;
  audioBase64?: string;
}

export interface VoicePackSalon {
  salonKey: string;
  salonLabel: string;
  pabellon: string;
  numero: string;
  texto: string;
  url: string | null;
  durationMs?: number | null;
  sizeBytes: number;
  generatedNow?: boolean;
  audioBase64?: string;
}

export interface VoicePackResponse {
  ok: true;
  voiceId: string;
  formato: 'opus' | 'mp3';
  mimeType: string;
  inline: boolean;
  totalClips: number;
  totalAudioBytes: number;
  recienGenerados: number;
  cacheHit: boolean;
  durationMs: number;
  piezasFijas: VoicePackPiece[];
  cursos: VoicePackCourse[];
  salones?: VoicePackSalon[];
}

export interface UserActivityItem {
  id: string;
  client_id?: string | null;
  course_id?: string | null;
  course_name?: string | null;
  kind: 'actividad' | 'apunte' | 'recordatorio' | string;
  title: string;
  description: string;
  due_label: string;
  time_range: string;
  modality: string;
  accent: 'blue' | 'purple' | string;
  completed: boolean;
  created_at?: string;
  updated_at?: string;
}

// ============================================================
// Sincronización Auth + Estado local + Servicios API
// ============================================================
export async function checkBackendHealth(): Promise<{
  ok: boolean;
  service?: string;
  latencyMs: number;
  dbOk?: boolean;
  storageOk?: boolean;
  error?: string;
}> {
  const started = performance.now();
  try {
    const res = await uaxRequest<{
      ok: boolean;
      service?: string;
      db?: { ok?: boolean };
      storage?: { ok?: boolean };
    }>('/api/v1/health', { auth: false, timeoutMs: 8000 });
    return {
      ok: Boolean(res.ok),
      service: res.service,
      latencyMs: Math.round(performance.now() - started),
      dbOk: Boolean(res.db?.ok),
      storageOk: Boolean(res.storage?.ok),
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      error: err instanceof Error ? err.message : 'Sin conexión con Backend',
    };
  }
}

export async function syncUserSummaryToState(user?: BackendUserSummary | null): Promise<void> {
  if (!user) return;
  const current = await loadUaxState();

  const firstName = user.nombres?.trim() || current.profile.firstName;
  const lastName = user.apellidos?.trim() || current.profile.lastName;
  const firstToken = firstName.split(/\s+/)[0] || firstName;
  const lastInitial = lastName ? lastName.charAt(0).toUpperCase() : '';
  const shortName =
    user.nombres && user.apellidos
      ? `${firstToken}${lastInitial ? ` ${lastInitial}.` : ''}`
      : user.nombre_completo?.trim() || current.profile.name;

  await saveUaxState({
    onboardingDone: current.onboardingDone || Boolean(user.plataformas_completas),
    profileDone: current.profileDone || (user.etapa_registro ?? 0) >= 4,
    profile: {
      ...current.profile,
      firstName,
      lastName,
      name: shortName,
      voice: user.voice_enabled === false ? 'none' : user.voice_model_id || current.profile.voice,
      voiceEnabled: user.voice_enabled !== false,
      voiceNotificationsEnabled: user.voice_notifications_enabled !== false,
      thinkingStyle: user.thinking_style || current.profile.thinkingStyle,
      avatarDataUrl: user.imagen_url || current.profile.avatarDataUrl,
    },
    connections: {
      erp: user.erp_estado === 'activo' ? true : current.connections.erp,
      moodle: user.aula_estado === 'activo' ? true : current.connections.moodle,
    },
  });

  await setCache('auth:me', { ok: true, user }, { namespace: 'auth', ttlMs: 12 * 60 * 60 * 1000 });
}

export async function getCachedUserSummary(): Promise<BackendUserSummary | null> {
  const cached = await getCache<AuthMeResponse>('auth:me', { allowExpired: true });
  return cached?.data?.user ?? null;
}

export async function authRegister(input: {
  codigo: string;
  pass: string;
  voice_model_id?: string;
  thinking_style?: string;
}): Promise<AuthTokenResponse> {
  const res = await uaxRequest<AuthTokenResponse>('/api/v1/auth/register', {
    method: 'POST',
    auth: false,
    body: input,
  });
  await setAuthToken(res.token, res.expiresAt);
  await syncUserSummaryToState(res.user);
  return res;
}

export async function authLogin(input: {
  codigo: string;
  pass: string;
}): Promise<AuthTokenResponse> {
  const res = await uaxRequest<AuthTokenResponse>('/api/v1/auth/login', {
    method: 'POST',
    auth: false,
    body: input,
  });
  await setAuthToken(res.token, res.expiresAt);
  await syncUserSummaryToState(res.user);
  return res;
}

export async function authMe(forceRefresh = false): Promise<AuthMeResponse> {
  const { data, fromCache } = await uaxCachedGet<AuthMeResponse>('auth:me', '/api/v1/auth/me', {
    namespace: 'auth',
    ttlMs: 12 * 60 * 60 * 1000,
    forceRefresh,
  });
  if (!fromCache) {
    await syncUserSummaryToState(data.user);
  }
  return data;
}

export async function authUpdatePreferences(input: {
  voice_model_id?: string;
  voice_enabled?: boolean;
  voice_notifications_enabled?: boolean;
  theme_id?: string;
  theme_mode?: 'light' | 'dark';
  thinking_style?: string;
}) {
  const res = await uaxRequest<{ ok: true; user: BackendUserSummary }>('/api/v1/auth/preferencias', {
    method: 'PATCH',
    body: input,
  });
  await syncUserSummaryToState(res.user);
  return res;
}

export async function authConnectErp(input: { cookie?: string; user?: string; pass?: string }) {
  const res = await uaxRequest<{
    ok: true;
    erpCodigo: string;
    datos: Record<string, unknown>;
    imagenUrl?: string | null;
    stage: number;
    user: BackendUserSummary;
  }>('/api/v1/auth/connect/erp', {
    method: 'POST',
    body: input,
    timeoutMs: 60_000,
  });
  await syncUserSummaryToState(res.user);
  return res;
}

export async function authConnectAula(input: {
  cookie: string;
  mode?: 'unlimited' | 'keep';
}) {
  const res = await uaxRequest<{
    ok: true;
    moodle_userid: number;
    token_name: string;
    valid_until: string;
    is_unlimited: boolean;
    profile: Record<string, unknown>;
    stage: number;
    user: BackendUserSummary;
  }>('/api/v1/auth/connect/aula', {
    method: 'POST',
    body: { mode: 'unlimited', ...input },
    timeoutMs: 60_000,
  });
  await syncUserSummaryToState(res.user);
  return res;
}

export async function authOnboarding(input: {
  erp_cookie?: string;
  erp_user?: string;
  erp_pass?: string;
  aula_cookie?: string;
  aula_mode?: 'unlimited' | 'keep';
  voice_model_id?: string;
  thinking_style?: string;
}) {
  const res = await uaxRequest<{
    ok: true;
    results: Record<string, unknown>;
    user: BackendUserSummary;
  }>('/api/v1/auth/onboarding', {
    method: 'POST',
    body: input,
    timeoutMs: 90_000,
  });
  await syncUserSummaryToState(res.user);
  return res;
}

// ============================================================
// Aula Virtual (Moodle) — Caché local largo por ID + sincronización manual
// ============================================================
const TTL_STATIC_MS = 24 * 60 * 60 * 1000;
const TTL_RADAR_MS = 15 * 60 * 1000;

export async function getAulaCourses(refresh = false) {
  const qs = refresh ? '?refresh=1' : '';
  const res = await uaxCachedGet<AulaCoursesResponse>('aula:cursos', `/api/v1/aula/cursos${qs}`, {
    namespace: 'aula',
    ttlMs: TTL_STATIC_MS,
    forceRefresh: refresh,
  });
  if (!res.fromCache && Array.isArray(res.data.courses)) {
    for (const c of res.data.courses) {
      await setCache(`aula:course:${c.id}:meta`, c, {
        namespace: 'aula',
        ttlMs: TTL_STATIC_MS,
      }).catch(() => {});
    }
  }
  return res;
}

export async function getCachedCourseMetaById(courseId: number | string): Promise<AulaCourseItem | null> {
  const rec = await getCache<AulaCourseItem>(`aula:course:${courseId}:meta`, { allowExpired: true });
  return rec?.data ?? null;
}

export async function saveCourseMetaById(course: AulaCourseItem): Promise<void> {
  await setCache(`aula:course:${course.id}:meta`, course, {
    namespace: 'aula',
    ttlMs: TTL_STATIC_MS,
  });
}

export async function getAulaRadar(options?: {
  refresh?: boolean;
  includePast?: boolean;
  concurrency?: number;
  courseId?: number;
  onRevalidate?: (freshData: AulaRadarResponse) => void;
}) {
  const params = new URLSearchParams();
  // Elemento dinámico: siempre en vivo (?refresh=1) salvo refresh===false explícito
  if (options?.refresh !== false) params.set('refresh', '1');
  if (options?.includePast) params.set('includePast', '1');
  if (options?.concurrency) params.set('concurrency', String(options.concurrency));
  if (options?.courseId) params.set('courseId', String(options.courseId));
  const qs = params.toString() ? `?${params.toString()}` : '';
  const cacheKey = options?.courseId ? `aula:radar:course:${options.courseId}` : 'aula:radar';
  return uaxCachedGet<AulaRadarResponse>(cacheKey, `/api/v1/aula/radar${qs}`, {
    namespace: 'aula',
    ttlMs: TTL_RADAR_MS,
    networkFirst: true,
    forceRefresh: options?.refresh,
    timeoutMs: 60_000,
    onRevalidate: options?.onRevalidate,
  });
}

export async function getAulaCourseStructure(courseId: number | string, _refresh = true) {
  return uaxCachedGet<AulaCourseStructureResponse>(
    `aula:course:${courseId}:structure`,
    `/api/v1/aula/curso/${courseId}/structure?refresh=1`,
    { namespace: 'aula', ttlMs: TTL_STATIC_MS, networkFirst: true, forceRefresh: true }
  );
}

export async function getAulaCourseGrades(courseId: number | string, _refresh = true) {
  return uaxCachedGet<AulaCourseGradesResponse>(
    `aula:course:${courseId}:grades`,
    `/api/v1/aula/curso/${courseId}/grades?refresh=1`,
    { namespace: 'aula', ttlMs: TTL_STATIC_MS, networkFirst: true, forceRefresh: true }
  );
}

export async function getAulaCourseParticipants(
  courseId: number | string,
  page = 0,
  refresh = false
) {
  return uaxCachedGet<AulaCourseParticipantsResponse>(
    `aula:course:${courseId}:participants:${page}`,
    `/api/v1/aula/curso/${courseId}/participants?page=${page}`,
    { namespace: 'aula', ttlMs: TTL_STATIC_MS, forceRefresh: refresh }
  );
}

export async function getAulaCourseCompetencies(courseId: number | string, refresh = false) {
  return uaxCachedGet<AulaCourseCompetenciesResponse>(
    `aula:course:${courseId}:competencies`,
    `/api/v1/aula/curso/${courseId}/competencies`,
    { namespace: 'aula', ttlMs: TTL_STATIC_MS, forceRefresh: refresh }
  );
}

export async function getAulaActivityPreview(
  courseId: number | string,
  cmid: number | string,
  _refresh = true
) {
  return uaxCachedGet<AulaActivityPreviewResponse>(
    `aula:activity:${courseId}:${cmid}`,
    `/api/v1/aula/curso/${courseId}/activity?id=${cmid}&refresh=1`,
    {
      namespace: 'aula',
      ttlMs: 12 * 60 * 60 * 1000,
      networkFirst: true,
      forceRefresh: true,
      timeoutMs: 60_000,
    }
  );
}

export async function getAulaGeneral(
  kind: 'calendar' | 'grades' | 'notifications' | 'messages',
  refresh = false
) {
  return uaxCachedGet<AulaGeneralNotificationsResponse>(
    `aula:general:${kind}`,
    `/api/v1/aula/general?kind=${kind}`,
    { namespace: 'aula', ttlMs: 60_000, forceRefresh: refresh }
  );
}

export async function prepareAulaAssignment(courseId: number | string, cmid: number | string) {
  return uaxRequest<AulaAssignmentPrepResponse>(
    `/api/v1/aula/curso/${courseId}/assignment?id=${cmid}`,
    { method: 'GET', timeoutMs: 60_000 }
  );
}

export async function submitAulaAssignment(
  courseId: number | string,
  cmid: number | string,
  ticket: string,
  files: Array<{ name: string; data: string; mime?: string }>,
  options?: { removeFiles?: string[] }
) {
  const res = await uaxRequest<AulaSubmitAssignmentResponse>(
    `/api/v1/aula/curso/${courseId}/assignment?id=${cmid}`,
    {
      method: 'POST',
      body: {
        ticket,
        files,
        ...(options?.removeFiles?.length ? { remove_files: options.removeFiles } : {}),
      },
      timeoutMs: 60_000,
    }
  );
  await deleteCache('aula:radar').catch(() => {});
  await deleteCache(`aula:activity:${courseId}:${cmid}`).catch(() => {});
  return res;
}

export async function prepareRemoveAulaAssignment(courseId: number | string, cmid: number | string) {
  return uaxRequest<{ ok: true; ticket: string; files?: unknown[]; original?: string }>(
    `/api/v1/aula/curso/${courseId}/assignment/remove?id=${cmid}`,
    { method: 'GET', timeoutMs: 45_000 }
  );
}

export async function removeAulaAssignment(
  courseId: number | string,
  cmid: number | string,
  ticket: string
) {
  const res = await uaxRequest<{ ok: true; status?: string; files?: unknown[] }>(
    `/api/v1/aula/curso/${courseId}/assignment/remove?id=${cmid}`,
    {
      method: 'POST',
      body: { ticket },
      timeoutMs: 60_000,
    }
  );
  await deleteCache('aula:radar').catch(() => {});
  await deleteCache(`aula:activity:${courseId}:${cmid}`).catch(() => {});
  return res;
}

export async function getAulaAutologin(urltogo?: string) {
  return uaxRequest<{ ok: boolean; autologinUrl?: string; error?: string; waitSeconds?: number }>(
    '/api/v1/aula/autologin',
    {
      method: 'POST',
      body: urltogo ? { urltogo } : {},
    }
  );
}

function guessMimeFromName(name: string): string {
  const low = name.toLowerCase();
  if (low.endsWith('.pdf')) return 'application/pdf';
  if (low.endsWith('.png')) return 'image/png';
  if (low.endsWith('.jpg') || low.endsWith('.jpeg')) return 'image/jpeg';
  if (low.endsWith('.webp')) return 'image/webp';
  if (low.endsWith('.ppt') || low.endsWith('.pptx'))
    return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (low.endsWith('.doc') || low.endsWith('.docx'))
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  return 'application/octet-stream';
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

async function downloadAuthenticatedBinary(
  endpointPath: string,
  fallbackName = 'archivo.pdf'
): Promise<AulaFileDownloadResult> {
  const baseUrl = await getApiBaseUrl();
  const token = await getAuthToken();
  if (!token) {
    throw new UaxApiError('Inicia sesión primero para descargar archivos de Moodle.', 401);
  }

  const endpoint = `${baseUrl}${endpointPath}`;
  const safeFallback = fallbackName.replace(/[^A-Za-z0-9._-]/g, '_') || 'archivo.pdf';

  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url: endpoint,
      headers: { Authorization: `Bearer ${token}` },
      responseType: 'blob',
      connectTimeout: 20000,
      readTimeout: 60000,
    });

    if (res.status < 200 || res.status >= 300 || typeof res.data !== 'string') {
      throw new UaxApiError(`Error descargando archivo (HTTP ${res.status})`, res.status);
    }

    const headerType =
      res.headers?.['Content-Type'] || res.headers?.['content-type'] || guessMimeFromName(safeFallback);
    const cleanB64 = res.data.replace(/^data:[^;]+;base64,/, '');
    const blob = base64ToBlob(cleanB64, headerType);
    const blobUrl = URL.createObjectURL(blob);

    let savedUri: string | undefined;
    try {
      const wrote = await Filesystem.writeFile({
        path: `uax_downloads/${Date.now()}_${safeFallback}`,
        data: cleanB64,
        directory: Directory.Cache,
        recursive: true,
      });
      savedUri = wrote.uri;
    } catch {
      // No bloquear vista previa si falla guardado en caché
    }

    return {
      blobUrl,
      mimeType: headerType,
      filename: safeFallback,
      sizeBytes: blob.size,
      base64: cleanB64,
      savedUri,
    };
  }

  const resp = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!resp.ok) {
    throw new UaxApiError(`Error descargando archivo (HTTP ${resp.status})`, resp.status);
  }
  const blob = await resp.blob();
  const blobUrl = URL.createObjectURL(blob);
  return {
    blobUrl,
    mimeType: blob.type || guessMimeFromName(safeFallback),
    filename: safeFallback,
    sizeBytes: blob.size,
  };
}

export async function downloadAulaFileAuthenticated(
  fileUrl: string,
  fallbackName = 'archivo.pdf'
): Promise<AulaFileDownloadResult> {
  return downloadAuthenticatedBinary(
    `/api/v1/aula/file?url=${encodeURIComponent(fileUrl)}`,
    fallbackName
  );
}

export async function downloadAulaWatchFileAuthenticated(
  watchId: string,
  filename = 'archivo.pdf'
): Promise<AulaFileDownloadResult> {
  return downloadAuthenticatedBinary(
    `/api/v1/aula/watch/${encodeURIComponent(watchId)}/file?name=${encodeURIComponent(filename)}`,
    filename
  );
}

export async function listAulaWatches() {
  return uaxRequest<{ ok: true; watches?: AulaWatchItem[]; items?: AulaWatchItem[] }>(
    '/api/v1/aula/watch',
    { method: 'GET' }
  );
}

export async function createAulaWatch(payload: {
  course_id: number;
  activity_id: number;
  files: Array<{ name: string; data: string; mime?: string }>;
  keep_file_names?: string[];
  confirmed: true;
}) {
  return uaxRequest<{ ok: true; watch?: AulaWatchItem }>('/api/v1/aula/watch', {
    method: 'POST',
    body: payload,
    timeoutMs: 60_000,
  });
}

export async function cancelAulaWatch(watchId: string) {
  return uaxRequest<{ ok: boolean }>(`/api/v1/aula/watch/${encodeURIComponent(watchId)}`, {
    method: 'DELETE',
  });
}

export async function pingAulaSession(allowAutoMint = true) {
  return uaxRequest<{ ok: boolean; mode?: string; waitSeconds?: number; error?: string }>(
    '/api/v1/aula/session/ping',
    { method: 'POST', body: { allowAutoMint } }
  );
}

export async function refreshAulaBackend() {
  await deleteCache('aula:cursos').catch(() => {});
  await deleteCache('aula:radar').catch(() => {});
  return uaxRequest<{ ok: true; message: string }>('/api/v1/aula/refresh', { method: 'POST' });
}

// ============================================================
// ERP University
// ============================================================
export async function getErpProfile(refresh = false) {
  const qs = refresh ? '?refresh=1' : '';
  return uaxCachedGet<{
    ok: true;
    data: Record<string, string>;
    semesters: string[];
    selected_semester: string;
    reports: Array<{ key: string; label: string; available: boolean }>;
  }>('erp:profile', `/api/v1/erp/profile${qs}`, {
    namespace: 'erp',
    ttlMs: TTL_STATIC_MS,
    forceRefresh: refresh,
  });
}

function buildErpQuery(options?: { semester?: string; refresh?: boolean }): string {
  const params = new URLSearchParams();
  if (options?.semester) params.set('semester', options.semester);
  if (options?.refresh) params.set('refresh', '1');
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function getErpSchedule(options?: {
  semester?: string;
  refresh?: boolean;
  onRevalidate?: (freshData: ErpScheduleResponse) => void;
}) {
  const qs = buildErpQuery(options);
  return uaxCachedGet<ErpScheduleResponse>(
    `erp:schedule:${options?.semester || 'current'}`,
    `/api/v1/erp/schedule${qs}`,
    {
      namespace: 'erp',
      ttlMs: TTL_STATIC_MS,
      forceRefresh: options?.refresh,
      onRevalidate: options?.onRevalidate,
    }
  );
}

export async function clearErpLocalCache() {
  try {
    await clearCacheNamespace('erp');
  } catch {
    // Ignorar fallo limpiando caché local
  }
}

export async function getErpGrades(options?: { semester?: string; refresh?: boolean }) {
  const qs = buildErpQuery({ ...options, refresh: true });
  return uaxCachedGet<ErpGradesResponse>(
    `erp:grades:${options?.semester || 'current'}`,
    `/api/v1/erp/grades${qs}`,
    { namespace: 'erp', ttlMs: TTL_STATIC_MS, networkFirst: true, forceRefresh: true }
  );
}

export async function getErpAttendance(options?: { semester?: string; refresh?: boolean }) {
  const qs = buildErpQuery({ ...options, refresh: true });
  return uaxCachedGet<ErpAttendanceResponse>(
    `erp:attendance:${options?.semester || 'current'}`,
    `/api/v1/erp/attendance${qs}`,
    { namespace: 'erp', ttlMs: TTL_STATIC_MS, networkFirst: true, forceRefresh: true }
  );
}

export async function getErpComplete(options?: {
  semester?: string;
  kinds?: string[];
  refresh?: boolean;
}) {
  const params = new URLSearchParams();
  if (options?.semester) params.set('semester', options.semester);
  if (options?.kinds?.length) params.set('kinds', options.kinds.join(','));
  if (options?.refresh) params.set('refresh', '1');
  const qs = params.toString() ? `?${params.toString()}` : '';
  return uaxRequest<{
    ok: true;
    semester: string;
    reports: Record<string, unknown>;
    errors: Record<string, string>;
  }>(`/api/v1/erp/complete${qs}`, { method: 'GET', timeoutMs: 60_000 });
}

export async function refreshErpBackend() {
  return uaxRequest<{ ok: true; message: string }>('/api/v1/erp/refresh', { method: 'POST' });
}

export async function getErpSurveys() {
  return uaxRequest<ErpSurveysResponse>('/api/v1/erp/encuestas', { method: 'GET' });
}

export async function openErpSurveyRoom(nro: string) {
  return uaxRequest<ErpSurveyRoomResponse>(`/api/v1/erp/encuestas/${encodeURIComponent(nro)}/sala`, {
    method: 'POST',
  });
}

export async function getErpSurveyQuestions(salaId: string, version: '1' | '2' | '3') {
  return uaxRequest<ErpSurveyQuestionsResponse>(
    `/api/v1/erp/encuestas/sala/${encodeURIComponent(salaId)}?version=${version}`,
    { method: 'GET' }
  );
}

export async function submitErpSurvey(salaId: string, respuestas: ErpSurveyAnswer[]) {
  return uaxRequest<{ ok: true; mensaje: string; respuesta_universidad: string }>(
    `/api/v1/erp/encuestas/sala/${encodeURIComponent(salaId)}/enviar`,
    {
      method: 'POST',
      body: { respuestas },
    }
  );
}

// ============================================================
// Actividades / Apuntes Sincronizados (Offline + PostgreSQL)
// ============================================================
export async function getUserActivities(
  kind?: 'actividad' | 'apunte' | 'recordatorio',
  _refresh = true,
  onRevalidate?: (freshData: UserActivityItem[]) => void
): Promise<{ data: UserActivityItem[]; fromCache: boolean }> {
  const key = `user:actividades:${kind || 'all'}`;
  const qs = kind ? `?kind=${encodeURIComponent(kind)}&refresh=1` : '?refresh=1';
  const res = await uaxCachedGet<{ ok: true; count: number; actividades: UserActivityItem[] }>(
    key,
    `/api/v1/actividades${qs}`,
    {
      namespace: 'actividades',
      ttlMs: TTL_RADAR_MS,
      networkFirst: true,
      forceRefresh: true,
      onRevalidate: onRevalidate ? (fresh) => onRevalidate(fresh.actividades || []) : undefined,
    }
  );
  return { data: res.data.actividades || [], fromCache: res.fromCache };
}

export async function createUserActivity(input: {
  client_id?: string;
  course_id?: string | null;
  course_name?: string | null;
  kind?: 'actividad' | 'apunte' | 'recordatorio';
  title: string;
  description?: string;
  due_label?: string;
  time_range?: string;
  modality?: string;
  accent?: 'blue' | 'purple';
  completed?: boolean;
}): Promise<UserActivityItem> {
  const clientId = input.client_id || `cli-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const optimistic: UserActivityItem = {
    id: clientId,
    client_id: clientId,
    course_id: input.course_id ?? null,
    course_name: input.course_name ?? null,
    kind: input.kind || 'actividad',
    title: input.title,
    description: input.description || '',
    due_label: input.due_label || 'Hoy',
    time_range: input.time_range || '',
    modality: input.modality || 'Personal',
    accent: input.accent || 'blue',
    completed: Boolean(input.completed),
    updated_at: new Date().toISOString(),
  };

  try {
    const res = await uaxRequest<{ ok: true; actividad: UserActivityItem }>('/api/v1/actividades', {
      method: 'POST',
      body: { ...input, client_id: clientId },
    });
    await deleteCache(`user:actividades:${optimistic.kind}`).catch(() => {});
    await deleteCache('user:actividades:all').catch(() => {});
    return res.actividad;
  } catch {
    return optimistic;
  }
}

export async function updateUserActivity(
  id: string,
  patch: Partial<Pick<UserActivityItem, 'title' | 'description' | 'completed' | 'due_label' | 'time_range'>>
): Promise<UserActivityItem | null> {
  try {
    const res = await uaxRequest<{ ok: true; actividad: UserActivityItem }>(
      `/api/v1/actividades/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: patch }
    );
    await deleteCache('user:actividades:actividad').catch(() => {});
    await deleteCache('user:actividades:apunte').catch(() => {});
    await deleteCache('user:actividades:all').catch(() => {});
    return res.actividad;
  } catch {
    return null;
  }
}

export async function deleteUserActivity(id: string): Promise<boolean> {
  try {
    await uaxRequest<{ ok: true }>(`/api/v1/actividades/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    await deleteCache('user:actividades:actividad').catch(() => {});
    await deleteCache('user:actividades:apunte').catch(() => {});
    await deleteCache('user:actividades:all').catch(() => {});
    return true;
  } catch {
    return false;
  }
}

// ============================================================
// Voces (Opus Pack) y cálculo de próxima clase
// ============================================================
export async function getBackendVoices(): Promise<BackendVoiceModel[]> {
  const res = await uaxRequest<{ ok: true; voces: BackendVoiceModel[] }>('/api/v1/voces', {
    auth: false,
    timeoutMs: 10_000,
  });
  return Array.isArray(res.voces) ? res.voces : [];
}

export async function fetchVoicePack(options?: {
  voiceId?: string;
  cursos?: Array<{ nombre: string; moodleCourseId?: string; docente?: string; textoLocucion?: string }>;
  salones?: string[];
  incluirPiezasFijas?: boolean;
  incluirSalones?: boolean;
  generarFaltantes?: boolean;
  formato?: 'opus' | 'mp3';
  inline?: boolean;
}): Promise<VoicePackResponse> {
  return uaxRequest<VoicePackResponse>('/api/v1/voces/pack', {
    method: 'POST',
    timeoutMs: 90_000,
    body: {
      formato: 'opus',
      inline: true,
      incluirPiezasFijas: true,
      incluirSalones: true,
      generarFaltantes: true,
      ...(options ?? {}),
    },
  });
}

const WEEK_DAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function parseMinutes(hhmm: string): number {
  const m = hhmm.match(/(\d{1,2}):(\d{2})(?:\s*(a\.?m\.?|p\.?m\.?))?/i);
  if (!m) return -1;
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const meridiem = (m[3] || '').toLowerCase().replace(/\./g, '');
  if (meridiem === 'pm' && hh < 12) hh += 12;
  if (meridiem === 'am' && hh === 12) hh = 0;
  return hh * 60 + mm;
}

function to24h(hhmm: string, explicit24?: string): string {
  if (explicit24 && /^\d{1,2}:\d{2}$/.test(explicit24)) {
    return explicit24.padStart(5, '0');
  }
  const mins = parseMinutes(hhmm);
  if (mins < 0) return '';
  const hh = String(Math.floor(mins / 60)).padStart(2, '0');
  const mm = String(mins % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function computeNextClassFromSchedule(classes: ErpScheduleClass[]): {
  label: string;
  course: string;
  room: string;
  start: string;
  end: string;
  start_24: string;
  end_24: string;
  salon_key: string;
  pabellon: string;
} | null {
  if (!Array.isArray(classes) || classes.length === 0) return null;

  const now = new Date();
  const todayIdx = now.getDay();
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const dayOffset = (dayName: string): number => {
    const clean = dayName.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (let i = 0; i < WEEK_DAYS.length; i++) {
      const target = WEEK_DAYS[i].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (clean.startsWith(target.slice(0, 3))) {
        return (i - todayIdx + 7) % 7;
      }
    }
    return 7;
  };

  let best: { item: ErpScheduleClass; deltaMinutes: number; ongoing: boolean } | null = null;

  for (const item of classes) {
    const startMin = parseMinutes(item.start_24 || item.start);
    const endMin = parseMinutes(item.end_24 || item.end);
    if (startMin < 0) continue;

    let offsetDays = dayOffset(item.day);
    const ongoing = offsetDays === 0 && endMin > nowMin && nowMin >= startMin;
    if (offsetDays === 0 && !ongoing && startMin < nowMin) {
      offsetDays = 7;
    }

    const deltaMinutes = ongoing ? 0 : offsetDays * 1440 + (startMin - nowMin);
    if (!best || deltaMinutes < best.deltaMinutes) {
      best = { item, deltaMinutes, ongoing };
    }
  }

  const chosen = best ? best.item : classes[0];
  const label = !best
    ? `${chosen.day} · ${chosen.start}`
    : best.ongoing
      ? `En curso ahora · hasta ${chosen.end}`
      : best.deltaMinutes <= 60
        ? `Próxima clase en ${Math.max(1, best.deltaMinutes)} min`
        : `${chosen.day} · ${chosen.start}`;

  const roomClean = chosen.room || chosen.type || 'UAC';
  const salonKey =
    chosen.salon_key ||
    roomClean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

  return {
    label,
    course: chosen.course,
    room: roomClean,
    start: chosen.start,
    end: chosen.end,
    start_24: to24h(chosen.start, chosen.start_24),
    end_24: to24h(chosen.end, chosen.end_24),
    salon_key: salonKey,
    pabellon: chosen.pabellon || '',
  };
}

// ============================================================
// Servidor MCP Personal (/api/v1/mcp/connection & /mcp/:user/:token)
// ============================================================
export interface McpConnectionResponse {
  ok: boolean;
  active: boolean;
  id?: string;
  codigo?: string;
  token?: string;
  path?: string;
  url?: string;
  label?: string;
  enabled?: boolean;
  last_used_at?: string | null;
  calls_count?: number;
  created_at?: string;
  updated_at?: string;
  tools_count?: number;
  mcpConfig?: {
    mcpServers: Record<string, { type: string; url: string }>;
  };
}

export async function getMcpConnection() {
  return uaxRequest<McpConnectionResponse>('/api/v1/mcp/connection', { method: 'GET' });
}

export async function createMcpConnection(rotate = false, label?: string) {
  return uaxRequest<McpConnectionResponse>('/api/v1/mcp/connection', {
    method: 'POST',
    body: { rotate, ...(label ? { label } : {}) },
  });
}

export async function revokeMcpConnection() {
  return uaxRequest<{ ok: boolean; revoked: boolean }>('/api/v1/mcp/connection', {
    method: 'DELETE',
  });
}

// ============================================================
// Notificaciones Push FCM con Voz (/api/v1/notificaciones/*)
// ============================================================
export interface PushDeviceSummary {
  id: string;
  platform: string;
  device_label: string | null;
  app_version: string | null;
  enabled: boolean;
  last_seen_at: string;
  tokenPrefix: string;
}

export interface PushStatusResponse {
  ok: boolean;
  fcm: {
    configured: boolean;
    projectId: string | null;
    clientEmail: string | null;
    error?: string;
  };
  monitor: {
    enabled: boolean;
    running: boolean;
    intervalMs: number;
    lastRunAt: string | null;
  };
  devicesCount: number;
  devices: PushDeviceSummary[];
  history: Array<{
    id: string;
    tipo: string;
    course_name: string | null;
    title: string;
    body: string;
    audio_url: string | null;
    status: string;
    sent_at: string;
  }>;
}

export async function registerPushDevice(payload: {
  fcmToken: string;
  platform?: 'android' | 'ios' | 'web';
  deviceLabel?: string;
  appVersion?: string;
}) {
  return uaxRequest<{ ok: boolean; device: PushDeviceSummary }>('/api/v1/notificaciones/register', {
    method: 'POST',
    body: payload,
  });
}

export async function unregisterPushDevice(fcmToken?: string) {
  return uaxRequest<{ ok: boolean; disabledCount: number }>('/api/v1/notificaciones/register', {
    method: 'DELETE',
    body: fcmToken ? { fcmToken } : {},
  });
}

export async function getPushStatus() {
  return uaxRequest<PushStatusResponse>('/api/v1/notificaciones/status', {
    method: 'GET',
  });
}

export async function sendTestPushNotification(payload?: {
  title?: string;
  body?: string;
  audioUrl?: string;
  courseName?: string;
  alertKind?: 'task_new' | 'task_due_24h' | 'task_due_3h';
}) {
  return uaxRequest<{
    ok: boolean;
    devicesTotal: number;
    sentCount: number;
    audioUrl?: string;
    reason?: string;
  }>('/api/v1/notificaciones/test', {
    method: 'POST',
    body: payload ?? {},
  });
}

export async function scanPushTasks(options?: { dryRun?: boolean; forceRefresh?: boolean }) {
  return uaxRequest<Record<string, any>>('/api/v1/notificaciones/scan', {
    method: 'POST',
    body: options ?? {},
  });
}

// ============================================================
// Bolsa Laboral UAC (/api/v1/bolsa-laboral)
// ============================================================
export interface BolsaLaboralItem {
  id: number;
  slug: string;
  title: string;
  company: string;
  summary: string;
  published_date: string;
  published_label: string;
  is_private: boolean;
  open_to_all: boolean;
  careers: string[];
  study_level: 'Pregrado' | 'Posgrado' | 'Pregrado / Posgrado' | 'Todos';
  cover_image: string | null;
  cover_query: string;
  logo_url: string | null;
  location: string | null;
  salary: string | null;
  deadline: string | null;
  official_url: string;
}

export interface BolsaLaboralDetail extends BolsaLaboralItem {
  requirements: string[];
  functions: string[];
  benefits: string[];
  emails: string[];
  phones: string[];
  apply_links: string[];
  plain_body: string;
}

export interface BolsaLaboralPageResponse {
  ok: boolean;
  items: BolsaLaboralItem[];
  page: number;
  per_page: number;
  total: number;
  last_page: number;
  has_more: boolean;
  next_page: number | null;
  cached_at: string;
  cooldown_remaining_seconds: number;
}

export interface BolsaLaboralDetailResponse {
  ok: boolean;
  job: BolsaLaboralDetail;
}

export async function getBolsaLaboralPage(params: {
  page?: number;
  limit?: number;
  search?: string;
  career?: string;
  refresh?: boolean;
}) {
  const page = params.page ?? 1;
  const limit = params.limit ?? 6;
  const search = params.search?.trim() || '';
  const career = params.career?.trim() || '';
  const qs = new URLSearchParams();
  qs.set('page', String(page));
  qs.set('limit', String(limit));
  if (search) qs.set('search', search);
  if (career) qs.set('career', career);
  if (params.refresh) qs.set('refresh', '1');

  const path = `/api/v1/bolsa-laboral?${qs.toString()}`;
  if (params.refresh) {
    const data = await uaxRequest<BolsaLaboralPageResponse>(path, { method: 'GET' });
    return { data, fromCache: false };
  }
  const cacheKey = `bolsa:p${page}:l${limit}:s${search.toLowerCase()}:c${career.toLowerCase()}`;
  return uaxCachedGet<BolsaLaboralPageResponse>(cacheKey, path, {
    namespace: 'bolsa',
    ttlMs: 15 * 60 * 1000,
    networkFirst: true,
    timeoutMs: 20_000,
  });
}

export async function getBolsaLaboralDetail(slug: string) {
  return uaxCachedGet<BolsaLaboralDetailResponse>(
    `bolsa:detail:${slug}`,
    `/api/v1/bolsa-laboral/detalle/${encodeURIComponent(slug)}`,
    {
      namespace: 'bolsa',
      ttlMs: 30 * 60 * 1000,
      networkFirst: false,
      timeoutMs: 20_000,
    }
  );
}
