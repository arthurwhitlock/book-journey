/**
 * Looks up a word in public dictionaries, straight from the browser.
 * Wiktionary first (it covers many languages, Turkish included), then
 * dictionaryapi.dev for English.
 */

export type WordSense = {
  partOfSpeech: string;
  definition: string;
  example?: string;
};

export type WordLookup = {
  word: string;
  language: string | null;
  senses: WordSense[];
  source: "Wiktionary" | "Free Dictionary" | null;
  sourceUrl: string | null;
};

const cache = new Map<string, Promise<WordLookup>>();

function plainText(html: string) {
  if (typeof window === "undefined") return html.replace(/<[^>]+>/g, "");
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Wiktionary puts style sheets inside some definitions; their rules are not text.
  doc.querySelectorAll("style, script").forEach((element) => element.remove());
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

function baseLanguage(language?: string | null) {
  return (language ?? "").toLowerCase().split(/[-_]/)[0] || null;
}

type WiktionaryEntry = {
  partOfSpeech?: string;
  language?: string;
  definitions?: { definition?: string; examples?: string[] }[];
};

async function fromWiktionary(word: string, language: string | null, signal: AbortSignal) {
  const response = await fetch(
    `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
    { signal, headers: { Accept: "application/json" } },
  );
  if (!response.ok) return null;
  const data = (await response.json()) as Record<string, WiktionaryEntry[]>;
  const languages = Object.keys(data);
  if (languages.length === 0) return null;
  const pick =
    (language && languages.includes(language) ? language : null) ??
    (languages.includes("en") ? "en" : languages[0]);
  const senses: WordSense[] = [];
  for (const entry of data[pick] ?? []) {
    for (const item of entry.definitions ?? []) {
      const definition = plainText(item.definition ?? "");
      if (!definition) continue;
      const example = item.examples?.[0] ? plainText(item.examples[0]) : undefined;
      senses.push({ partOfSpeech: entry.partOfSpeech ?? "", definition, example });
      if (senses.length >= 4) break;
    }
    if (senses.length >= 4) break;
  }
  if (senses.length === 0) return null;
  return {
    word,
    language: pick,
    senses,
    source: "Wiktionary" as const,
    sourceUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`,
  };
}

type FreeDictionaryEntry = {
  meanings?: {
    partOfSpeech?: string;
    definitions?: { definition?: string; example?: string }[];
  }[];
};

async function fromFreeDictionary(word: string, signal: AbortSignal) {
  const response = await fetch(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    { signal },
  );
  if (!response.ok) return null;
  const data = (await response.json()) as FreeDictionaryEntry[];
  const senses: WordSense[] = [];
  for (const entry of data) {
    for (const meaning of entry.meanings ?? []) {
      for (const item of meaning.definitions ?? []) {
        if (!item.definition) continue;
        senses.push({
          partOfSpeech: meaning.partOfSpeech ?? "",
          definition: item.definition,
          example: item.example,
        });
        if (senses.length >= 4) break;
      }
      if (senses.length >= 4) break;
    }
  }
  if (senses.length === 0) return null;
  return {
    word,
    language: "en",
    senses,
    source: "Free Dictionary" as const,
    sourceUrl: null,
  };
}

export function lookUpWord(rawWord: string, language?: string | null): Promise<WordLookup> {
  const word = rawWord.trim();
  const lang = baseLanguage(language);
  const key = `${lang ?? ""}:${word.toLowerCase()}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const promise = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const candidates = [word, word.toLowerCase()].filter(
        (value, index, list) => list.indexOf(value) === index,
      );
      for (const candidate of candidates) {
        const found = await fromWiktionary(candidate, lang, controller.signal).catch(() => null);
        if (found) return found;
      }
      if (!lang || lang === "en") {
        const found = await fromFreeDictionary(word.toLowerCase(), controller.signal).catch(() => null);
        if (found) return found;
      }
      return { word, language: lang, senses: [], source: null, sourceUrl: null };
    } finally {
      window.clearTimeout(timer);
    }
  })();

  cache.set(key, promise);
  // Don't keep a failed lookup forever; a retry may work.
  void promise.then((result) => {
    if (result.senses.length === 0) cache.delete(key);
  });
  return promise;
}
