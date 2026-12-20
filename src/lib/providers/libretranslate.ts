import { normalizeDetectedLang, toLibreTranslateLang } from '../languages';
import {
  extractErrorMessage,
  mapHttpStatusToError,
  ProviderError,
  type TranslationAdapter,
} from './types';

export const DEFAULT_LIBRETRANSLATE_URL = 'https://libretranslate.com';

interface LibreTranslateResponse {
  translatedText?: string;
  detectedLanguage?: {
    language?: string;
    confidence?: number;
  };
  error?: string;
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

export const libreTranslateAdapter: TranslationAdapter = {
  id: 'libretranslate',
  name: 'LibreTranslate',
  shortName: 'LibreTranslate',
  description: 'Open-source translation engine. Use a self-hosted instance or hosted API key.',
  requiresKey: false,
  maxChars: 5000,
  supportsBaseUrl: true,
  defaultBaseUrl: DEFAULT_LIBRETRANSLATE_URL,
  docsUrl: 'https://docs.libretranslate.com/',
  isEnvConfigured: () => Boolean(process.env.LIBRETRANSLATE_URL?.trim()),

  async translate({ text, sourceLang, targetLang, credentials, signal }) {
    const baseUrl = normalizeBaseUrl(
      credentials.baseUrl?.trim() ||
        process.env.LIBRETRANSLATE_URL?.trim() ||
        DEFAULT_LIBRETRANSLATE_URL,
    );

    try {
      const parsedUrl = new URL(baseUrl);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Invalid protocol');
      }
    } catch {
      throw new ProviderError(
        'libretranslate',
        'INVALID_REQUEST',
        'LibreTranslate URL must be a valid http:// or https:// URL.',
        400,
      );
    }

    const apiKey = credentials.apiKey?.trim() || process.env.LIBRETRANSLATE_API_KEY?.trim();

    const body: Record<string, string> = {
      q: text,
      source: toLibreTranslateLang(sourceLang),
      target: toLibreTranslateLang(targetLang),
      format: 'text',
    };

    if (apiKey) {
      body.api_key = apiKey;
    }

    const response = await fetch(`${baseUrl}/translate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    });

    const data = (await response.json().catch(() => null)) as LibreTranslateResponse | null;

    if (!response.ok) {
      const message = extractErrorMessage(data);
      throw mapHttpStatusToError('libretranslate', 'LibreTranslate', response.status, message);
    }

    if (typeof data?.translatedText !== 'string') {
      throw new ProviderError(
        'libretranslate',
        'UPSTREAM_ERROR',
        extractErrorMessage(data) ?? 'LibreTranslate returned an unexpected response.',
        502,
      );
    }

    const rawDetected = data.detectedLanguage?.language;
    const detectedSourceLang =
      sourceLang === 'auto' && rawDetected
        ? normalizeDetectedLang(rawDetected === 'zt' ? 'zh-TW' : rawDetected)
        : undefined;

    return {
      translatedText: data.translatedText,
      detectedSourceLang,
    };
  },
};
