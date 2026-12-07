import { localApiClient, sanitizeRelativeSubpath, sanitizeSafeFilename } from './localApiClient';
import { workspaceFolderService } from './workspaceFolderService';
import { base64ToArrayBuffer } from './docxTemplateService';
import { base64ToBlob } from './zipExportService';

export interface BinaryStorageResult {
  ok: boolean;
  safeName?: string;
  moved?: boolean;
  message?: string;
}

function splitRelativeSegments(relativePath: string): string[] {
  return sanitizeRelativeSubpath(relativePath).split('/').filter(Boolean);
}

/**
 * Единый адаптер для хранения и перемещения бинарных файлов документов и шаблонов
 * в режимах `native-fs` (OT-Baza.exe), `file-handle` (File System Access API / WebView2 bridge)
 * и браузерного fallback (`dataBase64`).
 */
export const documentStorageService = {
  hasDiskStorage(): boolean {
    return localApiClient.isNative() || workspaceFolderService.isConnected();
  },

  async saveDocumentBlob(relativePath: string, blob: Blob): Promise<BinaryStorageResult> {
    if (localApiClient.isNative()) {
      const res = await localApiClient.saveFileToBucket('documents', relativePath, blob);
      return { ok: res.ok, safeName: res.safeName, message: res.message };
    }
    if (workspaceFolderService.isConnected()) {
      const segments = ['documents', ...splitRelativeSegments(relativePath)];
      const res = await workspaceFolderService.writeBinaryFile(segments, blob);
      return res.ok ? { ok: true } : { ok: false, message: res.error };
    }
    return { ok: true };
  },

  async moveDocumentBlob(fromPath: string, toPath: string): Promise<BinaryStorageResult> {
    if (localApiClient.isNative()) {
      const res = await localApiClient.moveDocumentInBucket(fromPath, toPath);
      return { ok: res.ok, moved: res.moved, message: res.message };
    }
    if (workspaceFolderService.isConnected()) {
      const res = await workspaceFolderService.moveWorkspaceFile(
        ['documents', ...splitRelativeSegments(fromPath)],
        ['documents', ...splitRelativeSegments(toPath)]
      );
      return res.ok ? { ok: true, moved: res.moved } : { ok: false, message: res.error };
    }
    return { ok: true, moved: false };
  },

  async deleteDocumentBlob(relativePath: string): Promise<boolean> {
    if (localApiClient.isNative()) {
      return await localApiClient.deleteFileFromBucket('documents', relativePath);
    }
    if (workspaceFolderService.isConnected()) {
      return await workspaceFolderService.deleteWorkspaceFile([
        'documents',
        ...splitRelativeSegments(relativePath)
      ]);
    }
    return true;
  },

  async readDocumentBlob(
    relativePath: string,
    fallbackBase64?: string,
    format: 'docx' | 'pdf' = 'docx'
  ): Promise<Blob | null> {
    if (localApiClient.isNative()) {
      try {
        return await localApiClient.downloadFileFromBucket('documents', relativePath);
      } catch {
        // fallback below if base64 exists
      }
    }
    if (workspaceFolderService.isConnected()) {
      const diskBlob = await workspaceFolderService.readBinaryFile([
        'documents',
        ...splitRelativeSegments(relativePath)
      ]);
      if (diskBlob && diskBlob.size > 0) return diskBlob;
    }
    if (fallbackBase64) {
      const mime =
        format === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/pdf';
      return base64ToBlob(fallbackBase64, mime);
    }
    return null;
  },

  async saveTemplateBuffer(
    candidateFileName: string,
    buffer: ArrayBuffer
  ): Promise<BinaryStorageResult> {
    const safeName = sanitizeSafeFilename(candidateFileName);
    if (localApiClient.isNative()) {
      const res = await localApiClient.saveFileToBucket('templates', safeName, buffer);
      return { ok: res.ok, safeName: res.safeName, message: res.message };
    }
    if (workspaceFolderService.isConnected()) {
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      });
      const res = await workspaceFolderService.writeBinaryFile(['templates', safeName], blob);
      return res.ok ? { ok: true, safeName } : { ok: false, safeName, message: res.error };
    }
    return { ok: false, safeName, message: 'Локальное хранилище файлов не подключено' };
  },

  async readTemplateBuffer(
    storageFileName?: string,
    fallbackBase64?: string
  ): Promise<ArrayBuffer | null> {
    if (storageFileName && localApiClient.isNative()) {
      try {
        const blob = await localApiClient.downloadFileFromBucket('templates', storageFileName);
        if (blob && blob.size > 0) {
          return await blob.arrayBuffer();
        }
      } catch {
        // fallback below
      }
    }
    if (storageFileName && workspaceFolderService.isConnected()) {
      const blob = await workspaceFolderService.readBinaryFile(['templates', storageFileName]);
      if (blob && blob.size > 0) {
        return await blob.arrayBuffer();
      }
    }
    if (fallbackBase64) {
      const buf = base64ToArrayBuffer(fallbackBase64);
      if (buf.byteLength > 0) return buf;
    }
    return null;
  },

  async deleteTemplateFile(storageFileName: string): Promise<boolean> {
    if (localApiClient.isNative()) {
      return await localApiClient.deleteFileFromBucket('templates', storageFileName);
    }
    if (workspaceFolderService.isConnected()) {
      return await workspaceFolderService.deleteWorkspaceFile(['templates', storageFileName]);
    }
    return true;
  },

  async saveNormativeBuffer(
    candidateFileName: string,
    buffer: ArrayBuffer
  ): Promise<BinaryStorageResult> {
    const safeName = sanitizeSafeFilename(candidateFileName);
    if (localApiClient.isNative()) {
      const res = await localApiClient.saveFileToBucket('normatives', safeName, buffer);
      return { ok: res.ok, safeName: res.safeName, message: res.message };
    }
    if (workspaceFolderService.isConnected()) {
      const blob = new Blob([buffer], { type: 'application/octet-stream' });
      const res = await workspaceFolderService.writeBinaryFile(['normatives', safeName], blob);
      return res.ok ? { ok: true, safeName } : { ok: false, safeName, message: res.error };
    }
    return { ok: false, safeName, message: 'Локальное хранилище файлов не подключено' };
  },

  async readNormativeBlob(
    storageFileName?: string,
    fallbackBase64?: string
  ): Promise<Blob | null> {
    if (storageFileName && localApiClient.isNative()) {
      try {
        const blob = await localApiClient.downloadFileFromBucket('normatives', storageFileName);
        if (blob && blob.size > 0) return blob;
      } catch {
        // fallback below
      }
    }
    if (storageFileName && workspaceFolderService.isConnected()) {
      const blob = await workspaceFolderService.readBinaryFile(['normatives', storageFileName]);
      if (blob && blob.size > 0) return blob;
    }
    if (fallbackBase64) {
      return base64ToBlob(fallbackBase64, 'application/octet-stream');
    }
    return null;
  },

  async deleteNormativeFile(storageFileName: string): Promise<boolean> {
    if (localApiClient.isNative()) {
      return await localApiClient.deleteFileFromBucket('normatives', storageFileName);
    }
    if (workspaceFolderService.isConnected()) {
      return await workspaceFolderService.deleteWorkspaceFile(['normatives', storageFileName]);
    }
    return true;
  }
};
