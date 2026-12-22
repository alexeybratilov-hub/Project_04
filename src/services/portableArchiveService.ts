import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { DatabaseState, GeneratedDocRecord } from '../types/database';
import {
  DatabaseImportPreview,
  inspectDatabaseBackupText,
  sanitizeDatabaseForExport,
  summarizeDatabaseState
} from './storageService';
import { documentStorageService } from './documentStorageService';
import { ensureUniqueArchivePath, sanitizeArchiveEntryPath } from './zipExportService';

export const PORTABLE_ARCHIVE_FORMAT = 'ot-baza-portable-archive';
export const PORTABLE_ARCHIVE_VERSION = 1;
export const PORTABLE_ARCHIVE_APP_VERSION = '1.4.0';

export interface PortableArchiveManifestDocument {
  entityId: string;
  entityName: string;
  docId: string;
  title: string;
  relativePath: string;
  archivePath: string;
  sizeBytes: number;
}

export interface PortableArchiveMissingDocument {
  entityId: string;
  entityName: string;
  docId: string;
  title: string;
  relativePath: string;
  reason: string;
}

export interface PortableArchiveManifest {
  format: typeof PORTABLE_ARCHIVE_FORMAT;
  version: number;
  createdAt: string;
  appVersion: string;
  databaseFile: string;
  settingsFile: string;
  readmeFile: string;
  activeEntityId: string;
  counts: {
    entities: number;
    tabs: number;
    rows: number;
    templates: number;
    tags: number;
    generatedDocs: number;
  };
  includedDocuments: PortableArchiveManifestDocument[];
  missingDocuments: PortableArchiveMissingDocument[];
  includesLlmApiKey: false;
}

export interface PortableArchiveBuildResult {
  blob: Blob;
  fileName: string;
  manifest: PortableArchiveManifest;
}

export interface PortableArchiveDocument {
  archivePath: string;
  entityId: string;
  relativePath: string;
  data: Uint8Array;
}

export interface PortableArchiveInspection {
  fileName?: string;
  manifest: PortableArchiveManifest;
  preview: DatabaseImportPreview;
  documents: PortableArchiveDocument[];
  warnings: string[];
}

export interface PortableArchiveDocumentRestoreResult {
  mode: 'disk' | 'browser';
  saved: number;
  failed: Array<{ relativePath: string; message: string }>;
}

function pad2(value: number): string {
  return value < 10 ? '0' + value : String(value);
}

function archiveStamp(now: Date): string {
  return (
    now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) +
    '_' + pad2(now.getHours()) + '-' + pad2(now.getMinutes())
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function docsOfEntity(state: DatabaseState, entityId: string): GeneratedDocRecord[] {
  const entity = state.entities.find((item) => item.id === entityId);
  if (!entity) return [];
  if (entityId === state.activeEntityId) {
    return Array.isArray(state.generatedDocs) ? state.generatedDocs : entity.generatedDocs || [];
  }
  return Array.isArray(entity.generatedDocs) ? entity.generatedDocs : [];
}

function buildArchiveReadme(manifest: PortableArchiveManifest): string {
  return [
    'ОТ-База — переносной архив',
    '==========================',
    '',
    'Создан: ' + manifest.createdAt,
    'Формат: ' + manifest.format + ' v' + manifest.version,
    '',
    'Состав архива:',
    '  ot_database.json  — полная база: все юрлица, таблицы, строки, шаблоны, теги, журнал, настройки.',
    '  settings.json     — копия настроек и параметров LLM (без API-ключа).',
    '  manifest.json     — описание состава, счётчики и список документов.',
    '  documents/        — сгенерированные документы, разложенные по папкам юрлиц.',
    '',
    'Как восстановить:',
    '  1. Откройте приложение ОТ-База.',
    '  2. Меню «Файл» → «Резервная копия и обслуживание базы…».',
    '  3. Перетащите этот ZIP в область «Восстановить базу из файла» или выберите его.',
    '  4. Проверьте сводку и подтвердите замену. Перед заменой приложение автоматически',
    '     создаст резервную копию текущей базы.',
    '  5. Сгенерированные документы из папки documents/ будут записаны в рабочую папку',
    '     приложения (в режиме браузера без папки они останутся в архиве).',
    '',
    'Безопасность: API-ключ LLM в архив не включается. Архив содержит персональные данные —',
    'храните и передавайте его только доверенным лицам.',
    '',
    'Включено документов: ' + manifest.includedDocuments.length + ', недоступно: ' + manifest.missingDocuments.length + '.',
    ''
  ].join('\n');
}

/**
 * Собирает переносной ZIP: база (без API-ключа LLM), настройки, manifest, README и
 * сгенерированные документы. Отсутствующие/нечитаемые документы не валят экспорт,
 * а перечисляются в manifest.
 */
export async function createPortableArchive(
  state: DatabaseState,
  now: Date = new Date()
): Promise<PortableArchiveBuildResult> {
  const sanitized = sanitizeDatabaseForExport(state);
  const summary = summarizeDatabaseState(sanitized);
  const files: Record<string, Uint8Array> = {};
  const includedDocuments: PortableArchiveManifestDocument[] = [];
  const missingDocuments: PortableArchiveMissingDocument[] = [];
  const usedPaths = new Set<string>();

  for (const entity of state.entities || []) {
    const entityName = entity.profile?.shortName?.trim() || entity.profile?.fullName?.trim() || entity.id;
    const safeEntityId = sanitizeArchiveEntryPath(entity.id).replace(/\//g, '_');
    for (const doc of docsOfEntity(state, entity.id)) {
      const relativePath = sanitizeArchiveEntryPath(
        doc.relativePath || ((doc.category || 'Документы') + '/' + (doc.fileName || 'document.bin'))
      );
      const requestedPath = 'documents/' + safeEntityId + '/' + relativePath;
      const archivePath = ensureUniqueArchivePath(requestedPath, usedPaths);
      try {
        const blob = await documentStorageService.readDocumentBlob(
          doc.relativePath || relativePath,
          doc.dataBase64,
          doc.format
        );
        if (!blob || blob.size === 0) {
          missingDocuments.push({
            entityId: entity.id, entityName, docId: doc.id, title: doc.title,
            relativePath, reason: 'файл недоступен в текущем режиме хранения'
          });
          continue;
        }
        const bytes = new Uint8Array(await blob.arrayBuffer());
        files[archivePath] = bytes;
        includedDocuments.push({
          entityId: entity.id, entityName, docId: doc.id, title: doc.title,
          relativePath, archivePath, sizeBytes: bytes.byteLength
        });
      } catch (err: any) {
        missingDocuments.push({
          entityId: entity.id, entityName, docId: doc.id, title: doc.title,
          relativePath, reason: err?.message || 'ошибка чтения файла'
        });
      }
    }
  }

  const createdAt = now.toISOString();
  const manifest: PortableArchiveManifest = {
    format: PORTABLE_ARCHIVE_FORMAT,
    version: PORTABLE_ARCHIVE_VERSION,
    createdAt,
    appVersion: PORTABLE_ARCHIVE_APP_VERSION,
    databaseFile: 'ot_database.json',
    settingsFile: 'settings.json',
    readmeFile: 'README.txt',
    activeEntityId: sanitized.activeEntityId,
    counts: {
      entities: summary.entitiesCount,
      tabs: summary.tabsCount,
      rows: summary.rowsCount,
      templates: summary.templatesCount,
      tags: summary.tagsCount,
      generatedDocs: summary.generatedDocsCount
    },
    includedDocuments,
    missingDocuments,
    includesLlmApiKey: false
  };

  const settingsPayload = {
    format: 'ot-baza-settings',
    version: 1,
    createdAt,
    appVersion: PORTABLE_ARCHIVE_APP_VERSION,
    activeEntityId: sanitized.activeEntityId,
    settings: sanitized.settings,
    llmConfig: sanitized.llmConfig
  };

  files[manifest.databaseFile] = strToU8(JSON.stringify(sanitized, null, 2));
  files[manifest.settingsFile] = strToU8(JSON.stringify(settingsPayload, null, 2));
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  files[manifest.readmeFile] = strToU8(buildArchiveReadme(manifest));

  const packed = zipSync(files, { level: 6 });
  // Copy into a plain Uint8Array so the Blob never depends on fflate's buffer.
  const bytes = new Uint8Array(packed.byteLength);
  bytes.set(packed);
  return {
    blob: new Blob([bytes], { type: 'application/zip' }),
    fileName: 'OT-Baza_Archive_' + archiveStamp(now) + '.zip',
    manifest
  };
}

/**
 * Разбирает ZIP переносного архива: проверяет формат, вызывает штатную проверку базы
 * (inspectDatabaseBackupText) и возвращает документы для записи после подтверждения.
 */
export function inspectPortableArchive(
  arrayBuffer: ArrayBuffer,
  fileName?: string
): PortableArchiveInspection {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(new Uint8Array(arrayBuffer));
  } catch {
    throw new Error('Файл не является корректным ZIP-архивом переносимого комплекта ОТ-База.');
  }

  const manifestBytes = entries['manifest.json'];
  if (!manifestBytes) {
    throw new Error('В ZIP нет manifest.json — это не архив переноса ОТ-База.');
  }
  let manifest: PortableArchiveManifest;
  try {
    manifest = JSON.parse(strFromU8(manifestBytes)) as PortableArchiveManifest;
  } catch {
    throw new Error('В архиве повреждён manifest.json.');
  }
  if (!manifest || manifest.format !== PORTABLE_ARCHIVE_FORMAT) {
    throw new Error('Неизвестный формат архива: ожидается переносимый комплект ОТ-База.');
  }
  if (manifest.version !== PORTABLE_ARCHIVE_VERSION) {
    throw new Error('Неподдерживаемая версия архива: ' + String(manifest.version) + '. Обновите приложение.');
  }

  const dbName = manifest.databaseFile || 'ot_database.json';
  const dbBytes = entries[dbName];
  if (!dbBytes) {
    throw new Error('В архиве нет файла базы данных (' + dbName + ').');
  }
  const preview = inspectDatabaseBackupText(strFromU8(dbBytes), fileName || dbName);
  const warnings = [...preview.warnings];
  if (!entries[manifest.settingsFile || 'settings.json']) {
    warnings.push('В архиве отсутствует settings.json — настройки будут взяты из ot_database.json.');
  }

  const documents: PortableArchiveDocument[] = [];
  for (const meta of manifest.includedDocuments || []) {
    if (!meta || typeof meta.archivePath !== 'string' || meta.archivePath.includes('..') || meta.archivePath.startsWith('/')) {
      warnings.push('Пропущена запись документа с недопустимым путём: ' + String(meta?.archivePath || '—'));
      continue;
    }
    const data = entries[meta.archivePath];
    if (!data || data.length === 0) {
      warnings.push('Документ «' + (meta.title || meta.relativePath) + '» отсутствует в архиве — запись реестра сохранена, файл нет.');
      continue;
    }
    const relativePath = sanitizeArchiveEntryPath(meta.relativePath || meta.archivePath.replace(/^documents\/[^/]+\//, ''));
    documents.push({
      archivePath: meta.archivePath,
      entityId: meta.entityId,
      relativePath,
      data: new Uint8Array(data)
    });
  }

  if (Array.isArray(manifest.missingDocuments) && manifest.missingDocuments.length > 0) {
    warnings.push(
      'В исходном архиве недоступно документов: ' + manifest.missingDocuments.length +
      ' — они не вошли в ZIP (подробности в manifest.json).'
    );
  }

  preview.warnings = warnings;
  return { fileName, manifest, preview, documents, warnings };
}

function mimeForDocument(relativePath: string): string {
  const lower = relativePath.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return 'application/octet-stream';
}

/**
 * Записывает документы из архива в рабочую папку (desktop/file-handle). В браузерном
 * режиме без папки файлы некуда писать — они остаются в ZIP; UI сообщает об этом.
 */
export async function restorePortableArchiveDocuments(
  documents: PortableArchiveDocument[]
): Promise<PortableArchiveDocumentRestoreResult> {
  if (!documentStorageService.hasDiskStorage()) {
    return { mode: 'browser', saved: 0, failed: [] };
  }
  let saved = 0;
  const failed: Array<{ relativePath: string; message: string }> = [];
  for (const doc of documents) {
    if (!doc.relativePath || doc.relativePath.includes('..')) {
      failed.push({ relativePath: doc.relativePath, message: 'недопустимый путь документа' });
      continue;
    }
    try {
      const blob = new Blob([new Uint8Array(doc.data)], { type: mimeForDocument(doc.relativePath) });
      const result = await documentStorageService.saveDocumentBlob(doc.relativePath, blob);
      if (result.ok) saved += 1;
      else failed.push({ relativePath: doc.relativePath, message: result.message || 'ошибка записи' });
    } catch (err: any) {
      failed.push({ relativePath: doc.relativePath, message: err?.message || 'ошибка записи' });
    }
  }
  return { mode: 'disk', saved, failed };
}

/**
 * Для браузерного режима (без рабочей папки): сохранить содержимое документов прямо
 * в dataBase64 записей реестра, иначе после импорта ZIP файлы были бы недоступны.
 */
export function attachPortableDocumentsToState(
  state: DatabaseState,
  documents: PortableArchiveDocument[]
): DatabaseState {
  if (documents.length === 0) return state;
  let changed = false;
  const docsByEntity = new Map<string, PortableArchiveDocument[]>();
  documents.forEach((doc) => {
    const list = docsByEntity.get(doc.entityId) || [];
    list.push(doc);
    docsByEntity.set(doc.entityId, list);
  });
  const entities = state.entities.map((entity) => {
    const pending = docsByEntity.get(entity.id);
    if (!pending || pending.length === 0) return entity;
    let entityChanged = false;
    const generatedDocs = (entity.generatedDocs || []).map((record) => {
      if (record.dataBase64) return record;
      const found = pending.find((doc) => doc.relativePath === record.relativePath);
      if (!found) return record;
      entityChanged = true;
      return { ...record, dataBase64: bytesToBase64(found.data) };
    });
    if (!entityChanged) return entity;
    changed = true;
    return { ...entity, generatedDocs };
  });
  if (!changed) return state;
  const active = entities.find((entity) => entity.id === state.activeEntityId);
  return { ...state, entities, ...(active ? { generatedDocs: active.generatedDocs || [] } : {}) };
}

export const portableArchiveService = {
  createPortableArchive,
  inspectPortableArchive,
  restorePortableArchiveDocuments,
  attachPortableDocumentsToState
};
