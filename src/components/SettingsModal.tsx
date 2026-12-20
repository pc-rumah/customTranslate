'use client';

import { useEffect, useState } from 'react';
import {
  ExternalLink,
  Eye,
  EyeOff,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { getProviderBadge } from '@/lib/client-storage';
import type {
  ProviderCredentials,
  ProviderId,
  ProviderStatus,
  SavedProviderSettings,
} from '@/lib/types';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  providers: ProviderStatus[];
  activeProvider: ProviderId;
  focusProvider?: ProviderId;
  savedSettings: SavedProviderSettings;
  onSaveSettings: (next: SavedProviderSettings) => void;
  onClearSettings: () => void;
  onSelectProvider: (id: ProviderId) => void;
}

export function SettingsModal({
  open,
  onClose,
  providers,
  activeProvider,
  focusProvider,
  savedSettings,
  onSaveSettings,
  onClearSettings,
  onSelectProvider,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<SavedProviderSettings>(savedSettings);
  const [revealed, setRevealed] = useState<Partial<Record<ProviderId, boolean>>>({});

  useEffect(() => {
    if (open) {
      setDraft(savedSettings);
      setRevealed({});
    }
  }, [open, savedSettings]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !focusProvider) return;
    const el = document.getElementById(`provider-card-${focusProvider}`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [open, focusProvider]);

  if (!open) return null;

  const updateField = (
    id: ProviderId,
    field: keyof ProviderCredentials,
    value: string,
  ) => {
    setDraft((prev) => {
      const nextEntry: ProviderCredentials = {
        ...prev[id],
        [field]: value,
      };
      return {
        ...prev,
        [id]: nextEntry,
      };
    });
  };

  const handleSave = () => {
    const cleaned: SavedProviderSettings = {};
    for (const provider of providers) {
      const entry = draft[provider.id];
      if (!entry) continue;
      const nextEntry: ProviderCredentials = {};
      if (entry.apiKey?.trim()) nextEntry.apiKey = entry.apiKey.trim();
      if (entry.baseUrl?.trim()) nextEntry.baseUrl = entry.baseUrl.trim();
      if (entry.model?.trim()) nextEntry.model = entry.model.trim();
      if (Object.keys(nextEntry).length > 0) {
        cleaned[provider.id] = nextEntry;
      }
    }
    onSaveSettings(cleaned);
    onClose();
  };

  const handleClearAll = () => {
    setDraft({});
    onClearSettings();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f2b46]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-[#d8e2ec] bg-white shadow-[0_24px_60px_rgba(15,43,70,0.22)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[#e6edf3] px-6 py-4">
          <div>
            <h2
              id="settings-modal-title"
              className="text-lg font-bold tracking-tight text-[#0f2b46]"
            >
              API Provider Settings
            </h2>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Configure external translation engines using browser overrides or server{' '}
              <code className="rounded bg-[#f1f5f9] px-1 py-0.5 text-[11px] text-[#0f2b46]">
                .env.local
              </code>{' '}
              variables.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#102a43]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Privacy note */}
        <div className="flex items-start gap-2.5 border-b border-[#e6edf3] bg-[#f4f8fb] px-6 py-3 text-xs text-[#334e68]">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#006494]" />
          <p className="leading-relaxed">
            Keys added here stay in your browser&apos;s{' '}
            <span className="font-semibold">localStorage</span> and are forwarded per request
            to this app&apos;s server route (<code className="text-[11px]">/api/translate</code>).
            They are never written to disk or logged.
          </p>
        </div>

        {/* Provider cards */}
        <div className="thin-scrollbar flex-1 space-y-3 overflow-y-auto px-6 py-5">
          {providers.map((provider) => {
            const badge = getProviderBadge(provider, draft);
            const isActive = activeProvider === provider.id;
            const isFocused = focusProvider === provider.id;
            const entry = draft[provider.id] ?? {};
            const isRevealed = Boolean(revealed[provider.id]);

            const badgeClass =
              badge.tone === 'custom'
                ? 'bg-[#e0f2fe] text-[#0369a1]'
                : badge.tone === 'ready'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700';

            return (
              <div
                key={provider.id}
                id={`provider-card-${provider.id}`}
                className={`rounded-xl border p-4 transition-colors ${
                  isFocused
                    ? 'border-[#006494] bg-[#fbfdff] ring-2 ring-[#006494]/15'
                    : isActive
                      ? 'border-[#9ec3d8] bg-[#fbfdff]'
                      : 'border-[#e2e8f0] bg-white'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-[#0f2b46]">{provider.name}</h3>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${badgeClass}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-[11px] text-[#7b8d9e]">
                        Max {provider.maxChars.toLocaleString()} chars
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748b]">
                      {provider.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <a
                      href={provider.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#486581] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f2b46]"
                    >
                      <span>Docs</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectProvider(provider.id);
                        handleSave();
                      }}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'bg-[#ebf4f9] text-[#006494]'
                          : 'bg-[#0f2b46] text-white hover:bg-[#173a5e]'
                      }`}
                    >
                      {isActive ? 'Active' : 'Use'}
                    </button>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* Base URL for endpoints that support custom URLs */}
                  {provider.supportsBaseUrl && provider.supportsModel && (
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`url-${provider.id}`}
                        className="mb-1 block text-[11.5px] font-semibold text-[#334e68]"
                      >
                        Endpoint Base URL
                      </label>
                      <input
                        id={`url-${provider.id}`}
                        type="url"
                        value={entry.baseUrl ?? ''}
                        onChange={(event) => updateField(provider.id, 'baseUrl', event.target.value)}
                        placeholder={
                          provider.envConfigured
                            ? 'Configured in .env.local (override optional)'
                            : provider.defaultBaseUrl ??
                              'e.g. http://localhost:11434/v1 or https://your-host/translate'
                        }
                        className="w-full rounded-lg border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#102a43] placeholder:text-[#94a3b8] focus:border-[#006494] focus:outline-none focus:ring-2 focus:ring-[#006494]/15"
                      />
                    </div>
                  )}

                  {/* API Key field */}
                  <div className={provider.supportsBaseUrl || provider.supportsModel ? '' : 'sm:col-span-2'}>
                    <label
                      htmlFor={`key-${provider.id}`}
                      className="mb-1 block text-[11.5px] font-semibold text-[#334e68]"
                    >
                      {provider.requiresKey ? 'API Key' : 'API Key (optional)'}
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id={`key-${provider.id}`}
                        type={isRevealed ? 'text' : 'password'}
                        value={entry.apiKey ?? ''}
                        onChange={(event) => updateField(provider.id, 'apiKey', event.target.value)}
                        placeholder={
                          provider.envConfigured && provider.requiresKey
                            ? 'Configured in .env.local (override optional)'
                            : provider.id === 'deepl'
                              ? 'e.g. xxxx-xxxx-xxxx:fx'
                              : provider.id === 'mymemory'
                                ? 'Optional MyMemory key for higher quota'
                                : provider.id === 'custom'
                                  ? 'Optional (Bearer for OpenAI, X-API-Key for /translate)'
                                  : 'Paste API key...'
                        }
                        autoComplete="off"
                        className="w-full rounded-lg border border-[#cbd5e1] bg-white py-2 pr-9 pl-3 text-xs text-[#102a43] placeholder:text-[#94a3b8] focus:border-[#006494] focus:outline-none focus:ring-2 focus:ring-[#006494]/15"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRevealed((prev) => ({
                            ...prev,
                            [provider.id]: !prev[provider.id],
                          }))
                        }
                        aria-label={isRevealed ? 'Hide API key' : 'Show API key'}
                        className="absolute right-2 rounded p-1 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f2b46]"
                      >
                        {isRevealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* Base URL for LibreTranslate */}
                  {provider.supportsBaseUrl && !provider.supportsModel && (
                    <div>
                      <label
                        htmlFor={`url-${provider.id}`}
                        className="mb-1 block text-[11.5px] font-semibold text-[#334e68]"
                      >
                        Instance Base URL
                      </label>
                      <input
                        id={`url-${provider.id}`}
                        type="url"
                        value={entry.baseUrl ?? ''}
                        onChange={(event) => updateField(provider.id, 'baseUrl', event.target.value)}
                        placeholder={provider.defaultBaseUrl ?? 'https://libretranslate.com'}
                        className="w-full rounded-lg border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#102a43] placeholder:text-[#94a3b8] focus:border-[#006494] focus:outline-none focus:ring-2 focus:ring-[#006494]/15"
                      />
                    </div>
                  )}

                  {/* Model override for LLM providers */}
                  {provider.supportsModel && (
                    <div>
                      <label
                        htmlFor={`model-${provider.id}`}
                        className="mb-1 block text-[11.5px] font-semibold text-[#334e68]"
                      >
                        Model Name (optional)
                      </label>
                      <input
                        id={`model-${provider.id}`}
                        type="text"
                        value={entry.model ?? ''}
                        onChange={(event) => updateField(provider.id, 'model', event.target.value)}
                        placeholder={
                          provider.id === 'custom'
                            ? 'e.g. gpt-4o-mini, llama3.2, deepseek-chat'
                            : provider.defaultModel ?? ''
                        }
                        className="w-full rounded-lg border border-[#cbd5e1] bg-white px-3 py-2 text-xs text-[#102a43] placeholder:text-[#94a3b8] focus:border-[#006494] focus:outline-none focus:ring-2 focus:ring-[#006494]/15"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e6edf3] bg-[#fafbfd] px-6 py-3.5">
          <button
            type="button"
            onClick={handleClearAll}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#b91c1c] transition-colors hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear saved keys</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#d8e2ec] bg-white px-3.5 py-2 text-xs font-semibold text-[#334e68] transition-colors hover:bg-[#f4f7fa]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg bg-[#006494] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#004e75]"
            >
              Save settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
