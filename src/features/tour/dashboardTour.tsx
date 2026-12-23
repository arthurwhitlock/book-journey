import Link from "next/link";

import type { TourStep } from "./ui/GuidedTour";

/** Opens the dashboard with its tour running, for links from other pages. */
export const DASHBOARD_TOUR_PATH = "/dashboard?tour=1";

export function dashboardTour({ shelves, isGuest }: { shelves: boolean; isGuest: boolean }): TourStep[] {
  return [
    {
      id: "welcome",
      title: "Welcome to your reading room",
      body: "Keep your books here, read them by yourself, or read them out loud with other people, one turn at a time. This tour takes about a minute.",
    },
    shelves
      ? {
          id: "shelves",
          target: "shelves",
          title: "Your books stand on these shelves",
          body: "Click a book to take it in your hands, open it and turn its pages. These buttons walk you between the bookcases; scrolling steps closer.",
        }
      : {
          id: "books",
          target: "books",
          title: "Your books are kept here",
          body: "Each book can be read by yourself or used to start a session with other people.",
        },
    {
      id: "add",
      target: "add-book",
      title: "Put a first book on the shelf",
      body: "Add your own EPUB or PDF, which stays on this device, or take a classic from Free books.",
    },
    {
      id: "sessions",
      target: "sessions",
      title: "Read together in a session",
      body: "Start a session with any book and send its link. Readers join a queue, and each one reads a part out loud when their turn comes.",
    },
    {
      id: "look",
      target: "look",
      title: "Make the room yours",
      body: "Pick another library, round or square corners, and how much the room moves.",
    },
    {
      id: "profile",
      target: "profile",
      title: isGuest ? "You're here as a guest" : "This is you",
      body: isGuest
        ? "Your books and sessions are deleted when you sign out. Connect Discord in Settings to keep them."
        : "Change your name and picture in Settings. You can take this tour again from there too.",
    },
    {
      id: "end",
      title: "Start with a book",
      body: "Free books has classics ready to read, and it's the quickest way to try a session.",
      action: (
        <Link href="/books" data-primary="true" className="bj-paper-button px-3.5 py-1.5 text-sm">
          Free books
        </Link>
      ),
    },
  ];
}
