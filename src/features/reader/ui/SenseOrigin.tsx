import type { WordSense } from "../lib/dictionary";

/** The small line above a meaning: "Verb · simple past of go", or "Verb · get along". */
export function SenseOrigin({ sense }: { sense: WordSense }) {
  const origin = sense.form ?? sense.of;
  if (!sense.partOfSpeech && !origin) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {sense.partOfSpeech}
      {sense.partOfSpeech && origin ? " · " : null}
      {origin ? <span className={sense.form ? undefined : "font-semibold text-foreground"}>{origin}</span> : null}
    </p>
  );
}
