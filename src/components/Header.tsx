'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Settings2 } from 'lucide-react';
import {
  getProviderBadge,
  hasAnySavedCredentials,
  isProviderReady,
} from '@/lib/client-storage';
import type {
  ProviderId,
  ProviderStatus,
  SavedProviderSettings,
} from '@/lib/types';

interface HeaderProps {
  providers: ProviderStatus[];
  activeProvider: ProviderId;
  onSelectProvider: (id: ProviderId) => void;
  savedSettings: SavedProviderSettings;
  onOpenSettings: (focusProvider?: ProviderId) => void;
}

export function Header({
  providers,
  activeProvider,
  onSelectProvider,
  savedSettings,
  onOpenSettings,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const currentProvider =
    providers.find((provider) => provider.id === activeProvider) ?? providers[0];
  const currentReady = currentProvider
    ? isProviderReady(currentProvider, savedSettings)
    : false;
  const hasSavedCustom = hasAnySavedCredentials(savedSettings);

  useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-30 border-b border-[#dce5ee] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Brand */}
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0f2b46] text-white shadow-sm">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 8h10" />
              <path d="M10 4v4" />
              <path d="M7 8c0 4 2.5 7 6 8.5" />
              <path d="M13 8c-.6 2.7-2.4 5.3-5.2 7" />
              <path d="m14 19 3-7 3 7" />
              <path d="M15.1 17h3.8" />
            </svg>
          </div>
          <div className="leading-tight">
            <span className="block text-[17px] font-bold tracking-tight text-[#0f2b46]">
              LinguaBridge
            </span>
            <span className="hidden text-[11px] font-medium text-[#64748b] sm:block">
              Multi-API Translator
            </span>
          </div>
        </div>

        {/* Right controls */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          {/* Provider Switcher */}
          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="listbox"
              className="flex h-9 items-center gap-2 rounded-lg border border-[#d8e2ec] bg-white px-3 text-sm font-medium text-[#102a43] transition-colors hover:border-[#b0c4d8] hover:bg-[#f8fafc]"
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  currentReady ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
                aria-hidden="true"
              />
              <span className="max-w-[120px] truncate sm:max-w-none">
                {currentProvider?.shortName ?? 'Provider'}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#64748b] transition-transform duration-150 ${
                  menuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {menuOpen && (
              <div
                role="listbox"
                aria-label="Translation providers"
                className="absolute right-0 z-40 mt-2 w-[min(92vw,320px)] overflow-hidden rounded-xl border border-[#d8e2ec] bg-white shadow-[0_12px_32px_rgba(15,43,70,0.14)]"
              >
                <div className="border-b border-[#e6edf3] bg-[#fafbfd] px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748b]">
                    Translation Engine
                  </p>
                </div>

                <div className="p-1.5">
                  {providers.map((provider) => {
                    const isSelected = provider.id === activeProvider;
                    const badge = getProviderBadge(provider, savedSettings);
                    const badgeClass =
                      badge.tone === 'custom'
                        ? 'bg-[#e0f2fe] text-[#0369a1]'
                        : badge.tone === 'ready'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-700';

                    return (
                      <button
                        key={provider.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          onSelectProvider(provider.id);
                          setMenuOpen(false);
                        }}
                        className={`flex w-full items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          isSelected ? 'bg-[#ebf4f9]' : 'hover:bg-[#f4f7fa]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-sm font-semibold ${
                                isSelected ? 'text-[#006494]' : 'text-[#102a43]'
                              }`}
                            >
                              {provider.name}
                            </span>
                            <span
                              className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-[#64748b]">
                            {provider.description}
                          </p>
                        </div>
                        {isSelected && (
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#006494]" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="border-t border-[#e6edf3] p-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSettings(activeProvider);
                    }}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-[#006494] transition-colors hover:bg-[#ebf4f9]"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    <span>Configure API keys &amp; endpoints</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* API Settings button */}
          <button
            type="button"
            onClick={() => onOpenSettings()}
            className="relative flex h-9 items-center gap-1.5 rounded-lg border border-[#d8e2ec] bg-white px-2.5 text-sm font-medium text-[#102a43] transition-colors hover:border-[#b0c4d8] hover:bg-[#f8fafc] sm:px-3"
            aria-label="Open API settings"
          >
            <Settings2 className="h-4 w-4 text-[#486581]" />
            <span className="hidden sm:inline">Settings</span>
            {hasSavedCustom && (
              <span
                className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[#006494]"
                title="Custom browser settings saved"
              />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
