"use client";

import dynamic from "next/dynamic";
import { Component, useState, type ReactNode } from "react";

import { ROOM_STEPS, type RoomLevel } from "./roomQuality";
import type { RoomPalette } from "./themes";

/**
 * Things a page places inside the room, drawn with the room's own colours. `level` is
 * how much this computer draws, so a page can keep its own things as light as the room.
 */
export type RoomStage = (room: { palette: RoomPalette; isDark: boolean; level: RoomLevel }) => ReactNode;

/** Three.js only downloads when the 3D room is on. */
const Room3D = dynamic(() => import("./Room3D"), { ssr: false, loading: () => null });

class SceneBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Holds the 3D room above the flat one. It fades in once the first frame is drawn at its level,
 * and if WebGL fails or is lost, the flat room simply stays.
 */
export function RoomScene({
  palette,
  isDark,
  lively,
  step,
  settled,
  strongestCard,
  onCost,
  onFail,
  stage,
}: {
  palette: RoomPalette;
  isDark: boolean;
  lively: boolean;
  step: number;
  settled: boolean;
  strongestCard: boolean;
  onCost?: (step: number, cost: number | null) => void;
  onFail: () => void;
  stage?: RoomStage | null;
}) {
  const [ready, setReady] = useState(false);
  const { level } = ROOM_STEPS[step]!;
  return (
    <div
      className={`absolute inset-0 transition-opacity duration-700 ease-out ${stage ? "pointer-events-auto" : ""}`}
      style={{ opacity: ready ? 1 : 0, filter: stage || level === "light" ? undefined : "blur(0.6px)" }}
    >
      <SceneBoundary onFail={onFail}>
        <Room3D
          palette={palette}
          isDark={isDark}
          lively={lively}
          step={step}
          settled={settled}
          strongestCard={strongestCard}
          onCost={onCost}
          onReady={() => setReady(true)}
          onFail={onFail}
          stage={stage ? stage({ palette, isDark, level }) : null}
        />
      </SceneBoundary>
    </div>
  );
}
