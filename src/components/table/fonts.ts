import { Mynerve, Nanum_Pen_Script, Reenie_Beanie, Sedgwick_Ave } from "next/font/google";

// Handwriting, only for people's names on their cards. Loaded where a card is shown.
const first = Mynerve({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-hand-1", preload: false });
const second = Nanum_Pen_Script({ weight: "400", variable: "--font-hand-2", preload: false });
const third = Reenie_Beanie({ weight: "400", subsets: ["latin"], variable: "--font-hand-3", preload: false });
const fourth = Sedgwick_Ave({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-hand-4", preload: false });

/** Put on a page's outer element so the cards inside can use the four hands. */
export const handwriting = [first, second, third, fourth].map((font) => font.variable).join(" ");
