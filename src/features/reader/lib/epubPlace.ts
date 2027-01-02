import type { EpubCFI, Rendition } from "epubjs";

/** A page's number within its chapter, and how many the chapter has. */
type DisplayedPage = { page: number; total: number };

export type RelocatedLocation = {
  start: { cfi: string; href: string; index?: number; percentage?: number; displayed?: DisplayedPage };
  end?: { cfi: string; index?: number; displayed?: DisplayedPage };
  atStart?: boolean;
  atEnd?: boolean;
};

const ATTEMPTS = 4;
const ATTEMPT_GAP_MS = 120;
const REPORT_TIMEOUT_MS = 1500;

const wait = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Resolves when epub.js next reports the page it shows, or after a while if it never does. */
function nextReport(rendition: Rendition): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(resolve, REPORT_TIMEOUT_MS);
    rendition.once("relocated", () => {
      window.clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * The reader's own place in an open EPUB: where they last turned or jumped to.
 *
 * Left alone, epub.js goes back to the start of the page it showed last whenever the page
 * is laid out again (screen share view, window size, text size). Pages break elsewhere at
 * another size, so each change slipped a little further back, and after a few the book was
 * at the start of the chapter. This keeps the place apart from the page on screen.
 */
export class EpubPlace {
  private place: string | undefined;
  /** True while the page is laid out; what epub.js reports then is not a move. */
  private settling = false;
  /** Chapters on screen whose pictures are still coming, and whether the reader turned on. */
  private unfinished = 0;
  private turning = false;
  /** Counts turns and jumps, so a layout that is still running gives way to them. */
  private moves = 0;
  private queue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(
    private readonly rendition: Rendition,
    private readonly cfis: EpubCFI,
    saved: string | null,
  ) {
    this.place = saved || undefined;
    this.settling = Boolean(saved);
  }

  close() {
    this.closed = true;
  }

  /** Where the reader is, as `goTo` takes it. */
  get current() {
    return this.place;
  }

  /** epub.js showed a page. Returns the place to remember. */
  reported(location: RelocatedLocation): string {
    const stays = this.settling || (this.unfinished > 0 && !this.turning);
    if (!this.place || (!stays && !this.isOn(location))) this.place = location.start.cfi;
    this.turning = false;
    return this.place;
  }

  /** The reader turns a page: wherever that ends is the new place. */
  turned() {
    this.moves += 1;
    this.settling = false;
    this.turning = true;
  }

  /**
   * A chapter's pictures come after its words and push them along, to other pages. Once they
   * are there, the reader's place is looked up again.
   */
  async waitFor(pictures: Promise<unknown>) {
    this.unfinished += 1;
    await pictures;
    this.unfinished -= 1;
    if (this.place) this.layOutAgain((place) => this.rendition.display(place));
  }

  /** Go to a spot (a CFI) or a chapter (its address in the book). */
  async goTo(target: string) {
    this.moves += 1;
    const moves = this.moves;
    const isSpot = target.startsWith("epubcfi(");
    this.place = target;
    // Until it is there, a late report of the page before (the cover, when a book has just
    // opened) must not become the place to come back to.
    this.settling = true;
    const show = () => this.rendition.display(target);
    if (isSpot) await this.settle(show);
    else await Promise.resolve(show()).catch(() => {});
    if (this.moves === moves) this.settling = false;
  }

  /**
   * Change how the page is laid out, then come back to the reader's place. Changes run one
   * after another: two at once lost the place altogether.
   */
  layOutAgain(change: (place: string | undefined) => unknown) {
    this.queue = this.queue.then(async () => {
      if (this.closed) return;
      const moves = this.moves;
      this.settling = true;
      await this.settle(() => change(this.place)).catch(() => {});
      if (this.moves === moves) this.settling = false;
    });
  }

  /**
   * Run `show`, then make sure the place is on screen. epub.js can measure a chapter before
   * its pictures or letters have their final size, and then stops some pages early.
   */
  private async settle(show: () => unknown) {
    const moves = this.moves;
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      if (attempt > 0) await wait(ATTEMPT_GAP_MS);
      if (this.closed || this.moves !== moves) return;
      const reported = nextReport(this.rendition);
      const shown = attempt === 0 ? show() : this.rendition.display(this.place);
      void Promise.resolve(shown).catch(() => {});
      await reported;
      const location = this.rendition.location as unknown as RelocatedLocation | undefined;
      if (!this.place || !location || this.isOn(location)) return;
    }
  }

  private isOn({ start, end }: RelocatedLocation) {
    const { place } = this;
    if (!place || !end) return false;
    // A whole paragraph whose first words start the page.
    if (start.cfi.startsWith(`${place.slice(0, -1)}/`)) return true;
    try {
      return this.cfis.compare(start.cfi, place) <= 0 && this.cfis.compare(place, end.cfi) <= 0;
    } catch {
      return false;
    }
  }
}
