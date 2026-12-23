import type { TourStep } from "./ui/GuidedTour";

export function sessionTour({ isHostOrMod }: { isHostOrMod: boolean }): TourStep[] {
  return [
    {
      id: "book",
      target: "session-book",
      title: "Everyone reads the same page",
      body: isHostOrMod
        ? "Open the book here and the whole room can read it, without their own copy. The part being read out loud is highlighted for everyone."
        : "The host shares the book, so you don't need your own copy. The part being read out loud is highlighted for everyone.",
    },
    {
      id: "queue",
      target: "session-queue",
      title: "The queue decides who reads",
      body: "See who is reading now and who comes next. It changes for everyone at the same moment.",
    },
    {
      id: "actions",
      target: "session-actions",
      title: "Take a place in the queue",
      body: "Join the queue to get a turn. When your part is highlighted, read it out loud and press Done reading. If you need a break, skip and keep listening.",
    },
    {
      id: "words",
      target: "session-words",
      title: "Keep the words you meet",
      body: "Click a word in the book to see what it means there and hear it. The ones you save are listed here for the whole group.",
    },
    {
      id: "alerts",
      target: "session-alerts",
      title: "Know when it's your turn",
      body: "Turn on notifications and your browser tells you when to read, even from another tab.",
    },
  ];
}
