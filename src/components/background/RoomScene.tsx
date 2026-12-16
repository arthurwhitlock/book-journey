"use client";

import dynamic from "next/dynamic";
import { Component, useState, type ReactNode } from "react";

import type { RoomPalette } from "./themes";

/** Things a page places inside the room, drawn with the room's own colours. */
export type RoomStage = (room: { palette: RoomPalette; isDark: boolean }) => ReactNode;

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
 * Holds the 3D room above the flat one. It fades in once the first frame is drawn,
 * and if WebGL fails or is lost, the flat room simply stays.
 */
export function RoomScene({
  palette,
  isDark,
  lively,
  onFail,
  stage,
}: {
  palette: RoomPalette;
  isDark: boolean;
  lively: boolean;
  onFail: () => void;
  stage?: RoomStage | null;
}) {
  const [ready, setReady] = useState(false);
  return (
    <div
      className={`absolute inset-0 transition-opacity duration-700 ease-out ${stage ? "pointer-events-auto" : ""}`}
      style={{ opacity: ready ? 1 : 0, filter: stage ? undefined : "blur(0.6px)" }}
    >
      <SceneBoundary onFail={onFail}>
        <Room3D
          palette={palette}
          isDark={isDark}
          lively={lively}
          onReady={() => setReady(true)}
          onFail={onFail}
          stage={stage ? stage({ palette, isDark }) : null}
        />
      </SceneBoundary>
    </div>
  );
}
