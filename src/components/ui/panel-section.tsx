import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/**
 * One flat section of a side panel. Sections sit straight on the panel and are
 * split by a hairline, so the panel never shows boxes inside boxes.
 */
export function PanelSection({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("px-3 py-4", className)} {...props} />;
}

export function PanelSectionHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("mb-3 flex items-center justify-between gap-2", className)} {...props} />;
}

export function PanelSectionTitle({ className, ...props }: ComponentProps<"h3">) {
  return (
    <h3
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
