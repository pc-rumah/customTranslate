import { isProviderId, type ProviderId, type ProviderStatus } from '../types';
import { deeplAdapter } from './deepl';
import { googleAdapter } from './google';
import { libreTranslateAdapter } from './libretranslate';
import { customAdapter, geminiAdapter, openaiAdapter } from './llm';
import { myMemoryAdapter } from './mymemory';
import type { TranslationAdapter } from './types';

const ADAPTER_LIST: readonly TranslationAdapter[] = [
  myMemoryAdapter,
  libreTranslateAdapter,
  deeplAdapter,
  googleAdapter,
  openaiAdapter,
  geminiAdapter,
  customAdapter,
] as const;

const ADAPTER_MAP = new Map<ProviderId, TranslationAdapter>(
  ADAPTER_LIST.map((adapter) => [adapter.id, adapter]),
);

export function getAdapter(id: ProviderId): TranslationAdapter | undefined {
  return ADAPTER_MAP.get(id);
}

export function getDefaultProviderId(): ProviderId {
  const configured = process.env.DEFAULT_PROVIDER?.trim().toLowerCase();
  if (configured && isProviderId(configured)) {
    return configured;
  }
  return 'mymemory';
}

export function getProviderStatuses(): ProviderStatus[] {
  return ADAPTER_LIST.map((adapter) => ({
    id: adapter.id,
    name: adapter.name,
    shortName: adapter.shortName,
    description: adapter.description,
    requiresKey: adapter.requiresKey,
    envConfigured: adapter.isEnvConfigured(),
    maxChars: adapter.maxChars,
    supportsBaseUrl: adapter.supportsBaseUrl,
    supportsModel: adapter.supportsModel,
    defaultBaseUrl: adapter.defaultBaseUrl,
    defaultModel: adapter.defaultModel,
    docsUrl: adapter.docsUrl,
  }));
}
