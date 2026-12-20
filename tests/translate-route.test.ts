import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as getProviders } from '@/app/api/providers/route';
import { POST as translatePost } from '@/app/api/translate/route';

function makeRequest(body: unknown): Request {
  return new Request('http://localhost:3000/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('GET /api/providers', () => {
  const originalDeepL = process.env.DEEPL_API_KEY;
  const originalCustomUrl = process.env.CUSTOM_API_BASE_URL;
  const originalCustomKey = process.env.CUSTOM_API_KEY;

  beforeEach(() => {
    process.env.DEEPL_API_KEY = 'super-secret-value:fx';
    process.env.CUSTOM_API_BASE_URL = 'https://private-custom-host.example/v1';
    process.env.CUSTOM_API_KEY = 'super-secret-custom-key';
  });

  afterEach(() => {
    if (originalDeepL === undefined) {
      delete process.env.DEEPL_API_KEY;
    } else {
      process.env.DEEPL_API_KEY = originalDeepL;
    }
    if (originalCustomUrl === undefined) {
      delete process.env.CUSTOM_API_BASE_URL;
    } else {
      process.env.CUSTOM_API_BASE_URL = originalCustomUrl;
    }
    if (originalCustomKey === undefined) {
      delete process.env.CUSTOM_API_KEY;
    } else {
      process.env.CUSTOM_API_KEY = originalCustomKey;
    }
  });

  it('returns provider metadata and envConfigured flags without leaking secrets', async () => {
    const response = await getProviders();
    expect(response.status).toBe(200);

    const text = await response.text();
    expect(text).not.toContain('super-secret-value');
    expect(text).not.toContain('private-custom-host.example');
    expect(text).not.toContain('super-secret-custom-key');

    const json = JSON.parse(text) as {
      defaultProvider: string;
      providers: Array<{ id: string; envConfigured: boolean }>;
    };

    expect(json.providers).toHaveLength(7);
    expect(json.providers.find((p) => p.id === 'mymemory')?.envConfigured).toBe(true);
    expect(json.providers.find((p) => p.id === 'deepl')?.envConfigured).toBe(true);
    expect(json.providers.find((p) => p.id === 'custom')?.envConfigured).toBe(true);
  });
});

describe('POST /api/translate', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const originalDeepL = process.env.DEEPL_API_KEY;
  const originalCustomUrl = process.env.CUSTOM_API_BASE_URL;

  beforeEach(() => {
    delete process.env.DEEPL_API_KEY;
    delete process.env.CUSTOM_API_BASE_URL;
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    if (originalDeepL === undefined) {
      delete process.env.DEEPL_API_KEY;
    } else {
      process.env.DEEPL_API_KEY = originalDeepL;
    }
    if (originalCustomUrl === undefined) {
      delete process.env.CUSTOM_API_BASE_URL;
    } else {
      process.env.CUSTOM_API_BASE_URL = originalCustomUrl;
    }
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('rejects malformed JSON bodies', async () => {
    const response = await translatePost(makeRequest('{not-json'));
    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json.code).toBe('INVALID_REQUEST');
  });

  it('rejects unsupported providers and language codes', async () => {
    const badProvider = await translatePost(
      makeRequest({ text: 'Hi', sourceLang: 'en', targetLang: 'id', provider: 'unknown' }),
    );
    expect(badProvider.status).toBe(400);
    expect((await badProvider.json()).code).toBe('UNSUPPORTED_PROVIDER');

    const badTarget = await translatePost(
      makeRequest({ text: 'Hi', sourceLang: 'en', targetLang: 'auto', provider: 'mymemory' }),
    );
    expect(badTarget.status).toBe(400);
    expect((await badTarget.json()).code).toBe('UNSUPPORTED_LANGUAGE');
  });

  it('short-circuits empty text and same-language requests without calling upstream APIs', async () => {
    const emptyRes = await translatePost(
      makeRequest({ text: '   ', sourceLang: 'auto', targetLang: 'id', provider: 'mymemory' }),
    );
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toEqual({
      translatedText: '',
      provider: 'mymemory',
      latencyMs: 0,
    });

    const sameLangRes = await translatePost(
      makeRequest({ text: 'Hello', sourceLang: 'en', targetLang: 'en', provider: 'mymemory' }),
    );
    expect(sameLangRes.status).toBe(200);
    expect(await sameLangRes.json()).toEqual({
      translatedText: 'Hello',
      provider: 'mymemory',
      latencyMs: 0,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns 413 when text exceeds provider character limit', async () => {
    const response = await translatePost(
      makeRequest({
        text: 'a'.repeat(2501),
        sourceLang: 'en',
        targetLang: 'id',
        provider: 'mymemory',
      }),
    );
    expect(response.status).toBe(413);
    expect((await response.json()).code).toBe('TEXT_TOO_LONG');
  });

  it('returns 401 when a paid provider is called without an API key', async () => {
    const response = await translatePost(
      makeRequest({
        text: 'Hello',
        sourceLang: 'en',
        targetLang: 'id',
        provider: 'deepl',
      }),
    );
    expect(response.status).toBe(401);
    expect((await response.json()).code).toBe('MISSING_API_KEY');
  });

  it('returns translated text and latencyMs on success', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          responseStatus: 200,
          responseData: { translatedText: 'Halo' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const response = await translatePost(
      makeRequest({
        text: 'Hello',
        sourceLang: 'en',
        targetLang: 'id',
        provider: 'mymemory',
      }),
    );

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.translatedText).toBe('Halo');
    expect(json.provider).toBe('mymemory');
    expect(typeof json.latencyMs).toBe('number');
  });

  it('returns 400 when custom provider is called without an endpoint URL', async () => {
    const response = await translatePost(
      makeRequest({
        text: 'Hello',
        sourceLang: 'en',
        targetLang: 'id',
        provider: 'custom',
      }),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe('INVALID_REQUEST');
  });

  it('translates via custom OpenAI-compatible endpoint', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '{"translatedText":"Halo dunia","detectedSourceLang":"en"}',
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const response = await translatePost(
      makeRequest({
        text: 'Hello world',
        sourceLang: 'auto',
        targetLang: 'id',
        provider: 'custom',
        credentials: {
          baseUrl: 'http://localhost:11434/v1',
          model: 'llama3.2',
        },
      }),
    );

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.translatedText).toBe('Halo dunia');
    expect(json.detectedSourceLang).toBe('en');
    expect(json.provider).toBe('custom');
    expect(typeof json.latencyMs).toBe('number');
  });

  it('translates via custom direct /translate endpoint using X-API-Key', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          translated_text: 'Halo dunia.',
          source_lang: 'en',
          target_lang: 'id',
          model: 'translategemma-test',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const response = await translatePost(
      makeRequest({
        text: 'Hello world',
        sourceLang: 'en',
        targetLang: 'id',
        provider: 'custom',
        credentials: {
          baseUrl: 'https://demo.ngrok-free.app/translate',
          apiKey: 'secret-key',
        },
      }),
    );

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.translatedText).toBe('Halo dunia.');
    expect(json.provider).toBe('custom');
    expect(typeof json.latencyMs).toBe('number');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://demo.ngrok-free.app/translate');
    expect((init?.headers as Record<string, string>)['X-API-Key']).toBe('secret-key');
  });
});
