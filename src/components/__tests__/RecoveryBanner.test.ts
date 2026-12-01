import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RecoveryBanner } from '../app/RecoveryBanner';
import { AppConfirmDialogs } from '../app/AppConfirmDialogs';
import { INITIAL_DATABASE_STATE } from '../../data/initialDatabase';
import { ToastProvider } from '../ui';

const noop = () => undefined;

describe('RecoveryBanner & AppConfirmDialogs', () => {
  it('renders nothing when saveStatus is saved or saving', () => {
    const savedHtml = renderToStaticMarkup(
      React.createElement(RecoveryBanner, {
        saveStatus: 'saved',
        saveErrorKind: null,
        saveErrorMessage: null,
        hasUnsavedChanges: false,
        initialLoadFailed: false,
        storageMode: 'web-preview',
        conflictServerRevision: null,
        onReloadFromDisk: noop,
        onRequestForceOverwrite: noop,
        onRetrySave: noop,
        onExportBackupJson: noop
      })
    );
    const savingHtml = renderToStaticMarkup(
      React.createElement(RecoveryBanner, {
        saveStatus: 'saving',
        saveErrorKind: null,
        saveErrorMessage: null,
        hasUnsavedChanges: true,
        initialLoadFailed: false,
        storageMode: 'native-fs',
        conflictServerRevision: null,
        onReloadFromDisk: noop,
        onRequestForceOverwrite: noop,
        onRetrySave: noop,
        onExportBackupJson: noop
      })
    );
    expect(savedHtml).toBe('');
    expect(savingHtml).toBe('');
  });

  it('renders web-preview cross-tab conflict actions accurately', () => {
    const html = renderToStaticMarkup(
      React.createElement(RecoveryBanner, {
        saveStatus: 'conflict',
        saveErrorKind: 'conflict',
        saveErrorMessage: 'База в браузере была изменена в другой вкладке.',
        hasUnsavedChanges: true,
        initialLoadFailed: false,
        storageMode: 'web-preview',
        conflictServerRevision: 4,
        onReloadFromDisk: noop,
        onRequestForceOverwrite: noop,
        onRetrySave: noop,
        onExportBackupJson: noop
      })
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain('Конфликт ревизий:');
    expect(html).toContain('Загрузить актуальную версию');
    expect(html).toContain('Перезаписать моими данными');
    expect(html).toContain('Скачать копию JSON');
    expect(html).toContain('несохранённые изменения');
  });

  it('renders native-fs conflict and USB disconnect states accurately', () => {
    const conflictHtml = renderToStaticMarkup(
      React.createElement(RecoveryBanner, {
        saveStatus: 'conflict',
        saveErrorKind: 'conflict',
        saveErrorMessage: 'Файл на диске изменился.',
        hasUnsavedChanges: false,
        initialLoadFailed: false,
        storageMode: 'native-fs',
        conflictServerRevision: 7,
        onReloadFromDisk: noop,
        onRequestForceOverwrite: noop,
        onRetrySave: noop,
        onExportBackupJson: noop
      })
    );
    expect(conflictHtml).toContain('Загрузить с диска');
    expect(conflictHtml).toContain('Перезаписать диск моими данными');

    const usbHtml = renderToStaticMarkup(
      React.createElement(RecoveryBanner, {
        saveStatus: 'usb_disconnected',
        saveErrorKind: 'usb',
        saveErrorMessage: 'Флеш-накопитель извлечён.',
        hasUnsavedChanges: true,
        initialLoadFailed: false,
        storageMode: 'native-fs',
        conflictServerRevision: null,
        onReloadFromDisk: noop,
        onRequestForceOverwrite: noop,
        onRetrySave: noop,
        onExportBackupJson: noop
      })
    );
    expect(usbHtml).toContain('Носитель отключён:');
    expect(usbHtml).toContain('Повторить запись');
    expect(usbHtml).not.toContain('Перезаписать диск моими данными');
  });

  it('hides retry button on session_lost error', () => {
    const html = renderToStaticMarkup(
      React.createElement(RecoveryBanner, {
        saveStatus: 'error',
        saveErrorKind: 'session_lost',
        saveErrorMessage: 'Сессия потеряна.',
        hasUnsavedChanges: false,
        initialLoadFailed: true,
        storageMode: 'native-fs',
        conflictServerRevision: null,
        onReloadFromDisk: noop,
        onRequestForceOverwrite: noop,
        onRetrySave: noop,
        onExportBackupJson: noop
      })
    );
    expect(html).toContain('Сессия потеряна:');
    expect(html).not.toContain('Повторить запись');
    expect(html).toContain('Загрузить с диска');
  });

  it('renders mode-specific overwrite confirmation copy in AppConfirmDialogs', () => {
    const db = JSON.parse(JSON.stringify(INITIAL_DATABASE_STATE));
    const webHtml = renderToStaticMarkup(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(AppConfirmDialogs, {
          dbState: db,
          storageMode: 'web-preview',
          conflictServerRevision: 5,
          pendingMasterRowDelete: null,
          onConfirmMasterRowDelete: noop,
          onCancelMasterRowDelete: noop,
          pendingForceOverwriteConfirm: true,
          onConfirmForceOverwrite: noop,
          onCancelForceOverwrite: noop,
          migrationCandidate: null,
          onConfirmMigration: noop,
          onCancelMigration: noop,
          pendingDeleteTabId: null,
          onCancelDeleteTab: noop,
          onExecuteDeleteTab: noop
        })
      )
    );
    expect(webHtml).toContain('Перезаписать базу в браузере?');
    expect(webHtml).toContain('ревизии №5');

    const nativeHtml = renderToStaticMarkup(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(AppConfirmDialogs, {
          dbState: db,
          storageMode: 'native-fs',
          conflictServerRevision: 9,
          pendingMasterRowDelete: null,
          onConfirmMasterRowDelete: noop,
          onCancelMasterRowDelete: noop,
          pendingForceOverwriteConfirm: true,
          onConfirmForceOverwrite: noop,
          onCancelForceOverwrite: noop,
          migrationCandidate: null,
          onConfirmMigration: noop,
          onCancelMigration: noop,
          pendingDeleteTabId: null,
          onCancelDeleteTab: noop,
          onExecuteDeleteTab: noop
        })
      )
    );
    expect(nativeHtml).toContain('Перезаписать файл базы на диске?');
    expect(nativeHtml).toContain('ревизию №9');
  });
});
