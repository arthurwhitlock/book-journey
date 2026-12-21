import { baseLanguage } from "./language";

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

/** A recorded pronunciation. `accent` is "US", "UK" and so on, or null when the file doesn't say. */
export type WordSound = { accent: string | null; url: string };

export type WordPronunciation = {
  /** The word written in the phonetic alphabet, such as /həˈləʊ/. */
  ipa: string | null;
  sounds: WordSound[];
};

const ACCENTS: Record<string, string> = {
  us: "US",
  uk: "UK",
  gb: "UK",
  au: "Australia",
  ca: "Canada",
  ie: "Ireland",
  nz: "New Zealand",
  sc: "Scotland",
  in: "India",
};

/** dictionaryapi.dev names its files like "hello-uk.mp3"; the ending says the accent. */
function accentOf(url: string) {
  const match = /-([a-z]{2})(?:-\d+)?\.(?:mp3|ogg|wav)$/i.exec(url);
  return match ? (ACCENTS[match[1].toLowerCase()] ?? null) : null;
}

type PhoneticsEntry = {
  phonetic?: string;
  phonetics?: { text?: string; audio?: string }[];
};

const soundCache = new Map<string, Promise<WordPronunciation>>();

async function pronunciationFromFreeDictionary(word: string, signal: AbortSignal): Promise<WordPronunciation | null> {
  const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, {
    signal,
  });
  if (!response.ok) return null;
  const data = (await response.json()) as PhoneticsEntry[];
  let ipa: string | null = null;
  const sounds: WordSound[] = [];
  for (const entry of data) {
    ipa ??= entry.phonetic?.trim() || null;
    for (const item of entry.phonetics ?? []) {
      ipa ??= item.text?.trim() || null;
      const url = item.audio?.trim();
      if (!url || !/^https:\/\//.test(url)) continue;
      sounds.push({ accent: accentOf(url), url });
    }
  }
  return { ipa, sounds };
}

type WiktionaryFile = {
  title?: string;
  videoinfo?: { url?: string; derivatives?: { src?: string; type?: string }[] }[];
};

/**
 * The language and accent in a Wiktionary sound file's name, such as
 * "File:En-us-hello.ogg" or "File:LL-Q256 (tur)-Someone-merhaba.wav".
 */
export function soundFileInfo(title: string): { language: string | null; accent: string | null } {
  const name = title.replace(/^[^:]+:/, "");
  const lingua = /^LL-Q\d+ \(([a-z]{3})\)-/i.exec(name);
  if (lingua) return { language: baseLanguage(lingua[1]), accent: null };
  const plain = /^([a-z]{2,3})-(?:([a-z]{2})-)?/i.exec(name);
  if (!plain) return { language: null, accent: null };
  return { language: baseLanguage(plain[1]), accent: ACCENTS[plain[2]?.toLowerCase() ?? ""] ?? null };
}

/** Recordings on the word's Wiktionary page, which has them for many languages. */
async function soundsFromWiktionary(word: string, language: string, signal: AbortSignal): Promise<WordSound[]> {
  const query = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    origin: "*",
    titles: word,
    generator: "images",
    gimlimit: "100",
    prop: "videoinfo",
    viprop: "url|derivatives",
  });
  const response = await fetch(`https://en.wiktionary.org/w/api.php?${query}`, { signal });
  if (!response.ok) return [];
  const data = (await response.json()) as { query?: { pages?: WiktionaryFile[] } };
  const sounds: WordSound[] = [];
  for (const file of data.query?.pages ?? []) {
    const title = file.title ?? "";
    if (!/\.(?:ogg|oga|opus|wav|mp3|flac)$/i.test(title)) continue;
    // A page covers every language that has the word, and other forms of it.
    if (!title.toLowerCase().includes(word.toLowerCase())) continue;
    const { language: spoken, accent } = soundFileInfo(title);
    if (spoken !== language) continue;
    const info = file.videoinfo?.[0];
    // The MP3 copy plays everywhere; older Safari can't play the Ogg original.
    const url = info?.derivatives?.find((item) => item.type?.startsWith("audio/mpeg"))?.src ?? info?.url;
    if (url && /^https:\/\//.test(url)) sounds.push({ accent, url });
  }
  return sounds;
}

/**
 * Recorded pronunciations and the phonetic spelling. Wiktionary's recordings come first:
 * dictionaryapi.dev has English ones too, but its sound files are often unreachable.
 */
export function lookUpPronunciation(rawWord: string, language?: string | null): Promise<WordPronunciation> {
  const word = rawWord.trim();
  const lang = baseLanguage(language) ?? "en";
  if (!word) return Promise.resolve({ ipa: null, sounds: [] });
  const key = `${lang}:${word.toLowerCase()}`;
  const cached = soundCache.get(key);
  if (cached) return cached;

  const promise = (async (): Promise<WordPronunciation> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      // Page names keep their capitals, and a word that starts a sentence has one.
      const titles = [...new Set([word.toLocaleLowerCase(lang), word])];
      const [english, ...pages] = await Promise.all([
        lang === "en" ? pronunciationFromFreeDictionary(word.toLowerCase(), controller.signal).catch(() => null) : null,
        ...titles.map((title) => soundsFromWiktionary(title, lang, controller.signal).catch((): WordSound[] => [])),
      ]);
      return { ipa: english?.ipa ?? null, sounds: [...pages.flat(), ...(english?.sounds ?? [])] };
    } finally {
      window.clearTimeout(timer);
    }
  })();

  soundCache.set(key, promise);
  void promise.then((result) => {
    if (!result.ipa && result.sounds.length === 0) soundCache.delete(key);
  });
  return promise;
}
