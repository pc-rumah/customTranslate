import { detect } from 'tinyld';
import { normalizeDetectedLang, toMyMemoryLang } from '../languages';
import {
  extractErrorMessage,
  mapHttpStatusToError,
  ProviderError,
  type TranslationAdapter,
} from './types';

const MYMEMORY_ENDPOINT = 'https://api.mymemory.translated.net/get';
const MAX_CHUNK_BYTES = 450;

interface MyMemoryResponse {
  responseData?: {
    translatedText?: string;
    match?: number;
  };
  quotaFinished?: boolean;
  responseStatus?: number | string;
  responseDetails?: string;
}

interface TextSegment {
  text: string;
  translate: boolean;
}

function byteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

function splitLongPieceByWords(piece: string, maxBytes: number): string[] {
  if (byteLength(piece) <= maxBytes) {
    return [piece];
  }

  const parts: string[] = [];
  const words = piece.split(/(\s+)/);
  let current = '';

  for (const word of words) {
    if (!word) continue;

    if (byteLength(word) > maxBytes) {
      if (current) {
        parts.push(current);
        current = '';
      }
      // Hard-split oversized token by Unicode code points.
      let slice = '';
      for (const char of word) {
        if (byteLength(slice + char) > maxBytes) {
          parts.push(slice);
          slice = char;
        } else {
          slice += char;
        }
      }
      if (slice) {
        current = slice;
      }
      continue;
    }

    if (byteLength(current + word) > maxBytes) {
      if (current) parts.push(current);
      current = word;
    } else {
      current += word;
    }
  }

  if (current) {
    parts.push(current);
  }

  return parts;
}

/**
 * Splits text into whitespace-preserving segments where each translatable
 * chunk stays under MyMemory's ~500-byte UTF-8 per-request query limit.
 */
export function splitTextIntoSegments(text: string, maxBytes = MAX_CHUNK_BYTES): TextSegment[] {
  const rawParts = text.split(/(\r?\n+)/);
  const segments: TextSegment[] = [];

  for (const part of rawParts) {
    if (!part) continue;

    if (/^[\r\n]+$/.test(part) || !part.trim()) {
      segments.push({ text: part, translate: false });
      continue;
    }

    if (byteLength(part) <= maxBytes) {
      segments.push({ text: part, translate: true });
      continue;
    }

    // Split on whitespace after sentence boundaries while capturing exact delimiters.
    const tokens = part.split(/(?<=[.!?。！？;；])(\s+)/);
    let buffer = '';
    let pendingSeparator = '';

    for (let idx = 0; idx < tokens.length; idx++) {
      const token = tokens[idx];
      if (!token) continue;

      if (idx % 2 === 1) {
        if (buffer) {
          pendingSeparator += token;
        } else {
          segments.push({ text: token, translate: false });
        }
        continue;
      }

      const candidate = buffer ? `${buffer}${pendingSeparator}${token}` : token;

      if (byteLength(candidate) <= maxBytes) {
        buffer = candidate;
        pendingSeparator = '';
        continue;
      }

      if (buffer) {
        segments.push({ text: buffer, translate: true });
        buffer = '';
      }
      if (pendingSeparator) {
        segments.push({ text: pendingSeparator, translate: false });
        pendingSeparator = '';
      }

      const subParts = splitLongPieceByWords(token, maxBytes);
      if (subParts.length === 1) {
        buffer = subParts[0];
      } else {
        for (let i = 0; i < subParts.length; i++) {
          const piece = subParts[i];
          if (!piece.trim()) {
            segments.push({ text: piece, translate: false });
          } else {
            segments.push({ text: piece, translate: true });
          }
        }
      }
    }

    if (buffer) {
      segments.push({ text: buffer, translate: true });
    }
    if (pendingSeparator) {
      segments.push({ text: pendingSeparator, translate: false });
    }
  }

  return segments;
}

function detectByUnicodeScript(text: string): string | undefined {
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\uac00-\ud7af\u1100-\u11ff]/.test(text)) return 'ko';
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh-CN';
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
  if (/[\u0600-\u06ff]/.test(text)) return 'ar';
  if (/[\u0590-\u05ff]/.test(text)) return 'he';
  if (/[\u0400-\u04ff]/.test(text)) return 'ru';
  if (/[\u0370-\u03ff]/.test(text)) return 'el';
  if (/[\u0900-\u097f]/.test(text)) return 'hi';
  if (/[\u0980-\u09ff]/.test(text)) return 'bn';
  return undefined;
}

export function detectLanguageLocally(text: string, fallbackLang = 'en'): string {
  const sample = text.trim().slice(0, 1000);
  if (!sample) return fallbackLang;

  const detected = detect(sample);
  if (detected) {
    return normalizeDetectedLang(detected);
  }

  return detectByUnicodeScript(sample) ?? fallbackLang;
}

async function translateChunk(
  chunk: string,
  sourceCode: string,
  targetCode: string,
  apiKey?: string,
  signal?: AbortSignal,
): Promise<string> {
  const params = new URLSearchParams({
    q: chunk,
    langpair: `${toMyMemoryLang(sourceCode)}|${toMyMemoryLang(targetCode)}`,
  });

  if (apiKey) {
    params.set('key', apiKey);
  }

  const response = await fetch(`${MYMEMORY_ENDPOINT}?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  const data = (await response.json().catch(() => null)) as MyMemoryResponse | null;

  if (!response.ok) {
    throw mapHttpStatusToError(
      'mymemory',
      'MyMemory',
      response.status,
      extractErrorMessage(data),
    );
  }

  const logicalStatus = Number(data?.responseStatus ?? 200);
  const details = data?.responseDetails?.trim();

  if (data?.quotaFinished || logicalStatus === 429) {
    throw new ProviderError(
      'mymemory',
      'QUOTA_EXCEEDED',
      details || 'MyMemory daily free translation quota reached. Try another provider or add an API key.',
      429,
    );
  }

  if (logicalStatus >= 400) {
    throw mapHttpStatusToError('mymemory', 'MyMemory', logicalStatus, details);
  }

  const translated = data?.responseData?.translatedText;
  if (typeof translated !== 'string') {
    throw new ProviderError(
      'mymemory',
      'UPSTREAM_ERROR',
      details || 'MyMemory returned an unexpected response.',
      502,
    );
  }

  if (/^MYMEMORY WARNING:/i.test(translated.trim())) {
    throw new ProviderError('mymemory', 'QUOTA_EXCEEDED', translated.trim(), 429);
  }

  return translated;
}

export const myMemoryAdapter: TranslationAdapter = {
  id: 'mymemory',
  name: 'MyMemory (Free)',
  shortName: 'MyMemory',
  description: 'Ready out-of-the-box with no API key. Uses local language detection for auto-detect.',
  requiresKey: false,
  maxChars: 2500,
  docsUrl: 'https://mymemory.translated.net/doc/spec.php',
  isEnvConfigured: () => true,

  async translate({ text, sourceLang, targetLang, credentials, signal }) {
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

    const segments = splitTextIntoSegments(text);
    const apiKey = credentials.apiKey?.trim() || process.env.MYMEMORY_API_KEY?.trim();
    const outputParts: string[] = [];

    for (const segment of segments) {
      if (!segment.translate) {
        outputParts.push(segment.text);
        continue;
      }

      const translated = await translateChunk(
        segment.text,
        resolvedSource,
        targetLang,
        apiKey,
        signal,
      );
      outputParts.push(translated);
    }

    return {
      translatedText: outputParts.join(''),
      detectedSourceLang: sourceLang === 'auto' ? resolvedSource : undefined,
    };
  },
};
