"use client";

import { useId, useState } from "react";

import { PanelSection, PanelSectionHeader, PanelSectionTitle } from "@/components/ui/panel-section";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { ParticipantsList } from "@/features/participants/ui/ParticipantsList";
import { QueueList } from "@/features/queue/ui/QueueList";
import { QueueStatusBar } from "@/features/queue/ui/QueueStatusBar";
import { SessionSidebarRail } from "@/features/sessions/ui/SessionSidebarRail";
import { SIDEBAR_FRAME, SessionSidebarTabs } from "@/features/sessions/ui/SessionSidebarTabs";
import { PREVIEW_HOST_ID } from "../lib/hostPreview";
import type { HostPreview } from "./useHostPreview";

type Panel = "queue" | "words" | "people" | "session";

/** What a tab holds in a real session, for the ones that need one. */
function InSession({ title, children }: { title: string; children: string }) {
  return (
    <PanelSection>
      <PanelSectionHeader>
        <PanelSectionTitle>{title}</PanelSectionTitle>
      </PanelSectionHeader>
      <p className="text-sm text-muted-foreground">{children}</p>
    </PanelSection>
  );
}

/** The session's sidebar with the made-up readers in it. */
export function HostPreviewSidebar({
  preview,
  open,
  onOpenChange,
}: {
  preview: HostPreview;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const [panel, setPanel] = useState<Panel>("queue");
  const { queue, people } = preview;

  if (!open) {
    return (
      <SessionSidebarRail
        participants={people}
        queue={queue}
        viewerUserId={PREVIEW_HOST_ID}
        activeQueueCount={queue.length}
        hint=""
        onOpen={(next) => {
          if (next) setPanel(next);
          onOpenChange(true);
        }}
      />
    );
  }

  return (
    <aside id={id} aria-label="Session panel" className={SIDEBAR_FRAME}>
      <Tabs
        value={panel}
        onValueChange={(value) => setPanel(value as Panel)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <SessionSidebarTabs
          activeQueueCount={queue.length}
          sidebarId={id}
          hint=""
          onClose={() => onOpenChange(false)}
        />
        <div className="mt-1 min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <TabsContent value="queue" className="mt-0 divide-y divide-border">
            <QueueStatusBar queue={queue} viewerUserId={PREVIEW_HOST_ID} isPasscodeProtected={false} />
            <QueueList
              queue={queue}
              isLoading={false}
              errorMessage={null}
              canManageQueue
              canReorder
              addableParticipants={people.filter(
                (person) => !queue.some((item) => item.userId === person.userId),
              )}
              onRemove={preview.remove}
              onReorder={preview.reorder}
              onAddParticipant={preview.add}
              onSkipTurn={preview.skip}
              onPostpone={preview.postpone}
            />
            <InSession title="In a real session">
              {"You also connect your Discord voice channel and pick the room's look here. The invite, notifications and End session are in a bar at the top of the page."}
            </InSession>
          </TabsContent>
          <TabsContent value="words" className="mt-0">
            <InSession title="Words">
              The words people save while they read are listed here for the whole group.
            </InSession>
          </TabsContent>
          <TabsContent value="people" className="mt-0 p-2">
            <ParticipantsList
              participants={people}
              isLoading={false}
              errorMessage={null}
              isExpanded
              viewerUserId={PREVIEW_HOST_ID}
            />
          </TabsContent>
          <TabsContent value="session" className="mt-0">
            <InSession title="Session">
              The book, the host and the invite link are here, with the button to edit the session.
            </InSession>
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
}
