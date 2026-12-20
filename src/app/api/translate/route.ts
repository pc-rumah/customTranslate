import { NextResponse } from 'next/server';
import { isSupportedLanguage, normalizeDetectedLang } from '@/lib/languages';
import { getAdapter } from '@/lib/providers';
import { ProviderError } from '@/lib/providers/types';
import {
  isProviderId,
  type ProviderCredentials,
  type ProviderId,
  type TranslateErrorResponse,
  type TranslateResponse,
} from '@/lib/types';

export const dynamic = 'force-dynamic';

const REQUEST_TIMEOUT_MS = 15_000;

function errorJson(
  status: number,
  body: TranslateErrorResponse,
): NextResponse<TranslateErrorResponse> {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function sanitizeCredentials(raw: unknown): ProviderCredentials {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const record = raw as Record<string, unknown>;
  return {
    apiKey: typeof record.apiKey === 'string' ? record.apiKey.trim() : undefined,
    baseUrl: typeof record.baseUrl === 'string' ? record.baseUrl.trim() : undefined,
    model: typeof record.model === 'string' ? record.model.trim() : undefined,
  };
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return errorJson(400, {
      error: 'Invalid JSON request body.',
      code: 'INVALID_REQUEST',
    });
  }

  if (!payload || typeof payload !== 'object') {
    return errorJson(400, {
      error: 'Request body must be a JSON object.',
      code: 'INVALID_REQUEST',
    });
  }

  const record = payload as Record<string, unknown>;
  const { text, sourceLang, targetLang, provider, credentials } = record;

  if (!isProviderId(provider)) {
    return errorJson(400, {
      error: 'Unsupported translation provider.',
      code: 'UNSUPPORTED_PROVIDER',
    });
  }

  if (typeof text !== 'string') {
    return errorJson(400, {
      error: 'Field "text" must be a string.',
      code: 'INVALID_REQUEST',
      provider,
    });
  }

  if (typeof sourceLang !== 'string' || !isSupportedLanguage(sourceLang, true)) {
    return errorJson(400, {
      error: 'Unsupported source language code.',
      code: 'UNSUPPORTED_LANGUAGE',
      provider,
    });
  }

  if (typeof targetLang !== 'string' || !isSupportedLanguage(targetLang, false)) {
    return errorJson(400, {
      error: 'Unsupported target language code.',
      code: 'UNSUPPORTED_LANGUAGE',
      provider,
    });
  }

  const adapter = getAdapter(provider);
  if (!adapter) {
    return errorJson(400, {
      error: 'Unsupported translation provider.',
      code: 'UNSUPPORTED_PROVIDER',
    });
  }

  if (!text.trim()) {
    const emptyResponse: TranslateResponse = {
      translatedText: '',
      provider,
      latencyMs: 0,
    };
    return NextResponse.json(emptyResponse, {
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  if (text.length > adapter.maxChars) {
    return errorJson(413, {
      error: `Text exceeds the ${adapter.maxChars.toLocaleString()} character limit for ${adapter.name}.`,
      code: 'TEXT_TOO_LONG',
      provider,
    });
  }

  if (
    sourceLang !== 'auto' &&
    normalizeDetectedLang(sourceLang) === normalizeDetectedLang(targetLang)
  ) {
    const passthrough: TranslateResponse = {
      translatedText: text,
      provider,
      latencyMs: 0,
    };
    return NextResponse.json(passthrough, {
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const start = Date.now();
  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combinedSignal = request.signal
    ? AbortSignal.any([request.signal, timeoutSignal])
    : timeoutSignal;

  try {
    const result = await adapter.translate({
      text,
      sourceLang,
      targetLang,
      credentials: sanitizeCredentials(credentials),
      signal: combinedSignal,
    });

    const responseBody: TranslateResponse = {
      translatedText: result.translatedText,
      detectedSourceLang: result.detectedSourceLang,
      provider: provider as ProviderId,
      latencyMs: Date.now() - start,
    };

    return NextResponse.json(responseBody, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    if (err instanceof ProviderError) {
      return errorJson(err.status, {
        error: err.message,
        code: err.code,
        provider: err.provider,
      });
    }

    if (err instanceof Error && (err.name === 'TimeoutError' || timeoutSignal.aborted)) {
      return errorJson(504, {
        error: `${adapter.name} timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds. Please try again.`,
        code: 'TIMEOUT',
        provider,
      });
    }

    if (err instanceof Error && err.name === 'AbortError') {
      return errorJson(499, {
        error: 'Translation request was cancelled.',
        code: 'UPSTREAM_ERROR',
        provider,
      });
    }

    return errorJson(502, {
      error: `Failed to reach ${adapter.name}. Please check your network connection or try another provider.`,
      code: 'UPSTREAM_ERROR',
      provider,
    });
  }
}
