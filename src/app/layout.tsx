import type { Metadata } from "next";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";

import { COLOR_VISION } from "@/components/appearance/colorVision";
import { CORNERS } from "@/components/appearance/corners";
import { rootSettingScript } from "@/components/appearance/rootSetting";
import { BackgroundProvider } from "@/components/background/BackgroundProvider";
import { ThemeProvider } from "@/components/theme-provider";
import { NotificationIsland } from "@/components/notifications/NotificationIsland";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ConvexClientProvider } from "@/app/ConvexClientProvider";
import { SkipToContent } from "@/components/SkipToContent";
import { SmoothScroll } from "@/components/SmoothScroll";
import {
  SITE_DESCRIPTION,
  SITE_URL,
  buildDefaultOg,
  buildDefaultTwitter,
} from "@/lib/seo";
import "lenis/dist/lenis.css";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// A book face for headings, so titles read like a page and not a screen.
const displaySerif = Newsreader({
  variable: "--font-display-serif",
  subsets: ["latin", "latin-ext"],
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "BookJourney - Live Reading Sessions",
    template: "%s | BookJourney",
  },
  description: SITE_DESCRIPTION,
  keywords: ["book club", "reading sessions", "live reading", "queue", "realtime"],
  alternates: {
    canonical: "/",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/brand/bookjourney-favicon.svg", type: "image/svg+xml" },
    ],
    shortcut: "/favicon.ico",
    apple: "/brand/apple-touch-icon.png",
  },
  openGraph: buildDefaultOg({
    url: SITE_URL,
    title: "BookJourney - Live Reading Sessions",
    description: SITE_DESCRIPTION,
  }),
  twitter: buildDefaultTwitter({
    title: "BookJourney - Live Reading Sessions",
    description:
      "Queue-based live reading sessions for your book club. Real-time and collaborative.",
  }),
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-effects="calm" data-corners={CORNERS.fallback} suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${displaySerif.variable} antialiased`}
      >
        <script dangerouslySetInnerHTML={{ __html: [CORNERS, COLOR_VISION].map(rootSettingScript).join(";") }} />
        <SkipToContent />
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          <BackgroundProvider>
            <TooltipProvider>
              <ConvexClientProvider>{children}</ConvexClientProvider>
              <NotificationIsland />
            </TooltipProvider>
          </BackgroundProvider>
        </ThemeProvider>
        <SmoothScroll />
        <Analytics />
      </body>
    </html>
  );
}
