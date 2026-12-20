import { normalizeDetectedLang, toGoogleLang } from '../languages';
import {
  extractErrorMessage,
  mapHttpStatusToError,
  ProviderError,
  type TranslationAdapter,
} from './types';

interface GoogleTranslateResponse {
  data?: {
    translations?: Array<{
      translatedText?: string;
      detectedSourceLanguage?: string;
    }>;
  };
  error?: {
    message?: string;
  };
}

export const googleAdapter: TranslationAdapter = {
  id: 'google',
  name: 'Google Cloud Translate',
  shortName: 'Google',
  description: 'Google Cloud Translation v2 REST API with broad language coverage.',
  requiresKey: true,
  maxChars: 5000,
  docsUrl: 'https://cloud.google.com/translate/docs/reference/rest/v2/translate',
  isEnvConfigured: () => Boolean(process.env.GOOGLE_TRANSLATE_API_KEY?.trim()),

  async translate({ text, sourceLang, targetLang, credentials, signal }) {
    const apiKey = credentials.apiKey?.trim() || process.env.GOOGLE_TRANSLATE_API_KEY?.trim();

    if (!apiKey) {
      throw new ProviderError(
        'google',
        'MISSING_API_KEY',
        'Google Translate API key is missing. Add GOOGLE_TRANSLATE_API_KEY in .env.local or enter a key in Settings.',
        401,
      );
    }

    const endpoint = `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`;
    const body: Record<string, string> = {
      q: text,
      target: toGoogleLang(targetLang),
      format: 'text',
    };

    if (sourceLang !== 'auto') {
      body.source = toGoogleLang(sourceLang);
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    });

    const data = (await response.json().catch(() => null)) as GoogleTranslateResponse | null;

    if (!response.ok) {
      throw mapHttpStatusToError(
        'google',
        'Google Translate',
        response.status,
        extractErrorMessage(data),
      );
    }

    const first = data?.data?.translations?.[0];
    if (typeof first?.translatedText !== 'string') {
      throw new ProviderError(
        'google',
        'UPSTREAM_ERROR',
        'Google Translate returned an unexpected response.',
        502,
      );
    }

    const detectedSourceLang =
      sourceLang === 'auto' && first.detectedSourceLanguage
        ? normalizeDetectedLang(first.detectedSourceLanguage)
        : undefined;

    return {
      translatedText: first.translatedText,
      detectedSourceLang,
    };
  },
};
