/** Codes that say "no language" or "several", which name no voice and no dictionary. */
const NO_LANGUAGE = new Set(["und", "mul", "mis", "zxx"]);

/**
 * The plain two-letter language, such as "en", or null when there is none. Books and
 * browsers write it in many ways: "en-US", "en_GB" (Android), "eng" (older EPUBs),
 * "deu-DEU-f00" (Firefox on Android). Compared as they are, none of those match.
 */
export function baseLanguage(language?: string | null): string | null {
  const code = (language ?? "").trim().toLowerCase().split(/[-_]/)[0] ?? "";
  if (!/^[a-z]{2,3}$/.test(code) || NO_LANGUAGE.has(code)) return null;
  try {
    // Turns three-letter codes into the two-letter ones: "eng" is "en", "tur" is "tr".
    return new Intl.Locale(code).language;
  } catch {
    return code;
  }
}
