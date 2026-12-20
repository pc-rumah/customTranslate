import {
  normalizeDetectedLang,
  toDeepLSourceLang,
  toDeepLTargetLang,
} from '../languages';
import {
  extractErrorMessage,
  mapHttpStatusToError,
  ProviderError,
  type TranslationAdapter,
} from './types';

interface DeepLResponse {
  translations?: Array<{
    detected_source_language?: string;
    text?: string;
  }>;
  message?: string;
}

export function resolveDeepLEndpoint(apiKey: string): string {
  return apiKey.trim().endsWith(':fx')
    ? 'https://api-free.deepl.com/v2/translate'
    : 'https://api.deepl.com/v2/translate';
}

export const deeplAdapter: TranslationAdapter = {
  id: 'deepl',
  name: 'DeepL API v2',
  shortName: 'DeepL',
  description: 'High-accuracy neural translation. Free (:fx) and Pro keys auto-detected.',
  requiresKey: true,
  maxChars: 5000,
  docsUrl: 'https://developers.deepl.com/docs',
  isEnvConfigured: () => Boolean(process.env.DEEPL_API_KEY?.trim()),

  async translate({ text, sourceLang, targetLang, credentials, signal }) {
    const apiKey = credentials.apiKey?.trim() || process.env.DEEPL_API_KEY?.trim();

    if (!apiKey) {
      throw new ProviderError(
        'deepl',
        'MISSING_API_KEY',
        'DeepL API key is missing. Add DEEPL_API_KEY in .env.local or enter a key in Settings.',
        401,
      );
    }

    const endpoint = resolveDeepLEndpoint(apiKey);
    const payload: Record<string, unknown> = {
      text: [text],
      target_lang: toDeepLTargetLang(targetLang),
    };

    if (sourceLang !== 'auto') {
      payload.source_lang = toDeepLSourceLang(sourceLang);
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `DeepL-Auth-Key ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal,
    });

    const data = (await response.json().catch(() => null)) as DeepLResponse | null;

    if (!response.ok) {
      throw mapHttpStatusToError('deepl', 'DeepL', response.status, extractErrorMessage(data));
    }

    const first = data?.translations?.[0];
    if (typeof first?.text !== 'string') {
      throw new ProviderError(
        'deepl',
        'UPSTREAM_ERROR',
        'DeepL returned an unexpected response.',
        502,
      );
    }

    const detectedSourceLang =
      sourceLang === 'auto' && first.detected_source_language
        ? normalizeDetectedLang(first.detected_source_language)
        : undefined;

    return {
      translatedText: first.text,
      detectedSourceLang,
    };
  },
};
