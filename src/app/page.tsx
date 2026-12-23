import { LandingFeatures } from "@/components/landing/LandingFeatures";
import { LandingFeedback } from "@/components/landing/LandingFeedback";
import { LandingHero } from "@/components/landing/LandingHero";
import { LandingHowItWorks } from "@/components/landing/LandingHowItWorks";
import { LandingTopBar } from "@/components/landing/LandingTopBar";
import { LegalLinks } from "@/components/legal/LegalPage";
import { LiveSessionsSection } from "@/components/landing/LiveSessionsSection";

export default function Home() {
  return (
    <div className="relative min-h-screen overflow-x-hidden text-foreground">
      <main className="relative z-10 mx-auto w-full max-w-6xl px-3 py-4 sm:px-6 sm:py-6">
        <LandingTopBar />
        <LandingHero />
        <LiveSessionsSection />
        <LandingHowItWorks />
        <LandingFeatures />
        <LandingFeedback />

        <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-border py-6 text-sm text-muted-foreground">
          <p>Free to read together.</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <LegalLinks />
            <a
              href="https://github.com/quetrea/book-journey"
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              GitHub
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
}
