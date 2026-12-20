'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, Sparkles } from 'lucide-react';
import {
  AUTO_DETECT_LANG,
  getLanguageName,
  SUPPORTED_LANGUAGES,
} from '@/lib/languages';

interface LanguageSelectorProps {
  value: string;
  onChange: (code: string) => void;
  quickLangs: string[];
  allowAuto?: boolean;
  detectedLang?: string;
  align?: 'left' | 'right';
  ariaLabel: string;
}

export function LanguageSelector({
  value,
  onChange,
  quickLangs,
  allowAuto = false,
  detectedLang,
  align = 'left',
  ariaLabel,
}: LanguageSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }

    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const visibleTabs = useMemo(() => {
    const base = allowAuto
      ? ['auto', ...quickLangs.filter((code) => code !== 'auto')]
      : quickLangs.filter((code) => code !== 'auto');
    const unique: string[] = [];
    for (const code of base) {
      if (!unique.includes(code)) unique.push(code);
    }
    if (!unique.includes(value)) {
      return [value, ...unique].slice(0, allowAuto ? 4 : 3);
    }
    return unique.slice(0, allowAuto ? 4 : 3);
  }, [allowAuto, quickLangs, value]);

  const filteredLanguages = useMemo(() => {
    const all = allowAuto ? [AUTO_DETECT_LANG, ...SUPPORTED_LANGUAGES] : SUPPORTED_LANGUAGES;
    const normalized = query.trim().toLowerCase();
    if (!normalized) return all;
    return all.filter(
      (lang) =>
        lang.name.toLowerCase().includes(normalized) ||
        lang.nativeName.toLowerCase().includes(normalized) ||
        lang.code.toLowerCase().includes(normalized),
    );
  }, [allowAuto, query]);

  const activeLabel =
    value === 'auto'
      ? detectedLang
        ? `${getLanguageName(detectedLang)} (detected)`
        : 'Detect language'
      : getLanguageName(value);

  const handleSelect = (code: string) => {
    onChange(code);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative flex min-w-0 flex-1 items-center">
      {/* Desktop quick-pick tabs */}
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="hidden min-w-0 items-center gap-0.5 sm:flex"
      >
        {visibleTabs.map((code) => {
          const isActive = value === code;
          const isAutoTab = code === 'auto';
          const label = isAutoTab
            ? isActive && detectedLang
              ? `${getLanguageName(detectedLang)} (detected)`
              : 'Detect language'
            : getLanguageName(code);

          return (
            <button
              key={code}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(code)}
              className={`relative flex h-12 shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-[13.5px] font-medium transition-colors ${
                isActive
                  ? 'text-[#006494]'
                  : 'text-[#486581] hover:bg-[#f4f7fa] hover:text-[#102a43]'
              }`}
            >
              {isAutoTab && isActive && detectedLang && (
                <Sparkles className="h-3.5 w-3.5 text-[#006494]" />
              )}
              <span>{label}</span>
              {isActive && (
                <span className="absolute right-2 bottom-0 left-2 h-[2.5px] rounded-t-full bg-[#006494]" />
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-label={`Browse all ${ariaLabel.toLowerCase()}`}
          title="All languages"
          className={`ml-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors ${
            open
              ? 'bg-[#ebf4f9] text-[#006494]'
              : 'text-[#486581] hover:bg-[#f0f4f8] hover:text-[#0f2b46]'
          }`}
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {/* Mobile compact trigger */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={ariaLabel}
        className="flex h-11 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-sm font-semibold text-[#006494] transition-colors hover:bg-[#f4f7fa] sm:hidden"
      >
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          {value === 'auto' && detectedLang && (
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#006494]" />
          )}
          <span className="truncate">{activeLabel}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {/* Searchable dropdown popover */}
      {open && (
        <div
          className={`absolute top-full z-40 mt-1.5 w-[min(92vw,540px)] overflow-hidden rounded-xl border border-[#d8e2ec] bg-white shadow-[0_12px_32px_rgba(15,43,70,0.14)] ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-center gap-2 border-b border-[#e6edf3] px-3 py-2.5">
            <Search className="h-4 w-4 shrink-0 text-[#7b8d9e]" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search languages..."
              className="w-full bg-transparent text-sm text-[#102a43] placeholder:text-[#94a3b8] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="rounded px-1.5 py-0.5 text-xs text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#102a43]"
              >
                Clear
              </button>
            )}
          </div>

          <div className="thin-scrollbar max-h-[300px] overflow-y-auto p-2">
            {filteredLanguages.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-[#64748b]">
                No languages match &ldquo;{query}&rdquo;.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-0.5 sm:grid-cols-2 md:grid-cols-3">
                {filteredLanguages.map((lang) => {
                  const selected = lang.code === value;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => handleSelect(lang.code)}
                      className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                        selected
                          ? 'bg-[#ebf4f9] font-semibold text-[#006494]'
                          : 'text-[#1e293b] hover:bg-[#f4f7fa]'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate">{lang.name}</span>
                        {lang.code !== 'auto' && lang.nativeName !== lang.name && (
                          <span className="block truncate text-[11px] font-normal text-[#64748b]">
                            {lang.nativeName}
                          </span>
                        )}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[#006494]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
