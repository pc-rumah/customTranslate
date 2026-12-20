'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  Copy,
  RefreshCw,
  Settings2,
  X,
} from 'lucide-react';
import {
  clearProviderSettings,
  DEFAULT_PREFERENCES,
  isProviderReady,
  loadPreferences,
  loadSavedProviderSettings,
  savePreferences,
  saveProviderSettings,
} from '@/lib/client-storage';
import { getLanguageName, isSupportedLanguage } from '@/lib/languages';
import type {
  ProviderId,
  ProviderStatus,
  SavedProviderSettings,
  TranslateErrorCode,
  TranslateErrorResponse,
  TranslateResponse,
} from '@/lib/types';
import { Header } from './Header';
import { LanguageSelector } from './LanguageSelector';
import { SettingsModal } from './SettingsModal';

interface TranslatorWorkspaceProps {
  initialProviders: ProviderStatus[];
  initialDefaultProvider: ProviderId;
}

interface TranslationErrorState {
  message: string;
  code: TranslateErrorCode;
  provider: ProviderId;
}

const DEBOUNCE_MS = 450;

function promoteQuickLang(current: string[], code: string, allowAuto: boolean): string[] {
  const withoutAuto = current.filter((item) => item !== 'auto');
  if (code === 'auto') {
    return allowAuto ? ['auto', ...withoutAuto].slice(0, 4) : current;
  }
  const next = [code, ...withoutAuto.filter((item) => item !== code)].slice(0, 3);
  return allowAuto ? ['auto', ...next] : next;
}

export function TranslatorWorkspace({
  initialProviders,
  initialDefaultProvider,
}: TranslatorWorkspaceProps) {
  const [providers] = useState<ProviderStatus[]>(initialProviders);
  const [activeProvider, setActiveProvider] = useState<ProviderId>(initialDefaultProvider);
  const [savedSettings, setSavedSettings] = useState<SavedProviderSettings>({});

  const [sourceLang, setSourceLang] = useState<string>(DEFAULT_PREFERENCES.sourceLang);
  const [targetLang, setTargetLang] = useState<string>(DEFAULT_PREFERENCES.targetLang);
  const [sourceQuickLangs, setSourceQuickLangs] = useState<string[]>(
    DEFAULT_PREFERENCES.sourceQuickLangs,
  );
  const [targetQuickLangs, setTargetQuickLangs] = useState<string[]>(
    DEFAULT_PREFERENCES.targetQuickLangs,
  );

  const [sourceText, setSourceText] = useState('');
  const [translatedText, setTranslatedText] = useState('');
  const [detectedSourceLang, setDetectedSourceLang] = useState<string | undefined>(undefined);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [lastTranslatedProvider, setLastTranslatedProvider] = useState<ProviderId | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<TranslationErrorState | null>(null);

  const [copiedSource, setCopiedSource] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsFocusProvider, setSettingsFocusProvider] = useState<ProviderId | undefined>(
    undefined,
  );
  const [hydrated, setHydrated] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const skipNextDebounceRef = useRef(false);

  const currentProvider =
    providers.find((provider) => provider.id === activeProvider) ?? providers[0];
  const maxChars = currentProvider?.maxChars ?? 5000;
  const charCount = sourceText.length;
  const isOverLimit = charCount > maxChars;
  const isNearLimit = !isOverLimit && charCount > maxChars * 0.85;

  // Hydrate browser preferences and optional saved credentials cleanly after mount.
  useEffect(() => {
    const loadedSettings = loadSavedProviderSettings();
    const prefs = loadPreferences();

    setSavedSettings(loadedSettings);
    setSourceLang(prefs.sourceLang);
    setTargetLang(prefs.targetLang);
    setSourceQuickLangs(prefs.sourceQuickLangs);
    setTargetQuickLangs(prefs.targetQuickLangs);

    if (prefs.provider && providers.some((p) => p.id === prefs.provider)) {
      setActiveProvider(prefs.provider);
    }

    setHydrated(true);
  }, [providers]);

  // Persist non-sensitive UI preferences whenever they change after hydration.
  useEffect(() => {
    if (!hydrated) return;
    savePreferences({
      provider: activeProvider,
      sourceLang,
      targetLang,
      sourceQuickLangs,
      targetQuickLangs,
    });
  }, [hydrated, activeProvider, sourceLang, targetLang, sourceQuickLangs, targetQuickLangs]);

  // Auto-resize source textarea smoothly as content grows.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(260, Math.min(el.scrollHeight, 620))}px`;
  }, [sourceText]);

  const executeTranslation = useCallback(
    async (
      textToTranslate: string,
      srcLang: string,
      tgtLang: string,
      providerId: ProviderId,
      settingsMap: SavedProviderSettings,
    ) => {
      abortControllerRef.current?.abort();

      if (!textToTranslate.trim()) {
        setTranslatedText('');
        setDetectedSourceLang(undefined);
        setLatencyMs(null);
        setLastTranslatedProvider(null);
        setError(null);
        setIsLoading(false);
        return;
      }

      const providerMeta = providers.find((item) => item.id === providerId);
      if (providerMeta && textToTranslate.length > providerMeta.maxChars) {
        setError({
          message: `Text exceeds the ${providerMeta.maxChars.toLocaleString()} character limit for ${providerMeta.name}.`,
          code: 'TEXT_TOO_LONG',
          provider: providerId,
        });
        setIsLoading(false);
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const reqId = ++requestIdRef.current;

      setIsLoading(true);
      setError(null);

      try {
        const response = await fetch('/api/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: textToTranslate,
            sourceLang: srcLang,
            targetLang: tgtLang,
            provider: providerId,
            credentials: settingsMap[providerId],
          }),
          signal: controller.signal,
        });

        if (reqId !== requestIdRef.current) return;

        const data = (await response.json().catch(() => null)) as
          | TranslateResponse
          | TranslateErrorResponse
          | null;

        if (!response.ok) {
          const errPayload = data as TranslateErrorResponse | null;
          setError({
            message: errPayload?.error || 'Translation request failed. Please try again.',
            code: errPayload?.code || 'UPSTREAM_ERROR',
            provider: providerId,
          });
          setIsLoading(false);
          return;
        }

        const okPayload = data as TranslateResponse;
        setTranslatedText(okPayload.translatedText);
        setDetectedSourceLang(
          srcLang === 'auto' ? okPayload.detectedSourceLang : undefined,
        );
        setLatencyMs(okPayload.latencyMs);
        setLastTranslatedProvider(okPayload.provider);
        setError(null);
        setIsLoading(false);
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        if (reqId !== requestIdRef.current) return;
        setError({
          message: 'Network error while reaching the translation API. Please try again.',
          code: 'UPSTREAM_ERROR',
          provider: providerId,
        });
        setIsLoading(false);
      }
    },
    [providers],
  );

  // Debounced live translation.
  useEffect(() => {
    if (!hydrated) return;

    if (!sourceText.trim()) {
      abortControllerRef.current?.abort();
      setTranslatedText('');
      setDetectedSourceLang(undefined);
      setLatencyMs(null);
      setLastTranslatedProvider(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      void executeTranslation(sourceText, sourceLang, targetLang, activeProvider, savedSettings);
      return;
    }

    const timer = window.setTimeout(() => {
      void executeTranslation(sourceText, sourceLang, targetLang, activeProvider, savedSettings);
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [hydrated, sourceText, sourceLang, targetLang, activeProvider, savedSettings, executeTranslation]);

  // Cancel any pending request on unmount.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleSourceLangChange = (code: string) => {
    if (code !== 'auto' && code === targetLang) {
      const previousSource = sourceLang === 'auto' ? detectedSourceLang ?? 'en' : sourceLang;
      const fallbackTarget = previousSource !== code ? previousSource : code === 'en' ? 'id' : 'en';
      setTargetLang(fallbackTarget);
      setTargetQuickLangs((prev) => promoteQuickLang(prev, fallbackTarget, false));
    }
    setSourceLang(code);
    if (code !== 'auto') {
      setDetectedSourceLang(undefined);
    }
    setSourceQuickLangs((prev) => promoteQuickLang(prev, code, true));
  };

  const handleTargetLangChange = (code: string) => {
    if (sourceLang !== 'auto' && code === sourceLang) {
      setSourceLang(targetLang);
      setSourceQuickLangs((prev) => promoteQuickLang(prev, targetLang, true));
    }
    setTargetLang(code);
    setTargetQuickLangs((prev) => promoteQuickLang(prev, code, false));
  };

  const canSwap =
    sourceLang !== 'auto' ||
    Boolean(detectedSourceLang && isSupportedLanguage(detectedSourceLang, false));

  const handleSwap = () => {
    if (!canSwap) return;

    const effectiveSource = sourceLang === 'auto' ? detectedSourceLang! : sourceLang;
    if (!isSupportedLanguage(effectiveSource, false)) return;

    const nextSourceLang = targetLang;
    const nextTargetLang = effectiveSource;

    setSourceLang(nextSourceLang);
    setTargetLang(nextTargetLang);
    setSourceQuickLangs((prev) => promoteQuickLang(prev, nextSourceLang, true));
    setTargetQuickLangs((prev) => promoteQuickLang(prev, nextTargetLang, false));
    setDetectedSourceLang(undefined);

    if (translatedText.trim()) {
      const prevTranslated = translatedText;
      setSourceText(prevTranslated);
      setTranslatedText(sourceText);
      skipNextDebounceRef.current = true;
    }

    textareaRef.current?.focus();
  };

  const handleClear = () => {
    abortControllerRef.current?.abort();
    setSourceText('');
    setTranslatedText('');
    setDetectedSourceLang(undefined);
    setLatencyMs(null);
    setLastTranslatedProvider(null);
    setError(null);
    setIsLoading(false);
    textareaRef.current?.focus();
  };

  const handleCopy = async (text: string, which: 'source' | 'target') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'source') {
        setCopiedSource(true);
        window.setTimeout(() => setCopiedSource(false), 1800);
      } else {
        setCopiedTarget(true);
        window.setTimeout(() => setCopiedTarget(false), 1800);
      }
    } catch {
      // Clipboard API unavailable in restricted context.
    }
  };

  const handleOpenSettings = (focus?: ProviderId) => {
    setSettingsFocusProvider(focus);
    setSettingsOpen(true);
  };

  const handleSaveSettings = (next: SavedProviderSettings) => {
    setSavedSettings(next);
    saveProviderSettings(next);
  };

  const handleClearSettings = () => {
    setSavedSettings({});
    clearProviderSettings();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void executeTranslation(sourceText, sourceLang, targetLang, activeProvider, savedSettings);
    }
  };

  const lastProviderLabel = lastTranslatedProvider
    ? providers.find((item) => item.id === lastTranslatedProvider)?.shortName ??
      lastTranslatedProvider
    : null;

  const isAuthError = error?.code === 'MISSING_API_KEY' || error?.code === 'INVALID_API_KEY';
  const isCustomConfigError =
    error?.provider === 'custom' && error?.code === 'INVALID_REQUEST';
  const currentReady = currentProvider ? isProviderReady(currentProvider, savedSettings) : false;

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f7fa]">
      <Header
        providers={providers}
        activeProvider={activeProvider}
        onSelectProvider={(id) => {
          setActiveProvider(id);
          setError(null);
        }}
        savedSettings={savedSettings}
        onOpenSettings={handleOpenSettings}
      />

      <main className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col px-4 py-6 sm:px-6 sm:py-8 lg:px-8 lg:py-10">
        {/* Compact workspace heading */}
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2 sm:mb-5">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[#0f2b46] sm:text-2xl">
              Translate text
            </h1>
            <p className="mt-0.5 text-sm text-[#486581]">
              Powered by{' '}
              <span className="font-semibold text-[#0f2b46]">
                {currentProvider?.name ?? 'external API'}
              </span>
              {currentProvider && !currentProvider.requiresKey && currentProvider.id !== 'custom'
                ? ' — ready with no API key.'
                : currentProvider?.id === 'custom' && !currentReady
                  ? ' — configure an endpoint URL in Settings.'
                  : '.'}
            </p>
          </div>
          <div className="hidden items-center gap-2 text-xs text-[#64748b] sm:flex">
            <span className="rounded-md border border-[#d8e2ec] bg-white px-2 py-1 font-medium text-[#486581]">
              Ctrl + Enter
            </span>
            <span>to translate immediately</span>
          </div>
        </div>

        {/* Dual Translation Card */}
        <section
          aria-label="Translator workspace"
          className="relative overflow-visible rounded-2xl border border-[#d8e2ec] bg-white shadow-[0_4px_24px_rgba(15,43,70,0.06)]"
        >
          {/* Language Toolbar Row */}
          <div className="relative flex flex-col border-b border-[#e6edf3] sm:flex-row sm:items-center">
            {/* Source Language Selector */}
            <div className="flex min-w-0 flex-1 items-center px-2 py-1 sm:px-3 sm:py-0">
              <LanguageSelector
                value={sourceLang}
                onChange={handleSourceLangChange}
                quickLangs={sourceQuickLangs}
                allowAuto
                detectedLang={detectedSourceLang}
                align="left"
                ariaLabel="Source language"
              />
            </div>

            {/* Swap Button */}
            <div className="relative flex items-center justify-center border-y border-[#e6edf3] bg-[#fafbfd] py-1 sm:z-10 sm:w-12 sm:border-x-0 sm:border-y-0 sm:bg-transparent sm:py-0">
              <button
                type="button"
                onClick={handleSwap}
                disabled={!canSwap}
                aria-label={
                  canSwap
                    ? 'Swap source and target languages'
                    : 'Type text to detect language before swapping'
                }
                title={
                  canSwap
                    ? sourceLang === 'auto' && detectedSourceLang
                      ? `Swap with detected language (${getLanguageName(detectedSourceLang)})`
                      : 'Swap languages'
                    : 'Enter text to detect language first'
                }
                className={`flex h-8 w-8 items-center justify-center rounded-full border border-[#d8e2ec] bg-white text-[#334e68] shadow-xs transition-all sm:h-9 sm:w-9 ${
                  canSwap
                    ? 'hover:border-[#006494] hover:bg-[#ebf4f9] hover:text-[#006494] active:scale-95'
                    : 'cursor-not-allowed opacity-45'
                }`}
              >
                <ArrowLeftRight className="h-4 w-4" />
              </button>
            </div>

            {/* Target Language Selector */}
            <div className="flex min-w-0 flex-1 items-center px-2 py-1 sm:px-3 sm:py-0">
              <LanguageSelector
                value={targetLang}
                onChange={handleTargetLangChange}
                quickLangs={targetQuickLangs}
                align="right"
                ariaLabel="Target language"
              />
            </div>
          </div>

          {/* Subtle progress bar during active requests */}
          <div className="relative h-[2px] w-full overflow-hidden bg-transparent">
            {isLoading && (
              <div className="animate-translate-progress absolute inset-y-0 left-0 w-1/3 rounded-full bg-[#006494]" />
            )}
          </div>

          {/* Split Panes */}
          <div className="grid grid-cols-1 divide-y divide-[#e6edf3] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            {/* Source Pane */}
            <div className="relative flex min-h-[310px] flex-col rounded-bl-none bg-white lg:min-h-[380px] lg:rounded-bl-2xl">
              <div className="relative flex-1 px-5 pt-4 pb-2 sm:px-6 sm:pt-5">
                <textarea
                  ref={textareaRef}
                  value={sourceText}
                  onChange={(event) => setSourceText(event.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Type or paste text to translate..."
                  aria-label="Source text"
                  spellCheck
                  className="thin-scrollbar block w-full resize-none bg-transparent pr-9 text-[18px] leading-[1.6] text-[#102a43] placeholder:text-[#94a3b8] focus:outline-none sm:text-[20px]"
                  rows={8}
                />

                {sourceText && (
                  <button
                    type="button"
                    onClick={handleClear}
                    aria-label="Clear source text"
                    title="Clear text"
                    className="absolute top-4 right-4 flex h-8 w-8 items-center justify-center rounded-full text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f2b46] sm:top-5 sm:right-5"
                  >
                    <X className="h-4.5 w-4.5" />
                  </button>
                )}
              </div>

              {/* Source Footer */}
              <div className="flex items-center justify-between gap-3 px-5 py-3 sm:px-6">
                <div className="flex items-center gap-2">
                  {sourceText && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(sourceText, 'source')}
                      aria-label="Copy source text"
                      title="Copy source text"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f2b46]"
                    >
                      {copiedSource ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Copy source</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div
                  className={`text-xs font-medium tabular-nums ${
                    isOverLimit
                      ? 'text-red-600'
                      : isNearLimit
                        ? 'text-amber-600'
                        : 'text-[#7b8d9e]'
                  }`}
                >
                  {charCount.toLocaleString()} / {maxChars.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Target Pane */}
            <div className="relative flex min-h-[310px] flex-col rounded-b-2xl bg-[#fafbfd] lg:min-h-[380px] lg:rounded-bl-none lg:rounded-br-2xl">
              <div className="flex-1 px-5 pt-4 pb-2 sm:px-6 sm:pt-5">
                {error && (
                  <div
                    role="alert"
                    className="mb-4 rounded-xl border border-red-200 bg-red-50/90 p-3.5 text-sm text-red-900"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-red-900">Translation failed</p>
                        <p className="mt-0.5 text-xs leading-relaxed text-red-800">
                          {error.message}
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          {(isAuthError || isCustomConfigError) && (
                            <button
                              type="button"
                              onClick={() => handleOpenSettings(error.provider)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2b46] px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#173a5e]"
                            >
                              <Settings2 className="h-3.5 w-3.5" />
                              <span>
                                {isCustomConfigError ? 'Configure endpoint' : 'Configure API key'}
                              </span>
                            </button>
                          )}
                          {!isAuthError && (
                            <button
                              type="button"
                              onClick={() =>
                                void executeTranslation(
                                  sourceText,
                                  sourceLang,
                                  targetLang,
                                  activeProvider,
                                  savedSettings,
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-800 transition-colors hover:bg-red-100/60"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>Retry</span>
                            </button>
                          )}
                          {activeProvider !== 'mymemory' && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveProvider('mymemory');
                                setError(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#d8e2ec] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#006494] transition-colors hover:bg-[#ebf4f9]"
                            >
                              Switch to MyMemory (Free)
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {translatedText ? (
                  <div
                    aria-live="polite"
                    className={`whitespace-pre-wrap break-words text-[18px] leading-[1.6] text-[#102a43] transition-opacity duration-150 sm:text-[20px] ${
                      isLoading ? 'opacity-55' : 'opacity-100'
                    }`}
                  >
                    {translatedText}
                  </div>
                ) : isLoading ? (
                  <div className="space-y-3 pt-1" aria-label="Translating">
                    <div className="h-5 w-4/5 animate-pulse rounded bg-[#e2e8f0]" />
                    <div className="h-5 w-3/5 animate-pulse rounded bg-[#e2e8f0]" />
                    <div className="h-5 w-2/5 animate-pulse rounded bg-[#e2e8f0]" />
                  </div>
                ) : !error ? (
                  <p className="select-none text-[18px] leading-[1.6] text-[#94a3b8] sm:text-[20px]">
                    Translation
                  </p>
                ) : null}
              </div>

              {/* Target Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-transparent px-5 py-3 sm:px-6">
                <div className="flex items-center gap-2 text-xs text-[#64748b]">
                  {isLoading ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#006494]">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      <span>Translating…</span>
                    </span>
                  ) : lastProviderLabel && translatedText ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e2e8f0] bg-white px-2.5 py-0.5 text-[11.5px] font-medium text-[#486581]">
                      <span>{lastProviderLabel}</span>
                      {latencyMs !== null && latencyMs > 0 && (
                        <>
                          <span className="text-[#cbd5e1]">·</span>
                          <span className="tabular-nums text-[#64748b]">{latencyMs} ms</span>
                        </>
                      )}
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(translatedText, 'target')}
                    disabled={!translatedText}
                    aria-label="Copy translation"
                    className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-all ${
                      copiedTarget
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : translatedText
                          ? 'border-[#d8e2ec] bg-white text-[#0f2b46] hover:border-[#006494] hover:bg-[#ebf4f9] hover:text-[#006494]'
                          : 'cursor-not-allowed border-[#e6edf3] bg-white/60 text-[#94a3b8]'
                    }`}
                  >
                    {copiedTarget ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Quiet status strip */}
        <footer className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748b]">
          <p>
            Supports 32 languages across MyMemory, LibreTranslate, DeepL, Google Translate,
            OpenAI, Gemini, and Custom APIs.
          </p>
          <button
            type="button"
            onClick={() => handleOpenSettings(activeProvider)}
            className="font-medium text-[#006494] underline-offset-2 hover:underline"
          >
            Manage API keys
          </button>
        </footer>
      </main>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        providers={providers}
        activeProvider={activeProvider}
        focusProvider={settingsFocusProvider}
        savedSettings={savedSettings}
        onSaveSettings={handleSaveSettings}
        onClearSettings={handleClearSettings}
        onSelectProvider={(id) => {
          setActiveProvider(id);
          setError(null);
        }}
      />
    </div>
  );
}
