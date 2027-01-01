import Link from "next/link";
import type { ReactNode } from "react";

import room from "@/components/table/room.module.css";
import table from "@/components/table/table.module.css";
import { TableScene } from "@/components/table/TableScene";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type StateAction = { label: string; href?: string; onClick?: () => void; primary?: boolean };

/**
 * A full page that says why a session can't be shown (not found, ended, an error)
 * and offers a way on. Works in server and client components.
 */
export function SessionStatePage({
  icon,
  tone = "neutral",
  eyebrow,
  title,
  description,
  actions,
  children,
}: {
  icon: ReactNode;
  tone?: "neutral" | "warning" | "danger";
  eyebrow?: string;
  title: string;
  description: ReactNode;
  actions: StateAction[];
  children?: ReactNode;
}) {
  return (
    <div className={table.site}>
      <TableScene as="main" className="grid min-h-dvh place-items-center px-4 py-10">
        <section
          aria-labelledby="session-state-title"
          data-paper=""
          className={cn(table.invite, "w-full max-w-md text-center")}
        >
          <div
            className={cn(
              "mx-auto mb-5 grid size-16 place-items-center rounded-md [&_svg]:size-8",
              tone === "danger"
                ? "bg-red-500/12 text-red-600 dark:text-red-400"
                : tone === "warning"
                  ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                  : "bg-primary/12 text-primary",
            )}
            aria-hidden="true"
          >
            {icon}
          </div>
          {eyebrow ? (
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{eyebrow}</p>
          ) : null}
          <h1 id="session-state-title" className="font-display text-2xl font-semibold tracking-tight text-foreground">
            {title}
          </h1>
          <div className="mt-2 text-sm text-muted-foreground">{description}</div>
          {children}
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            {actions.map((action) =>
              action.href ? (
                <Button key={action.label} asChild variant={action.primary ? "default" : "outline"}>
                  <Link href={action.href}>{action.label}</Link>
                </Button>
              ) : (
                <Button
                  key={action.label}
                  type="button"
                  variant={action.primary ? "default" : "outline"}
                  onClick={action.onClick}
                >
                  {action.label}
                </Button>
              ),
            )}
          </div>
        </section>
      </TableScene>
    </div>
  );
}

/** The room before its people and its book are there: the same table with an empty book on it. */
export function SessionRoomSkeleton({ label = "Loading the session room" }: { label?: string }) {
  return (
    <div className={table.site}>
      <TableScene as="main" className={room.room} aria-busy="true">
        <div className={room.bar} />
        <div className={room.stage}>
          <div className={room.open}>
            <p className={room.wait} role="status">
              {label}…
            </p>
          </div>
        </div>
        <div className={room.rail} aria-hidden="true">
          <div className={room.seats}>
            {[0, 1, 2].map((seat) => (
              <div key={seat} className={cn(table.card, room.ghost)} />
            ))}
          </div>
        </div>
      </TableScene>
    </div>
  );
}
