import { Card } from "@/components/ui/card";

const GROUPS = [
  {
    title: "In the room",
    items: [
      ["Words", "Look up a word where you read it, hear how it sounds, and save it for the whole group."],
      ["Notifications", "Your browser tells you when it's your turn, even from another tab."],
      ["Host tools", "Reorder the queue, skip someone who stepped away, or give a friend the same controls."],
      ["Discord", "Run the queue from a voice channel, for the people who are already there."],
    ],
  },
  {
    title: "On your own",
    items: [
      ["Shelves", "Your books stand in a library you can walk up to, or in a plain list."],
      ["Free books", "Classics from Project Gutenberg, on your shelf with one press."],
      ["Reader", "Opens EPUB and PDF in the browser, with paper, night and high contrast pages."],
      ["Streaks", "Read in session after session and watch the count grow."],
    ],
  },
] as const;

export function LandingFeatures() {
  return (
    <section id="features" aria-labelledby="features-title" className="mt-16 scroll-mt-8 sm:mt-24">
      <h2 id="features-title" className="font-display text-3xl font-medium tracking-tight sm:text-4xl">
        What&apos;s inside
      </h2>
      <Card className="mt-6 grid gap-x-12 gap-y-10 bg-card/95 p-6 sm:p-10 md:grid-cols-2">
        {GROUPS.map((group) => (
          <div key={group.title}>
            <h3 className="font-display text-xl font-medium">{group.title}</h3>
            <dl className="mt-3 divide-y divide-border">
              {group.items.map(([name, text]) => (
                <div key={name} className="grid gap-1 py-3.5 sm:grid-cols-[7.5rem_1fr] sm:gap-4">
                  <dt className="text-sm font-medium text-foreground">{name}</dt>
                  <dd className="text-sm leading-6 text-muted-foreground">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </Card>
    </section>
  );
}
