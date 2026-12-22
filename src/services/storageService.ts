import {
  AttachedDoc,
  AuditLogAction,
  AuditLogEntry,
  AuditLogFieldChange,
  DatabaseState,
  DocumentTemplate,
  LegalEntity,
  LegalEntityProfile,
  Tab,
  Tag
} from '../types/database';
import {
  DEFAULT_LEGAL_ENTITY_PROFILE,
  INITIAL_DATABASE_STATE,
  INITIAL_SHARED_NORMATIVE_DOCS
} from '../data/initialDatabase';
import { BUILT_IN_TEMPLATES } from '../data/builtInTemplates';
import { AUTOMATION_DOCX_TEMPLATES } from '../data/automationDocxTemplates';
import { normalizeLLMConfig } from '../data/llmProviders';
import {
  getCurrentRevision,
  localApiClient,
  NativeErrorKind,
  NativeHealthResponse,
  SaveDatabaseOptions,
  SaveDatabaseResult,
  StorageMode
} from './localApiClient';
import { integrityService } from './integrityService';
import { workspaceFolderService } from './workspaceFolderService';
import { moduleService } from './moduleService';
import { DEFAULT_INSTALLED_MODULES, MODULE_DEFINITIONS } from '../data/modules';
import {
  normalizeDeadlineAppSettings,
  normalizeDeadlineCellValue,
  normalizeDeadlineColumnConfig
} from './deadlineService';

export const STORAGE_KEY = 'ot_base_database_v1';
const LEGACY_MIGRATION_DONE_KEY = 'ot_base_migrated_to_native_v1';
export const PRE_RESTORE_BACKUP_KEY = 'ot_base_pre_restore_backup_v1';
export const WEB_REVISION_KEY = 'ot_base_web_revision_v1';
export const WEB_TAB_SYNC_CHANNEL = 'ot_base_tab_sync_v1';
export const CURRENT_APP_DB_VERSION = '1.3.0';
export const MAX_AUDIT_LOG_ENTRIES = 1000;
export const PBKDF2_ITERATIONS = 210_000;
export const MIN_BACKUP_PASSPHRASE_LENGTH = 6;

const WEB_TAB_INSTANCE_ID = `tab_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
let knownWebRevision: number | null = null;

function readStoredWebRevision(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(WEB_REVISION_KEY);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function hasStoredWebRevisionKey(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(WEB_REVISION_KEY) !== null;
  } catch {
    return false;
  }
}

function writeStoredWebRevision(revision: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(WEB_REVISION_KEY, String(revision));
  } catch {
    // ignore quota/restricted storage errors
  }
}

function broadcastWebTabChange(revision: number): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(WEB_TAB_SYNC_CHANNEL);
    channel.postMessage({
      type: 'db_updated',
      revision,
      sourceTabId: WEB_TAB_INSTANCE_ID
    });
    channel.close();
  } catch {
    // BroadcastChannel may be unavailable in restricted contexts
  }
}

export function getWebRevision(): number {
  return knownWebRevision ?? readStoredWebRevision();
}

export function resetWebRevisionForTests(): void {
  knownWebRevision = null;
}

export interface WebTabSyncEvent {
  revision: number;
  source: 'broadcast' | 'storage';
}

export function subscribeWebTabChanges(
  onExternalChange: (event: WebTabSyncEvent) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let channel: BroadcastChannel | null = null;

  const notifyIfExternal = (incomingRev: number, source: 'broadcast' | 'storage') => {
    if (incomingRev <= 0) return;
    const baseline = knownWebRevision ?? readStoredWebRevision();
    if (incomingRev !== baseline) {
      onExternalChange({ revision: incomingRev, source });
    }
  };

  const handleStorage = (event: StorageEvent) => {
    if (event.key !== WEB_REVISION_KEY && event.key !== STORAGE_KEY) return;
    const storedRev = readStoredWebRevision();
    notifyIfExternal(storedRev, 'storage');
  };

  window.addEventListener('storage', handleStorage);

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(WEB_TAB_SYNC_CHANNEL);
      channel.onmessage = (msg: MessageEvent) => {
        const data = msg?.data;
        if (!data || typeof data !== 'object') return;
        if (data.sourceTabId === WEB_TAB_INSTANCE_ID) return;
        if (data.type === 'db_updated' && typeof data.revision === 'number') {
          notifyIfExternal(data.revision, 'broadcast');
        }
      };
    }
  } catch {
    channel = null;
  }

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) {
      try {
        channel.close();
      } catch {
        // ignore
      }
    }
  };
}

export type CloneEntityMode = 'structure_only' | 'structure_and_masters' | 'full_copy';

export type SaveStatusState =
  | 'idle'
  | 'saving'
  | 'saved'
  | 'error'
  | 'usb_disconnected'
  | 'conflict';

export interface NativeBootstrapResult {
  mode: StorageMode;
  state: DatabaseState;
  health?: NativeHealthResponse;
  migrationCandidate?: {
    legacyState: DatabaseState;
    legacyRowsCount: number;
    diskRowsCount: number;
  };
  loadError?: string;
  loadErrorKind?: NativeErrorKind;
  sessionLost?: boolean;
  /** Имя подключённой рабочей папки (режим file-handle). */
  workspaceFolderName?: string;
  /** Папка выбрана ранее, но браузер требует повторно подтвердить доступ. */
  workspaceNeedsPermission?: boolean;
}

export interface RecoveryEvaluation {
  action: 'none' | 'clear_error' | 'retry_unsaved' | 'conflict' | 'server_error';
  serverRevision?: number;
  errorKind?: NativeErrorKind;
  usbDisconnected?: boolean;
  message?: string;
}

/**
 * Pure decision helper for native server heartbeat / reconnect handling:
 * prevents overwriting newer disk DB during auto-recovery and distinguishes error categories.
 */
export function evaluateRecoveryState(params: {
  heartbeatOk: boolean;
  heartbeatRevision?: number;
  localRevision: number;
  hasUnsavedChanges: boolean;
  initialLoadFailed: boolean;
  currentSaveStatus: SaveStatusState;
  usbDisconnected?: boolean;
  errorKind?: NativeErrorKind;
  errorMessage?: string;
}): RecoveryEvaluation {
  if (!params.heartbeatOk) {
    const kind: NativeErrorKind =
      params.usbDisconnected || params.errorKind === 'usb'
        ? 'usb'
        : params.errorKind === 'session_lost'
          ? 'session_lost'
          : 'connection';
    return {
      action: 'server_error',
      errorKind: kind,
      usbDisconnected: Boolean(params.usbDisconnected || kind === 'usb'),
      message:
        params.errorMessage ||
        (kind === 'usb'
          ? 'Носитель или папка ./data недоступны (отключён USB-накопитель).'
          : 'Нет связи с локальным сервером OT-Baza.exe.')
    };
  }

  const serverRev = params.heartbeatRevision;
  if (
    typeof serverRev === 'number' &&
    serverRev > 0 &&
    params.localRevision > 0 &&
    serverRev !== params.localRevision
  ) {
    return {
      action: 'conflict',
      serverRevision: serverRev,
      errorKind: 'conflict',
      message: `База на диске была изменена (ревизия на диске №${serverRev}, в окне №${params.localRevision}). Выберите загрузку с диска или перезапись.`
    };
  }

  if (params.hasUnsavedChanges && !params.initialLoadFailed) {
    return {
      action: 'retry_unsaved',
      serverRevision: serverRev
    };
  }

  if (
    params.currentSaveStatus === 'error' ||
    params.currentSaveStatus === 'usb_disconnected' ||
    params.currentSaveStatus === 'conflict'
  ) {
    return {
      action: 'clear_error',
      serverRevision: serverRev
    };
  }

  return { action: 'none', serverRevision: serverRev };
}

export interface DatabaseSummary {
  version: string;
  lastSaved: string;
  entitiesCount: number;
  entityNames: string[];
  tabsCount: number;
  rowsCount: number;
  tagsCount: number;
  templatesCount: number;
  generatedDocsCount: number;
}

export interface DatabaseImportPreview {
  fileName?: string;
  sourceFormat: 'multi-entity' | 'legacy-v1';
  sourceVersion: string;
  incomingSummary: DatabaseSummary;
  normalizedState: DatabaseState;
  integritySummary: {
    brokenRelationsCount: number;
    orphanedCellsCount: number;
    brokenTagsCount: number;
  };
  warnings: string[];
}

export interface SafeRestoreResult {
  ok: boolean;
  state: DatabaseState;
  rolledBack: boolean;
  backupFileName?: string;
  error?: string;
}

export interface DatabaseTransitionOptions {
  touchTimestamp?: boolean;
}

export interface ExportDatabaseOptions {
  includeLlmApiKey?: boolean;
}

/**
 * Returns a safe copy of DatabaseState for file export/snapshots,
 * stripping sensitive credentials (LLM API key) by default.
 */
export function sanitizeDatabaseForExport(
  state: DatabaseState,
  options?: ExportDatabaseOptions
): DatabaseState {
  if (options?.includeLlmApiKey) {
    return state;
  }
  return {
    ...state,
    llmConfig: state.llmConfig
      ? {
          ...state.llmConfig,
          apiKey: ''
        }
      : normalizeLLMConfig()
  };
}

/**
 * Pure state transition for DatabaseState:
 * syncs active entity fields into `entities` and updates timestamps
 * only when `touchTimestamp !== false` (e.g. skipped on entity switch).
 */
export function applyDatabaseTransition(
  prev: DatabaseState,
  updater: (current: DatabaseState) => DatabaseState,
  options?: DatabaseTransitionOptions
): DatabaseState {
  const updated = updater(prev);
  if (updated === prev) {
    return prev;
  }

  const touchTimestamp = options?.touchTimestamp !== false;
  const now = touchTimestamp ? new Date().toISOString() : undefined;

  const entityExplicitlyChanged =
    updated.activeEntityId !== prev.activeEntityId || updated.entities !== prev.entities;

  const syncedEntities = entityExplicitlyChanged
    ? updated.entities
    : updated.entities.map((ent) =>
        ent.id === updated.activeEntityId
          ? {
              ...ent,
              tabs: updated.tabs,
              tags: updated.tags,
              templates: updated.templates,
              generatedDocs: updated.generatedDocs,
              employeeObligations: updated.employeeObligations || [],
              employeeEvents: updated.employeeEvents || [],
              auditLog: updated.auditLog ?? ent.auditLog ?? [],
              llmLogs: updated.llmLogs,
              ...(now ? { updatedAt: now } : {})
            }
          : ent
      );

  return {
    ...updated,
    entities: syncedEntities,
    lastSaved: now ?? updated.lastSaved
  };
}

export function formatAuditCellValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if ('actualDate' in obj || 'manualNextDate' in obj || 'note' in obj) {
      const parts: string[] = [];
      if (typeof obj.actualDate === 'string' && obj.actualDate) {
        parts.push(`факт: ${obj.actualDate}`);
      }
      if (typeof obj.manualNextDate === 'string' && obj.manualNextDate) {
        parts.push(`ручн. след.: ${obj.manualNextDate}`);
      }
      if (typeof obj.note === 'string' && obj.note) {
        parts.push(obj.note);
      }
      return parts.length > 0 ? parts.join(', ').slice(0, 240) : '—';
    }
    try {
      return JSON.stringify(value).slice(0, 240);
    } catch {
      return '[объект]';
    }
  }
  return String(value).replace(/\s+/g, ' ').trim().slice(0, 240) || '—';
}

export function createAuditLogEntry(params: {
  action: AuditLogAction;
  summary: string;
  tabId?: string;
  tabName?: string;
  rowId?: string;
  rowIdentifier?: string;
  changes?: AuditLogFieldChange[];
  timestamp?: string;
  id?: string;
}): AuditLogEntry {
  return {
    id: params.id || `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: params.timestamp || new Date().toISOString(),
    action: params.action,
    ...(params.tabId ? { tabId: params.tabId } : {}),
    ...(params.tabName ? { tabName: params.tabName } : {}),
    ...(params.rowId ? { rowId: params.rowId } : {}),
    ...(params.rowIdentifier ? { rowIdentifier: params.rowIdentifier } : {}),
    summary: params.summary,
    ...(params.changes && params.changes.length > 0 ? { changes: params.changes } : {})
  };
}

export function appendAuditLogEntries(
  existing: AuditLogEntry[] | undefined,
  newEntries: AuditLogEntry[]
): AuditLogEntry[] {
  const base = Array.isArray(existing) ? existing : [];
  if (newEntries.length === 0) return base;
  return [...newEntries, ...base].slice(0, MAX_AUDIT_LOG_ENTRIES);
}

const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function assertNoForbiddenJsonKeys(node: unknown): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      assertNoForbiddenJsonKeys(node[i]);
    }
    return;
  }
  const keys = Object.keys(node as Record<string, unknown>);
  for (const key of keys) {
    if (FORBIDDEN_JSON_KEYS.has(key)) {
      throw new Error(`Обнаружен недопустимый ключ структуры JSON: «${key}».`);
    }
    assertNoForbiddenJsonKeys((node as Record<string, unknown>)[key]);
  }
}

export function parseSafeJson(rawText: string): unknown {
  const parsed = JSON.parse(rawText);
  assertNoForbiddenJsonKeys(parsed);
  return parsed;
}

export interface EncryptedBackupEnvelope {
  format: 'ot-baza-encrypted-backup';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-256-GCM';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  createdAt: string;
}

export class EncryptedBackupRequiredError extends Error {
  readonly envelope: EncryptedBackupEnvelope;

  constructor(envelope: EncryptedBackupEnvelope) {
    super('Резервная копия зашифрована паролем. Введите пароль для расшифровки.');
    this.name = 'EncryptedBackupRequiredError';
    this.envelope = envelope;
  }
}

export function isEncryptedBackupPayload(value: unknown): value is EncryptedBackupEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.format === 'ot-baza-encrypted-backup' &&
    obj.version === 1 &&
    obj.cipher === 'AES-256-GCM' &&
    typeof obj.saltB64 === 'string' &&
    typeof obj.ivB64 === 'string' &&
    typeof obj.ciphertextB64 === 'string'
  );
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function getWebCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
    throw new Error('Шифрование Web Crypto API недоступно в текущем окружении.');
  }
  return c;
}

async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const cryptoApi = getWebCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return cryptoApi.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

export async function encryptDatabaseBackup(
  state: DatabaseState,
  passphrase: string,
  options?: ExportDatabaseOptions
): Promise<EncryptedBackupEnvelope> {
  if (!passphrase || passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
    throw new Error(`Пароль шифрования должен содержать минимум ${MIN_BACKUP_PASSPHRASE_LENGTH} символов.`);
  }
  const cryptoApi = getWebCrypto();
  const safeState = sanitizeDatabaseForExport(state, options);
  const plaintext = JSON.stringify(safeState, null, 2);
  const salt = cryptoApi.getRandomValues(new Uint8Array(16));
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const key = await deriveAesGcmKey(passphrase, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const encoded = new TextEncoder().encode(plaintext);
  const encryptedBuf = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    encoded as unknown as BufferSource
  );
  return {
    format: 'ot-baza-encrypted-backup',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    cipher: 'AES-256-GCM',
    saltB64: uint8ToBase64(salt),
    ivB64: uint8ToBase64(iv),
    ciphertextB64: uint8ToBase64(new Uint8Array(encryptedBuf)),
    createdAt: new Date().toISOString()
  };
}

export async function decryptDatabaseBackup(
  envelope: EncryptedBackupEnvelope,
  passphrase: string
): Promise<string> {
  if (!passphrase) {
    throw new Error('Введите пароль для расшифровки резервной копии.');
  }
  if (!isEncryptedBackupPayload(envelope)) {
    throw new Error('Некорректный формат зашифрованной резервной копии.');
  }
  if (
    typeof envelope.iterations !== 'number' ||
    !Number.isFinite(envelope.iterations) ||
    envelope.iterations < 100_000 ||
    envelope.iterations > 2_000_000
  ) {
    throw new Error('Недопустимые параметры шифрования (KDF) в файле.');
  }
  const cryptoApi = getWebCrypto();
  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertext: Uint8Array;
  try {
    salt = base64ToUint8(envelope.saltB64);
    iv = base64ToUint8(envelope.ivB64);
    ciphertext = base64ToUint8(envelope.ciphertextB64);
  } catch {
    throw new Error('Повреждены бинарные данные зашифрованной копии.');
  }

  try {
    const key = await deriveAesGcmKey(passphrase, salt, envelope.iterations, ['decrypt']);
    const plainBuf = await cryptoApi.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      ciphertext as unknown as BufferSource
    );
    return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(plainBuf));
  } catch {
    throw new Error('Неверный пароль или повреждённый зашифрованный файл резервной копии.');
  }
}

let persistenceChain: Promise<unknown> = Promise.resolve();

function enqueuePersistenceTask<T>(task: () => Promise<T>): Promise<T> {
  const run = persistenceChain.then(task, task);
  persistenceChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function countTotalRows(state: DatabaseState): number {
  return (state.entities || []).reduce(
    (sum, ent) => sum + (ent.tabs || []).reduce((tSum, tab) => tSum + (tab.rows?.length || 0), 0),
    0
  );
}

export function summarizeDatabaseState(state: DatabaseState): DatabaseSummary {
  const entities = Array.isArray(state.entities) ? state.entities : [];
  let tabsCount = 0;
  let rowsCount = 0;
  let tagsCount = 0;
  let templatesCount = 0;
  let generatedDocsCount = 0;
  const entityNames: string[] = [];

  entities.forEach((ent) => {
    const shortName = ent.profile?.shortName || ent.profile?.fullName || ent.id;
    if (shortName) entityNames.push(shortName);
    const entTabs = Array.isArray(ent.tabs) ? ent.tabs : [];
    tabsCount += entTabs.length;
    rowsCount += entTabs.reduce((acc, t) => acc + (Array.isArray(t.rows) ? t.rows.length : 0), 0);
    tagsCount += Array.isArray(ent.tags) ? ent.tags.length : 0;
    templatesCount += Array.isArray(ent.templates) ? ent.templates.length : 0;
    generatedDocsCount += Array.isArray(ent.generatedDocs) ? ent.generatedDocs.length : 0;
  });

  if (entities.length === 0) {
    const fallbackTabs = Array.isArray(state.tabs) ? state.tabs : [];
    tabsCount = fallbackTabs.length;
    rowsCount = fallbackTabs.reduce((acc, t) => acc + (Array.isArray(t.rows) ? t.rows.length : 0), 0);
    tagsCount = Array.isArray(state.tags) ? state.tags.length : 0;
    templatesCount = Array.isArray(state.templates) ? state.templates.length : 0;
    generatedDocsCount = Array.isArray(state.generatedDocs) ? state.generatedDocs.length : 0;
  }

  return {
    version: state.version || CURRENT_APP_DB_VERSION,
    lastSaved: state.lastSaved || '',
    entitiesCount: entities.length || 1,
    entityNames,
    tabsCount,
    rowsCount,
    tagsCount,
    templatesCount,
    generatedDocsCount
  };
}

function validateTabStructure(tab: any, contextLabel: string): void {
  if (!tab || typeof tab !== 'object' || Array.isArray(tab)) {
    throw new Error(`${contextLabel}: вкладка имеет некорректный формат`);
  }
  if (typeof tab.id !== 'string' || !tab.id.trim()) {
    throw new Error(`${contextLabel}: отсутствует корректный идентификатор вкладки`);
  }
  if (typeof tab.name !== 'string' || !tab.name.trim()) {
    throw new Error(`${contextLabel}: отсутствует название вкладки (${tab.id})`);
  }
  if (!Array.isArray(tab.columns)) {
    throw new Error(`${contextLabel}: во вкладке «${tab.name}» отсутствует массив столбцов`);
  }
  tab.columns.forEach((col: any, idx: number) => {
    if (!col || typeof col !== 'object' || typeof col.id !== 'string' || typeof col.name !== 'string') {
      throw new Error(`${contextLabel}: столбец №${idx + 1} во вкладке «${tab.name}» повреждён`);
    }
  });
  if (!Array.isArray(tab.rows)) {
    throw new Error(`${contextLabel}: во вкладке «${tab.name}» отсутствует массив строк`);
  }
}

export function inspectDatabaseBackupText(
  jsonText: string,
  fileName?: string
): DatabaseImportPreview {
  let parsed: any;
  try {
    parsed = parseSafeJson(jsonText);
  } catch (err: any) {
    if (err?.message?.includes('недопустимый ключ')) {
      throw err;
    }
    throw new Error('Файл не является корректным JSON. Проверьте целостность резервной копии.');
  }

  if (isEncryptedBackupPayload(parsed)) {
    throw new EncryptedBackupRequiredError(parsed);
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Корневая структура файла должна быть JSON-объектом базы данных.');
  }

  const warnings: string[] = [];

  // 1. Version compatibility check
  const sourceVersion =
    parsed.version === undefined || parsed.version === null ? '1.0.0' : String(parsed.version).trim();
  if (parsed.version !== undefined && parsed.version !== null) {
    if (typeof parsed.version !== 'string' || !/^\d+(\.\d+)*$/.test(sourceVersion)) {
      throw new Error(`Некорректный формат версии резервной копии: «${String(parsed.version)}».`);
    }
    const [majorStr, minorStr] = sourceVersion.split('.');
    const major = Number(majorStr);
    const minor = Number(minorStr || 0);
    if (major > 1) {
      throw new Error(
        `Версия файла (${sourceVersion}) несовместима с текущей версией программы (${CURRENT_APP_DB_VERSION}).`
      );
    }
    if (major === 1 && minor > 3) {
      warnings.push(
        `Файл создан в более новой минорной версии (${sourceVersion} > ${CURRENT_APP_DB_VERSION}). Проверьте сводку данных перед восстановлением.`
      );
    }
  } else {
    warnings.push('В файле не указана версия — будет выполнена совместимая миграция из формата v1.0.');
  }

  // 2. Structural validation (entities vs legacy tabs)
  const hasEntities = Array.isArray(parsed.entities) && parsed.entities.length > 0;
  const hasLegacyTabs = Array.isArray(parsed.tabs) && parsed.tabs.length > 0;

  if (!hasEntities && !hasLegacyTabs) {
    throw new Error('Файл не содержит корректных таблиц (tabs) или карточек организаций (entities).');
  }

  if (hasEntities) {
    parsed.entities.forEach((ent: any, eIdx: number) => {
      if (!ent || typeof ent !== 'object' || Array.isArray(ent)) {
        throw new Error(`Карточка организации №${eIdx + 1} повреждена.`);
      }
      if (!Array.isArray(ent.tabs) || ent.tabs.length === 0) {
        throw new Error(`В организации №${eIdx + 1} отсутствуют таблицы.`);
      }
      const entName = ent.profile?.shortName || ent.profile?.fullName || `Организация №${eIdx + 1}`;
      ent.tabs.forEach((t: any) => validateTabStructure(t, entName));
    });
  } else {
    parsed.tabs.forEach((t: any) => validateTabStructure(t, 'База v1'));
  }

  // 3. Normalize in memory without touching storage
  const normalizedState = normalizeDatabaseState(parsed);
  const incomingSummary = summarizeDatabaseState(normalizedState);

  // 4. Referential integrity audit across all entities in imported database
  let brokenRelationsCount = 0;
  let orphanedCellsCount = 0;
  let brokenTagsCount = 0;

  normalizedState.entities.forEach((ent) => {
    const audit = integrityService.auditIntegrity(ent.tabs || [], ent.tags || []);
    brokenRelationsCount += audit.brokenRelations.length;
    orphanedCellsCount += audit.orphanedCells.length;
    brokenTagsCount += audit.brokenTags.length;
  });

  if (brokenRelationsCount > 0 || orphanedCellsCount > 0 || brokenTagsCount > 0) {
    warnings.push(
      `Аудит импортируемого файла выявил замечания целостности: битых связей — ${brokenRelationsCount}, несовпадающих значений связей — ${orphanedCellsCount}, битых тегов — ${brokenTagsCount}.`
    );
  }

  return {
    fileName,
    sourceFormat: hasEntities ? 'multi-entity' : 'legacy-v1',
    sourceVersion,
    incomingSummary,
    normalizedState,
    integritySummary: {
      brokenRelationsCount,
      orphanedCellsCount,
      brokenTagsCount
    },
    warnings
  };
}

function uidSuffix(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeTabsDeadlineColumns(tabs: Tab[]): Tab[] {
  let anyTabChanged = false;
  const nextTabs = tabs.map((tab) => {
    const deadlineCols = (tab.columns || []).filter((c) => c.type === 'deadline_control');
    if (deadlineCols.length === 0) {
      return tab;
    }
    anyTabChanged = true;
    const nextColumns = tab.columns.map((c) =>
      c.type === 'deadline_control'
        ? { ...c, deadlineConfig: normalizeDeadlineColumnConfig(c.deadlineConfig) }
        : c
    );
    const nextRows = (tab.rows || []).map((row) => {
      let rowChanged = false;
      const copy: Record<string, any> = { ...row };
      for (const col of deadlineCols) {
        const rawCell = row[col.id];
        if (rawCell === undefined || rawCell === null || rawCell === '') {
          continue;
        }
        const normalizedCell = normalizeDeadlineCellValue(rawCell);
        if (JSON.stringify(normalizedCell) !== JSON.stringify(rawCell)) {
          copy[col.id] = normalizedCell;
          rowChanged = true;
        }
      }
      return rowChanged ? (copy as Tab['rows'][number]) : row;
    });
    return {
      ...tab,
      columns: nextColumns,
      rows: nextRows
    };
  });
  return anyTabChanged ? nextTabs : tabs;
}

const MIGRATION_COLUMN_IDS = new Set([
  'pos_category', 'pos_eb_group', 'pos_briefing_program', 'pos_internship_program',
  'pos_harmfulness', 'pos_med_periodicity', 'pos_psych', 'pos_sout_card', 'pos_risk_card',
  'emp_list_no', 'emp_birth_date', 'emp_manager', 'emp_phone', 'emp_gender',
  'emp_briefing_date', 'emp_knowledge_check', 'emp_med_type', 'emp_pso',
  'emp_med_referral_date', 'emp_med_exam_date', 'emp_eb_group', 'emp_note',
  'med_kind', 'med_referral_date', 'med_exam_date', 'med_provider'
]);

/**
 * Аддитивная миграция существующих баз: добавляет только новые колонки из
 * автоматизационного профиля, не трогая строки и не возвращая удалённые пользователем столбцы.
 */
function ensureKnownTabColumns(tabs: Tab[]): Tab[] {
  let changed = false;
  const next = tabs.map((tab) => {
    const reference =
      INITIAL_DATABASE_STATE.tabs.find((candidate) => candidate.id === tab.id) ||
      INITIAL_DATABASE_STATE.tabs.find(
        (candidate) => Boolean(candidate.moduleId) && candidate.moduleId === tab.moduleId
      );
    if (!reference) return tab;
    const existing = new Set(tab.columns.map((column) => column.id));
    const missing = reference.columns.filter(
      (column) => MIGRATION_COLUMN_IDS.has(column.id) && !existing.has(column.id)
    );
    if (missing.length === 0) return tab;
    changed = true;
    return {
      ...tab,
      columns: [
        ...tab.columns,
        ...missing.map((column) => ({
          ...column,
          ...(column.options ? { options: [...column.options] } : {})
        }))
      ]
    };
  });
  return changed ? next : tabs;
}

/** Добавляет новые встроенные DOCX-шаблоны АВТОМАТИЗАЦИЯ в уже существующие базы. */
function ensureAutomationTemplates(templates: unknown): DocumentTemplate[] {
  const base: DocumentTemplate[] = Array.isArray(templates)
    ? (templates as DocumentTemplate[])
    : BUILT_IN_TEMPLATES;
  const existing = new Set<string>();
  base.forEach((tpl) => {
    existing.add(tpl.id);
    if (tpl.builtInId) existing.add(tpl.builtInId);
  });
  const missing = AUTOMATION_DOCX_TEMPLATES.filter(
    (tpl) => !existing.has(tpl.id) && !(tpl.builtInId && existing.has(tpl.builtInId))
  );
  return missing.length > 0 ? [...base, ...missing.map((tpl) => ({ ...tpl }))] : base;
}

export function normalizeDatabaseState(raw: any): DatabaseState {
  if (!raw || typeof raw !== 'object') {
    return INITIAL_DATABASE_STATE;
  }
  // Аддитивную миграцию из АВТОМАТИЗАЦИЯ выполняем один раз. Иначе каждый следующий
  // normalize возвращал бы колонки/шаблоны, которые пользователь сознательно удалил.
  const migrateAutomation = raw.settings?.automationMigrationDone !== true;

  let sharedNormatives: AttachedDoc[] = Array.isArray(raw.normativeDocs)
    ? [...raw.normativeDocs]
    : [];

  const seenDocIds = new Set(sharedNormatives.map((d) => d.id));

  const collectTabDocs = (tabs: Tab[]) => {
    tabs.forEach((tab) => {
      if (Array.isArray(tab.attachedDocs)) {
        tab.attachedDocs.forEach((doc) => {
          if (!seenDocIds.has(doc.id)) {
            seenDocIds.add(doc.id);
            sharedNormatives.push({
              ...doc,
              relatedTabName: doc.relatedTabName || tab.name
            });
          }
        });
      }
    });
  };

  let entities: LegalEntity[] = Array.isArray(raw.entities) ? raw.entities : [];

  // Теги, которые нужны новым встроенным шаблонам (приказы о приёме/переводе/увольнении).
  // Добавляются только если во вкладке «Сотрудники» есть соответствующие столбцы —
  // иначе аудит целостности справедливо посчитал бы их битыми.
  const ensureRequiredEmployeeTags = (tags: Tag[] | undefined, tabs: Tab[] | undefined): Tag[] => {
    const list = Array.isArray(tags) ? [...tags] : [];
    const employeesTab = Array.isArray(tabs)
      ? tabs.find((tab) => tab.moduleId === 'employees' || tab.id === 'tab_employees')
      : undefined;
    if (!employeesTab) return list;
    const names = new Set(list.map((tag) => tag.name));
    const candidates: Tag[] = [
      {
        id: 'tag_builtin_hire_date',
        name: '{Дата_приёма}',
        tabId: employeesTab.id,
        columnId: 'emp_hire_date',
        description: 'Дата приёма на работу'
      },
      {
        id: 'tag_builtin_snils',
        name: '{СНИЛС}',
        tabId: employeesTab.id,
        columnId: 'emp_snils',
        description: 'СНИЛС работника'
      }
    ];
    candidates.forEach((tag) => {
      const hasColumn = employeesTab.columns.some((column) => column.id === tag.columnId);
      if (hasColumn && !names.has(tag.name)) list.push(tag);
    });
    return list;
  };

  if (entities.length === 0) {
    const legacyTabsBase = normalizeTabsDeadlineColumns(
      Array.isArray(raw.tabs) && raw.tabs.length > 0
        ? raw.tabs
        : INITIAL_DATABASE_STATE.tabs
    );
    const legacyTabs: Tab[] = migrateAutomation
      ? ensureKnownTabColumns(legacyTabsBase)
      : legacyTabsBase;
    collectTabDocs(legacyTabs);

    if (sharedNormatives.length === 0) {
      sharedNormatives = [...INITIAL_SHARED_NORMATIVE_DOCS];
    }

    const now = new Date().toISOString();
    entities = [
      {
        id: 'entity_kataniya',
        profile: { ...DEFAULT_LEGAL_ENTITY_PROFILE },
        tabs: legacyTabs,
        tags: Array.isArray(raw.tags) ? raw.tags : INITIAL_DATABASE_STATE.tags,
        templates: Array.isArray(raw.templates) ? raw.templates : BUILT_IN_TEMPLATES,
        llmLogs: Array.isArray(raw.llmLogs) ? raw.llmLogs : INITIAL_DATABASE_STATE.llmLogs,
        generatedDocs: Array.isArray(raw.generatedDocs) ? raw.generatedDocs : [],
        auditLog: Array.isArray(raw.auditLog) ? raw.auditLog.slice(0, MAX_AUDIT_LOG_ENTRIES) : [],
        createdAt: now,
        updatedAt: now
      }
    ];
  } else {
    entities = entities.map((ent) => {
      const normalizedTabsBase = Array.isArray(ent.tabs)
        ? moduleService.stampTabModules(normalizeTabsDeadlineColumns(ent.tabs))
        : ent.tabs;
      const normalizedTabs =
        migrateAutomation && Array.isArray(normalizedTabsBase)
          ? ensureKnownTabColumns(normalizedTabsBase)
          : normalizedTabsBase;
      if (Array.isArray(normalizedTabs)) {
        collectTabDocs(normalizedTabs);
      }
      return {
        ...ent,
        tabs: normalizedTabs,
        tags: ensureRequiredEmployeeTags(ent.tags, normalizedTabs),
        generatedDocs: Array.isArray(ent.generatedDocs) ? ent.generatedDocs : [],
        employeeObligations: Array.isArray(ent.employeeObligations) ? ent.employeeObligations : [],
        employeeEvents: Array.isArray(ent.employeeEvents) ? ent.employeeEvents : [],
        auditLog: Array.isArray(ent.auditLog) ? ent.auditLog.slice(0, MAX_AUDIT_LOG_ENTRIES) : []
      };
    });
    if (sharedNormatives.length === 0) {
      sharedNormatives = [...INITIAL_SHARED_NORMATIVE_DOCS];
    }
  }

  entities = entities.map((entity) => ({
    ...entity,
    templates: migrateAutomation ? ensureAutomationTemplates(entity.templates) : entity.templates
  }));

  const activeEntity =
    entities.find((e) => e.id === raw.activeEntityId) || entities[0];

  // Установленные модули: явная настройка, иначе — все модули, чьи вкладки есть в базе
  // (совместимость: обновление не должно прятать уже существующие данные).
  const knownModuleIds = new Set(MODULE_DEFINITIONS.map((module) => module.id));
  let installedModules: string[];
  if (Array.isArray(raw.settings?.installedModules)) {
    installedModules = raw.settings.installedModules.filter((id: unknown) => typeof id === 'string' && knownModuleIds.has(id));
  } else {
    installedModules = Array.from(
      new Set(
        (activeEntity.tabs || [])
          .map((tab) => tab.moduleId)
          .filter((id): id is string => Boolean(id) && knownModuleIds.has(id as string))
      )
    );
    if (installedModules.length === 0) {
      installedModules = [...DEFAULT_INSTALLED_MODULES];
    }
  }

  const allowedPageSizes = new Set([50, 100, 250, 500]);
  const rawPageSize = Number(raw.settings?.pageSize);

  return {
    version: raw.version || '1.3.0',
    lastSaved: raw.lastSaved || new Date().toISOString(),
    activeEntityId: activeEntity.id,
    entities,
    normativeDocs: sharedNormatives,
    tabs: activeEntity.tabs,
    tags: activeEntity.tags,
    templates: activeEntity.templates,
    generatedDocs: activeEntity.generatedDocs || [],
    employeeObligations: Array.isArray(raw.employeeObligations)
      ? raw.employeeObligations
      : activeEntity.employeeObligations || [],
    employeeEvents: Array.isArray(raw.employeeEvents)
      ? raw.employeeEvents
      : activeEntity.employeeEvents || [],
    auditLog: Array.isArray(raw.auditLog)
      ? raw.auditLog.slice(0, MAX_AUDIT_LOG_ENTRIES)
      : activeEntity.auditLog || [],
    llmConfig: normalizeLLMConfig({
      ...(raw.llmConfig || INITIAL_DATABASE_STATE.llmConfig),
      apiKey: ''
    }),
    llmLogs: activeEntity.llmLogs || [],
    settings: {
      ...INITIAL_DATABASE_STATE.settings,
      ...(raw.settings || {}),
      installedModules,
      visualEffects: raw.settings?.visualEffects === 'reduced' ? 'reduced' : 'glass',
      sidebarCollapsed: raw.settings?.sidebarCollapsed === true,
      tabBarMode: raw.settings?.tabBarMode === 'auto' ? 'auto' : 'single',
      rowDensity: raw.settings?.rowDensity === 'normal' ? 'normal' : 'compact',
      pageSize: allowedPageSizes.has(rawPageSize) ? rawPageSize : 100,
      automationMigrationDone: true,
      deadlineSettings: normalizeDeadlineAppSettings(raw.settings?.deadlineSettings)
    }
  };
}

export function createIsolatedEmptyEntity(profile: LegalEntityProfile): LegalEntity {
  const now = new Date().toISOString();
  const suffix = uidSuffix();
  const starterTabId = `tab_${suffix}_staff`;
  return {
    id: `entity_${suffix}`,
    profile: { ...profile },
    tabs: [
      {
        id: starterTabId,
        moduleId: 'staffing',
        name: 'Штатное расписание',
        description: `Мастер-таблица должностей для ${profile.shortName || profile.fullName}`,
        isMaster: true,
        columns: [
          { id: 'pos_title', name: 'Должность (профессия)', type: 'text', required: true, width: 220 },
          { id: 'pos_dept', name: 'Подразделение', type: 'text', width: 190 },
          {
            id: 'pos_sout_class',
            name: 'Класс условий труда',
            type: 'select',
            options: ['2.0 (допустимый)', '3.1 (вредный 1 ст.)', '3.2 (вредный 2 ст.)', '3.3 (вредный 3 ст.)'],
            width: 170
          }
        ],
        rows: [],
        attachedDocs: []
      },
      {
        id: `tab_${suffix}_emp`,
        moduleId: 'employees',
        name: 'Список работников',
        description: 'Персональный состав работников с привязкой к штатному расписанию',
        columns: [
          { id: 'emp_tab_num', name: 'Табельный №', type: 'text', required: true, width: 110 },
          { id: 'emp_fio', name: 'ФИО работника', type: 'text', required: true, width: 220 },
          {
            id: 'emp_pos',
            name: 'Должность (профессия)',
            type: 'relation',
            relation: { masterTabId: starterTabId, masterColumnId: 'pos_title' },
            width: 210
          },
          {
            id: 'emp_dept',
            name: 'Подразделение',
            type: 'relation',
            relation: { masterTabId: starterTabId, masterColumnId: 'pos_dept' },
            width: 190
          },
          { id: 'emp_hire_date', name: 'Дата приема', type: 'date', width: 120 }
        ],
        rows: [],
        attachedDocs: []
      }
    ],
    tags: [],
    templates: JSON.parse(JSON.stringify(BUILT_IN_TEMPLATES)),
    llmLogs: [],
    generatedDocs: [],
    auditLog: [],
    createdAt: now,
    updatedAt: now
  };
}

export function cloneLegalEntity(
  source: LegalEntity,
  newProfile: LegalEntityProfile,
  mode: CloneEntityMode
): LegalEntity {
  const now = new Date().toISOString();

  const clonedTabs: Tab[] = source.tabs.map((tab) => {
    let nextRows = [];
    if (mode === 'full_copy') {
      nextRows = JSON.parse(JSON.stringify(tab.rows));
    } else if (mode === 'structure_and_masters' && tab.isMaster) {
      nextRows = JSON.parse(JSON.stringify(tab.rows));
    }
    return {
      ...tab,
      columns: JSON.parse(JSON.stringify(tab.columns)),
      rows: nextRows,
      attachedDocs: []
    };
  });

  return {
    id: `entity_${uidSuffix()}`,
    profile: { ...newProfile },
    tabs: clonedTabs,
    tags: JSON.parse(JSON.stringify(source.tags || [])),
    templates: JSON.parse(JSON.stringify(source.templates || BUILT_IN_TEMPLATES)),
    llmLogs: [],
    generatedDocs: [],
    auditLog: [],
    createdAt: now,
    updatedAt: now
  };
}

export const storageService = {
  getMode(): StorageMode {
    if (localApiClient.isNative() || localApiClient.isNativeSessionLost()) return 'native-fs';
    if (workspaceFolderService.isConnected()) return 'file-handle';
    return 'web-preview';
  },

  loadDatabase(): DatabaseState {
    // In native mode, disk database loads asynchronously via bootstrapDatabase(),
    // so only use localStorage initial seed for immediate web-preview fallback.
    if (localApiClient.isNative() || localApiClient.isNativeSessionLost()) {
      return INITIAL_DATABASE_STATE;
    }
    try {
      knownWebRevision = readStoredWebRevision();
      const serialized = localStorage.getItem(STORAGE_KEY);
      if (serialized) {
        const parsed = JSON.parse(serialized);
        return normalizeDatabaseState(parsed);
      }
    } catch (e) {
      console.warn('Failed to parse saved database from localStorage, falling back to initial', e);
    }
    return INITIAL_DATABASE_STATE;
  },

  async bootstrapDatabase(): Promise<NativeBootstrapResult> {
    if (localApiClient.isNativeSessionLost()) {
      return {
        mode: 'native-fs',
        state: INITIAL_DATABASE_STATE,
        sessionLost: true,
        loadErrorKind: 'session_lost',
        loadError:
          'Потерян токен сессии с сервером OT-Baza.exe после обновления страницы. Автопереключение в кэш браузера (localStorage) заблокировано для защиты дисковой базы — перезапустите OT-Baza.exe.'
      };
    }

    if (!localApiClient.isNative()) {
      // Рабочая папка на диске (File System Access API) заменяет нативный сервер:
      // приложение само читает/пишет ./data/ot_database.json в выбранной папке.
      const workspace = await workspaceFolderService.getStatus();
      if (workspace.status === 'connected') {
        try {
          const text = await workspaceFolderService.readDatabaseText();
          if (text && text.trim().length > 0) {
            return {
              mode: 'file-handle',
              state: normalizeDatabaseState(JSON.parse(text)),
              workspaceFolderName: workspace.folderName ?? undefined
            };
          }
          // Файла ещё нет — переносим текущее состояние браузера в папку (без секретов).
          const seed = sanitizeDatabaseForExport(storageService.loadDatabase());
          await workspaceFolderService.writeDatabaseText(JSON.stringify(seed, null, 2));
          return {
            mode: 'file-handle',
            state: seed,
            workspaceFolderName: workspace.folderName ?? undefined
          };
        } catch (err: any) {
          return {
            mode: 'file-handle',
            state: storageService.loadDatabase(),
            workspaceFolderName: workspace.folderName ?? undefined,
            loadErrorKind: 'disk_write',
            loadError: err?.message || 'Не удалось прочитать data/ot_database.json в рабочей папке'
          };
        }
      }
      return {
        mode: 'web-preview',
        state: storageService.loadDatabase(),
        workspaceFolderName: workspace.folderName ?? undefined,
        workspaceNeedsPermission: workspace.status === 'needs-permission'
      };
    }

    const health = await localApiClient.checkHealth({ syncRevision: false });
    try {
      const { data } = await localApiClient.fetchDatabase();
      const diskState = normalizeDatabaseState(data);

      // Check for legacy localStorage data left from earlier versions
      let migrationCandidate: NativeBootstrapResult['migrationCandidate'];
      try {
        const alreadyMigrated = localStorage.getItem(LEGACY_MIGRATION_DONE_KEY);
        const legacyRaw = localStorage.getItem(STORAGE_KEY);
        if (!alreadyMigrated && legacyRaw) {
          const parsedLegacy = normalizeDatabaseState(JSON.parse(legacyRaw));
          const diskSerialized = JSON.stringify(diskState.entities);
          const legacySerialized = JSON.stringify(parsedLegacy.entities);
          if (diskSerialized !== legacySerialized) {
            const diskRows = countTotalRows(diskState);
            const legacyRows = countTotalRows(parsedLegacy);
            const initialRows = countTotalRows(INITIAL_DATABASE_STATE);
            // Auto-migrate silently ONLY if disk DB is completely untouched demo seed and localStorage has edits
            if (
              diskRows === initialRows &&
              JSON.stringify(diskState.entities) === JSON.stringify(INITIAL_DATABASE_STATE.entities)
            ) {
              const saveRes = await localApiClient.saveDatabase(parsedLegacy);
              if (saveRes.ok) {
                localStorage.removeItem(STORAGE_KEY);
                localStorage.setItem(LEGACY_MIGRATION_DONE_KEY, new Date().toISOString());
                return {
                  mode: 'native-fs',
                  state: parsedLegacy,
                  health
                };
              }
            } else {
              migrationCandidate = {
                legacyState: parsedLegacy,
                legacyRowsCount: legacyRows,
                diskRowsCount: diskRows
              };
            }
          } else {
            // Identical data: clean up legacy localStorage copy to enforce single source of truth
            localStorage.removeItem(STORAGE_KEY);
            localStorage.setItem(LEGACY_MIGRATION_DONE_KEY, new Date().toISOString());
          }
        }
      } catch {
        // Ignore broken legacy storage
      }

      return {
        mode: 'native-fs',
        state: diskState,
        health,
        migrationCandidate
      };
    } catch (err: any) {
      return {
        mode: 'native-fs',
        state: INITIAL_DATABASE_STATE,
        health,
        loadErrorKind: err?.errorKind || (err?.usbDisconnected ? 'usb' : 'connection'),
        loadError: err?.message || 'Не удалось прочитать ./data/ot_database.json'
      };
    }
  },

  clearLegacyLocalStorageMarker(): void {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.setItem(LEGACY_MIGRATION_DONE_KEY, new Date().toISOString());
    } catch {
      // ignore
    }
  },

  async saveDatabaseAsync(
    state: DatabaseState,
    options?: { expectedRevision?: number; saveOptions?: SaveDatabaseOptions }
  ): Promise<SaveDatabaseResult> {
    return enqueuePersistenceTask(async () => {
      const sanitized = sanitizeDatabaseForExport(state);
      const toSave: DatabaseState = {
        ...sanitized,
        lastSaved: sanitized.lastSaved || new Date().toISOString()
      };

      if (localApiClient.isNativeSessionLost()) {
        return {
          ok: false,
          errorCode: 'SESSION_LOST',
          errorKind: 'session_lost',
          message:
            'Сессия с сервером OT-Baza.exe потеряна. Сохранение в кэш браузера (localStorage) заблокировано для защиты дисковой базы.'
        };
      }

      if (localApiClient.isNative()) {
        return await localApiClient.saveDatabase(
          toSave,
          options?.expectedRevision ?? (getCurrentRevision() > 0 ? getCurrentRevision() : undefined),
          options?.saveOptions
        );
      }

      if (workspaceFolderService.isConnected()) {
        const writeRes = await workspaceFolderService.writeDatabaseText(
          JSON.stringify(toSave, null, 2)
        );
        if (!writeRes.ok) {
          return {
            ok: false,
            errorCode: 'WORKSPACE_WRITE_ERROR',
            errorKind: 'disk_write',
            message: `Не удалось записать data/ot_database.json в рабочую папку: ${writeRes.error}`
          };
        }
        return { ok: true };
      }

      try {
        const storedRev = readStoredWebRevision();
        if (!hasStoredWebRevisionKey()) {
          knownWebRevision = 0;
        } else if (knownWebRevision === null) {
          knownWebRevision = storedRev;
        }
        const expectedRev = options?.expectedRevision ?? knownWebRevision;
        if (storedRev > 0 && expectedRev !== storedRev) {
          return {
            ok: false,
            isConflict: true,
            errorKind: 'conflict',
            errorCode: 'WEB_TAB_CONFLICT',
            serverRevision: storedRev,
            revision: knownWebRevision,
            message: `База в браузере была изменена в другой вкладке (ревизия №${storedRev}, в текущей вкладке №${knownWebRevision}). Загрузите актуальную версию или перезапишите её.`
          };
        }
        const nextRev = storedRev + 1;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
        writeStoredWebRevision(nextRev);
        knownWebRevision = nextRev;
        broadcastWebTabChange(nextRev);
        return { ok: true, revision: nextRev };
      } catch (e: any) {
        const isQuota =
          e?.name === 'QuotaExceededError' ||
          e?.code === 22 ||
          String(e?.message || '').toLowerCase().includes('quota');
        return {
          ok: false,
          errorCode: isQuota ? 'QUOTA_EXCEEDED' : 'LOCALSTORAGE_ERROR',
          errorKind: 'disk_write',
          message: isQuota
            ? 'Превышен лимит памяти браузера (QuotaExceeded). Запустите ОТ-База.exe или удалите крупные вложения.'
            : (e?.message || 'Ошибка сохранения в локальное хранилище браузера')
        };
      }
    });
  },

  saveDatabase(state: DatabaseState): SaveDatabaseResult {
    const sanitized = sanitizeDatabaseForExport(state);
    if (localApiClient.isNative()) {
      // Trigger async atomic write through serialized persistence queue
      void storageService.saveDatabaseAsync({
        ...sanitized,
        lastSaved: sanitized.lastSaved || new Date().toISOString()
      });
      return { ok: true };
    }
    try {
      const toSave: DatabaseState = {
        ...sanitized,
        lastSaved: sanitized.lastSaved || new Date().toISOString()
      };
      const nextRev = readStoredWebRevision() + 1;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
      writeStoredWebRevision(nextRev);
      knownWebRevision = nextRev;
      broadcastWebTabChange(nextRev);
      return { ok: true, revision: nextRev };
    } catch (e: any) {
      console.error('Failed to save database to localStorage', e);
      return {
        ok: false,
        errorCode: 'LOCALSTORAGE_ERROR',
        message: e?.message || 'Ошибка сохранения'
      };
    }
  },

  async resetDatabaseAsync(
    currentState?: DatabaseState
  ): Promise<{ state: DatabaseState; saveResult: SaveDatabaseResult; backupFileName?: string }> {
    return enqueuePersistenceTask(async () => {
      const fresh: DatabaseState = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
      fresh.lastSaved = new Date().toISOString();
      const preservedState: DatabaseState = currentState
        ? JSON.parse(JSON.stringify(currentState))
        : fresh;

      if (localApiClient.isNative()) {
        const backupRes = await localApiClient.createDiskBackup();
        if (!backupRes.ok) {
          return {
            state: preservedState,
            saveResult: {
              ok: false,
              errorCode: 'DISK_BACKUP_ERROR',
              message:
                backupRes.message ||
                'Не удалось создать резервную копию текущей базы перед сбросом. Сброс отменён.'
            }
          };
        }
        const saveResult = await localApiClient.saveDatabase(fresh);
        return {
          state: saveResult.ok ? fresh : preservedState,
          saveResult,
          backupFileName: backupRes.fileName
        };
      }

      if (workspaceFolderService.isConnected()) {
        const backupRes = await workspaceFolderService.createBackup('reset');
        if (!backupRes.ok) {
          return {
            state: preservedState,
            saveResult: {
              ok: false,
              errorCode: 'DISK_BACKUP_ERROR',
              message:
                backupRes.message ||
                'Не удалось создать резервную копию базы в data/backups/ перед сбросом. Сброс отменён.'
            }
          };
        }
        const writeRes = await workspaceFolderService.writeDatabaseText(JSON.stringify(fresh, null, 2));
        return {
          state: writeRes.ok ? fresh : preservedState,
          saveResult: writeRes.ok
            ? { ok: true }
            : { ok: false, errorCode: 'WORKSPACE_WRITE_ERROR', errorKind: 'disk_write', message: writeRes.error },
          backupFileName: backupRes.fileName
        };
      }

      try {
        const existingRaw = localStorage.getItem(STORAGE_KEY);
        if (existingRaw) {
          localStorage.setItem(PRE_RESTORE_BACKUP_KEY, existingRaw);
        } else if (currentState) {
          localStorage.setItem(
            PRE_RESTORE_BACKUP_KEY,
            JSON.stringify(sanitizeDatabaseForExport(currentState))
          );
        }
        localStorage.removeItem(STORAGE_KEY);
        const nextRev = readStoredWebRevision() + 1;
        writeStoredWebRevision(nextRev);
        knownWebRevision = nextRev;
        broadcastWebTabChange(nextRev);
      } catch {
        // Best-effort pre-reset snapshot in localStorage
      }
      return { state: fresh, saveResult: { ok: true } };
    });
  },

  resetDatabase(): DatabaseState {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      console.error(e);
    }
    return INITIAL_DATABASE_STATE;
  },

  exportDatabaseToFile(
    state: DatabaseState,
    filename = 'ot_database_backup.json',
    options?: ExportDatabaseOptions
  ): void {
    const safeState = sanitizeDatabaseForExport(state, options);
    const blob = new Blob([JSON.stringify(safeState, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', url);
    downloadAnchor.setAttribute('download', filename);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  async exportEncryptedDatabaseToFile(
    state: DatabaseState,
    passphrase: string,
    filename = 'ot_database_backup.enc.json',
    options?: ExportDatabaseOptions
  ): Promise<void> {
    const envelope = await encryptDatabaseBackup(state, passphrase, options);
    const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', url);
    downloadAnchor.setAttribute('download', filename);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  async inspectDatabaseBackupFile(file: File): Promise<DatabaseImportPreview> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const content = String(event.target?.result ?? '');
          const preview = inspectDatabaseBackupText(content, file.name);
          resolve(preview);
        } catch (err: any) {
          if (err instanceof EncryptedBackupRequiredError) {
            reject(err);
            return;
          }
          reject(new Error(err?.message || 'Ошибка проверки файла резервной копии'));
        }
      };
      reader.onerror = () => reject(new Error('Не удалось прочитать выбранный файл'));
      reader.readAsText(file);
    });
  },

  async decryptAndInspectDatabaseBackupText(
    rawText: string,
    passphrase: string,
    fileName?: string
  ): Promise<DatabaseImportPreview> {
    let parsed: unknown;
    try {
      parsed = parseSafeJson(rawText);
    } catch {
      throw new Error('Файл не является корректным JSON.');
    }
    if (!isEncryptedBackupPayload(parsed)) {
      return inspectDatabaseBackupText(rawText, fileName);
    }
    const plaintext = await decryptDatabaseBackup(parsed, passphrase);
    return inspectDatabaseBackupText(plaintext, fileName);
  },

  async restoreDatabaseSafely(
    currentState: DatabaseState,
    nextState: DatabaseState
  ): Promise<SafeRestoreResult> {
    // Wait for any in-flight persistence write so the pre-restore backup reflects latest disk state
    await persistenceChain;

    const rollbackSnapshot: DatabaseState = sanitizeDatabaseForExport(
      JSON.parse(JSON.stringify(currentState))
    );
    const normalizedNext = normalizeDatabaseState(nextState);
    const toSave: DatabaseState = {
      ...normalizedNext,
      lastSaved: new Date().toISOString()
    };

    let backupFileName: string | undefined;

    const isDiskWorkspace = workspaceFolderService.isConnected();

    if (localApiClient.isNative()) {
      const backupRes = await localApiClient.createDiskBackup();
      if (!backupRes.ok) {
        return {
          ok: false,
          state: rollbackSnapshot,
          rolledBack: true,
          error:
            backupRes.message ||
            'Не удалось создать резервную копию текущей базы перед восстановлением. Операция отменена.'
        };
      }
      backupFileName = backupRes.fileName;
    } else if (isDiskWorkspace) {
      const backupRes = await workspaceFolderService.createBackup('restore');
      if (!backupRes.ok) {
        return {
          ok: false,
          state: rollbackSnapshot,
          rolledBack: true,
          error:
            backupRes.message ||
            'Не удалось создать резервную копию текущей базы на диске перед восстановлением. Операция отменена.'
        };
      }
      backupFileName = backupRes.fileName;
    } else {
      try {
        localStorage.setItem(PRE_RESTORE_BACKUP_KEY, JSON.stringify(rollbackSnapshot));
      } catch {
        // Pre-restore backup key in localStorage is best-effort; rollbackSnapshot stays intact in memory
      }
    }

    const expectedWebRev =
      !localApiClient.isNative() && !isDiskWorkspace ? readStoredWebRevision() : undefined;
    const saveRes = await storageService.saveDatabaseAsync(
      toSave,
      expectedWebRev && expectedWebRev > 0 ? { expectedRevision: expectedWebRev } : undefined
    );
    if (!saveRes.ok) {
      if (!localApiClient.isNative() && !isDiskWorkspace) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(rollbackSnapshot));
        } catch {
          // ignore if original storage was untouched by QuotaExceededError
        }
      }
      return {
        ok: false,
        state: rollbackSnapshot,
        rolledBack: true,
        backupFileName,
        error: saveRes.message || 'Не удалось сохранить восстановленную базу. Выполнен откат.'
      };
    }

    return {
      ok: true,
      state: toSave,
      rolledBack: false,
      backupFileName
    };
  },

  async createPreConversionBackup(
    currentState: DatabaseState
  ): Promise<{ ok: boolean; backupFileName?: string; message?: string }> {
    await persistenceChain;

    if (localApiClient.isNative()) {
      const backupRes = await localApiClient.createDiskBackup();
      if (!backupRes.ok) {
        return {
          ok: false,
          message:
            backupRes.message ||
            'Не удалось создать резервную копию текущей базы перед сменой типа столбца. Операция отменена.'
        };
      }
      return {
        ok: true,
        backupFileName: backupRes.fileName
      };
    }

    if (workspaceFolderService.isConnected()) {
      const backupRes = await workspaceFolderService.createBackup('colconv');
      if (!backupRes.ok) {
        return {
          ok: false,
          message:
            backupRes.message ||
            'Не удалось создать резервную копию на диске перед сменой типа столбца. Операция отменена.'
        };
      }
      return {
        ok: true,
        backupFileName: backupRes.fileName
      };
    }

    try {
      localStorage.setItem(
        PRE_RESTORE_BACKUP_KEY,
        JSON.stringify(sanitizeDatabaseForExport(currentState))
      );
      return { ok: true };
    } catch (e: any) {
      const isQuota =
        e?.name === 'QuotaExceededError' ||
        e?.code === 22 ||
        String(e?.message || '').toLowerCase().includes('quota');
      return {
        ok: false,
        message: isQuota
          ? 'Недостаточно места в локальном хранилище браузера (QuotaExceeded) для создания резервной копии перед сменой типа столбца. Операция отменена.'
          : e?.message ||
            'Не удалось создать резервную копию текущей базы в браузере перед сменой типа столбца. Операция отменена.'
      };
    }
  },

  async importDatabaseFromFile(file: File): Promise<DatabaseState> {
    const preview = await storageService.inspectDatabaseBackupFile(file);
    const saveRes = await storageService.saveDatabaseAsync(preview.normalizedState);
    if (!saveRes.ok) {
      throw new Error(saveRes.message || 'Не удалось записать восстановленную базу');
    }
    return preview.normalizedState;
  }
};

export interface ColumnsUpdateTransactionResult {
  ok: boolean;
  committedState?: DatabaseState;
  backupFileName?: string;
  error?: string;
}

export async function executeColumnsUpdateTransaction(params: {
  currentState: DatabaseState;
  nextState: DatabaseState;
  hasNonEmptyRowConversions?: boolean;
  createBackup?: (
    state: DatabaseState
  ) => Promise<{ ok: boolean; backupFileName?: string; message?: string }>;
  persistNextState: (nextState: DatabaseState) => Promise<SaveDatabaseResult>;
}): Promise<ColumnsUpdateTransactionResult> {
  let backupFileName: string | undefined;

  if (params.hasNonEmptyRowConversions) {
    const createBackupFn = params.createBackup ?? storageService.createPreConversionBackup;
    const backupRes = await createBackupFn(params.currentState);
    if (!backupRes.ok) {
      return {
        ok: false,
        error:
          backupRes.message ||
          'Не удалось создать резервную копию перед сменой типа столбца. Изменения не применены.'
      };
    }
    backupFileName = backupRes.backupFileName;
  }

  if (params.nextState === params.currentState) {
    return {
      ok: true,
      committedState: params.currentState,
      backupFileName
    };
  }

  const saveRes = await params.persistNextState(params.nextState);
  if (!saveRes.ok) {
    return {
      ok: false,
      backupFileName,
      error:
        saveRes.message ||
        'Не удалось сохранить обновлённую структуру таблицы. Исходные данные не изменены.'
    };
  }

  return {
    ok: true,
    committedState: params.nextState,
    backupFileName
  };
}
