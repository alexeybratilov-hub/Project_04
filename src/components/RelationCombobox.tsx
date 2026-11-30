import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { Z_INDEX } from './ui/zIndex';

export function filterRelationOptions(options: string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  const starts: string[] = [];
  const contains: string[] = [];
  for (const opt of options) {
    const lower = opt.toLowerCase();
    if (lower.startsWith(q)) {
      starts.push(opt);
    } else if (lower.includes(q)) {
      contains.push(opt);
    }
  }
  return [...starts, ...contains];
}

interface RelationComboboxProps {
  value: string;
  options: string[];
  isInvalidCurrent?: boolean;
  onSelect: (nextValue: string) => void;
  onCancel: () => void;
}

export const RelationCombobox: React.FC<RelationComboboxProps> = ({
  value,
  options,
  isInvalidCurrent = false,
  onSelect,
  onCancel
}) => {
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const filteredOptions = useMemo(() => filterRelationOptions(options, query), [options, query]);

  const menuEntries = useMemo(() => {
    const entries: Array<{ kind: 'clear' | 'option'; label: string; value: string }> = [];
    if (value) {
      entries.push({ kind: 'clear', label: '(Очистить значение)', value: '' });
    }
    for (const opt of filteredOptions) {
      entries.push({ kind: 'option', label: opt, value: opt });
    }
    return entries;
  }, [filteredOptions, value]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query]);

  useLayoutEffect(() => {
    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const viewportH = window.innerHeight;
      const viewportW = window.innerWidth;
      const spaceBelow = viewportH - rect.bottom - 10;
      const spaceAbove = rect.top - 10;
      const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(140, Math.min(280, openAbove ? spaceAbove : spaceBelow));
      const width = Math.max(220, Math.min(380, Math.max(rect.width, 240)));
      const left = Math.max(8, Math.min(rect.left, viewportW - width - 8));
      const top = openAbove ? Math.max(8, rect.top - Math.min(maxHeight, 240) - 4) : rect.bottom + 4;
      setMenuPos({ top, left, width, maxHeight });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, []);

  useEffect(() => {
    const handleOutsideMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (anchorRef.current?.contains(target) || listRef.current?.contains(target)) {
        return;
      }
      onCancel();
    };
    document.addEventListener('mousedown', handleOutsideMouseDown);
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown);
  }, [onCancel]);

  useEffect(() => {
    const item = listRef.current?.querySelector<HTMLElement>(`[data-combo-idx="${highlightIndex}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [highlightIndex]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      if (menuEntries.length > 0) {
        setHighlightIndex((prev) => (prev + 1) % menuEntries.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      if (menuEntries.length > 0) {
        setHighlightIndex((prev) => (prev - 1 + menuEntries.length) % menuEntries.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const chosen = menuEntries[highlightIndex];
      if (chosen) {
        onSelect(chosen.value);
        return;
      }
      const trimmedLower = query.trim().toLowerCase();
      if (trimmedLower) {
        const exact = options.find((opt) => opt.trim().toLowerCase() === trimmedLower);
        if (exact) {
          onSelect(exact);
          return;
        }
      }
      onCancel();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      onCancel();
    }
  };

  const portalDropdown =
    menuPos && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={listRef}
            role="listbox"
            aria-label="Варианты из мастер-таблицы"
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight
            }}
            className={`${Z_INDEX.popover} flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl overflow-hidden text-xs`}
          >
            {isInvalidCurrent && value && (
              <div className="px-2.5 py-1.5 bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300">
                Текущее значение «{value}» отсутствует в мастере — выберите актуальное:
              </div>
            )}
            <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
              {menuEntries.length === 0 ? (
                <div className="px-3 py-3 text-[11px] text-slate-500 dark:text-slate-400 text-center">
                  Совпадений в справочнике не найдено
                </div>
              ) : (
                menuEntries.map((entry, idx) => {
                  const isHighlighted = idx === highlightIndex;
                  const isCurrent = entry.kind === 'option' && entry.value === value;
                  return (
                    <button
                      key={`${entry.kind}-${entry.value}`}
                      type="button"
                      role="option"
                      aria-selected={isCurrent}
                      data-combo-idx={idx}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onSelect(entry.value);
                      }}
                      onMouseEnter={() => setHighlightIndex(idx)}
                      className={`w-full px-2.5 py-1.5 text-left text-[12px] leading-snug transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        entry.kind === 'clear'
                          ? 'text-slate-500 dark:text-slate-400 italic'
                          : isCurrent
                            ? 'font-semibold text-blue-700 dark:text-blue-300'
                            : 'text-slate-800 dark:text-slate-200'
                      } ${
                        isHighlighted
                          ? 'bg-blue-50 dark:bg-blue-950/60'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <span className="break-words min-w-0">{entry.label}</span>
                      {isCurrent && (
                        <span className="text-[10px] uppercase tracking-wide text-blue-600 dark:text-blue-400 shrink-0">
                          выбрано
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
            <div className="px-2.5 py-1 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-700 text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Найдено: {filteredOptions.length}</span>
              <span>↑↓ выбор · Enter подтвердить</span>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={anchorRef}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="relative flex items-center gap-1 bg-white dark:bg-slate-800 border border-blue-500 rounded px-1.5 py-0.5 shadow-xs"
    >
      <Search className="w-3 h-3 text-blue-500 shrink-0" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={value ? value : 'Поиск в мастере...'}
        aria-label="Поиск значения из мастер-таблицы"
        className="w-full min-w-0 bg-transparent text-[12px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden"
      />
      {query && (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setQuery('');
            inputRef.current?.focus();
          }}
          className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0 cursor-pointer"
          aria-label="Сбросить поиск"
        >
          <X className="w-3 h-3" />
        </button>
      )}
      {portalDropdown}
    </div>
  );
};
