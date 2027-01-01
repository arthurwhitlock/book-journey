import type { TourStep } from "./ui/GuidedTour";

export function sessionTour({ isHostOrMod }: { isHostOrMod: boolean }): TourStep[] {
  return [
    {
      id: "book",
      target: "session-book",
      title: "Everyone reads the same page",
      body: isHostOrMod
        ? "Open the book here and everyone at the table sees the pages around the part being read. That part is highlighted for all of you."
        : "The host opens the book, and you see the pages around the part being read. That part is highlighted for everyone.",
    },
    {
      id: "queue",
      target: "session-queue",
      title: "The cards say who reads",
      body: isHostOrMod
        ? "The lit card reads now, and the turn goes along the row. Press a card to skip a turn or move someone back."
        : "The lit card reads now, and the turn goes along the row. It changes for everyone at the same moment.",
    },
    {
      id: "actions",
      target: "session-actions",
      title: "Your turn, or just listening",
      body: "Ask for a turn here. When your part is highlighted, read it out loud and press Done reading. If you need a break, skip it or just listen.",
    },
    {
      id: "words",
      target: "session-words",
      title: "Keep the words you meet",
      body: "Click a word in the book to see what it means there and hear it. The ones you save are on this sheet for the whole group.",
    },
    {
      id: "alerts",
      target: "session-alerts",
      title: "Know when it's your turn",
      body: "Turn on notifications and your browser tells you when to read, even from another tab.",
    },
  ];
}
