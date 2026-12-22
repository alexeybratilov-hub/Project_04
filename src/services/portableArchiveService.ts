import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { DatabaseState, GeneratedDocRecord } from '../types/database';
import {
  DatabaseImportPreview,
  inspectDatabaseBackupText,
  sanitizeDatabaseForExport,
  summarizeDatabaseState
} from './storageService';
import { documentStorageService } from './documentStorageService';
import { readClientExecutable, readWebView2Installer } from './workspaceFolderService';
import { ensureUniqueArchivePath, sanitizeArchiveEntryPath } from './zipExportService';

export const PORTABLE_ARCHIVE_FORMAT = 'ot-baza-portable-archive';
export const PORTABLE_ARCHIVE_VERSION = 2;
export const PORTABLE_ARCHIVE_APP_VERSION = '1.4.0';
export const PORTABLE_ARCHIVE_FOLDER_NAME = 'ОТ-База-Портативная';
export const PORTABLE_ARCHIVE_SUPPORTED_VERSIONS = [1, 2] as const;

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
  /** v2: одна папка внутри ZIP; v1: файлы лежали в корне. */
  folderName?: string;
  databaseFile: string;
  settingsFile: string;
  readmeFile: string;
  clientIncluded?: boolean;
  clientFileName?: string | null;
  clientSizeBytes?: number;
  webView2InstallerIncluded?: boolean;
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
  warnings?: string[];
}

export interface PortableArchiveBuildOptions {
  /** Для тестов/инъекции: содержимое клиентского EXE; undefined = прочитать запущенный клиент, null = не включать. */
  client?: { fileName: string; bytes: Uint8Array } | null;
  /** Для тестов/инъекции: содержимое установщика WebView2; undefined = попытаться прочитать. */
  webView2Installer?: Uint8Array | null;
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
  const folder = manifest.folderName || PORTABLE_ARCHIVE_FOLDER_NAME;
  const exeName = manifest.clientFileName || 'ОТ-База.exe';
  const lines = [
    'ОТ-База — переносной архив для флешки и другого ПК',
    '================================================',
    '',
    'Создан: ' + manifest.createdAt,
    'Формат: ' + manifest.format + ' v' + manifest.version,
    '',
    'Состав:',
    '  ' + exeName + ' — клиентское приложение (запускается двойным кликом).',
    '  data/ot_database.json — вся база: все юрлица, таблицы, строки, шаблоны, теги, настройки, журнал.',
    '  documents/ — сгенерированные документы.',
    '  settings.json — копия настроек и параметров LLM (без API-ключа).',
    '  manifest.json — описание состава, счётчики и список документов.',
    manifest.webView2InstallerIncluded ? '  WebView2-Runtime/MicrosoftEdgeWebView2Setup.exe — установщик WebView2 Runtime (если его нет в системе).' : '  Установщик WebView2 Runtime не включён (нужен установленный Runtime в Windows).',
    '',
    'Как начать работу (импорт не нужен):',
    '  1. Распакуйте ZIP целиком в любую папку на диске или флешке.',
    '  2. Откройте папку «' + folder + '» и запустите «' + exeName + '».',
    '  3. База, настройки, шаблоны и документы уже лежат рядом с программой.',
    '  Если программа не открылась из-за отсутствия WebView2 Runtime — запустите',
    '  WebView2-Runtime/MicrosoftEdgeWebView2Setup.exe (может понадобиться интернет).',
    '',
    'Импорт ZIP в уже установленное приложение:',
    '  «Файл» → «Резервная копия всей базы…» → перетащите ZIP в область восстановления.',
    '',
    'Важно: папка, куда распакован архив, должна быть доступна для записи; не запускайте EXE',
    'непосредственно из окна ZIP-архива. API-ключ LLM в архив не включается.',
    'Архив содержит персональные данные — храните и передавайте его только доверенным лицам.',
    '',
    'Включено документов: ' + manifest.includedDocuments.length + ', недоступно при сборке: ' + manifest.missingDocuments.length + '.',
    ''
  ];
  if (manifest.clientIncluded === false) {
    lines.push('ВНИМАНИЕ: этот архив создан без клиентского EXE. Распаковать и сразу работать не получится —');
    lines.push('используйте его только для импорта базы и документов в существующее приложение.');
    lines.push('');
  }
  if (Array.isArray(manifest.warnings) && manifest.warnings.length > 0) {
    lines.push('Предупреждения сборки:');
    manifest.warnings.forEach((warning) => lines.push('  • ' + warning));
    lines.push('');
  }
  return lines.join('\n');
}

/**
 * Собирает самодостаточный переносной ZIP (формат v2): одна папка, внутри — клиентский EXE,
 * база без API-ключа LLM, настройки, manifest, README, установщик WebView2 и сгенерированные
 * документы. Активное юрлицо получает рабочие пути documents/<relativePath>; документы других
 * юрлиц складываются в documents/_entities/<entityId>/…, чтобы не потерять совпадающие имена.
 */
export async function createPortableArchive(
  state: DatabaseState,
  now: Date = new Date(),
  options: PortableArchiveBuildOptions = {}
): Promise<PortableArchiveBuildResult> {
  const sanitized = sanitizeDatabaseForExport(state);
  const summary = summarizeDatabaseState(sanitized);
  const files: Record<string, Uint8Array> = {};
  const includedDocuments: PortableArchiveManifestDocument[] = [];
  const missingDocuments: PortableArchiveMissingDocument[] = [];
  const usedPaths = new Set<string>();
  const warnings: string[] = [];
  const prefix = PORTABLE_ARCHIVE_FOLDER_NAME + '/';

  let client: { fileName: string; bytes: Uint8Array } | null = null;
  if (options.client !== undefined) {
    client = options.client;
  } else {
    try {
      const loaded = await readClientExecutable();
      if (loaded && loaded.blob.size > 0) {
        client = {
          fileName: loaded.fileName,
          bytes: new Uint8Array(await loaded.blob.arrayBuffer())
        };
      }
    } catch {
      client = null;
    }
  }
  const clientFileName = client
    ? sanitizeArchiveEntryPath(String(client.fileName || 'ОТ-База.exe').replace(/^.*[\\/]/, ''))
    : null;

  let webView2Installer: Uint8Array | null = null;
  if (options.webView2Installer !== undefined) {
    webView2Installer = options.webView2Installer;
  } else {
    try {
      const blob = await readWebView2Installer();
      if (blob && blob.size > 0) {
        webView2Installer = new Uint8Array(await blob.arrayBuffer());
      }
    } catch {
      webView2Installer = null;
    }
  }

  if (!client) {
    warnings.push(
      'Клиентский EXE не включён: архив создан из браузерного режима без доступа к исполняемому файлу. ' +
      'Для самодостаточного архива используйте EXE-версию приложения.'
    );
  } else if (!webView2Installer) {
    warnings.push(
      'Установщик WebView2 Runtime не найден рядом с программой. На ПК без WebView2 Runtime его потребуется установить отдельно.'
    );
  }

  for (const entity of state.entities || []) {
    const entityName = entity.profile?.shortName?.trim() || entity.profile?.fullName?.trim() || entity.id;
    const safeEntityId = sanitizeArchiveEntryPath(entity.id).replace(/\//g, '_');
    const isActiveEntity = entity.id === state.activeEntityId;
    for (const doc of docsOfEntity(state, entity.id)) {
      const relativePath = sanitizeArchiveEntryPath(
        doc.relativePath || ((doc.category || 'Документы') + '/' + (doc.fileName || 'document.bin'))
      );
      // Рабочая папка приложения ждёт documents/<relativePath>; так документы активного
      // юрлица сразу видны после распаковки. Остальные юрлица не смешиваем по именам.
      const requestedPath = isActiveEntity
        ? prefix + 'documents/' + relativePath
        : prefix + 'documents/_entities/' + safeEntityId + '/' + relativePath;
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
    folderName: PORTABLE_ARCHIVE_FOLDER_NAME,
    databaseFile: 'data/ot_database.json',
    settingsFile: 'settings.json',
    readmeFile: 'README.txt',
    clientIncluded: Boolean(client),
    clientFileName,
    clientSizeBytes: client ? client.bytes.byteLength : 0,
    webView2InstallerIncluded: Boolean(webView2Installer),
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
    includesLlmApiKey: false,
    warnings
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

  if (client && clientFileName) {
    files[prefix + clientFileName] = client.bytes;
  }
  if (webView2Installer) {
    files[prefix + 'WebView2-Runtime/MicrosoftEdgeWebView2Setup.exe'] = webView2Installer;
  }
  files[prefix + manifest.databaseFile] = strToU8(JSON.stringify(sanitized, null, 2));
  files[prefix + manifest.settingsFile] = strToU8(JSON.stringify(settingsPayload, null, 2));
  files[prefix + 'manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  files[prefix + manifest.readmeFile] = strToU8(buildArchiveReadme(manifest));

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

  // v2: manifest лежит внутри одной корневой папки; v1: в корне ZIP.
  let manifestKey = entries['manifest.json'] ? 'manifest.json' : '';
  if (!manifestKey) {
    manifestKey = Object.keys(entries).find((key) => /^[^/]+\/manifest\.json$/.test(key)) || '';
  }
  if (!manifestKey) {
    throw new Error('В ZIP нет manifest.json — это не архив переноса ОТ-База.');
  }
  const prefix = manifestKey.slice(0, manifestKey.length - 'manifest.json'.length);
  let manifest: PortableArchiveManifest;
  try {
    manifest = JSON.parse(strFromU8(entries[manifestKey])) as PortableArchiveManifest;
  } catch {
    throw new Error('В архиве повреждён manifest.json.');
  }
  if (!manifest || manifest.format !== PORTABLE_ARCHIVE_FORMAT) {
    throw new Error('Неизвестный формат архива: ожидается переносимый комплект ОТ-База.');
  }
  if (!(PORTABLE_ARCHIVE_SUPPORTED_VERSIONS as readonly number[]).includes(Number(manifest.version))) {
    throw new Error('Неподдерживаемая версия архива: ' + String(manifest.version) + '. Обновите приложение.');
  }

  const dbCandidates = [
    prefix + (manifest.databaseFile || 'ot_database.json'),
    prefix + 'data/ot_database.json',
    prefix + 'ot_database.json'
  ];
  const dbKey = dbCandidates.find((key) => entries[key]);
  if (!dbKey) {
    throw new Error('В архиве нет файла базы данных (' + (manifest.databaseFile || 'ot_database.json') + ').');
  }
  const preview = inspectDatabaseBackupText(strFromU8(entries[dbKey]), fileName || dbKey);
  const warnings = [...preview.warnings];
  const settingsKey = prefix + (manifest.settingsFile || 'settings.json');
  if (!entries[settingsKey]) {
    warnings.push('В архиве отсутствует settings.json — настройки будут взяты из ot_database.json.');
  }
  if (manifest.version >= 2) {
    if (manifest.clientIncluded === false) {
      warnings.push('В архиве нет клиентского EXE: его можно распаковать, но запустить приложение из этой папки не получится — только импортировать базу и документы в существующий клиент.');
    } else if (manifest.clientIncluded && manifest.clientFileName && !entries[prefix + manifest.clientFileName]) {
      warnings.push('В архиве заявлен клиент «' + manifest.clientFileName + '», но файл не найден.');
    }
  }

  const documents: PortableArchiveDocument[] = [];
  for (const meta of manifest.includedDocuments || []) {
    if (!meta || typeof meta.archivePath !== 'string' || meta.archivePath.includes('..') || meta.archivePath.startsWith('/')) {
      warnings.push('Пропущена запись документа с недопустимым путём: ' + String(meta?.archivePath || '—'));
      continue;
    }
    const data = entries[meta.archivePath] || (prefix && entries[prefix + meta.archivePath]);
    if (!data || data.length === 0) {
      warnings.push('Документ «' + (meta.title || meta.relativePath) + '» отсутствует в архиве — запись реестра сохранена, файл нет.');
      continue;
    }
    const relativePath = sanitizeArchiveEntryPath(
      meta.relativePath ||
        meta.archivePath.replace(/^.*?documents\/(?:_entities\/[^/]+\/)?/, '')
    );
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
  if (Array.isArray(manifest.warnings)) {
    manifest.warnings.forEach((warning) => {
      if (warning && !warnings.includes(warning)) warnings.push(warning);
    });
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
