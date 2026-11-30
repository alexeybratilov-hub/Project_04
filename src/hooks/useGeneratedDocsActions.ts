import React, { useRef } from 'react';
import { DatabaseState } from '../types/database';
import { DatabaseTransitionOptions } from '../services/storageService';
import { createUniqueId } from '../services/integrityService';
import { localApiClient } from '../services/localApiClient';
import { documentGenerator } from '../services/documentGenerator';
import { documentStorageService } from '../services/documentStorageService';
import {
  archiveExistingDocManually,
  formatBytesReadable,
  registerGeneratedDocument,
  restoreArchivedDocument
} from '../services/generatedDocsService';
import { RecordGeneratedDocPayload } from '../components/LLMStudioModal';
import { workspaceFolderService } from '../services/workspaceFolderService';

type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface UseGeneratedDocsActionsParams {
  latestDbRef: React.MutableRefObject<DatabaseState>;
  saveQueueRef: React.MutableRefObject<Promise<void>>;
  updateDbState: (
    updater: (prev: DatabaseState) => DatabaseState,
    options?: DatabaseTransitionOptions & { persist?: boolean }
  ) => void;
  showToast: (message: string, variant?: ToastVariant) => void;
}

export function useGeneratedDocsActions({
  latestDbRef,
  saveQueueRef,
  updateDbState,
  showToast
}: UseGeneratedDocsActionsParams) {
  const docRecordQueueRef = useRef<Promise<void>>(Promise.resolve());

  const handleRecordGeneratedDoc = (payload: RecordGeneratedDocPayload): Promise<string> => {
    const run = docRecordQueueRef.current.then(async () => {
      const dataBase64 =
        !localApiClient.isNative() && payload.blob.size <= 1_500_000
          ? await documentGenerator.blobToBase64(payload.blob)
          : undefined;

      const regResult = registerGeneratedDocument(latestDbRef.current.generatedDocs || [], {
        id: createUniqueId('gdoc'),
        title: payload.title,
        fileName: payload.fileName,
        category: payload.category,
        format: payload.format,
        sourceTabName: payload.sourceTabName,
        sourceTabId: payload.sourceTabId,
        rowIdentifier: payload.rowIdentifier,
        sizeFormatted: formatBytesReadable(payload.blob.size),
        dataBase64
      });

      if (documentStorageService.hasDiskStorage()) {
        for (const transition of regResult.archivedTransitions) {
          const moveRes = await documentStorageService.moveDocumentBlob(
            transition.fromPath,
            transition.toPath
          );
          if (!moveRes.ok) {
            showToast(
              moveRes.message || `Не удалось перенести старую версию в ${transition.toPath}`,
              'warning'
            );
          }
        }
      }

      if (payload.skipBrowserDownload) {
        if (localApiClient.isNative()) {
          await localApiClient.saveFileToBucket(
            'documents',
            regResult.newRecord.relativePath,
            payload.blob
          );
        }
      } else {
        await documentGenerator.saveAndDownloadBlob(
          payload.blob,
          regResult.newRecord.fileName,
          true,
          regResult.newRecord.relativePath
        );
      }

      // Рабочая папка подключена (не native HTTP): дублируем документ на диск (documents/<Категория>/<файл>)
      if (!localApiClient.isNative() && workspaceFolderService.isConnected()) {
        const writeRes = await documentStorageService.saveDocumentBlob(
          regResult.newRecord.relativePath,
          payload.blob
        );
        if (!writeRes.ok) {
          showToast(
            `Документ сформирован, но не сохранён в рабочую папку: ${writeRes.message || 'ошибка записи'}`,
            'warning'
          );
        }
      }

      updateDbState((prev) => {
        // Merge by id instead of replacing the whole registry: the snapshot used to
        // compute regResult is stale after the awaited file operations.
        const prevDocs = prev.generatedDocs || [];
        const transitionedIds = new Set(regResult.archivedTransitions.map((t) => t.archivedRecord.id));
        const merged = new Map(prevDocs.map((doc) => [doc.id, doc] as const));
        regResult.nextDocs.forEach((doc) => {
          if (
            doc.id === regResult.newRecord.id ||
            transitionedIds.has(doc.id) ||
            merged.has(doc.id)
          ) {
            merged.set(doc.id, doc);
          }
        });
        const rest = Array.from(merged.values()).filter((doc) => doc.id !== regResult.newRecord.id);
        return { ...prev, generatedDocs: [regResult.newRecord, ...rest] };
      });
      await saveQueueRef.current;

      if (regResult.archivedTransitions.length > 0) {
        const folder = regResult.archivedTransitions[0].archivedRecord.archiveDateFolder;
        showToast(
          `Предыдущая версия перенесена в «${payload.category}/АРХИВ/${folder}»`,
          'info'
        );
      }

      return regResult.newRecord.id;
    });

    docRecordQueueRef.current = run.then(() => undefined).catch(() => undefined);
    return run;
  };

  const handleArchiveDoc = async (docId: string) => {
    const result = archiveExistingDocManually(latestDbRef.current.generatedDocs || [], docId);
    if (!result.transition) return;

    if (documentStorageService.hasDiskStorage()) {
      const moveRes = await documentStorageService.moveDocumentBlob(
        result.transition.fromPath,
        result.transition.toPath
      );
      if (!moveRes.ok) {
        showToast(moveRes.message || 'Не удалось перенести файл в папку АРХИВ на диске', 'error');
        return;
      }
    }

    updateDbState((prev) => ({
      ...prev,
      generatedDocs: result.nextDocs
    }));
    showToast(
      `Документ перенесён в «${result.transition.archivedRecord.category}/АРХИВ/${result.transition.archivedRecord.archiveDateFolder}»`,
      'info'
    );
  };

  const handleRestoreDoc = async (docId: string) => {
    const result = restoreArchivedDocument(latestDbRef.current.generatedDocs || [], docId);
    if (!result.restoreTransition) return;

    if (documentStorageService.hasDiskStorage()) {
      const movedDisplaced: Array<{ fromPath: string; toPath: string }> = [];
      for (const transition of result.displacedArchiveTransitions) {
        const moveRes = await documentStorageService.moveDocumentBlob(
          transition.fromPath,
          transition.toPath
        );
        if (!moveRes.ok) {
          showToast(
            moveRes.message || 'Не удалось перенести текущую версию в АРХИВ перед восстановлением',
            'error'
          );
          return;
        }
        movedDisplaced.push({ fromPath: transition.fromPath, toPath: transition.toPath });
      }

      const restoreMoveRes = await documentStorageService.moveDocumentBlob(
        result.restoreTransition.fromPath,
        result.restoreTransition.toPath
      );
      if (!restoreMoveRes.ok) {
        for (const moved of movedDisplaced) {
          await documentStorageService.moveDocumentBlob(moved.toPath, moved.fromPath);
        }
        showToast(
          restoreMoveRes.message || 'Не удалось восстановить файл из папки АРХИВ на диске',
          'error'
        );
        return;
      }
    }

    updateDbState((prev) => ({
      ...prev,
      generatedDocs: result.nextDocs
    }));

    const restored = result.restoreTransition.restoredRecord;
    if (result.displacedArchiveTransitions.length > 0) {
      showToast(
        `Документ «${restored.fileName}» восстановлен в «${restored.category}» (предыдущая актуальная версия перенесена в АРХИВ)`,
        'success'
      );
    } else {
      showToast(
        `Документ «${restored.fileName}» восстановлен в «${restored.category}»`,
        'success'
      );
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    const target = (latestDbRef.current.generatedDocs || []).find((d) => d.id === docId);
    if (target && documentStorageService.hasDiskStorage()) {
      const deleted = await documentStorageService.deleteDocumentBlob(target.relativePath);
      if (!deleted) {
        showToast('Не удалось удалить файл с диска; запись удалена из реестра.', 'warning');
      }
    }
    updateDbState((prev) => ({
      ...prev,
      generatedDocs: (prev.generatedDocs || []).filter((d) => d.id !== docId)
    }));
    showToast('Документ удалён из реестра', 'info');
  };

  return {
    handleRecordGeneratedDoc,
    handleArchiveDoc,
    handleRestoreDoc,
    handleDeleteDoc
  };
}
