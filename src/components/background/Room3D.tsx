"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import { bookGeometry, bookMaterial } from "./bookTextures";
import { ASLEEP_MS, dprForStep, looksJerky, ROOM_STEPS, typicalCost, type RoomLevel } from "./roomQuality";
import type { RoomPalette } from "./themes";

/**
 * The reading room in 3D: a loft library with bookcases, a window, an armchair
 * under a warm lamp and beams across the ceiling. It draws a frame only when the
 * view moves (or dust drifts in Lively), so it stays light on the GPU and still
 * on screen share. Everything is built from simple shapes, with no files to load.
 *
 * Every light is worked out for every pixel, so lights and pixels are what a weak
 * computer pays for. The levels in roomQuality.ts change exactly those two.
 */

const ROOM_W = 12;
const ROOM_H = 4.6;
const ROOM_D = 9;

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How much of the room is drawn; see roomQuality.ts. */
const LevelContext = createContext<RoomLevel>("balanced");

/** A plain surface. The light level skips highlights, which cost the most and barely show on wood and cloth. */
function Surface({
  color,
  roughness,
  metalness,
}: {
  color: THREE.ColorRepresentation;
  roughness: number;
  metalness?: number;
}) {
  return useContext(LevelContext) === "light" ? (
    <meshLambertMaterial color={color} />
  ) : (
    <meshStandardMaterial color={color} roughness={roughness} metalness={metalness ?? 0} />
  );
}

type Book = { position: [number, number, number]; size: [number, number, number]; tilt: number; color: number; shade: number };

type Box = { size: [number, number, number]; at: [number, number, number] };

/** Many boxes of one material as a single shape: one draw instead of one for each board. */
function mergeBoxes(boxes: readonly Box[]): THREE.BufferGeometry {
  const parts = boxes.map(({ size, at }) => new THREE.BoxGeometry(...size).translate(...at));
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return merged;
}

/** A bookcase's back panel, sides, top and shelves. */
function caseBoards(width: number, height: number, rows: number): Box[] {
  const rowH = height / rows;
  return [
    { size: [width, height, 0.02], at: [0, height / 2, -0.01] },
    ...[-1, 1].map((side): Box => ({ size: [0.05, height + 0.04, 0.34], at: [(side * width) / 2, height / 2, 0.15] })),
    ...Array.from({ length: rows + 1 }, (_, row): Box => ({ size: [width, 0.03, 0.34], at: [0, row * rowH + 0.015, 0.15] })),
  ];
}

/** The window's frame and glazing bars: x, y, width, height. */
const WINDOW_BARS: readonly Box[] = [
  [0, 1.32, 1.86, 0.08],
  [0, -1.32, 1.86, 0.08],
  [-0.89, 0, 0.08, 2.72],
  [0.89, 0, 0.08, 2.72],
  [0, 0, 1.7, 0.04],
  [0, 0.66, 1.7, 0.03],
  [0, -0.66, 1.7, 0.03],
  [0, 0, 0.04, 2.6],
].map(([x, y, w, h]): Box => ({ size: [w!, h!, 0.06], at: [x!, y!, 0.03] }));

/** Dark lines between the floorboards, just above the floor. */
const FLOOR_LINES: readonly Box[] = Array.from({ length: 14 }, (_, i): Box => ({
  size: [0.01, 0.001, ROOM_D],
  at: [-ROOM_W / 2 + (i + 0.5) * (ROOM_W / 14), 0.0005, 0],
}));

function useMergedBoxes(boxes: readonly Box[]): THREE.BufferGeometry {
  const geometry = useMemo(() => mergeBoxes(boxes), [boxes]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return geometry;
}

/** Books for one bookcase, standing on its shelves; positions are local to the case. */
function fillCase(width: number, height: number, rows: number, rand: () => number, skipRows: readonly number[] = []): Book[] {
  const books: Book[] = [];
  const rowH = height / rows;
  for (let row = 0; row < rows; row += 1) {
    if (skipRows.includes(row)) continue;
    const floor = row * rowH + 0.04;
    let x = -width / 2 + 0.06;
    const end = width / 2 - 0.06;
    while (x < end - 0.04) {
      if (rand() < 0.05) {
        x += 0.12 + rand() * 0.2;
        continue;
      }
      const w = 0.035 + rand() * 0.05;
      if (x + w > end) break;
      const h = rowH * (0.55 + rand() * 0.33);
      const d = 0.2 + rand() * 0.08;
      const lean = rand() > 0.96 ? 0.18 : 0;
      books.push({
        position: [x + w / 2, floor + h / 2, 0.02 + (0.28 - d) / 2],
        size: [w, h, d],
        tilt: lean,
        color: Math.floor(rand() * 64),
        // Older and newer copies: a little lighter or darker than their colour.
        shade: (rand() - 0.5) * 0.24,
      });
      x += w + (lean ? 0.05 : 0.004);
    }
  }
  return books;
}

function Bookcase({
  position,
  rotationY = 0,
  width,
  height,
  rows,
  seed,
  palette,
  skipRows,
}: {
  position: [number, number, number];
  rotationY?: number;
  width: number;
  height: number;
  rows: number;
  seed: number;
  palette: RoomPalette;
  /** Shelves left empty for a page's own books. */
  skipRows?: readonly number[];
}) {
  const books = useMemo(
    () => fillCase(width, height, rows, seeded(seed), skipRows),
    // skipRows is one of two fixed arrays, so its identity is stable.
    [width, height, rows, seed, skipRows],
  );
  const instanced = useRef<THREE.InstancedMesh>(null);
  const plain = useContext(LevelContext) === "light";
  const geometry = useMemo(() => bookGeometry(plain), [plain]);
  const material = useMemo(() => bookMaterial(plain), [plain]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    const mesh = instanced.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const color = new THREE.Color();
    const white = new THREE.Color("#ffffff");
    books.forEach((book, i) => {
      quaternion.setFromEuler(new THREE.Euler(0, 0, book.tilt));
      matrix.compose(new THREE.Vector3(...book.position), quaternion, new THREE.Vector3(...book.size));
      mesh.setMatrixAt(i, matrix);
      color.set(palette.spines[book.color % palette.spines.length]!);
      if (book.shade < 0) color.multiplyScalar(1 + book.shade);
      else color.lerp(white, book.shade);
      mesh.setColorAt(i, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // A new shape or material makes a new mesh, which needs its books placed again.
  }, [books, palette.spines, geometry, material]);

  const boards = useMergedBoxes(useMemo(() => caseBoards(width, height, rows), [width, height, rows]));
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh geometry={boards}>
        <Surface color={palette.shelf} roughness={0.8} />
      </mesh>
      <instancedMesh ref={instanced} args={[geometry, material, books.length]} key={`${books.length}:${material.uuid}`} />
    </group>
  );
}

function Armchair({ position, rotationY, color }: { position: [number, number, number]; rotationY: number; color: string }) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh castShadow receiveShadow position={[0, 0.3, 0]}>
        <boxGeometry args={[0.95, 0.32, 0.85]} />
        <Surface color={color} roughness={0.95} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.78, -0.36]} rotation={[-0.12, 0, 0]}>
        <boxGeometry args={[0.95, 0.75, 0.2]} />
        <Surface color={color} roughness={0.95} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh castShadow receiveShadow key={side} position={[side * 0.52, 0.5, 0]}>
          <boxGeometry args={[0.16, 0.46, 0.85]} />
          <Surface color={color} roughness={0.95} />
        </mesh>
      ))}
      <mesh castShadow receiveShadow position={[0, 0.49, 0.05]}>
        <boxGeometry args={[0.8, 0.08, 0.7]} />
        <Surface color={color} roughness={1} />
      </mesh>
    </group>
  );
}

function FloorLamp({ position, color, isDark }: { position: [number, number, number]; color: string; isDark: boolean }) {
  const shadows = useContext(LevelContext) === "full";
  const light = useRef<THREE.PointLight>(null);
  // Nothing in the room moves, so the lamp's shadows are drawn once and kept.
  useEffect(() => {
    if (!light.current) return;
    light.current.shadow.autoUpdate = false;
    light.current.shadow.needsUpdate = true;
  }, [shadows]);
  return (
    <group position={position}>
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[0.18, 0.2, 0.04, 24]} />
        <Surface color="#2a2118" metalness={0.4} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.8, 0]}>
        <cylinderGeometry args={[0.015, 0.015, 1.6, 8]} />
        <Surface color="#2a2118" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0, 1.66, 0]}>
        <cylinderGeometry args={[0.16, 0.26, 0.3, 24, 1, true]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={isDark ? 1.4 : 0.5}
          side={THREE.DoubleSide}
          roughness={1}
        />
      </mesh>
      <pointLight
        ref={light}
        position={[0, 1.55, 0]}
        color={color}
        intensity={isDark ? 9 : 3}
        distance={7}
        decay={1.6}
        castShadow={shadows}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.002}
        shadow-normalBias={0.03}
        shadow-radius={3}
      />
    </group>
  );
}

function Window({ isDark }: { isDark: boolean }) {
  const sky = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    const gradient = ctx.createLinearGradient(0, 0, 0, 128);
    if (isDark) {
      gradient.addColorStop(0, "#0b1426");
      gradient.addColorStop(1, "#273a5c");
    } else {
      gradient.addColorStop(0, "#b9d3ea");
      gradient.addColorStop(1, "#f3e6cf");
    }
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 128);
    if (isDark) {
      ctx.fillStyle = "#f4ecd2";
      ctx.beginPath();
      ctx.arc(44, 26, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, [isDark]);
  useEffect(() => () => sky.dispose(), [sky]);

  const bars = useMergedBoxes(WINDOW_BARS);
  return (
    <group position={[0, 2.45, -ROOM_D / 2 + 0.02]}>
      <mesh>
        <planeGeometry args={[1.7, 2.6]} />
        <meshBasicMaterial map={sky} toneMapped={false} />
      </mesh>
      <mesh geometry={bars}>
        <Surface color="#3a2a1c" roughness={0.8} />
      </mesh>
      <WindowLight isDark={isDark} />
    </group>
  );
}

/** Light falling in through the window: moonlight at night, daylight by day. */
function WindowLight({ isDark }: { isDark: boolean }) {
  return (
    <directionalLight
      position={[0.4, 0.6, 1]}
      color={isDark ? "#7f97c8" : "#fff3dc"}
      intensity={isDark ? 0.6 : 1.4}
    />
  );
}

/** A warm spot hung from a beam, aimed at the bookcase below it. */
function BeamSpot({ x, color, intensity }: { x: number; color: string; intensity: number }) {
  const light = useRef<THREE.SpotLight>(null);
  useEffect(() => {
    const spot = light.current;
    if (!spot) return;
    spot.target.position.set(x, 0.8, -ROOM_D / 2);
    spot.target.updateMatrixWorld();
  }, [x]);
  return (
    <spotLight
      ref={light}
      position={[x, ROOM_H - 0.2, -1]}
      angle={0.7}
      penumbra={0.9}
      intensity={intensity}
      color={color}
      distance={9}
      decay={1.4}
    />
  );
}

/**
 * A shaft of warm light from a high window on the left, falling across the room from
 * the left bookcase to the right one, so the shelves never sit in the dark.
 */
const SHAFT_FROM = new THREE.Vector3(-5.7, ROOM_H - 0.1, -3.3);
const SHAFT_TO = new THREE.Vector3(3.6, 0.7, -4.15);

function LightShaft({ color, isDark }: { color: string; isDark: boolean }) {
  const light = useRef<THREE.SpotLight>(null);
  useEffect(() => {
    const spot = light.current;
    if (!spot) return;
    spot.target.position.copy(SHAFT_TO);
    spot.target.updateMatrixWorld();
  }, []);

  const { beam, glow } = useMemo(() => {
    const length = SHAFT_FROM.distanceTo(SHAFT_TO);
    const geometry = new THREE.CylinderGeometry(0.35, 1.5, length, 32, 1, true);
    // Fades out along the beam and toward its edges, so it reads as light in dusty air.
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext("2d")!;
    const along = ctx.createLinearGradient(0, 0, 0, 128);
    along.addColorStop(0, "#ffffff");
    along.addColorStop(0.55, "#6a6a6a");
    along.addColorStop(1, "#000000");
    ctx.fillStyle = along;
    ctx.fillRect(0, 0, 64, 128);
    const across = ctx.createLinearGradient(0, 0, 64, 0);
    across.addColorStop(0, "rgba(0,0,0,1)");
    across.addColorStop(0.3, "rgba(0,0,0,0)");
    across.addColorStop(0.7, "rgba(0,0,0,0)");
    across.addColorStop(1, "rgba(0,0,0,1)");
    ctx.fillStyle = across;
    ctx.fillRect(0, 0, 64, 128);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.set(2, 1);
    return { beam: geometry, glow: texture };
  }, []);
  useEffect(
    () => () => {
      beam.dispose();
      glow.dispose();
    },
    [beam, glow],
  );

  const placement = useMemo(() => {
    const mid = SHAFT_FROM.clone().add(SHAFT_TO).multiplyScalar(0.5);
    const up = SHAFT_FROM.clone().sub(SHAFT_TO).normalize();
    const quaternion = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    return { mid, quaternion };
  }, []);

  return (
    <>
      <spotLight
        ref={light}
        position={SHAFT_FROM.toArray()}
        angle={0.32}
        penumbra={0.85}
        intensity={isDark ? 34 : 18}
        color={color}
        distance={16}
        decay={1.2}
      />
      <mesh geometry={beam} position={placement.mid} quaternion={placement.quaternion} renderOrder={2}>
        <meshBasicMaterial
          color={color}
          alphaMap={glow}
          transparent
          opacity={isDark ? 0.16 : 0.1}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
          fog={false}
        />
      </mesh>
    </>
  );
}

function Dust({ color, lively }: { color: string; lively: boolean }) {
  const points = useRef<THREE.Points>(null);
  const geometry = useMemo(() => {
    const rand = seeded(77);
    const count = 220;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = 1.2 + rand() * 3.2;
      positions[i * 3 + 1] = 0.4 + rand() * 2.8;
      positions[i * 3 + 2] = -1.5 + rand() * 3.5;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((state, delta) => {
    if (!lively || !points.current) return;
    points.current.rotation.y += delta * 0.02;
    points.current.position.y = Math.sin(state.clock.elapsedTime * 0.2) * 0.08;
  });

  return (
    <points ref={points} geometry={geometry}>
      <pointsMaterial color={color} size={0.018} transparent opacity={0.55} sizeAttenuation depthWrite={false} />
    </points>
  );
}

/** The light level's camera: it stands still, so the room is drawn once and then rests. */
function StillCamera() {
  const { camera, invalidate } = useThree();
  useEffect(() => {
    camera.position.set(0, 1.65, 4.2);
    camera.lookAt(0, 1.5, -ROOM_D / 2);
    invalidate();
  }, [camera, invalidate]);
  return null;
}

/** Moves the camera a little with the pointer, then lets the scene sleep. */
function CameraDrift({ lively }: { lively: boolean }) {
  const { camera, invalidate } = useThree();
  const target = useRef(new THREE.Vector2(0, 0));
  const lookAt = useMemo(() => new THREE.Vector3(0, 1.5, -ROOM_D / 2), []);

  useEffect(() => {
    function onMove(event: PointerEvent) {
      target.current.set(event.clientX / window.innerWidth - 0.5, event.clientY / window.innerHeight - 0.5);
      invalidate();
    }
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [invalidate]);

  useFrame((_, delta) => {
    const goalX = target.current.x * 0.5;
    const goalY = 1.65 - target.current.y * 0.25;
    // By time, not by frame, so it follows the pointer equally fast at any frame rate.
    const k = 1 - Math.exp(-Math.min(delta, 0.05) * 3.7);
    camera.position.x += (goalX - camera.position.x) * k;
    camera.position.y += (goalY - camera.position.y) * k;
    camera.lookAt(lookAt);
    const settling = Math.abs(goalX - camera.position.x) + Math.abs(goalY - camera.position.y) > 0.001;
    if (settling && !lively) invalidate();
  });
  return null;
}

/**
 * Draws the room a few times in a row and waits for the graphics to finish each one,
 * which tells how long a frame really takes here, whatever the screen's refresh rate.
 * Stops early on a slow computer, so it never holds the page for long.
 */
function measureRoom(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): number | null {
  const context = gl.getContext();
  if (context.isContextLost()) return null;
  const pixel = new Uint8Array(4);
  const draw = () => {
    gl.render(scene, camera);
    // Reading one pixel back makes the browser wait until the frame is drawn.
    context.readPixels(0, 0, 1, 1, context.RGBA, context.UNSIGNED_BYTE, pixel);
  };
  draw(); // the first one also prepares the shaders
  const samples: number[] = [];
  let spent = 0;
  while (samples.length < 6 && spent < 120) {
    const start = performance.now();
    draw();
    const ms = performance.now() - start;
    samples.push(ms);
    spent += ms;
  }
  return context.isContextLost() ? null : typicalCost(samples);
}

/**
 * Measures the room for Auto: first while it is still hidden, to find the right level,
 * and later only if it moves jerkily, for example once the shelves are full of books.
 */
function QualityWatch({
  step,
  settled,
  onCost,
}: {
  step: number;
  settled: boolean;
  onCost: (step: number, cost: number | null) => void;
}) {
  const { gl, scene, camera } = useThree();
  const report = useRef(onCost);
  useEffect(() => {
    report.current = onCost;
  }, [onCost]);

  useEffect(() => {
    if (settled) return;
    let frame = 0;
    let waited = 0;
    // Two frames let the new level reach the canvas before it is timed.
    const wait = () => {
      waited += 1;
      if (waited < 3) {
        frame = window.requestAnimationFrame(wait);
        return;
      }
      let cost: number | null = null;
      try {
        cost = measureRoom(gl, scene, camera);
      } catch {
        // Without a measurement the room stays as it is.
      }
      report.current(step, cost);
    };
    frame = window.requestAnimationFrame(wait);
    return () => window.cancelAnimationFrame(frame);
  }, [settled, step, gl, scene, camera]);

  const watch = useRef({ last: 0, gaps: [] as number[], jerky: 0, quietUntil: 0, timer: 0 });
  useEffect(() => {
    const w = watch.current;
    w.last = 0;
    w.gaps = [];
    w.jerky = 0;
    // The page is busy loading right after a change; that isn't the room's doing.
    w.quietUntil = performance.now() + 2000;
    return () => window.clearTimeout(w.timer);
  }, [settled, step]);

  useFrame(() => {
    if (!settled || step === 0) return;
    const w = watch.current;
    const now = performance.now();
    const gap = now - w.last;
    w.last = now;
    if (now < w.quietUntil || gap > ASLEEP_MS) return;
    w.gaps.push(gap);
    if (w.gaps.length < 30) return;
    w.jerky = looksJerky(w.gaps) ? w.jerky + 1 : 0;
    w.gaps = [];
    if (w.jerky < 2) return;
    // Slow twice in a row. Time the room itself, since the screen, a battery saver or
    // the rest of the page can hold frames back too, and then a lighter room won't help.
    w.jerky = 0;
    w.quietUntil = now + 30_000;
    w.timer = window.setTimeout(() => {
      try {
        const cost = measureRoom(gl, scene, camera);
        if (cost !== null) report.current(step, cost);
      } catch {
        // Try again after the quiet time.
      }
    }, 0);
  });
  return null;
}

/** The shelves of the two back bookcases that a page's stage fills (see ShelfStage). */
export const STAGE_ROWS = [1, 2, 3] as const;
const NO_ROWS: readonly number[] = [];

function Scene({
  palette,
  isDark,
  lively,
  stage,
}: {
  palette: RoomPalette;
  isDark: boolean;
  lively: boolean;
  stage?: ReactNode;
}) {
  const reserved = stage ? STAGE_ROWS : NO_ROWS;
  const light = useContext(LevelContext) === "light";
  const { scene, gl, invalidate } = useThree();
  useEffect(() => {
    scene.fog = new THREE.Fog(palette.wall, 7, 15);
    scene.background = new THREE.Color(palette.wall);
    gl.toneMappingExposure = isDark ? 1.25 : 1.15;
    invalidate();
  }, [scene, gl, invalidate, palette.wall, isDark]);

  const wall = useMemo(() => new THREE.Color(palette.wall).lerp(new THREE.Color(palette.shelf), 0.35).getStyle(), [palette]);
  const floor = useMemo(() => new THREE.Color(palette.shelf).multiplyScalar(isDark ? 0.8 : 0.85).getStyle(), [palette.shelf, isDark]);
  const floorLines = useMergedBoxes(FLOOR_LINES);
  const chair = palette.spines[0]!;
  const rug = palette.spines[2]!;

  return (
    <>
      <hemisphereLight
        // At night the light level has no spots to lift the room out of the dark, so this does.
        color={isDark ? (light ? "#c9a77a" : "#6a5238") : "#fff4e0"}
        groundColor={isDark ? (light ? "#5a4430" : "#221810") : "#8a6f52"}
        intensity={isDark ? (light ? 1.7 : 0.85) : 1.1}
      />
      <ambientLight intensity={isDark ? 0.18 : 0.25} />
      {light ? (
        // One even warm light on the shelves stands in for the three spots below.
        <directionalLight position={[0.5, 3.5, 5]} color={isDark ? "#ffd9a0" : "#fff0d2"} intensity={isDark ? 1.4 : 0.7} />
      ) : (
        <>
          <LightShaft color={isDark ? "#ffd9a0" : "#fff0d2"} isDark={isDark} />
          {/* warm loft spots from the beams */}
          <BeamSpot x={-3.2} color={palette.lamp} intensity={isDark ? 18 : 5} />
          <BeamSpot x={3.2} color={palette.lamp} intensity={isDark ? 18 : 5} />
        </>
      )}

      {/* floor, walls, ceiling */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[ROOM_W, ROOM_D]} />
        <Surface color={floor} roughness={0.7} />
      </mesh>
      <mesh geometry={floorLines}>
        <meshBasicMaterial color="#000" transparent opacity={0.18} />
      </mesh>
      <mesh position={[0, ROOM_H / 2, -ROOM_D / 2]}>
        <planeGeometry args={[ROOM_W, ROOM_H]} />
        <Surface color={wall} roughness={1} />
      </mesh>
      <mesh position={[-ROOM_W / 2, ROOM_H / 2, 0]} rotation={[0, Math.PI / 2, 0]}>
        <planeGeometry args={[ROOM_D, ROOM_H]} />
        <Surface color={wall} roughness={1} />
      </mesh>
      <mesh position={[ROOM_W / 2, ROOM_H / 2, 0]} rotation={[0, -Math.PI / 2, 0]}>
        <planeGeometry args={[ROOM_D, ROOM_H]} />
        <Surface color={wall} roughness={1} />
      </mesh>
      <mesh position={[0, ROOM_H, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[ROOM_W, ROOM_D]} />
        <Surface color={isDark ? "#0d0906" : wall} roughness={1} />
      </mesh>
      {/* loft beams */}
      {[-2.6, 0, 2.6].map((z) => (
        <mesh key={z} position={[0, ROOM_H - 0.15, z]}>
          <boxGeometry args={[ROOM_W, 0.25, 0.22]} />
          <Surface color={palette.shelf} roughness={0.9} />
        </mesh>
      ))}

      {/* bookcases: two on the back wall around the window, one along each side */}
      <Bookcase position={[-3.4, 0, -ROOM_D / 2 + 0.05]} width={3.6} height={3.9} rows={6} seed={11} palette={palette} skipRows={reserved} />
      <Bookcase position={[3.4, 0, -ROOM_D / 2 + 0.05]} width={3.6} height={3.9} rows={6} seed={23} palette={palette} skipRows={reserved} />
      <Bookcase position={[-ROOM_W / 2 + 0.05, 0, -1.2]} rotationY={Math.PI / 2} width={4} height={3.9} rows={6} seed={37} palette={palette} />
      <Bookcase position={[ROOM_W / 2 - 0.05, 0, -1.2]} rotationY={-Math.PI / 2} width={4} height={3.9} rows={6} seed={51} palette={palette} />

      <Window isDark={isDark} />

      {/* reading corner */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[1.6, 0.005, -1.4]} receiveShadow>
        <circleGeometry args={[1.5, 48]} />
        <Surface color={rug} roughness={1} />
      </mesh>
      <Armchair position={[2.1, 0, -1.7]} rotationY={-0.5} color={chair} />
      <Armchair position={[0.6, 0, -2.2]} rotationY={0.35} color={palette.spines[1]!} />
      <mesh position={[1.35, 0.28, -1.0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.32, 0.32, 0.04, 32]} />
        <Surface color={palette.shelf} roughness={0.7} />
      </mesh>
      <mesh position={[1.35, 0.14, -1.0]} castShadow>
        <cylinderGeometry args={[0.04, 0.06, 0.26, 12]} />
        <Surface color={palette.shelf} roughness={0.7} />
      </mesh>
      {/* a small stack of books on the table */}
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[1.32 + i * 0.01, 0.32 + i * 0.045, -1.0]} rotation={[0, i * 0.3, 0]}>
          <boxGeometry args={[0.26, 0.04, 0.18]} />
          <Surface color={palette.spines[(i + 3) % palette.spines.length]!} roughness={0.8} />
        </mesh>
      ))}
      <FloorLamp position={[4.05, 0, -2.4]} color={palette.lamp} isDark={isDark} />

      {light ? null : <Dust color={palette.lamp} lively={lively} />}
      {stage ? stage : light ? <StillCamera /> : <CameraDrift lively={lively} />}
    </>
  );
}

export default function Room3D({
  palette,
  isDark,
  lively,
  step,
  settled,
  strongestCard,
  onCost,
  onReady,
  onFail,
  stage,
}: {
  palette: RoomPalette;
  isDark: boolean;
  lively: boolean;
  /** Where on the ladder in roomQuality.ts to draw. */
  step: number;
  /** False while Auto is still finding the level; the room is measured and stays hidden. */
  settled: boolean;
  /** Ask a computer with two graphics cards for the stronger one, at the cost of battery. */
  strongestCard: boolean;
  /** Auto's measurements; left out when the reader picked the level. */
  onCost?: (step: number, cost: number | null) => void;
  onReady?: () => void;
  onFail?: () => void;
  /** A page's own things in the room; it then steers the camera itself. */
  stage?: ReactNode;
}) {
  const { level } = ROOM_STEPS[step]!;
  // The browser fixes these two when the canvas is made; a new room picks them up.
  const [gl] = useState(() => ({
    antialias: level !== "light",
    powerPreference: strongestCard ? ("high-performance" as const) : ("low-power" as const),
    alpha: false,
  }));
  const [drawn, setDrawn] = useState(false);
  const ready = useRef(onReady);
  useEffect(() => {
    ready.current = onReady;
  }, [onReady]);
  useEffect(() => {
    if (drawn && settled) ready.current?.();
  }, [drawn, settled]);

  // The light level has no dust to move, so it can always rest between changes.
  const moving = lively && level !== "light";
  return (
    <Canvas
      className="!absolute inset-0"
      dpr={dprForStep(step, typeof window === "undefined" ? 1 : window.devicePixelRatio)}
      frameloop={moving ? "always" : "demand"}
      shadows={level === "full" ? "percentage" : false}
      camera={{ position: [0, 1.65, 4.2], fov: 55, near: 0.1, far: 40 }}
      gl={gl}
      onCreated={({ gl: renderer }) => {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.domElement.addEventListener("webglcontextlost", () => onFail?.(), { once: true });
        window.requestAnimationFrame(() => setDrawn(true));
      }}
    >
      <LevelContext.Provider value={level}>
        <Scene palette={palette} isDark={isDark} lively={moving} stage={stage} />
      </LevelContext.Provider>
      {onCost ? <QualityWatch step={step} settled={settled} onCost={onCost} /> : null}
    </Canvas>
  );
}
