import JSZip from "jszip";

const WORDS = "the lamp stood by an open window and rain kept falling on old stones while she read".split(" ");

/** Text with sentences of different lengths, the same on every run. Each word is unique to its book place. */
export function sampleText(seed: string, count: number) {
  const words: string[] = [];
  let sentence = 0;
  for (let index = 0; index < count; index += 1) {
    const word = `${WORDS[(index * 7 + seed.length) % WORDS.length]}-${seed}${index}`;
    const first = sentence === 0;
    sentence += 1;
    const ends = sentence >= 6 + ((index * 5) % 9) || index === count - 1;
    words.push(`${first ? word[0]!.toUpperCase() + word.slice(1) : word}${ends ? "." : ""}`);
    if (ends) sentence = 0;
  }
  return words.join(" ");
}

const page = (body: string, head = "") =>
  `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en"><head><title>x</title>${head}</head>${body}</html>`;

const PIXEL = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
);

/**
 * An EPUB with what real ones have: a cover without text, an imprint, chapters inside
 * sections, a poem with line breaks, one chapter that is a single long paragraph, and one
 * whose text has no paragraphs at all.
 */
export async function sampleEpub(): Promise<ArrayBuffer> {
  const zip = new JSZip();
  const paragraphs = (seed: string, count: number, words: number) =>
    Array.from({ length: count }, (_, index) => `<p>${sampleText(`${seed}p${index}w`, words + (index % 3) * 20)}</p>`).join("\n");
  const style = '<link rel="stylesheet" type="text/css" href="../css/book.css"/>';
  const files: Record<string, string> = {
    "text/cover.xhtml": page(`<body><div><img src="../img/cover.png" alt="Cover"/></div></body>`),
    "text/imprint.xhtml": page(`<body epub:type="imprint"><p>Printed by nobody at all.</p></body>`),
    "text/one.xhtml": page(
      `<body class="bodymatter"><section id="c1" class="chapter"><header><h2>I</h2><p>The start</p></header>${paragraphs("a", 24, 60)}<blockquote><p>Said <em>quietly</em>, then no more.</p></blockquote><img src="../img/plate.png" alt="A plate"/>${paragraphs("b", 12, 50)}</section><section id="c2" class="chapter"><h2>II</h2>${paragraphs("c", 20, 70)}</section></body>`,
      style,
    ),
    "text/long.xhtml": page(
      `<body><h2 id="c3">III</h2><p>${sampleText("d", 900)} <em>${sampleText("e", 900)}</em> ${sampleText("f", 500)}</p><p>After it.</p></body>`,
      style,
    ),
    "text/poem.xhtml": page(
      `<body><section epub:type="z3998:poem"><p>First line,<br/>second line.<br/><br/>Third line,<br/>the last one.</p></section>${paragraphs("g", 3, 90)}</body>`,
    ),
    "text/bare.xhtml": page(`<body>${Array.from({ length: 12 }, (_, i) => sampleText(`h${i}x`, 120)).join("<br/><br/>")}</body>`),
    "nav.xhtml": page(
      `<body><nav epub:type="toc"><ol><li><a href="text/one.xhtml#c1">I</a></li><li><a href="text/one.xhtml#c2">II</a></li><li><a href="text/long.xhtml#c3">III</a></li></ol></nav></body>`,
    ),
  };
  zip.file("mimetype", "application/epub+zip");
  zip.file(
    "META-INF/container.xml",
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  );
  for (const [name, text] of Object.entries(files)) zip.file(`OEBPS/${name}`, text);
  zip.file("OEBPS/img/cover.png", PIXEL);
  zip.file("OEBPS/img/plate.png", PIXEL);
  zip.file(
    "OEBPS/css/book.css",
    `@font-face { font-family: X; src: url(../fonts/x.otf); } .chapter { page-break-before: always; background: url("../img/plate.png"); } p { text-indent: 1em; }`,
  );
  const names = Object.keys(files).filter((name) => name !== "nav.xhtml");
  zip.file(
    "OEBPS/book.opf",
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x</dc:identifier><dc:title>Sample</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="css/book.css" media-type="text/css"/><item id="i1" href="img/cover.png" media-type="image/png"/><item id="i2" href="img/plate.png" media-type="image/png"/>${names.map((name, index) => `<item id="f${index}" href="${name}" media-type="application/xhtml+xml"/>`).join("")}</manifest><spine>${names.map((_, index) => `<itemref idref="f${index}"/>`).join("")}</spine></package>`,
  );
  return await zip.generateAsync({ type: "arraybuffer" });
}
