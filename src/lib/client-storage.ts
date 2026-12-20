import {
  DEFAULT_SOURCE_QUICK_LANGS,
  DEFAULT_TARGET_QUICK_LANGS,
  isSupportedLanguage,
} from './languages';
import {
  isProviderId,
  type ProviderCredentials,
  type ProviderId,
  type ProviderStatus,
  type SavedProviderSettings,
} from './types';

export const STORAGE_KEY_SETTINGS = 'linguabridge.providerSettings.v1';
export const STORAGE_KEY_PREFS = 'linguabridge.preferences.v1';

export interface TranslatorPreferences {
  provider?: ProviderId;
  sourceLang: string;
  targetLang: string;
  sourceQuickLangs: string[];
  targetQuickLangs: string[];
}

export const DEFAULT_PREFERENCES: TranslatorPreferences = {
  sourceLang: 'auto',
  targetLang: 'id',
  sourceQuickLangs: [...DEFAULT_SOURCE_QUICK_LANGS],
  targetQuickLangs: [...DEFAULT_TARGET_QUICK_LANGS],
};

export function loadSavedProviderSettings(): SavedProviderSettings {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_SETTINGS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};

    const result: SavedProviderSettings = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isProviderId(key) || !val || typeof val !== 'object') continue;
      const entry = val as Record<string, unknown>;
      const cleaned: ProviderCredentials = {};
      if (typeof entry.apiKey === 'string' && entry.apiKey.trim()) {
        cleaned.apiKey = entry.apiKey.trim();
      }
      if (typeof entry.baseUrl === 'string' && entry.baseUrl.trim()) {
        cleaned.baseUrl = entry.baseUrl.trim();
      }
      if (typeof entry.model === 'string' && entry.model.trim()) {
        cleaned.model = entry.model.trim();
      }
      if (Object.keys(cleaned).length > 0) {
        result[key] = cleaned;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveProviderSettings(settings: SavedProviderSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

export function clearProviderSettings(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY_SETTINGS);
  } catch {
    // Ignore storage errors cleanly.
  }
}

export function loadPreferences(): TranslatorPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_PREFS);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<TranslatorPreferences> | null;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_PREFERENCES;

    const sourceLang =
      typeof parsed.sourceLang === 'string' && isSupportedLanguage(parsed.sourceLang, true)
        ? parsed.sourceLang
        : DEFAULT_PREFERENCES.sourceLang;

    const targetLang =
      typeof parsed.targetLang === 'string' && isSupportedLanguage(parsed.targetLang, false)
        ? parsed.targetLang
        : DEFAULT_PREFERENCES.targetLang;

    const sourceQuickLangs = Array.isArray(parsed.sourceQuickLangs)
      ? parsed.sourceQuickLangs.filter(
          (code): code is string => typeof code === 'string' && isSupportedLanguage(code, true),
        )
      : DEFAULT_PREFERENCES.sourceQuickLangs;

    const targetQuickLangs = Array.isArray(parsed.targetQuickLangs)
      ? parsed.targetQuickLangs.filter(
          (code): code is string => typeof code === 'string' && isSupportedLanguage(code, false),
        )
      : DEFAULT_PREFERENCES.targetQuickLangs;

    return {
      provider: isProviderId(parsed.provider) ? parsed.provider : undefined,
      sourceLang,
      targetLang,
      sourceQuickLangs:
        sourceQuickLangs.length > 0 ? sourceQuickLangs : DEFAULT_PREFERENCES.sourceQuickLangs,
      targetQuickLangs:
        targetQuickLangs.length > 0 ? targetQuickLangs : DEFAULT_PREFERENCES.targetQuickLangs,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: TranslatorPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

export function isProviderReady(
  provider: ProviderStatus,
  settings: SavedProviderSettings,
): boolean {
  const custom = settings[provider.id];
  if (provider.id === 'custom') {
    return Boolean(custom?.baseUrl?.trim() || provider.envConfigured);
  }
  if (custom?.apiKey?.trim()) return true;
  if (provider.id === 'libretranslate' && custom?.baseUrl?.trim()) return true;
  if (!provider.requiresKey) return true;
  return provider.envConfigured;
}

export function getProviderBadge(
  provider: ProviderStatus,
  settings: SavedProviderSettings,
): { label: string; tone: 'ready' | 'custom' | 'missing' } {
  const custom = settings[provider.id];
  if (provider.id === 'custom') {
    if (custom?.baseUrl?.trim()) {
      return { label: 'Custom URL', tone: 'custom' };
    }
    if (provider.envConfigured) {
      return custom?.apiKey?.trim()
        ? { label: 'Custom key', tone: 'custom' }
        : { label: 'Env ready', tone: 'ready' };
    }
    return { label: 'URL needed', tone: 'missing' };
  }
  if (custom?.apiKey?.trim()) {
    return { label: 'Custom key', tone: 'custom' };
  }
  if (provider.id === 'libretranslate') {
    if (custom?.baseUrl?.trim()) {
      return { label: 'Custom URL', tone: 'custom' };
    }
    if (provider.envConfigured) {
      return { label: 'Env ready', tone: 'ready' };
    }
    return { label: 'Public / URL', tone: 'ready' };
  }
  if (!provider.requiresKey) {
    return { label: 'Free', tone: 'ready' };
  }
  if (provider.envConfigured) {
    return { label: 'Env ready', tone: 'ready' };
  }
  return { label: 'Key needed', tone: 'missing' };
}

export function hasAnySavedCredentials(settings: SavedProviderSettings): boolean {
  return Object.values(settings).some(
    (entry) => Boolean(entry?.apiKey || entry?.baseUrl || entry?.model),
  );
}
