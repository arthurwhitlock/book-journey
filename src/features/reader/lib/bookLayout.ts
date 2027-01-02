/**
 * Makes a book's own layout follow the text size.
 *
 * Books are often styled for one fixed page: sizes in pixels, pictures and page numbers
 * placed at an exact spot, boxes with a fixed height. The reader changes the text size and
 * cuts the text into pages, so those pieces stayed behind: pictures ended up under the
 * words, and a chapter's printed page numbers piled up on top of one of its pages.
 *
 * This runs on a chapter before it is drawn. It never adds, moves or removes text, so
 * paragraph numbers and saved places stay the same.
 */

/** The text size, set on every chapter by the reader's page styles. */
export const TEXT_SCALE_VAR = "--bj-text-scale";

const LOOSE_ATTR = "data-bj-loose";
const LOOSE_PSEUDO_ATTR = "data-bj-loose-pseudo";
const GROW_ATTR = "data-bj-grow";
const SPACER_ATTR = "data-bj-spacer";
const HEIGHT_VAR = "--bj-height";
/** The printed page numbers a chapter kept, now small marks between its words. */
export const PAGE_MARKS = `[${LOOSE_ATTR}="mark"]`;

/** Goes with the reader's page styles; acts on what `fitBookLayout` marked. */
export const BOOK_LAYOUT_CSS = `
[${LOOSE_ATTR}], [${LOOSE_PSEUDO_ATTR}]::before, [${LOOSE_PSEUDO_ATTR}]::after { position: static !important; }
[${LOOSE_ATTR}="picture"] { display: block !important; float: none !important; margin: 0 auto 1em !important; }
[${LOOSE_ATTR}="alone"] { display: block !important; float: none !important; margin: 1em auto !important; }
[${LOOSE_ATTR}="caption"] { margin-left: auto !important; margin-right: auto !important; }
[${LOOSE_ATTR}="mark"] { font-size: 0.65em !important; vertical-align: super !important; opacity: 0.6; }
[${GROW_ATTR}] { height: auto !important; min-height: var(${HEIGHT_VAR}, 0); }
[${SPACER_ATTR}] { display: none !important; }
/* epub.js fits a picture to the page. In a narrower box it then lay over the words beside it. */
body img, body svg { max-width: 100% !important; }
`;

type Rule = { selectors: string[]; declarations: [name: string, value: string][] };

// Text that must not be read as CSS: comments, strings and addresses.
const OPAQUE = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\(\s*[^"')\s][^)]*\)/gi;
const LENGTH = /(^|[\s,(/:])([-+]?(?:\d+\.?\d*|\.\d+))(px|pt|pc|in|cm|mm|q|rem)(?![\w%-])/gi;
const NEGATIVE = /^-(\d+\.?\d*|\.\d+)(%|[a-z]+)$/i;
const FIXED_LENGTH = /^[\d.]+(px|pt|pc|in|cm|mm|q|rem)\b/i;
const PX_PER_UNIT: Record<string, number> = {
  px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6, rem: 16,
};
/** What browsers use for the size words, which don't follow the text around them either. */
const SIZE_WORDS: Record<string, number> = {
  "xx-small": 9, "x-small": 10, small: 13, medium: 16, large: 18, "x-large": 24, "xx-large": 32, "xxx-large": 48,
};
const TYPE_PROPERTY = /^(font|font-size|line-height|letter-spacing|word-spacing|text-indent|vertical-align)$/;
const BOX_PROPERTY =
  /^((min-|max-)?(width|height)|top|right|bottom|left|inset|(margin|padding)(-(top|right|bottom|left))?)$/;
/**
 * Small boxes and gaps belong to the letters (an initial, the room beside it) and grow with
 * them. Bigger ones belong to the page or to a picture, which keep their size.
 */
const MAX_LETTER_PX = 100;
/** Rules in here are style rules again; other @-rules (fonts, pages, animations) are left alone. */
const NESTED_AT_RULE = /^@(media|supports|layer|container|document|-moz-document|scope)\b/i;
const HTML_SELECTOR = /(^|[\s>+~|])(html|:root)$/i;

/** Hides comments, strings and addresses from `run`, and puts them back in its answer. */
function withoutOpaque(css: string, run: (plain: string) => string): string {
  const kept: string[] = [];
  const plain = css.replace(OPAQUE, (match) => {
    if (match.startsWith("/*")) return " ";
    kept.push(match);
    return `\uE001${kept.length - 1}\uE002`;
  });
  return run(plain).replace(/\uE001(\d+)\uE002/g, (_match, index: string) => kept[Number(index)] ?? "");
}

const scaled = (length: string) => `calc(${length} * var(${TEXT_SCALE_VAR}, 1))`;

/**
 * Pictures often reach into the book's own wide margin. The reader's pages have a narrow one,
 * so a slice of the picture showed on the page before or after. Keeps side margins on the page.
 */
function keepOnPage(name: string, value: string, floats: boolean): string {
  if (!/^margin(-left|-right)?$/.test(name) || value.includes("(")) return value;
  // In "margin: top right bottom left", every second value is a side.
  const side = name === "margin" ? 1 : 0;
  return value
    .split(/\s+/)
    .map((part, index) => {
      const share = NEGATIVE.exec(part);
      return share && index % 2 === side && (floats || share[2] === "%") ? "0" : part;
    })
    .join(" ");
}

/** One declaration's value with its fixed lengths made to follow the text size. */
function scaleValue(name: string, value: string): string {
  const isBox = BOX_PROPERTY.test(name);
  if (!isBox && !TYPE_PROPERTY.test(name)) return value;
  const size = name === "font-size" ? SIZE_WORDS[value.replace(/!.*$/, "").trim().toLowerCase()] : undefined;
  if (size) return `${scaled(`${size}px`)}${/!\s*important/i.test(value) ? " !important" : ""}`;
  return value.replace(LENGTH, (match, before: string, amount: string, unit: string) => {
    const px = Math.abs(Number(amount)) * (PX_PER_UNIT[unit.toLowerCase()] ?? 1);
    if (px === 0 || (isBox && px > MAX_LETTER_PX)) return match;
    return `${before}${scaled(amount + unit)}`;
  });
}

function parseDeclarations(body: string): Rule["declarations"] {
  return body.split(";").flatMap((part) => {
    const colon = part.indexOf(":");
    if (colon < 0) return [];
    const name = part.slice(0, colon).trim();
    const value = part.slice(colon + 1).trim();
    // Names of custom properties keep their case; all others don't have one.
    return name && value ? [[name.startsWith("--") ? name : name.toLowerCase(), value] as [string, string]] : [];
  });
}

function writeDeclarations(declarations: Rule["declarations"]): string {
  const names = new Set(declarations.map(([name]) => name));
  const floats = declarations.some(([name, value]) => name === "float" && /^(left|right)/i.test(value));
  const out: string[] = [];
  for (const [name, value] of declarations) {
    const next = scaleValue(name, keepOnPage(name, value, floats));
    // A box made for a wide page still has to fit on this one.
    if (name === "width" && FIXED_LENGTH.test(value) && !names.has("max-width")) out.push("max-width: 100%");
    if (name === "height") {
      out.push(`${HEIGHT_VAR}: ${/%|auto/i.test(value) ? "0px" : next.replace(/!\s*important/i, "").trim()}`);
    }
    out.push(`${name}: ${next}`);
  }
  return out.join("; ");
}

/** Splits a list of selectors at its own commas, not at those inside `:is(a, b)`. */
function splitSelectors(prelude: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of prelude) {
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  return [...parts, current].map((part) => part.trim()).filter(Boolean);
}

/** Where the block opened at `open` ends. A file that stops short ends its last block. */
function blockEnd(css: string, open: number): number {
  let depth = 0;
  for (let index = open; index < css.length; index += 1) {
    if (css[index] === "{") depth += 1;
    if (css[index] === "}" && (depth -= 1) === 0) return index;
  }
  return css.length;
}

function rewrite(css: string, rules: Rule[]): string {
  let out = "";
  let at = 0;
  while (at < css.length) {
    const open = css.indexOf("{", at);
    const semicolon = css.indexOf(";", at);
    if (semicolon >= 0 && (open < 0 || semicolon < open)) {
      // @import, @namespace, @charset, or a stray semicolon.
      out += css.slice(at, semicolon + 1);
      at = semicolon + 1;
      continue;
    }
    if (open < 0) return out + css.slice(at);
    const prelude = css.slice(at, open).trim();
    const end = blockEnd(css, open);
    const body = css.slice(open + 1, end);
    if (NESTED_AT_RULE.test(prelude)) {
      out += `\n${prelude} {${rewrite(body, rules)}\n}`;
    } else if (prelude.startsWith("@") || body.includes("{")) {
      out += `\n${prelude} {${body}}`;
    } else {
      const selectors = splitSelectors(prelude);
      const declarations = parseDeclarations(body);
      rules.push({ selectors, declarations });
      // The page's own base size stays: "rem" sizes count from it and are scaled themselves.
      const base = selectors.filter((selector) => HTML_SELECTOR.test(selector));
      const rest = selectors.filter((selector) => !HTML_SELECTOR.test(selector));
      if (base.length > 0) out += `\n${base.join(", ")} {${body}}`;
      if (rest.length > 0) out += `\n${rest.join(", ")} { ${writeDeclarations(declarations)} }`;
    }
    at = end + 1;
  }
  return out;
}

/** A stylesheet whose fixed sizes follow the text size, and the rules it holds. */
export function fitStylesheet(css: string): { css: string; rules: Rule[] } {
  const rules: Rule[] = [];
  const plain = css.replace(/^\uFEFF/, "").replace(/<!--|-->/g, " ");
  return { css: withoutOpaque(plain, (text) => rewrite(text, rules)), rules };
}

const PICTURE = "img, svg, picture, image, video, object";
const REPLACED = /^(img|svg|video|object|canvas|iframe|audio|hr|br|table|tbody|thead|tfoot|tr|td|th)$/i;
// "[Pg 12]", "12", "xiv", "p. 7a", or a few of them: printed page numbers.
const PAGE_NUMBERS = /^([\[({]?\s*(pg|pag|page|p|s)?\.?\s*(\d{1,4}[a-z]?|[ivxlcdm]{1,8})\s*[\])}]?\s*)+$/i;
/** Page numbers in here point to a page, as in a table of contents; they stay beside their line. */
const LISTS = "li, td, th, dt, dd, nav";

/** A box up to this wide holds an initial or an ornament, which stays in its line. */
const SMALL_BOX: Record<string, number> = { px: 120, pt: 90, in: 1.25, cm: 3.2, mm: 32, em: 8, rem: 8, "%": 25 };
/** A picture's box has no more text than a caption. */
const CAPTION_LETTERS = 400;

const hasText = (element: Element) => (element.textContent ?? "").trim().length > 0;
const isPicture = (element: Element) =>
  element.matches(PICTURE) || (!hasText(element) && element.querySelector(PICTURE) !== null);

/**
 * A picture the book sets beside its words. A narrow page leaves those words a strip of one or
 * two a line. And when the picture doesn't fit at the end of a page it goes to the next one,
 * but the words after it stay: then the page's words and its place in the book disagree.
 */
function standsBeside(element: Element, widths: Map<Element, string>) {
  const picture = element.matches(PICTURE) ? element : element.querySelector(PICTURE);
  if (!picture || (element.textContent ?? "").trim().length > CAPTION_LETTERS) return false;
  const width = widths.get(element) ?? widths.get(picture) ?? picture.getAttribute("width") ?? "";
  const [, amount, unit = "px"] = /^([\d.]+)(px|pt|in|cm|mm|em|rem|%)?/i.exec(width) ?? [];
  return Number(amount) > SMALL_BOX[unit.toLowerCase()]!;
}

/** Every element a rule may style. Selectors this browser can't read match nothing. */
function matched(doc: Document, selector: string): Element[] {
  try {
    return Array.from(doc.querySelectorAll(selector));
  } catch {
    return [];
  }
}

/**
 * Finds what can't stay in place once the text is cut into pages, and marks it for
 * BOOK_LAYOUT_CSS. `doc` changes in place.
 */
export function fitBookLayout(doc: Document, rules: Rule[]) {
  const body = doc.body;
  if (!body) return;
  const placed = new Set<Element>();
  const anchored = new Set<Element>();
  const withHeight = new Set<Element>();
  const floating = new Set<Element>();
  const widths = new Map<Element, string>();

  const note = (elements: Element[], declarations: Rule["declarations"], pseudo: boolean) => {
    const values = new Map(declarations);
    const position = values.get("position")?.toLowerCase() ?? "";
    const isPlaced = /^(absolute|fixed)/.test(position);
    for (const element of elements) {
      if (!body.contains(element) || element === body) continue;
      if (element.parentElement?.closest("svg")) continue;
      if (pseudo) {
        if (isPlaced) element.setAttribute(LOOSE_PSEUDO_ATTR, "");
        continue;
      }
      if (/^(left|right)/i.test(values.get("float") ?? "")) floating.add(element);
      if (values.has("width")) widths.set(element, values.get("width")!);
      if (isPlaced) placed.add(element);
      if (isPlaced || /^(relative|sticky)/.test(position)) anchored.add(element);
      const height = values.get("height");
      if (height && !/%|auto/i.test(height)) withHeight.add(element);
    }
  };

  for (const { selectors, declarations } of rules) {
    if (!declarations.some(([name]) => /^(position|height|width|float)$/.test(name))) continue;
    for (const selector of selectors) {
      const host = selector.replace(/::?(before|after)\s*$/i, "");
      note(matched(doc, host.trim() || "*"), declarations, host !== selector);
    }
  }
  for (const element of Array.from(body.querySelectorAll("[style]"))) {
    const style = element.getAttribute("style") ?? "";
    note([element], parseDeclarations(style), false);
    // An empty box holds a place next to a picture, which keeps its size too.
    if (!hasText(element) && !element.matches(PICTURE) && !element.querySelector(PICTURE)) continue;
    element.setAttribute("style", withoutOpaque(style, (text) => writeDeclarations(parseDeclarations(text))));
  }

  for (const element of floating) {
    if (!placed.has(element) && standsBeside(element, widths)) element.setAttribute(LOOSE_ATTR, "alone");
  }

  /** The nearest box an element's place counts from, unless that is the whole chapter. */
  const holderOf = (element: Element) => {
    let holder = element.parentElement;
    while (holder && holder !== body && !anchored.has(holder)) holder = holder.parentElement;
    return holder === body ? null : holder;
  };
  // Boxes whose picture now takes its own room.
  const opened = new Set<Element>();
  for (const element of placed) {
    if (!isPicture(element)) continue;
    element.setAttribute(LOOSE_ATTR, "picture");
    const holder = holderOf(element) ?? element.parentElement;
    if (!holder || holder === body) continue;
    opened.add(holder);
    // Empty boxes of a fixed size kept the words clear of the picture.
    for (const box of Array.from(holder.querySelectorAll("div[style], span[style]"))) {
      if (box.childElementCount === 0 && !hasText(box)) box.setAttribute(SPACER_ATTR, "");
    }
  }
  for (const element of placed) {
    if (isPicture(element)) continue;
    const holder = holderOf(element);
    const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
    if ((!text || PAGE_NUMBERS.test(text)) && !element.closest(LISTS)) element.setAttribute(LOOSE_ATTR, "mark");
    // Placed beside a picture that moved, or on the whole chapter.
    else if (holder && opened.has(holder)) element.setAttribute(LOOSE_ATTR, "caption");
    else if (!holder) element.setAttribute(LOOSE_ATTR, "");
  }
  for (const element of withHeight) {
    if (hasText(element) && !REPLACED.test(element.localName)) element.setAttribute(GROW_ATTR, "");
  }
}

/** Reads the book's stylesheets, once per book. */
export type StylesheetReader = (address: string) => Promise<string | null>;

export function stylesheetReader(): StylesheetReader {
  const texts = new Map<string, Promise<string | null>>();
  return (address) => {
    const known = texts.get(address);
    if (known) return known;
    const text = fetch(address)
      .then((response) => (response.ok ? response.text() : null))
      .catch(() => null);
    texts.set(address, text);
    return text;
  };
}

/**
 * A chapter's source with its layout made to follow the text size. Its stylesheets, which
 * epub.js hands over as addresses inside this page, are put into the chapter itself.
 */
export async function fitChapter(source: string, readStylesheet: StylesheetReader): Promise<string> {
  try {
    // The page frame reads the chapter as HTML too, so both see the same elements.
    const doc = new DOMParser().parseFromString(`<!DOCTYPE html>${source}`, "text/html");
    const rules: Rule[] = [];
    const sheets = Array.from(doc.querySelectorAll("link[href], style"));
    // All at once; they are applied in their own order below.
    const texts = await Promise.all(
      sheets.map((sheet) => {
        if (sheet.localName === "style") {
          // Written as XML before, so "a > b" arrives as "a &gt; b".
          const text = sheet.textContent ?? "";
          return text.replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
        }
        const rel = (sheet.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
        const address = sheet.getAttribute("href") ?? "";
        if (!rel.includes("stylesheet") || rel.includes("alternate") || !address.startsWith("blob:")) return null;
        return readStylesheet(address);
      }),
    );
    sheets.forEach((sheet, index) => {
      const text = texts[index];
      if (text === null || text === undefined) return;
      const fitted = fitStylesheet(text);
      rules.push(...fitted.rules);
      const style = doc.createElement("style");
      const media = sheet.getAttribute("media");
      if (media) style.setAttribute("media", media);
      style.textContent = fitted.css.replace(/<\//g, "<\\/");
      sheet.replaceWith(style);
    });
    fitBookLayout(doc, rules);
    // A page drops a line break that opens a <pre>, once each time it is read.
    for (const pre of Array.from(doc.querySelectorAll("pre"))) {
      const first = pre.firstChild;
      if (first?.nodeType === 3 && first.nodeValue?.startsWith("\n")) first.nodeValue = `\n${first.nodeValue}`;
    }
    return doc.documentElement.outerHTML;
  } catch {
    // Better the book's own layout than no chapter.
    return source;
  }
}
