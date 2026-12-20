import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeDetectedLang,
  toDeepLSourceLang,
  toDeepLTargetLang,
  toLibreTranslateLang,
  toMyMemoryLang,
} from '@/lib/languages';
import { deeplAdapter, resolveDeepLEndpoint } from '@/lib/providers/deepl';
import { googleAdapter } from '@/lib/providers/google';
import { libreTranslateAdapter } from '@/lib/providers/libretranslate';
import {
  customAdapter,
  geminiAdapter,
  openaiAdapter,
  parseLlmJson,
  resolveCustomChatCompletionsUrl,
  resolveCustomEndpoint,
} from '@/lib/providers/llm';
import {
  detectLanguageLocally,
  myMemoryAdapter,
  splitTextIntoSegments,
} from '@/lib/providers/mymemory';
import { getProviderBadge, isProviderReady } from '@/lib/client-storage';
import { ProviderError } from '@/lib/providers/types';
import type { ProviderStatus } from '@/lib/types';

function mockJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const ENV_KEYS = [
  'MYMEMORY_API_KEY',
  'LIBRETRANSLATE_URL',
  'LIBRETRANSLATE_API_KEY',
  'DEEPL_API_KEY',
  'GOOGLE_TRANSLATE_API_KEY',
  'OPENAI_API_KEY',
  'OPENAI_MODEL',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'CUSTOM_API_BASE_URL',
  'CUSTOM_API_KEY',
  'CUSTOM_API_MODEL',
] as const;

describe('language normalization helpers', () => {
  it('normalizes legacy and regional language codes', () => {
    expect(normalizeDetectedLang('EN-US')).toBe('en');
    expect(normalizeDetectedLang('zh-HANS')).toBe('zh-CN');
    expect(normalizeDetectedLang('zh_HANT')).toBe('zh-TW');
    expect(normalizeDetectedLang('in')).toBe('id');
    expect(normalizeDetectedLang('iw')).toBe('he');
    expect(normalizeDetectedLang('no')).toBe('nb');
    expect(normalizeDetectedLang('pt-BR')).toBe('pt');
  });

  it('maps codes to provider-specific conventions', () => {
    expect(toDeepLSourceLang('zh-CN')).toBe('ZH');
    expect(toDeepLTargetLang('en')).toBe('EN-US');
    expect(toDeepLTargetLang('pt')).toBe('PT-BR');
    expect(toDeepLTargetLang('zh-CN')).toBe('ZH-HANS');
    expect(toDeepLTargetLang('zh-TW')).toBe('ZH-HANT');
    expect(toMyMemoryLang('nb')).toBe('no');
    expect(toLibreTranslateLang('zh-TW')).toBe('zt');
  });
});

describe('translation provider adapters', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  describe('MyMemory', () => {
    it('detects common languages locally with script fallback', () => {
      expect(detectLanguageLocally('Good morning, how are you doing today?')).toBe('en');
      expect(detectLanguageLocally('Selamat pagi, apa kabar hari ini?')).toBe('id');
      expect(detectLanguageLocally('こんにちは')).toBe('ja');
      expect(detectLanguageLocally('안녕하세요')).toBe('ko');
      expect(detectLanguageLocally('你好世界')).toBe('zh-CN');
    });

    it('splits long multi-byte text into byte-bounded segments preserving newlines', () => {
      const longParagraph = 'Hello world! '.repeat(60);
      const input = `${longParagraph}\n\nこんにちは世界。`;
      const segments = splitTextIntoSegments(input, 200);

      expect(segments.map((s) => s.text).join('')).toBe(input);
      for (const segment of segments) {
        if (segment.translate) {
          expect(Buffer.byteLength(segment.text, 'utf8')).toBeLessThanOrEqual(200);
        }
      }
    });

    it('auto-detects source language and translates chunks while preserving spacing', async () => {
      fetchMock
        .mockResolvedValueOnce(
          mockJsonResponse({
            responseStatus: 200,
            responseData: { translatedText: 'Halo dunia' },
          }),
        )
        .mockResolvedValueOnce(
          mockJsonResponse({
            responseStatus: 200,
            responseData: { translatedText: 'Sampai jumpa' },
          }),
        );

      const result = await myMemoryAdapter.translate({
        text: 'Hello world, how are you?\n\nSee you tomorrow',
        sourceLang: 'auto',
        targetLang: 'id',
        credentials: {},
      });

      expect(result).toEqual({
        translatedText: 'Halo dunia\n\nSampai jumpa',
        detectedSourceLang: 'en',
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const firstUrl = String(fetchMock.mock.calls[0][0]);
      expect(firstUrl).toContain('langpair=en%7Cid');
    });

    it('short-circuits when locally detected language already matches target', async () => {
      const result = await myMemoryAdapter.translate({
        text: 'Good morning, how are you doing today?',
        sourceLang: 'auto',
        targetLang: 'en',
        credentials: {},
      });

      expect(result).toEqual({
        translatedText: 'Good morning, how are you doing today?',
        detectedSourceLang: 'en',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('converts HTTP 200 quota warning payloads into QUOTA_EXCEEDED errors', async () => {
      fetchMock.mockResolvedValueOnce(
        mockJsonResponse({
          responseStatus: 200,
          quotaFinished: true,
          responseData: {
            translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS',
          },
        }),
      );

      await expect(
        myMemoryAdapter.translate({
          text: 'Hello',
          sourceLang: 'en',
          targetLang: 'id',
          credentials: {},
        }),
      ).rejects.toMatchObject({
        code: 'QUOTA_EXCEEDED',
        status: 429,
      });
    });
  });

  describe('LibreTranslate', () => {
    it('posts to custom base URL with stripped trailing slashes and maps zt to zh-TW', async () => {
      fetchMock.mockResolvedValueOnce(
        mockJsonResponse({
          translatedText: 'Hello',
          detectedLanguage: { language: 'zt', confidence: 95 },
        }),
      );

      const result = await libreTranslateAdapter.translate({
        text: '你好',
        sourceLang: 'auto',
        targetLang: 'en',
        credentials: {
          baseUrl: 'https://lt.example.com///',
          apiKey: 'lt-secret',
        },
      });

      expect(result).toEqual({
        translatedText: 'Hello',
        detectedSourceLang: 'zh-TW',
      });
      expect(fetchMock).toHaveBeenCalledWith(
        'https://lt.example.com/translate',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            q: '你好',
            source: 'auto',
            target: 'en',
            format: 'text',
            api_key: 'lt-secret',
          }),
        }),
      );
    });

    it('rejects non-HTTP base URLs', async () => {
      await expect(
        libreTranslateAdapter.translate({
          text: 'Hello',
          sourceLang: 'en',
          targetLang: 'id',
          credentials: { baseUrl: 'file:///etc/passwd' },
        }),
      ).rejects.toBeInstanceOf(ProviderError);
    });
  });

  describe('DeepL', () => {
    it('routes :fx keys to free endpoint and pro keys to production endpoint', () => {
      expect(resolveDeepLEndpoint('abc-123:fx')).toBe('https://api-free.deepl.com/v2/translate');
      expect(resolveDeepLEndpoint('abc-123')).toBe('https://api.deepl.com/v2/translate');
    });

    it('throws MISSING_API_KEY when no key is provided', async () => {
      await expect(
        deeplAdapter.translate({
          text: 'Hello',
          sourceLang: 'auto',
          targetLang: 'id',
          credentials: {},
        }),
      ).rejects.toMatchObject({ code: 'MISSING_API_KEY', status: 401 });
    });

    it('omits source_lang when auto and normalizes detected_source_language', async () => {
      fetchMock.mockResolvedValueOnce(
        mockJsonResponse({
          translations: [{ text: 'Hello world', detected_source_language: 'ZH' }],
        }),
      );

      const result = await deeplAdapter.translate({
        text: '你好世界',
        sourceLang: 'auto',
        targetLang: 'en',
        credentials: { apiKey: 'my-key:fx' },
      });

      expect(result).toEqual({
        translatedText: 'Hello world',
        detectedSourceLang: 'zh-CN',
      });

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api-free.deepl.com/v2/translate');
      expect(init?.headers).toMatchObject({
        Authorization: 'DeepL-Auth-Key my-key:fx',
      });
      const sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(sentBody).toEqual({
        text: ['你好世界'],
        target_lang: 'EN-US',
      });
    });

    it('maps HTTP 456 to QUOTA_EXCEEDED', async () => {
      fetchMock.mockResolvedValueOnce(mockJsonResponse({ message: 'Quota exceeded' }, 456));

      await expect(
        deeplAdapter.translate({
          text: 'Hello',
          sourceLang: 'en',
          targetLang: 'de',
          credentials: { apiKey: 'my-key:fx' },
        }),
      ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED', status: 429 });
    });
  });

  describe('Google Translate', () => {
    it('translates with v2 REST API and normalizes detected language', async () => {
      fetchMock.mockResolvedValueOnce(
        mockJsonResponse({
          data: {
            translations: [
              {
                translatedText: 'Selamat pagi',
                detectedSourceLanguage: 'en',
              },
            ],
          },
        }),
      );

      const result = await googleAdapter.translate({
        text: 'Good morning',
        sourceLang: 'auto',
        targetLang: 'id',
        credentials: { apiKey: 'goog-key' },
      });

      expect(result).toEqual({
        translatedText: 'Selamat pagi',
        detectedSourceLang: 'en',
      });
      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toContain('translation.googleapis.com/language/translate/v2?key=goog-key');
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body).toEqual({
        q: 'Good morning',
        target: 'id',
        format: 'text',
      });
    });
  });

  describe('LLM adapters (OpenAI & Gemini)', () => {
    it('parses both raw JSON and markdown-fenced JSON responses', () => {
      expect(
        parseLlmJson('openai', '{"translatedText":"Halo","detectedSourceLang":"en"}', 'auto'),
      ).toEqual({
        translatedText: 'Halo',
        detectedSourceLang: 'en',
      });

      expect(
        parseLlmJson(
          'gemini',
          '```json\n{"translatedText":"こんにちは","detectedSourceLang":"EN-US"}\n```',
          'auto',
        ),
      ).toEqual({
        translatedText: 'こんにちは',
        detectedSourceLang: 'en',
      });
    });

    it('calls OpenAI Chat Completions with json_object response format', async () => {
      fetchMock.mockResolvedValueOnce(
        mockJsonResponse({
          choices: [
            {
              message: {
                content: '{"translatedText":"Halo dunia","detectedSourceLang":"en"}',
              },
            },
          ],
        }),
      );

      const result = await openaiAdapter.translate({
        text: 'Hello world',
        sourceLang: 'auto',
        targetLang: 'id',
        credentials: { apiKey: 'sk-test', model: 'gpt-4o-mini' },
      });

      expect(result).toEqual({
        translatedText: 'Halo dunia',
        detectedSourceLang: 'en',
      });
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.openai.com/v1/chat/completions',
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer sk-test',
          }),
        }),
      );
    });

    it('calls Gemini GenerateContent with JSON MIME type', async () => {
      fetchMock.mockResolvedValueOnce(
        mockJsonResponse({
          candidates: [
            {
              content: {
                parts: [{ text: '{"translatedText":"Bonjour","detectedSourceLang":"en"}' }],
              },
            },
          ],
        }),
      );

      const result = await geminiAdapter.translate({
        text: 'Hello',
        sourceLang: 'auto',
        targetLang: 'fr',
        credentials: { apiKey: 'gem-key', model: 'gemini-2.5-flash' },
      });

      expect(result).toEqual({
        translatedText: 'Bonjour',
        detectedSourceLang: 'en',
      });
      expect(String(fetchMock.mock.calls[0][0])).toContain(
        'models/gemini-2.5-flash:generateContent?key=gem-key',
      );
    });

    it('throws UPSTREAM_ERROR when LLM returns non-JSON text', () => {
      expect(() => parseLlmJson('openai', 'Sure! Here is the translation: Halo', 'en')).toThrow(
        ProviderError,
      );
    });
  });

  describe('Custom API (OpenAI-compatible)', () => {
    it('normalizes base URLs and preserves full endpoints and query strings', () => {
      expect(resolveCustomChatCompletionsUrl('http://localhost:11434')).toBe(
        'http://localhost:11434/v1/chat/completions',
      );
      expect(resolveCustomChatCompletionsUrl('http://localhost:11434/')).toBe(
        'http://localhost:11434/v1/chat/completions',
      );
      expect(resolveCustomChatCompletionsUrl('http://localhost:11434/v1')).toBe(
        'http://localhost:11434/v1/chat/completions',
      );
      expect(resolveCustomChatCompletionsUrl('https://openrouter.ai/api/v1///')).toBe(
        'https://openrouter.ai/api/v1/chat/completions',
      );
      expect(resolveCustomChatCompletionsUrl('https://open.bigmodel.cn/api/paas/v4')).toBe(
        'https://open.bigmodel.cn/api/paas/v4/chat/completions',
      );
      expect(
        resolveCustomChatCompletionsUrl(
          'https://example.openai.azure.com/openai/deployments/gpt4/chat/completions?api-version=2024-10-21',
        ),
      ).toBe(
        'https://example.openai.azure.com/openai/deployments/gpt4/chat/completions?api-version=2024-10-21',
      );
    });

    it('rejects missing or non-HTTP URLs', () => {
      expect(() => resolveCustomChatCompletionsUrl('')).toThrow(ProviderError);
      expect(() => resolveCustomChatCompletionsUrl('file:///etc/passwd')).toThrow(ProviderError);
      expect(() => resolveCustomChatCompletionsUrl('not-a-url')).toThrow(ProviderError);
    });

    it('translates without an API key or model when targeting a local server', async () => {
      fetchMock.mockResolvedValueOnce(
        mockJsonResponse({
          choices: [
            {
              message: {
                content: '{"translatedText":"Selamat pagi","detectedSourceLang":"en"}',
              },
            },
          ],
        }),
      );

      const result = await customAdapter.translate({
        text: 'Good morning',
        sourceLang: 'auto',
        targetLang: 'id',
        credentials: { baseUrl: 'http://localhost:11434' },
      });

      expect(result).toEqual({
        translatedText: 'Selamat pagi',
        detectedSourceLang: 'en',
      });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('http://localhost:11434/v1/chat/completions');
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBeUndefined();
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body.model).toBeUndefined();
      expect(body.response_format).toEqual({ type: 'json_object' });
    });

    it('uses env vars and retries once without response_format when unsupported', async () => {
      process.env.CUSTOM_API_BASE_URL = 'https://proxy.example.com/v1';
      process.env.CUSTOM_API_KEY = 'custom-secret';
      process.env.CUSTOM_API_MODEL = 'llama-3.3-70b';

      fetchMock
        .mockResolvedValueOnce(
          mockJsonResponse(
            { error: { message: 'Parameter response_format json_object is not supported' } },
            400,
          ),
        )
        .mockResolvedValueOnce(
          mockJsonResponse({
            choices: [
              {
                message: {
                  content: '{"translatedText":"Bonjour"}',
                },
              },
            ],
          }),
        );

      const result = await customAdapter.translate({
        text: 'Hello',
        sourceLang: 'en',
        targetLang: 'fr',
        credentials: {},
      });

      expect(result).toEqual({
        translatedText: 'Bonjour',
        detectedSourceLang: undefined,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const [firstUrl, firstInit] = fetchMock.mock.calls[0];
      expect(firstUrl).toBe('https://proxy.example.com/v1/chat/completions');
      expect((firstInit?.headers as Record<string, string>).Authorization).toBe(
        'Bearer custom-secret',
      );
      const firstBody = JSON.parse(String(firstInit?.body)) as Record<string, unknown>;
      expect(firstBody.model).toBe('llama-3.3-70b');
      expect(firstBody.response_format).toEqual({ type: 'json_object' });

      const secondBody = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)) as Record<
        string,
        unknown
      >;
      expect(secondBody.response_format).toBeUndefined();
    });

    it('maps HTTP 401 to INVALID_API_KEY', async () => {
      fetchMock.mockResolvedValueOnce(
        mockJsonResponse({ error: { message: 'Invalid token' } }, 401),
      );

      await expect(
        customAdapter.translate({
          text: 'Hello',
          sourceLang: 'en',
          targetLang: 'id',
          credentials: {
            baseUrl: 'https://openrouter.ai/api/v1',
            apiKey: 'bad-key',
          },
        }),
      ).rejects.toMatchObject({
        code: 'INVALID_API_KEY',
        status: 401,
      });
    });

    it('reports readiness and badges accurately based on baseUrl and envConfigured', () => {
      const baseMeta: ProviderStatus = {
        id: 'custom',
        name: 'Custom API',
        shortName: 'Custom API',
        description: 'OpenAI-compatible endpoint',
        requiresKey: false,
        envConfigured: false,
        maxChars: 5000,
        supportsBaseUrl: true,
        supportsModel: true,
        docsUrl: 'https://platform.openai.com/docs/api-reference/chat',
      };

      expect(isProviderReady(baseMeta, {})).toBe(false);
      expect(getProviderBadge(baseMeta, {})).toEqual({ label: 'URL needed', tone: 'missing' });

      expect(isProviderReady(baseMeta, { custom: { apiKey: 'sk-only' } })).toBe(false);
      expect(getProviderBadge(baseMeta, { custom: { apiKey: 'sk-only' } })).toEqual({
        label: 'URL needed',
        tone: 'missing',
      });

      expect(isProviderReady(baseMeta, { custom: { baseUrl: 'http://localhost:11434/v1' } })).toBe(
        true,
      );
      expect(getProviderBadge(baseMeta, { custom: { baseUrl: 'http://localhost:11434/v1' } })).toEqual(
        { label: 'Custom URL', tone: 'custom' },
      );

      const envMeta: ProviderStatus = { ...baseMeta, envConfigured: true };
      expect(isProviderReady(envMeta, {})).toBe(true);
      expect(getProviderBadge(envMeta, {})).toEqual({ label: 'Env ready', tone: 'ready' });
      expect(getProviderBadge(envMeta, { custom: { apiKey: 'override' } })).toEqual({
        label: 'Custom key',
        tone: 'custom',
      });
    });

    it('detects direct /translate REST endpoints and ngrok hosts', () => {
      expect(resolveCustomEndpoint('https://demo.ngrok-free.app/translate///')).toEqual({
        mode: 'translate',
        endpoint: 'https://demo.ngrok-free.app/translate',
        isNgrok: true,
      });
      expect(resolveCustomEndpoint('https://api.example.com/translate?foo=1')).toEqual({
        mode: 'translate',
        endpoint: 'https://api.example.com/translate?foo=1',
        isNgrok: false,
      });
      expect(resolveCustomEndpoint('http://localhost:11434')).toEqual({
        mode: 'openai',
        endpoint: 'http://localhost:11434/v1/chat/completions',
      });
    });

    it('calls direct /translate endpoints with X-API-Key, local auto-detect, and snake_case response', async () => {
      fetchMock.mockResolvedValueOnce(
        mockJsonResponse({
          translated_text: 'Halo.',
          source_lang: 'en',
          target_lang: 'id',
          model: 'translategemma-test',
        }),
      );

      const result = await customAdapter.translate({
        text: 'Good morning, how are you doing today?',
        sourceLang: 'auto',
        targetLang: 'id',
        credentials: {
          baseUrl: 'https://demo.ngrok-free.app/translate',
          apiKey: 'test-x-api-key',
        },
      });

      expect(result).toEqual({
        translatedText: 'Halo.',
        detectedSourceLang: 'en',
      });

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://demo.ngrok-free.app/translate');
      const headers = init?.headers as Record<string, string>;
      expect(headers['X-API-Key']).toBe('test-x-api-key');
      expect(headers['ngrok-skip-browser-warning']).toBe('1');
      expect(headers.Authorization).toBeUndefined();
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(body).toEqual({
        text: 'Good morning, how are you doing today?',
        source_lang: 'en',
        target_lang: 'id',
      });
    });

    it('short-circuits direct /translate when locally detected language matches target', async () => {
      const result = await customAdapter.translate({
        text: 'Good morning, how are you doing today?',
        sourceLang: 'auto',
        targetLang: 'en',
        credentials: { baseUrl: 'https://api.example.com/translate' },
      });

      expect(result).toEqual({
        translatedText: 'Good morning, how are you doing today?',
        detectedSourceLang: 'en',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('surfaces FastAPI detail strings and validation arrays from direct /translate errors', async () => {
      fetchMock
        .mockResolvedValueOnce(mockJsonResponse({ detail: 'Invalid API key' }, 401))
        .mockResolvedValueOnce(
          mockJsonResponse(
            {
              detail: [{ loc: ['body', 'text'], msg: 'Field required', type: 'missing' }],
            },
            422,
          ),
        );

      await expect(
        customAdapter.translate({
          text: 'Hello',
          sourceLang: 'en',
          targetLang: 'id',
          credentials: { baseUrl: 'https://api.example.com/translate', apiKey: 'bad' },
        }),
      ).rejects.toMatchObject({
        code: 'INVALID_API_KEY',
        status: 401,
        message: 'Custom API rejected the API key or denied access (Invalid API key).',
      });

      await expect(
        customAdapter.translate({
          text: 'Hello',
          sourceLang: 'en',
          targetLang: 'id',
          credentials: { baseUrl: 'https://api.example.com/translate' },
        }),
      ).rejects.toMatchObject({
        code: 'UPSTREAM_ERROR',
        status: 502,
        message: 'Custom API returned an error (HTTP 422) (Field required).',
      });
    });

    it('throws UPSTREAM_ERROR when direct /translate response omits translated text', async () => {
      fetchMock.mockResolvedValueOnce(mockJsonResponse({ ok: true }));

      await expect(
        customAdapter.translate({
          text: 'Hello',
          sourceLang: 'en',
          targetLang: 'id',
          credentials: { baseUrl: 'https://api.example.com/translate' },
        }),
      ).rejects.toMatchObject({
        code: 'UPSTREAM_ERROR',
        status: 502,
      });
    });
  });
});
