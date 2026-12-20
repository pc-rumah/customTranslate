import type {
  ProviderCredentials,
  ProviderId,
  TranslateErrorCode,
} from '../types';

export interface AdapterTranslateInput {
  text: string;
  sourceLang: string;
  targetLang: string;
  credentials: ProviderCredentials;
  signal?: AbortSignal;
}

export interface AdapterTranslateOutput {
  translatedText: string;
  detectedSourceLang?: string;
}

export interface TranslationAdapter {
  id: ProviderId;
  name: string;
  shortName: string;
  description: string;
  requiresKey: boolean;
  maxChars: number;
  supportsBaseUrl?: boolean;
  supportsModel?: boolean;
  defaultBaseUrl?: string;
  defaultModel?: string;
  docsUrl: string;
  isEnvConfigured: () => boolean;
  translate: (input: AdapterTranslateInput) => Promise<AdapterTranslateOutput>;
}

export class ProviderError extends Error {
  readonly code: TranslateErrorCode;
  readonly status: number;
  readonly provider: ProviderId;

  constructor(
    provider: ProviderId,
    code: TranslateErrorCode,
    message: string,
    status = 502,
  ) {
    super(message);
    this.name = 'ProviderError';
    this.provider = provider;
    this.code = code;
    this.status = status;
  }
}

export function mapHttpStatusToError(
  provider: ProviderId,
  providerName: string,
  status: number,
  upstreamMessage?: string,
): ProviderError {
  const detail = upstreamMessage ? ` (${upstreamMessage})` : '';

  if (status === 401 || status === 403) {
    return new ProviderError(
      provider,
      'INVALID_API_KEY',
      `${providerName} rejected the API key or denied access${detail}.`,
      status,
    );
  }
  if (status === 429) {
    return new ProviderError(
      provider,
      'RATE_LIMITED',
      `${providerName} rate limit reached. Please wait a moment or switch providers${detail}.`,
      429,
    );
  }
  if (status === 456 || status === 402) {
    return new ProviderError(
      provider,
      'QUOTA_EXCEEDED',
      `${providerName} quota has been exceeded${detail}.`,
      429,
    );
  }
  if (status === 413) {
    return new ProviderError(
      provider,
      'TEXT_TOO_LONG',
      `Text is too long for ${providerName}${detail}.`,
      413,
    );
  }
  if (status === 400) {
    return new ProviderError(
      provider,
      'INVALID_REQUEST',
      `${providerName} rejected the translation request${detail}.`,
      400,
    );
  }

  return new ProviderError(
    provider,
    'UPSTREAM_ERROR',
    `${providerName} returned an error (HTTP ${status})${detail}.`,
    502,
  );
}

export function extractErrorMessage(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.message === 'string' && record.message.trim()) {
    return record.message.trim().slice(0, 220);
  }
  if (typeof record.error === 'string' && record.error.trim()) {
    return record.error.trim().slice(0, 220);
  }
  if (record.error && typeof record.error === 'object') {
    const nested = record.error as Record<string, unknown>;
    if (typeof nested.message === 'string' && nested.message.trim()) {
      return nested.message.trim().slice(0, 220);
    }
  }
  if (typeof record.responseDetails === 'string' && record.responseDetails.trim()) {
    return record.responseDetails.trim().slice(0, 220);
  }
  if (typeof record.detail === 'string' && record.detail.trim()) {
    return record.detail.trim().slice(0, 220);
  }
  if (Array.isArray(record.detail)) {
    const messages = record.detail
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const msg = (item as Record<string, unknown>).msg;
        return typeof msg === 'string' ? msg.trim() : '';
      })
      .filter(Boolean);
    if (messages.length > 0) {
      return messages.join('; ').slice(0, 220);
    }
  }
  return undefined;
}
