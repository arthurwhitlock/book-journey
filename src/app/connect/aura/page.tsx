import type { Metadata } from "next";

import ConnectAuraClient from "./ConnectAuraClient";

export const metadata: Metadata = {
  title: "Connect Aura",
  description: "Connect your Aura account, so you can put your books on to-dos in the Aura app.",
  robots: { index: false },
};

export default function ConnectAuraPage() {
  return <ConnectAuraClient />;
}
