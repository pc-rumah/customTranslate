import { getLanguageName, normalizeDetectedLang } from '../languages';
import type { ProviderId } from '../types';
import { detectLanguageLocally } from './mymemory';
import {
  extractErrorMessage,
  mapHttpStatusToError,
  ProviderError,
  type TranslationAdapter,
} from './types';

export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const OPENAI_CHAT_COMPLETIONS_URL = 'https://api.openai.com/v1/chat/completions';

interface ParsedLlmTranslation {
  translatedText: string;
  detectedSourceLang?: string;
}

function buildSystemPrompt(sourceLang: string, targetLang: string): string {
  const targetLabel = `${getLanguageName(targetLang)} (${targetLang})`;
  const sourceClause =
    sourceLang === 'auto'
      ? 'Detect the source language automatically.'
      : `The source language is ${getLanguageName(sourceLang)} (${sourceLang}).`;

  return [
    'You are a professional, accurate translator.',
    sourceClause,
    `Translate the user's text faithfully into ${targetLabel}.`,
    'Preserve formatting, punctuation, tone, and line breaks.',
    'Do not add explanations, notes, or quotes around the translation.',
    'Respond ONLY with a valid JSON object matching this exact schema:',
    '{"translatedText": "<translated text>", "detectedSourceLang": "<ISO-639-1 code like en, id, ja, zh-CN>"}',
  ].join(' ');
}

export function parseLlmJson(
  provider: ProviderId,
  rawContent: string,
  sourceLang: string,
): ParsedLlmTranslation {
  const trimmed = rawContent.trim();
  const unwrapped = trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

  let parsed: unknown;
  try {
    parsed = JSON.parse(unwrapped);
  } catch {
    throw new ProviderError(
      provider,
      'UPSTREAM_ERROR',
      `Model returned non-JSON output while translating.`,
      502,
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new ProviderError(
      provider,
      'UPSTREAM_ERROR',
      'Model returned an invalid translation object.',
      502,
    );
  }

  const record = parsed as Record<string, unknown>;
  if (typeof record.translatedText !== 'string') {
    throw new ProviderError(
      provider,
      'UPSTREAM_ERROR',
      'Model response did not include translatedText.',
      502,
    );
  }

  const detectedSourceLang =
    sourceLang === 'auto' && typeof record.detectedSourceLang === 'string'
      ? normalizeDetectedLang(record.detectedSourceLang)
      : undefined;

  return {
    translatedText: record.translatedText,
    detectedSourceLang,
  };
}

interface OpenAIResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: {
    message?: string;
  };
}

export type ResolvedCustomEndpoint =
  | { mode: 'openai'; endpoint: string }
  | { mode: 'translate'; endpoint: string; isNgrok: boolean };

function parseCustomApiUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ProviderError(
      'custom',
      'INVALID_REQUEST',
      'Custom API endpoint URL is missing. Add CUSTOM_API_BASE_URL in .env.local or enter a URL in Settings.',
      400,
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    throw new ProviderError(
      'custom',
      'INVALID_REQUEST',
      'Custom API URL must be a valid http:// or https:// URL.',
      400,
    );
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new ProviderError(
      'custom',
      'INVALID_REQUEST',
      'Custom API URL must be a valid http:// or https:// URL.',
      400,
    );
  }

  return parsedUrl;
}

export function resolveCustomChatCompletionsUrl(rawUrl: string): string {
  const parsedUrl = parseCustomApiUrl(rawUrl);

  const cleanPath = parsedUrl.pathname.replace(/\/+$/, '');
  if (cleanPath.toLowerCase().endsWith('/chat/completions')) {
    parsedUrl.pathname = cleanPath;
  } else if (!cleanPath) {
    parsedUrl.pathname = '/v1/chat/completions';
  } else {
    parsedUrl.pathname = `${cleanPath}/chat/completions`;
  }

  return parsedUrl.toString();
}

export function resolveCustomEndpoint(rawUrl: string): ResolvedCustomEndpoint {
  const parsedUrl = parseCustomApiUrl(rawUrl);
  const cleanPath = parsedUrl.pathname.replace(/\/+$/, '');

  if (cleanPath.toLowerCase().endsWith('/translate')) {
    parsedUrl.pathname = cleanPath;
    const isNgrok = /(^|\.)ngrok(-free)?\.(app|dev|io)$/i.test(parsedUrl.hostname);
    return { mode: 'translate', endpoint: parsedUrl.toString(), isNgrok };
  }

  return { mode: 'openai', endpoint: resolveCustomChatCompletionsUrl(rawUrl) };
}

interface CustomTranslateApiResponse {
  translated_text?: string;
  translatedText?: string;
  source_lang?: string;
}

async function callCustomTranslateEndpoint({
  endpoint,
  isNgrok,
  apiKey,
  text,
  sourceLang,
  targetLang,
  signal,
}: {
  endpoint: string;
  isNgrok: boolean;
  apiKey?: string;
  text: string;
  sourceLang: string;
  targetLang: string;
  signal?: AbortSignal;
}): Promise<ParsedLlmTranslation> {
  const resolvedSource =
    sourceLang === 'auto'
      ? detectLanguageLocally(text, targetLang === 'en' ? 'id' : 'en')
      : sourceLang;

  if (normalizeDetectedLang(resolvedSource) === normalizeDetectedLang(targetLang)) {
    return {
      translatedText: text,
      detectedSourceLang: sourceLang === 'auto' ? resolvedSource : undefined,
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }
  if (isNgrok) {
    headers['ngrok-skip-browser-warning'] = '1';
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text,
      source_lang: resolvedSource,
      target_lang: targetLang,
    }),
    signal,
  });

  const data = (await response.json().catch(() => null)) as CustomTranslateApiResponse | null;

  if (!response.ok) {
    throw mapHttpStatusToError('custom', 'Custom API', response.status, extractErrorMessage(data));
  }

  const translatedText =
    typeof data?.translated_text === 'string'
      ? data.translated_text
      : typeof data?.translatedText === 'string'
        ? data.translatedText
        : undefined;

  if (translatedText === undefined) {
    throw new ProviderError(
      'custom',
      'UPSTREAM_ERROR',
      extractErrorMessage(data) ??
        'Custom API response did not include translated_text or translatedText.',
      502,
    );
  }

  const detectedSourceLang =
    sourceLang === 'auto'
      ? normalizeDetectedLang(data?.source_lang || resolvedSource)
      : undefined;

  return {
    translatedText,
    detectedSourceLang,
  };
}

interface OpenAiCompatibleCallOptions {
  provider: ProviderId;
  providerName: string;
  endpoint: string;
  apiKey?: string;
  model?: string;
  text: string;
  sourceLang: string;
  targetLang: string;
  signal?: AbortSignal;
  retryWithoutResponseFormat?: boolean;
}

async function callOpenAiCompatible({
  provider,
  providerName,
  endpoint,
  apiKey,
  model,
  text,
  sourceLang,
  targetLang,
  signal,
  retryWithoutResponseFormat = false,
}: OpenAiCompatibleCallOptions): Promise<ParsedLlmTranslation> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const baseBody: Record<string, unknown> = {
    temperature: 0.2,
    messages: [
      { role: 'system', content: buildSystemPrompt(sourceLang, targetLang) },
      { role: 'user', content: text },
    ],
  };
  if (model) {
    baseBody.model = model;
  }

  const sendRequest = (includeResponseFormat: boolean) =>
    fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(
        includeResponseFormat
          ? { ...baseBody, response_format: { type: 'json_object' } }
          : baseBody,
      ),
      signal,
    });

  let response = await sendRequest(true);
  let data = (await response.json().catch(() => null)) as OpenAIResponse | null;

  if (
    retryWithoutResponseFormat &&
    !response.ok &&
    (response.status === 400 || response.status === 422)
  ) {
    const message = extractErrorMessage(data);
    if (message && /response_format|json_object/i.test(message)) {
      response = await sendRequest(false);
      data = (await response.json().catch(() => null)) as OpenAIResponse | null;
    }
  }

  if (!response.ok) {
    throw mapHttpStatusToError(provider, providerName, response.status, extractErrorMessage(data));
  }

  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new ProviderError(
      provider,
      'UPSTREAM_ERROR',
      `${providerName} returned an empty response.`,
      502,
    );
  }

  return parseLlmJson(provider, content, sourceLang);
}

export const openaiAdapter: TranslationAdapter = {
  id: 'openai',
  name: 'OpenAI',
  shortName: 'OpenAI',
  description: 'LLM-powered natural translation with structured JSON output.',
  requiresKey: true,
  maxChars: 5000,
  supportsModel: true,
  defaultModel: DEFAULT_OPENAI_MODEL,
  docsUrl: 'https://platform.openai.com/docs/api-reference/chat',
  isEnvConfigured: () => Boolean(process.env.OPENAI_API_KEY?.trim()),

  async translate({ text, sourceLang, targetLang, credentials, signal }) {
    const apiKey = credentials.apiKey?.trim() || process.env.OPENAI_API_KEY?.trim();

    if (!apiKey) {
      throw new ProviderError(
        'openai',
        'MISSING_API_KEY',
        'OpenAI API key is missing. Add OPENAI_API_KEY in .env.local or enter a key in Settings.',
        401,
      );
    }

    const model =
      credentials.model?.trim() || process.env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL;

    return callOpenAiCompatible({
      provider: 'openai',
      providerName: 'OpenAI',
      endpoint: OPENAI_CHAT_COMPLETIONS_URL,
      apiKey,
      model,
      text,
      sourceLang,
      targetLang,
      signal,
    });
  },
};

export const customAdapter: TranslationAdapter = {
  id: 'custom',
  name: 'Custom API',
  shortName: 'Custom API',
  description:
    'OpenAI-compatible endpoint (Ollama, OpenRouter, Groq, vLLM) or direct /translate REST API (X-API-Key).',
  requiresKey: false,
  maxChars: 5000,
  supportsBaseUrl: true,
  supportsModel: true,
  docsUrl: 'https://platform.openai.com/docs/api-reference/chat',
  isEnvConfigured: () => Boolean(process.env.CUSTOM_API_BASE_URL?.trim()),

  async translate({ text, sourceLang, targetLang, credentials, signal }) {
    const rawBaseUrl =
      credentials.baseUrl?.trim() || process.env.CUSTOM_API_BASE_URL?.trim() || '';
    const resolved = resolveCustomEndpoint(rawBaseUrl);
    const apiKey = credentials.apiKey?.trim() || process.env.CUSTOM_API_KEY?.trim() || undefined;

    if (resolved.mode === 'translate') {
      return callCustomTranslateEndpoint({
        endpoint: resolved.endpoint,
        isNgrok: resolved.isNgrok,
        apiKey,
        text,
        sourceLang,
        targetLang,
        signal,
      });
    }

    const model = credentials.model?.trim() || process.env.CUSTOM_API_MODEL?.trim() || undefined;

    return callOpenAiCompatible({
      provider: 'custom',
      providerName: 'Custom API',
      endpoint: resolved.endpoint,
      apiKey,
      model,
      text,
      sourceLang,
      targetLang,
      signal,
      retryWithoutResponseFormat: true,
    });
  },
};

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  error?: {
    message?: string;
  };
}

export const geminiAdapter: TranslationAdapter = {
  id: 'gemini',
  name: 'Google Gemini',
  shortName: 'Gemini',
  description: 'Fast LLM translation via Gemini API with structured JSON output.',
  requiresKey: true,
  maxChars: 5000,
  supportsModel: true,
  defaultModel: DEFAULT_GEMINI_MODEL,
  docsUrl: 'https://ai.google.dev/gemini-api/docs',
  isEnvConfigured: () => Boolean(process.env.GEMINI_API_KEY?.trim()),

  async translate({ text, sourceLang, targetLang, credentials, signal }) {
    const apiKey = credentials.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      throw new ProviderError(
        'gemini',
        'MISSING_API_KEY',
        'Gemini API key is missing. Add GEMINI_API_KEY in .env.local or enter a key in Settings.',
        401,
      );
    }

    const model =
      credentials.model?.trim() || process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: buildSystemPrompt(sourceLang, targetLang) }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text }],
          },
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
      signal,
    });

    const data = (await response.json().catch(() => null)) as GeminiResponse | null;

    if (!response.ok) {
      throw mapHttpStatusToError('gemini', 'Gemini', response.status, extractErrorMessage(data));
    }

    const parts = data?.candidates?.[0]?.content?.parts;
    const rawText = parts?.map((part) => part.text ?? '').join('').trim();

    if (!rawText) {
      throw new ProviderError('gemini', 'UPSTREAM_ERROR', 'Gemini returned an empty response.', 502);
    }

    return parseLlmJson('gemini', rawText, sourceLang);
  },
};
