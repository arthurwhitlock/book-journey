"use client";

/** First stop for keyboard users: jumps past the top bar to the page's main area. */
export function SkipToContent() {
  return (
    <a
      href="#main-content"
      onClick={(event) => {
        const main =
          document.getElementById("main-content") ?? document.querySelector("main");
        if (!main) return;
        event.preventDefault();
        if (!main.hasAttribute("tabindex")) main.setAttribute("tabindex", "-1");
        main.focus();
        main.scrollIntoView({ block: "start" });
      }}
      className="fixed left-3 top-3 z-[100] -translate-y-24 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-lg transition-transform focus:translate-y-0"
    >
      Skip to main content
    </a>
  );
}
