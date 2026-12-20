import type { LanguageOption } from './types';

export const AUTO_DETECT_LANG: LanguageOption = {
  code: 'auto',
  name: 'Detect language',
  nativeName: 'Auto',
};

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  { code: 'en', name: 'English', nativeName: 'English' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語' },
  { code: 'ko', name: 'Korean', nativeName: '한국어' },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '简体中文' },
  { code: 'zh-TW', name: 'Chinese (Traditional)', nativeName: '繁體中文' },
  { code: 'es', name: 'Spanish', nativeName: 'Español' },
  { code: 'fr', name: 'French', nativeName: 'Français' },
  { code: 'de', name: 'German', nativeName: 'Deutsch' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code: 'th', name: 'Thai', nativeName: 'ไทย' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski' },
  { code: 'sv', name: 'Swedish', nativeName: 'Svenska' },
  { code: 'da', name: 'Danish', nativeName: 'Dansk' },
  { code: 'fi', name: 'Finnish', nativeName: 'Suomi' },
  { code: 'nb', name: 'Norwegian', nativeName: 'Norsk' },
  { code: 'cs', name: 'Czech', nativeName: 'Čeština' },
  { code: 'el', name: 'Greek', nativeName: 'Ελληνικά' },
  { code: 'he', name: 'Hebrew', nativeName: 'עברית' },
  { code: 'hu', name: 'Hungarian', nativeName: 'Magyar' },
  { code: 'ro', name: 'Romanian', nativeName: 'Română' },
  { code: 'uk', name: 'Ukrainian', nativeName: 'Українська' },
  { code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu' },
  { code: 'tl', name: 'Filipino', nativeName: 'Filipino' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা' },
] as const;

export const DEFAULT_SOURCE_QUICK_LANGS = ['auto', 'en', 'id', 'ja'] as const;
export const DEFAULT_TARGET_QUICK_LANGS = ['id', 'en', 'ja'] as const;

const LANGUAGE_MAP = new Map<string, LanguageOption>(
  [AUTO_DETECT_LANG, ...SUPPORTED_LANGUAGES].map((lang) => [lang.code, lang]),
);

const DEEPL_SOURCE_OVERRIDES: Record<string, string> = {
  'zh-CN': 'ZH',
  'zh-TW': 'ZH',
  nb: 'NB',
  he: 'HE',
};

const DEEPL_TARGET_OVERRIDES: Record<string, string> = {
  en: 'EN-US',
  pt: 'PT-BR',
  'zh-CN': 'ZH-HANS',
  'zh-TW': 'ZH-HANT',
  nb: 'NB',
  he: 'HE',
};

const LEGACY_OR_ALIAS_MAP: Record<string, string> = {
  zh: 'zh-CN',
  'zh-cn': 'zh-CN',
  'zh-sg': 'zh-CN',
  'zh-hans': 'zh-CN',
  'zh-tw': 'zh-TW',
  'zh-hk': 'zh-TW',
  'zh-hant': 'zh-TW',
  cmn: 'zh-CN',
  in: 'id',
  iw: 'he',
  no: 'nb',
  fil: 'tl',
  jp: 'ja',
  kr: 'ko',
};

export function getLanguageOption(code: string): LanguageOption | undefined {
  return LANGUAGE_MAP.get(code);
}

export function getLanguageName(code: string): string {
  const normalized = normalizeDetectedLang(code);
  return LANGUAGE_MAP.get(normalized)?.name ?? code;
}

export function isSupportedLanguage(code: string, allowAuto = false): boolean {
  if (code === 'auto') {
    return allowAuto;
  }
  return LANGUAGE_MAP.has(code);
}

export function normalizeDetectedLang(rawCode?: string | null): string {
  if (!rawCode) {
    return '';
  }
  const cleaned = rawCode.trim().replace(/_/g, '-');
  const lower = cleaned.toLowerCase();

  if (LEGACY_OR_ALIAS_MAP[lower]) {
    return LEGACY_OR_ALIAS_MAP[lower];
  }

  for (const lang of SUPPORTED_LANGUAGES) {
    if (lang.code.toLowerCase() === lower) {
      return lang.code;
    }
  }

  const base = lower.split('-')[0];
  if (LEGACY_OR_ALIAS_MAP[base]) {
    return LEGACY_OR_ALIAS_MAP[base];
  }
  if (LANGUAGE_MAP.has(base)) {
    return base;
  }

  return cleaned;
}

export function toMyMemoryLang(code: string): string {
  if (code === 'nb') return 'no';
  if (code === 'zh-CN') return 'zh-CN';
  if (code === 'zh-TW') return 'zh-TW';
  return code;
}

export function toLibreTranslateLang(code: string): string {
  if (code === 'auto') return 'auto';
  if (code === 'zh-CN') return 'zh';
  if (code === 'zh-TW') return 'zt';
  return code;
}

export function toDeepLSourceLang(code: string): string {
  return DEEPL_SOURCE_OVERRIDES[code] ?? code.toUpperCase();
}

export function toDeepLTargetLang(code: string): string {
  return DEEPL_TARGET_OVERRIDES[code] ?? code.toUpperCase();
}

export function toGoogleLang(code: string): string {
  return code;
}
