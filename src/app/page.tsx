import { preload } from "react-dom";

import { HomeFooter } from "@/components/landing/HomeFooter";
import { HomeHero } from "@/components/landing/HomeHero";
import { HomeStory } from "@/components/landing/HomeStory";
import { LiveRooms } from "@/components/landing/LiveRooms";
import { OpenRoom } from "@/components/landing/OpenRoom";
import { handwriting } from "@/components/table/fonts";
import book from "@/components/table/img/book.webp";
import styles from "@/components/table/table.module.css";
import { cn } from "@/lib/utils";

export default function Home() {
  // The headline is written on the book's page, so its picture comes with the first load.
  preload(book.src, { as: "image", fetchPriority: "high" });

  return (
    <div className={cn(styles.site, handwriting)}>
      <main id="main-content">
        <HomeHero />
        <LiveRooms />
        <OpenRoom />
        <HomeStory />
      </main>
      <HomeFooter />
    </div>
  );
}
