export type ProviderId =
  | 'mymemory'
  | 'libretranslate'
  | 'deepl'
  | 'google'
  | 'openai'
  | 'gemini'
  | 'custom';

export interface ProviderCredentials {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

export type SavedProviderSettings = Partial<Record<ProviderId, ProviderCredentials>>;

export interface ProviderStatus {
  id: ProviderId;
  name: string;
  shortName: string;
  description: string;
  requiresKey: boolean;
  envConfigured: boolean;
  maxChars: number;
  supportsBaseUrl?: boolean;
  supportsModel?: boolean;
  defaultBaseUrl?: string;
  defaultModel?: string;
  docsUrl: string;
}

export interface TranslateRequest {
  text: string;
  sourceLang: string;
  targetLang: string;
  provider: ProviderId;
  credentials?: ProviderCredentials;
}

export interface TranslateResponse {
  translatedText: string;
  detectedSourceLang?: string;
  provider: ProviderId;
  latencyMs: number;
}

export type TranslateErrorCode =
  | 'INVALID_REQUEST'
  | 'UNSUPPORTED_PROVIDER'
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'RATE_LIMITED'
  | 'QUOTA_EXCEEDED'
  | 'TEXT_TOO_LONG'
  | 'UNSUPPORTED_LANGUAGE'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR';

export interface TranslateErrorResponse {
  error: string;
  code: TranslateErrorCode;
  provider?: ProviderId;
}

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
}

export const PROVIDER_IDS: readonly ProviderId[] = [
  'mymemory',
  'libretranslate',
  'deepl',
  'google',
  'openai',
  'gemini',
  'custom',
] as const;

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && (PROVIDER_IDS as readonly string[]).includes(value);
}
