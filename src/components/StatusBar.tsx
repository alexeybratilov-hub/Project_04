import React from 'react';
import { Building2, HardDrive, Usb, Globe, Check, FolderOpen } from 'lucide-react';
import { LLMConfig, Tab } from '../types/database';
import { StorageMode } from '../services/localApiClient';

interface StatusBarProps {
  currentTab?: Tab;
  systemTabSummary?: {
    label: string;
    totalEvents: number;
    attentionCount: number;
    metricLabel?: string;
  } | null;
  entityName?: string;
  storageMode: StorageMode;
  usbDisconnected?: boolean;
  databaseDirectory: string;
  llmConfig?: LLMConfig;
  onOpenLLMStudio?: () => void;
  onOpenPortableModal: () => void;
  onOpenWorkspaceModal?: () => void;
  workspaceFolderName?: string | null;
}

/* Токены статус-бара (SPEC 20261129-ot-mobile §5, FR-6): цвета только из --lg-statusbar-* */
const SEPARATOR_CLASS = 'h-3 w-px shrink-0 bg-[color:var(--lg-statusbar-sep)]';
const TEXT_MUTED = 'text-[color:var(--lg-statusbar-muted)]';
const TEXT_STRONG = 'text-[color:var(--lg-statusbar-strong)]';
const BLOCK_CLASS = 'flex min-w-0 items-center gap-1 truncate';

/*
 * Скрытие блоков по полосам — только CSS-классами (SPEC §10 п.10: никаких JS-медиазапросов).
 * Подписи остаются в разметке при любой ширине: на них опираются тесты и `title`.
 *   ≥1280  — всё;
 *   1024–1279 — путь только иконкой (`title`);
 *   768–1023  — метрики скрыты;
 *   <768   — «Раздел»/«Таблица» скрыты;
 *   <480   — только носитель (+ текст критичной ошибки), «Требуют внимания» скрыто.
 */
const HIDE_BELOW_MD = 'max-md:hidden';
const HIDE_BELOW_LG = 'max-lg:hidden';
const HIDE_BELOW_480 = 'max-[479px]:hidden';
/** Полный текст пути — только на ≥1280; ниже остаётся короткая подпись или иконка. */
const PATH_FULL_TEXT = 'hidden xl:inline';
/** Короткая подпись пути: 480–1279. */
const PATH_SHORT_TEXT = 'hidden min-[480px]:inline xl:hidden';

export const StatusBar: React.FC<StatusBarProps> = ({
  currentTab,
  systemTabSummary,
  entityName,
  storageMode,
  usbDisconnected,
  databaseDirectory,
  onOpenPortableModal,
  onOpenWorkspaceModal,
  workspaceFolderName
}) => {
  const metricLabel = systemTabSummary?.metricLabel || 'Мероприятий';
  const storagePath =
    storageMode === 'native-fs'
      ? './data/ot_database.json'
      : storageMode === 'file-handle'
        ? `${workspaceFolderName || '—'}/data/ot_database.json`
        : databaseDirectory;

  return (
    <footer className="lg-bar-blur grid h-7 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 text-[11px] select-none border-t border-slate-700/70 backdrop-blur-md shrink-0 z-20 bg-[color:var(--lg-statusbar-bg)] text-[color:var(--lg-statusbar-text)]">
      {/* Left: active entity + active tab metrics */}
      <div className="flex min-w-0 items-center gap-2.5">
        {entityName && (
          <>
            <span className={BLOCK_CLASS} title={entityName}>
              <Building2 className={`h-3 w-3 shrink-0 ${TEXT_MUTED}`} aria-hidden="true" />
              <span className={`min-w-0 truncate font-medium ${TEXT_STRONG}`}>{entityName}</span>
            </span>
            <span className={SEPARATOR_CLASS} aria-hidden="true" />
          </>
        )}
        {systemTabSummary ? (
          <>
            <span className={`${BLOCK_CLASS} ${HIDE_BELOW_MD}`} title={`Раздел: «${systemTabSummary.label}»`}>
              <span className={`shrink-0 ${TEXT_MUTED}`}>Раздел:</span>
              <span className={`min-w-0 truncate ${TEXT_STRONG}`}>«{systemTabSummary.label}»</span>
            </span>
            <span className={`${SEPARATOR_CLASS} ${HIDE_BELOW_MD}`} aria-hidden="true" />
            <span
              className={`min-w-0 truncate font-mono tabular-nums ${HIDE_BELOW_LG}`}
              title={`${metricLabel}: ${systemTabSummary.totalEvents}`}
            >
              <span className={TEXT_MUTED}>{metricLabel}:</span>{' '}
              <strong className={`font-semibold ${TEXT_STRONG}`}>{systemTabSummary.totalEvents}</strong>
            </span>
            <span className={`${SEPARATOR_CLASS} ${HIDE_BELOW_LG}`} aria-hidden="true" />
            <span
              className={`min-w-0 truncate font-mono tabular-nums ${HIDE_BELOW_480}`}
              title={`Требуют внимания: ${systemTabSummary.attentionCount}`}
            >
              <span className={TEXT_MUTED}>Требуют внимания:</span>{' '}
              <strong className={systemTabSummary.attentionCount > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                {systemTabSummary.attentionCount}
              </strong>
            </span>
          </>
        ) : currentTab ? (
          <>
            <span className={`${BLOCK_CLASS} ${HIDE_BELOW_MD}`} title={`Таблица: «${currentTab.name}»`}>
              <span className={`shrink-0 ${TEXT_MUTED}`}>Таблица:</span>
              <span className={`min-w-0 truncate ${TEXT_STRONG}`}>«{currentTab.name}»</span>
            </span>
            <span className={`${SEPARATOR_CLASS} ${HIDE_BELOW_MD}`} aria-hidden="true" />
            <span
              className={`min-w-0 truncate font-mono tabular-nums ${HIDE_BELOW_LG}`}
              title={`Строк: ${currentTab.rows.length}`}
            >
              <span className={TEXT_MUTED}>Строк:</span>{' '}
              <strong className={`font-semibold ${TEXT_STRONG}`}>{currentTab.rows.length}</strong>
            </span>
            <span className={`${SEPARATOR_CLASS} ${HIDE_BELOW_LG}`} aria-hidden="true" />
            <span
              className={`min-w-0 truncate font-mono tabular-nums ${HIDE_BELOW_LG}`}
              title={`Столбцов: ${currentTab.columns.length}`}
            >
              <span className={TEXT_MUTED}>Столбцов:</span>{' '}
              <strong className={`font-semibold ${TEXT_STRONG}`}>{currentTab.columns.length}</strong>
            </span>
          </>
        ) : null}
      </div>

      {/* Right: storage path / portable trigger */}
      <div className="flex min-w-0 items-center justify-end">
        <button
          type="button"
          onClick={storageMode === 'native-fs' ? onOpenPortableModal : (onOpenWorkspaceModal ?? onOpenPortableModal)}
          className="flex min-w-0 items-center gap-1.5 truncate hover:text-[color:var(--lg-statusbar-strong)] transition-colors cursor-pointer"
          title="Расположение и параметры базы данных"
        >
          {storageMode === 'native-fs' ? (
            usbDisconnected ? (
              <>
                <Usb className="h-3 w-3 shrink-0 text-red-400" aria-hidden="true" />
                <span className="min-w-0 truncate font-mono text-red-300" title="Носитель недоступен">
                  Носитель недоступен
                </span>
              </>
            ) : (
              <>
                <HardDrive className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
                <span
                  className={`min-w-0 truncate font-mono text-emerald-300 ${PATH_FULL_TEXT}`}
                  title={`Диск: ${storagePath}`}
                >
                  Диск: {storagePath}
                </span>
                <span
                  className={`font-mono text-emerald-300 ${PATH_SHORT_TEXT}`}
                  title={`Диск: ${storagePath}`}
                >
                  Диск
                </span>
              </>
            )
          ) : storageMode === 'file-handle' ? (
            <>
              <FolderOpen className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
              <span
                className={`min-w-0 truncate font-mono text-emerald-300 ${PATH_FULL_TEXT}`}
                title={`Папка: ${storagePath}`}
              >
                Папка: {workspaceFolderName || '—'}/data/ot_database.json
              </span>
              <span className={`font-mono text-emerald-300 ${PATH_SHORT_TEXT}`} title={`Папка: ${storagePath}`}>
                Папка
              </span>
            </>
          ) : (
            <>
              <Globe className={`h-3 w-3 shrink-0 ${TEXT_MUTED}`} aria-hidden="true" />
              <span
                className={`min-w-0 truncate font-mono text-[color:var(--lg-statusbar-text)] ${PATH_FULL_TEXT}`}
                title={`Веб-режим (браузер) · ${databaseDirectory}`}
              >
                Веб-режим (браузер) · {databaseDirectory}
              </span>
              <span
                className={`font-mono text-[color:var(--lg-statusbar-text)] ${PATH_SHORT_TEXT} items-center gap-1`}
                title="Веб-база"
              >
                <Check className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
                Веб-база
              </span>
            </>
          )}
        </button>
      </div>
    </footer>
  );
};
