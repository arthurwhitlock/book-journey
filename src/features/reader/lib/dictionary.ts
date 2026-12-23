import { baseLanguage } from "./language";
import { type WordPlace, wordRole, type WordRole } from "./wordRole";
import { cluesFrom, cluesShared, hintScore, rankSenses, type RankedSense } from "./wordSense";

/**
 * Looks up a word in public dictionaries, straight from the browser.
 * Wiktionary first (it covers many languages, Turkish included), then
 * dictionaryapi.dev for English. Only the word is sent, never its sentence.
 */

export type WordSense = {
  partOfSpeech: string;
  definition: string;
  example?: string;
  /** What the meaning belongs to when that isn't the word itself: "go" for "went", or "get along". */
  of?: string;
  /** How the word comes from `of`, such as "simple past of go". */
  form?: string;
  /** "In a sulky manner" says little without what "sulky" means. */
  explains?: { word: string; definition: string };
};

export type WordLookup = {
  word: string;
  language: string | null;
  /** The one that fits the sentence best comes first. */
  senses: WordSense[];
  source: "Wiktionary" | "Free Dictionary" | null;
  sourceUrl: string | null;
};

/** How many meanings the word card lists. */
const MAX_SENSES = 12;

type Sense = RankedSense & Pick<WordSense, "of" | "form"> & { formOf?: string };
/** One dictionary page: the meanings of a spelling, by language. */
type Page = Map<string, Sense[]>;

const pages = new Map<string, Promise<Page | null>>();

type WiktionaryEntry = {
  partOfSpeech?: string;
  definitions?: { definition?: string; examples?: string[] }[];
};

function readHtml(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Wiktionary puts style sheets inside some definitions; their rules are not text. A meaning
  // with finer ones under it repeats them in a list, and they come on their own as well.
  doc.querySelectorAll("style, script, ol, ul, dl").forEach((element) => element.remove());
  return {
    text: (doc.body.textContent ?? "")
      .replace(/\s+/g, " ")
      .trim()
      // Notes on grammar, such as "[with with]", mean nothing to somebody reading a book.
      .replace(/^\[[^\]]*\]\s*/, "")
      .replace(/:$/, ""),
    /** "simple past of go" has a link to the page with the real meaning. */
    formOf: doc.querySelector(".form-of-definition-link a")?.textContent?.trim() || undefined,
  };
}

const UNUSUAL =
  /^(?:obsolete|archaic|dated|eye dialect|pronunciation|nonstandard|misspelling|alternative|rare|clipping|ellipsis|initialism|abbreviation|a botanical plant name author)\b/i;
/** Phrases that can also be read word by word, as "went over to find out", say so on their page. */
const LITERAL = /^Used other than figuratively/i;

function readPage(data: Record<string, WiktionaryEntry[]>): Page {
  const page: Page = new Map();
  for (const [language, entries] of Object.entries(data)) {
    const senses: Sense[] = [];
    const seen = new Map<string, number>();
    for (const entry of entries) {
      const partOfSpeech = entry.partOfSpeech ?? "";
      // The same kind of word listed again is another word that is spelled alike.
      const number = seen.get(partOfSpeech) ?? 0;
      seen.set(partOfSpeech, number + 1);
      let order = 0;
      for (const item of entry.definitions ?? []) {
        const { text, formOf } = readHtml(item.definition ?? "");
        if (!text) continue;
        senses.push({
          partOfSpeech,
          definition: text,
          examples: (item.examples ?? []).map((example) => readHtml(example).text).filter(Boolean),
          entry: number,
          order,
          formOf,
          unusual: UNUSUAL.test(text) || partOfSpeech === "Symbol",
        });
        order += 1;
      }
    }
    if (senses.length > 0) page.set(language, senses);
  }
  return page;
}

/** A dictionary page, or null when there is none. */
function openPage(title: string, signal: AbortSignal): Promise<Page | null> {
  const cached = pages.get(title);
  if (cached) return cached;
  const promise = (async () => {
    const ask = () =>
      fetch(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(title)}`, {
        signal,
        headers: { Accept: "application/json" },
      });
    let response = await ask();
    if (response.status === 429 || response.status >= 500) {
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      response = await ask();
    }
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("The dictionary didn't answer.");
    return readPage((await response.json()) as Record<string, WiktionaryEntry[]>);
  })();
  pages.set(title, promise);
  // Don't keep a failed lookup forever; a retry may work.
  promise.catch(() => pages.delete(title));
  return promise;
}

/** The ways a word from a book can be spelled in a dictionary, the likeliest first. */
export function spellings(
  word: string,
  place: WordPlace | undefined,
  role: WordRole | null,
  language: string | null,
): string[] {
  const plain = word.replace(/’/g, "'");
  const lower = language ? plain.toLocaleLowerCase(language) : plain.toLowerCase();
  const startsSentence = !place || /(?:^|[.!?…]["”’')\]]*\s+|["“‘(\[]\s*)$/.test(place.before);
  const shouted = plain.length > 1 && plain === plain.toUpperCase();
  // In English a capital means a name, unless the word only starts a sentence.
  const list = role && !role.isName && (startsSentence || shouted) ? [lower, plain] : [plain, lower];
  // "Dickie's" has no page of its own.
  return [...new Set([...list, ...list.map((item) => item.replace(/'s?$/, ""))])].filter(Boolean);
}

/** Replaces "simple past of go" by what "go" means. */
async function followForms(
  title: string,
  senses: Sense[],
  language: string,
  kinds: string[],
  signal: AbortSignal,
): Promise<Sense[]> {
  const forms = senses.filter((sense) => sense.formOf && sense.formOf !== title);
  // The forms of the right kind first: "left" comes from "leave" when it is a verb.
  forms.sort((a, b) => Number(kinds.includes(b.partOfSpeech)) - Number(kinds.includes(a.partOfSpeech)));
  const bases = [...new Set(forms.map((sense) => sense.formOf!))].slice(0, 2);
  const found = new Map(
    await Promise.all(
      bases.map(async (base) => [base, (await openPage(base, signal).catch(() => null))?.get(language) ?? []] as const),
    ),
  );
  /** Meanings already listed under an earlier form. */
  const used = new Set<Sense>();
  return senses.flatMap((sense) => {
    const all = (found.get(sense.formOf ?? "") ?? []).filter(
      (item) => item.partOfSpeech === sense.partOfSpeech && !item.formOf,
    );
    if (all.length === 0) return [sense];
    // "tears" is the plural of two words; the page says which in quotes: (“liquid from the eyes”).
    const hint = /“([^”]+)”/.exec(sense.definition)?.[1] ?? "";
    const fit = new Map(all.map((item) => [item, hintScore(item.definition, hint)]));
    const best = Math.max(...fit.values());
    const entries = new Set(all.filter((item) => fit.get(item) === best).map((item) => item.entry));
    const meanings = all.filter((item) => !used.has(item) && (best === 0 || entries.has(item.entry)));
    meanings.forEach((item) => used.add(item));
    // The hint names the main meaning, so what it fits comes before the page's own order.
    if (best > 0) meanings.sort((a, b) => fit.get(b)! - fit.get(a)!);
    // Only things that can be counted have a plural: lamps, not light itself.
    const isPlural = /^plural of/i.test(sense.definition);
    const line = forms.filter((item) => item.partOfSpeech === sense.partOfSpeech).indexOf(sense);
    return meanings.map((item, order) => ({
      ...item,
      order: best > 0 ? order : item.order,
      entry: best > 0 ? line : item.entry,
      hint: fit.get(item)! + (isPlural && /^(?:an?|one|any)\b/i.test(item.definition) ? 0.7 : 0),
      of: sense.formOf,
      form: sense.definition.replace(/\s*\(“.*$/, "").replace(/\.$/, ""),
      unusual: item.unusual || sense.unusual,
    }));
  });
}

function toSense(sense: Sense): WordSense {
  const { partOfSpeech, definition, examples, of, form } = sense;
  return { partOfSpeech, definition, example: examples[0], of, form };
}

const BOOK_NAME: WordSense = { partOfSpeech: "Name", definition: "Most likely a name in this book." };

async function fromWiktionary(
  titles: string[],
  language: string | null,
  role: WordRole | null,
  clues: ReadonlyMap<string, number>,
  signal: AbortSignal,
) {
  const kinds = role?.kinds ?? [];
  const opened = await Promise.all(titles.map((title) => openPage(title, signal).catch(() => null)));
  // The book's own language on any spelling comes before another language on the first one:
  // "Die" at the start of a sentence is not the German article.
  let index = language ? opened.findIndex((page) => page?.has(language)) : -1;
  let pick = language;
  if (index < 0) {
    index = opened.findIndex((page) => page && page.size > 0);
    const page = opened[index];
    if (!page) return null;
    pick = page.has("en") ? "en" : [...page.keys()][0]!;
  }
  const title = titles[index]!;
  const own = await followForms(title, opened[index]!.get(pick!)!, pick!, kinds, signal);
  const senses = rankSenses(own, kinds, clues).map(toSense);

  // A character's name has no page, but a common word can be spelled like it.
  if (role?.isName && pick === "en" && title === title.toLowerCase()) {
    senses.unshift(BOOK_NAME);
  }

  if (role?.phrase && pick === "en") {
    const { verb, particle, sure } = role.phrase;
    // "gotten" has no known base form, but its page says "past participle of get".
    const base = own.find((sense) => sense.partOfSpeech === "Verb" && sense.of)?.of;
    for (const phrase of new Set([`${verb} ${particle}`, `${base ?? verb} ${particle}`])) {
      const page = (await openPage(phrase, signal).catch(() => null))?.get("en")?.filter((item) => item.partOfSpeech === "Verb");
      const meanings = page?.filter((item) => !item.formOf && !LITERAL.test(item.definition)) ?? [];
      if (meanings.length === 0) continue;
      const ranked = rankSenses(meanings, ["Verb"], clues).slice(0, 3);
      const fits = sure && (meanings.length === page!.length || cluesShared(ranked[0]!, clues) > 0);
      senses.splice(fits ? 0 : 1, 0, ...ranked.map((sense) => ({ ...toSense(sense), of: phrase })));
      break;
    }
  }

  const first = senses[0];
  const manner = first && /^In an? ([\p{L}-]+) (?:manner|way|fashion)\b/u.exec(first.definition)?.[1];
  if (manner) {
    const base = (await openPage(manner, signal).catch(() => null))?.get(pick!)?.filter((item) => !item.formOf);
    const meaning = base && rankSenses(base, ["Adjective"], clues)[0];
    if (meaning) first.explains = { word: manner, definition: meaning.definition };
  }

  return {
    language: pick,
    senses: senses.slice(0, MAX_SENSES),
    source: "Wiktionary" as const,
    sourceUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(title)}`,
  };
}

type FreeDictionaryEntry = {
  meanings?: {
    partOfSpeech?: string;
    definitions?: { definition?: string; example?: string }[];
  }[];
};

async function fromFreeDictionary(
  word: string,
  role: WordRole | null,
  clues: ReadonlyMap<string, number>,
  signal: AbortSignal,
) {
  const response = await fetch(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    { signal },
  );
  if (!response.ok) return null;
  const data = (await response.json()) as FreeDictionaryEntry[];
  const senses: Sense[] = data.flatMap((entry, number) =>
    (entry.meanings ?? []).flatMap((meaning) => {
      const kind = meaning.partOfSpeech ?? "";
      return (meaning.definitions ?? []).flatMap((item, order) =>
        item.definition
          ? {
              partOfSpeech: kind.charAt(0).toUpperCase() + kind.slice(1),
              definition: item.definition,
              examples: item.example ? [item.example] : [],
              entry: number,
              order,
            }
          : [],
      );
    }),
  );
  if (senses.length === 0) return null;
  return {
    language: "en",
    senses: rankSenses(senses, role?.kinds ?? [], clues).slice(0, MAX_SENSES).map(toSense),
    source: "Free Dictionary" as const,
    sourceUrl: null,
  };
}

/** What a word means. With the text around it, the meaning that fits there comes first. */
export async function lookUpWord(rawWord: string, language?: string | null, place?: WordPlace): Promise<WordLookup> {
  const word = rawWord.trim();
  const lang = baseLanguage(language);
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 8000);
  try {
    // A book that names no language is most often in English, and the check costs nothing.
    const role = place ? await wordRole(word, place, lang ?? "en") : null;
    const titles = spellings(word, place, role, lang);
    const clues = cluesFrom(place?.before.slice(-400) ?? "", place?.after.slice(0, 400) ?? "", titles);
    const found =
      (await fromWiktionary(titles, lang, role, clues, controller.signal).catch(() => null)) ??
      (!lang || lang === "en"
        ? await fromFreeDictionary(word.toLowerCase(), role, clues, controller.signal).catch(() => null)
        : null);
    if (found) return { word, ...found };
    return { word, language: lang, senses: role?.isName ? [BOOK_NAME] : [], source: null, sourceUrl: null };
  } finally {
    window.clearTimeout(timer);
  }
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
