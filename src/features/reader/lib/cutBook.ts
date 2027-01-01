import { ROOM_BLOCK_ATTR, findTextBlocks, partSource, rangeOfText } from "./passage";

/**
 * Cuts a chapter of an EPUB into pieces of a few paragraphs, on the host's device. People in
 * the room only get the pieces around the part being read; `joinPieces` (roomPages.ts) puts
 * those back together, each paragraph with the number it has in the whole book.
 */

/** About how many words a piece has. */
export const PIECE_WORDS = 400;

/** On an element that a cut goes through: both halves carry the same number. */
export const SPLIT_ATTR = "data-bj-split";
/** On a picture, in place of its address. */
export const PICTURE_ATTR = "data-bj-picture";

export type PieceBlock = { text: string; heading?: boolean; pre?: boolean; group?: number };
export type BookPiece = {
  section: number;
  /** The first paragraph in it, and how many of that paragraph's words come before it. */
  block: number;
  word: number;
  html: string;
  blocks: PieceBlock[];
  pictures: number[];
};

type Cut = { block: number; word: number };

const XLINK = "http://www.w3.org/1999/xlink";
/** Never part of what a page shows. */
const NOT_SHOWN = "script, style, link, meta, base, iframe, object, embed, audio, video, source, template";

/** Takes out what a page doesn't show, and swaps each picture's address for its number. */
function prepare(body: Element, pictureNumber: (address: string) => number | null) {
  body.querySelectorAll(NOT_SHOWN).forEach((element) => element.remove());
  const comments = body.ownerDocument.createTreeWalker(body, 128 /* comments */);
  const found: Node[] = [];
  while (comments.nextNode()) found.push(comments.currentNode);
  found.forEach((comment) => comment.parentNode?.removeChild(comment));
  for (const element of Array.from(body.querySelectorAll("*"))) {
    if (!/^(img|image)$/i.test(element.localName)) continue;
    const address =
      element.getAttribute("src") ?? element.getAttribute("href") ?? element.getAttributeNS(XLINK, "href") ?? "";
    const number = address ? pictureNumber(address) : null;
    for (const name of ["src", "srcset", "href", "xlink:href"]) element.removeAttribute(name);
    element.removeAttributeNS(XLINK, "href");
    if (number !== null) element.setAttribute(PICTURE_ATTR, String(number));
  }
}

/** Where the pieces begin: about every PIECE_WORDS words, inside a paragraph only when it is long. */
function findCuts(counts: readonly number[]): Cut[] {
  const cuts: Cut[] = [{ block: 0, word: 0 }];
  let words = 0;
  counts.forEach((count, block) => {
    if (words >= PIECE_WORDS) {
      cuts.push({ block, word: 0 });
      words = 0;
    }
    let at = 0;
    while (count - at > PIECE_WORDS * 1.5) {
      at += PIECE_WORDS;
      cuts.push({ block, word: at });
      words = 0;
    }
    words += count - at;
  });
  return cuts;
}

/**
 * The pieces of one of the book's files. `body` is changed on the way, so hand in a copy.
 * Without paragraphs (the cover, a plate) there is one piece when it shows a picture.
 */
export function cutChapter(
  body: Element,
  section: number,
  pictureNumber: (address: string) => number | null,
): BookPiece[] {
  const doc = body.ownerDocument;
  prepare(body, pictureNumber);
  const blocks = findTextBlocks(body);
  const sources = blocks.map(partSource);
  blocks.forEach((block, index) => block.setAttribute(ROOM_BLOCK_ATTR, String(index)));
  const groups = [...new Set(sources.map((source) => source.group))];
  const picturesIn = (element: Element) =>
    [element, ...Array.from(element.querySelectorAll(`[${PICTURE_ATTR}]`))].flatMap((picture) => {
      const number = picture.getAttribute(PICTURE_ATTR);
      return number === null ? [] : [Number(number)];
    });

  if (blocks.length === 0) {
    const pictures = picturesIn(body);
    return pictures.length > 0
      ? [{ section, block: 0, word: 0, html: serialize(body), blocks: [], pictures }]
      : [];
  }

  const cuts = findCuts(sources.map((source) => source.words.length));
  // Where each cut is in the page: before a paragraph, or between two words of one.
  const points = cuts.map(({ block, word }, index) => {
    if (index === 0) return null;
    if (word === 0) {
      const element = blocks[block]!;
      const parent = element.parentNode!;
      return { node: parent as Node, offset: Array.prototype.indexOf.call(parent.childNodes, element) as number };
    }
    const { from, to } = sources[block]!.words[word]!;
    const range = rangeOfText(blocks[block]!, from, to)!;
    return { node: range.startContainer, offset: range.startOffset };
  });
  let split = 0;
  for (const point of points) {
    for (let node = point?.node; node && node !== body; node = node.parentNode!) {
      if (node.nodeType !== 1 || (node as Element).hasAttribute(SPLIT_ATTR)) continue;
      (node as Element).setAttribute(SPLIT_ATTR, String(split));
      split += 1;
    }
  }

  return cuts.map((cut, index) => {
    const next = cuts[index + 1];
    const range = doc.createRange();
    const start = points[index];
    const end = points[index + 1];
    if (start) range.setStart(start.node, start.offset);
    else range.setStart(body, 0);
    if (end) range.setEnd(end.node, end.offset);
    else range.setEnd(body, body.childNodes.length);

    // The elements around the piece come along, so its text looks as it does in the book.
    let content: Node = range.cloneContents();
    for (let around: Node | null = range.commonAncestorContainer; around && around !== body; around = around.parentNode) {
      if (around.nodeType !== 1) continue;
      const shell = around.cloneNode(false);
      shell.appendChild(content);
      content = shell;
    }
    const piece = body.cloneNode(false) as Element;
    piece.appendChild(content);

    const last = next ? (next.word > 0 ? next.block : next.block - 1) : blocks.length - 1;
    const own = sources.slice(cut.block, last + 1).map((source, offset): PieceBlock => {
      const from = offset === 0 && cut.word > 0 ? source.words[cut.word]!.from : 0;
      const to = next && next.word > 0 && cut.block + offset === next.block ? source.words[next.word]!.from : undefined;
      return {
        text: source.text.slice(from, to),
        ...(source.heading ? { heading: true } : {}),
        ...(source.pre ? { pre: true } : {}),
        ...(source.group ? { group: groups.indexOf(source.group) } : {}),
      };
    });
    return { section, block: cut.block, word: cut.word, html: serialize(piece), blocks: own, pictures: picturesIn(piece) };
  });
}

function serialize(element: Element) {
  return new XMLSerializer().serializeToString(element);
}
