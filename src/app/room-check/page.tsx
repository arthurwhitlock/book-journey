"use client";

import dynamic from "next/dynamic";

/** Only on a throwaway branch: both sides of a room in one page, with the real functions. */
const RoomCheck = dynamic(() => import("./RoomCheck").then((m) => m.RoomCheck), { ssr: false });
export default function Page() {
  return <RoomCheck />;
}
