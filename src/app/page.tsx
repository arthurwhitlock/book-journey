import Link from "next/link";
import { LandingFeatures } from "@/components/landing/LandingFeatures";
import { LandingFeedback } from "@/components/landing/LandingFeedback";
import { LandingHero } from "@/components/landing/LandingHero";
import { LandingHowItWorks } from "@/components/landing/LandingHowItWorks";
import { LandingTopBar } from "@/components/landing/LandingTopBar";
import { LiveSessionsSection } from "@/components/landing/LiveSessionsSection";
import { SupportBookJourneyCard } from "@/components/support/SupportBookJourneyCard";
import { Separator } from "@/components/ui/separator";
import { LoginButton } from "@/features/auth/ui/LoginButton";

export default function Home() {
  return (
    <div className="relative min-h-screen overflow-x-hidden text-foreground">
      <main className="relative z-10 mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
        <LandingTopBar />
        <LandingHero loginButton={<LoginButton />} />
        <LiveSessionsSection />
        <LandingFeatures />
        <LandingHowItWorks />
        <LandingFeedback />
        <div className="mt-8 animate-in fade-in slide-in-from-bottom-3 [animation-delay:540ms] animation-duration-[700ms] fill-mode-[both]">
          <SupportBookJourneyCard />
        </div>

        <Separator className="mt-10 animate-in fade-in slide-in-from-bottom-2 [animation-delay:580ms] animation-duration-[700ms] fill-mode-[both] bg-border" />

        <footer className="mt-4 flex animate-in fade-in slide-in-from-bottom-2 [animation-delay:620ms] animation-duration-[700ms] fill-mode-[both] items-center justify-between gap-3 text-xs text-muted-foreground">
          <p>No bots. No logs. Just the session.</p>
          <div className="flex items-center gap-3">
            <Link
              href="/privacy"
              className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
            >
              Privacy Policy
            </Link>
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
