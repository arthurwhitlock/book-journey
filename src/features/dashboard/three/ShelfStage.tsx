"use client";

import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

import type { RoomPalette } from "@/components/background/themes";
import {
  makeCoverTexture,
  makeNoteTexture,
  makePageTexture,
  makeSignTexture,
  makeSpineTexture,
  type PageButton,
  type PageHitBox,
} from "./shelfTextures";

/**
 * The dashboard inside the 3D room. The two bookcases on the back wall are the
 * menu: the left one holds the sessions you host (and a blank notebook to start a
 * new one), the right one holds sessions you can join. Each session is a book.
 * Take one out and it comes to you; drag it to turn it around, click it to open
 * it, and the first page shows what it is with buttons to act on it.
 *
 * The page around it (ShelfDashboard) owns the state, so the same actions work
 * from the keyboard and screen readers.
 */

export type ShelfId = "mine" | "join";

export type ShelfBookItem = {
  id: string;
  shelf: ShelfId;
  /** Lower shelf on the left case: tips and support live there. */
  lowShelf?: boolean;
  kind: "session" | "create" | "extra";
  title: string;
  subtitle?: string;
  coverUrl?: string;
  live?: boolean;
  seed: number;
  /** A fixed cover colour; otherwise one from the room's palette. */
  color?: string;
  page: { heading: string; lines: string[]; buttons: PageButton[] };
};

export type ShelfStageProps = {
  palette: RoomPalette;
  isDark: boolean;
  books: ShelfBookItem[];
  emptyJoinText: string[] | null;
  hoveredId: string | null;
  selectedId: string | null;
  opened: boolean;
  focusShelf: ShelfId | null;
  reducedMotion: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  onToggleOpen: () => void;
  onAction: (bookId: string, actionId: string) => void;
  onFocusShelf: (shelf: ShelfId | null) => void;
};

const CASE_X: Record<ShelfId, number> = { mine: -3.4, join: 3.4 };
const CASE_Z = -4.45;
const CASE_W = 3.6;
const ROW_H = 3.9 / 6;
const SESSION_ROWS = [3, 2];
const LOW_ROW = 1;
const BOOK_DEPTH = 0.26;
const INSPECT_DISTANCE = 1.25;
const INSPECT_SCALE = 2;
const OPEN_ANGLE = -Math.PI * 0.86;

type Slot = { position: THREE.Vector3; thickness: number; height: number };

function bookSize(item: ShelfBookItem) {
  const thickness = item.kind === "create" ? 0.1 : 0.072 + (item.seed % 4) * 0.008;
  const height = item.kind === "create" ? 0.46 : 0.5 - (item.seed % 3) * 0.025;
  return { thickness, height };
}

/** Where each book stands: left to right along a shelf, then on the next shelf down. */
function layoutSlots(books: ShelfBookItem[]) {
  const slots = new Map<string, Slot>();
  for (const shelf of ["mine", "join"] as const) {
    const placeRow = (items: ShelfBookItem[], rows: number[]) => {
      let rowIndex = 0;
      let x = -CASE_W / 2 + 0.08;
      for (const item of items) {
        const { thickness, height } = bookSize(item);
        if (x + thickness > CASE_W / 2 - 0.08) {
          rowIndex += 1;
          x = -CASE_W / 2 + 0.08;
          if (rowIndex >= rows.length) break;
        }
        const floor = rows[rowIndex]! * ROW_H + 0.03;
        slots.set(
          item.id,
          {
            position: new THREE.Vector3(CASE_X[shelf] + x + thickness / 2, floor + height / 2, CASE_Z + 0.02 + 0.15),
            thickness,
            height,
          },
        );
        x += thickness + 0.01;
      }
    };
    placeRow(
      books.filter((b) => b.shelf === shelf && !b.lowShelf),
      SESSION_ROWS,
    );
    placeRow(
      books.filter((b) => b.shelf === shelf && b.lowShelf),
      [LOW_ROW],
    );
  }
  return slots;
}

/** Shared drag state for the book in your hands. */
type Turn = { yaw: number; pitch: number; goalYaw: number; goalPitch: number };

function ShelfBook({
  item,
  slot,
  color,
  accent,
  hovered,
  selected,
  opened,
  turn,
  reducedMotion,
  onHover,
  onSelect,
  onToggleOpen,
  onAction,
}: {
  item: ShelfBookItem;
  slot: Slot;
  color: string;
  accent: string;
  hovered: boolean;
  selected: boolean;
  opened: boolean;
  turn: RefObject<Turn>;
  reducedMotion: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  onToggleOpen: () => void;
  onAction: (bookId: string, actionId: string) => void;
}) {
  const group = useRef<THREE.Group>(null);
  const hinge = useRef<THREE.Group>(null);
  const { invalidate } = useThree();
  const { thickness: T, height: H } = slot;
  const D = BOOK_DEPTH;

  const spine = useMemo(
    () => makeSpineTexture({ title: item.title, color, live: item.live, accent }),
    [item.title, color, item.live, accent],
  );
  useEffect(() => () => spine.dispose(), [spine]);

  // Covers and pages are only drawn for the book in your hands.
  const cover = useMemo(
    () =>
      selected
        ? makeCoverTexture({
            title: item.title,
            subtitle: item.subtitle,
            color,
            accent,
            badge: item.live ? "LIVE" : undefined,
            coverUrl: item.coverUrl,
            onUpdate: invalidate,
          })
        : null,
    [selected, item.title, item.subtitle, item.coverUrl, item.live, color, accent, invalidate],
  );
  useEffect(() => () => cover?.dispose(), [cover]);

  const page = useMemo(
    () =>
      selected
        ? makePageTexture({
            heading: item.page.heading,
            title: item.title,
            lines: item.page.lines,
            buttons: item.page.buttons,
            accent,
          })
        : null,
    [selected, item.page, item.title, accent],
  );
  useEffect(() => () => page?.texture.dispose(), [page]);
  const hitBoxes = useRef<PageHitBox[]>([]);
  hitBoxes.current = page?.boxes ?? [];

  const goalPos = useMemo(() => new THREE.Vector3(), []);
  const goalQuat = useMemo(() => new THREE.Quaternion(), []);
  const faceCamera = useMemo(() => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2), []);
  const turnQuat = useMemo(() => new THREE.Quaternion(), []);
  const turnEuler = useMemo(() => new THREE.Euler(0, 0, 0, "YXZ"), []);
  const dir = useMemo(() => new THREE.Vector3(), []);
  const down = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    // Start on the shelf.
    group.current?.position.copy(slot.position);
    invalidate();
    // Only on first placement; later moves ease in useFrame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    invalidate();
  }, [hovered, selected, opened, slot, invalidate]);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const camera = state.camera;
    const dt = Math.min(delta, 0.05);
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 7);
    let goalScale = 1;
    if (selected) {
      camera.getWorldDirection(dir);
      down.set(0, -1, 0).applyQuaternion(camera.quaternion).multiplyScalar(0.04);
      goalPos.copy(camera.position).addScaledVector(dir, INSPECT_DISTANCE).add(down);
      const t = turn.current!;
      const tk = reducedMotion ? 1 : 1 - Math.exp(-dt * 10);
      t.yaw += (t.goalYaw - t.yaw) * tk;
      t.pitch += (t.goalPitch - t.pitch) * tk;
      turnEuler.set(t.pitch, t.yaw, 0);
      turnQuat.setFromEuler(turnEuler);
      goalQuat.copy(camera.quaternion).multiply(turnQuat).multiply(faceCamera);
      goalScale = INSPECT_SCALE;
    } else {
      goalPos.copy(slot.position);
      if (hovered) goalPos.z += 0.12;
      goalQuat.identity();
    }
    g.position.lerp(goalPos, k);
    g.quaternion.slerp(goalQuat, k);
    const s = g.scale.x + (goalScale - g.scale.x) * k;
    g.scale.setScalar(s);

    const hingeGoal = selected && opened ? OPEN_ANGLE : 0;
    if (hinge.current) {
      const hk = reducedMotion ? 1 : 1 - Math.exp(-dt * 6);
      hinge.current.rotation.y += (hingeGoal - hinge.current.rotation.y) * hk;
    }

    const t = turn.current!;
    const moving =
      g.position.distanceToSquared(goalPos) > 1e-7 ||
      Math.abs(g.quaternion.angleTo(goalQuat)) > 1e-4 ||
      Math.abs(goalScale - s) > 1e-4 ||
      (hinge.current ? Math.abs(hingeGoal - hinge.current.rotation.y) > 1e-4 : false) ||
      (selected && (Math.abs(t.goalYaw - t.yaw) > 1e-4 || Math.abs(t.goalPitch - t.pitch) > 1e-4));
    if (moving) invalidate();
  });

  // Dragging turns the book; a click without moving opens it, or presses a page button.
  const press = useRef<{ x: number; y: number; moved: boolean; uv: THREE.Vector2 | null } | null>(null);

  function handlePointerDown(event: ThreeEvent<PointerEvent>) {
    event.stopPropagation();
    if (!selected) return;
    const isPage = event.object.userData.page === true;
    press.current = { x: event.clientX, y: event.clientY, moved: false, uv: isPage && event.uv ? event.uv.clone() : null };
    const startYaw = turn.current!.goalYaw;
    const startPitch = turn.current!.goalPitch;
    document.body.style.cursor = "grabbing";

    const onMove = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (!p.moved && Math.hypot(dx, dy) > 5) p.moved = true;
      if (p.moved && !opened) {
        const t = turn.current!;
        t.goalYaw = startYaw + dx * 0.012;
        t.goalPitch = THREE.MathUtils.clamp(startPitch + dy * 0.008, -1.1, 1.1);
        invalidate();
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.style.cursor = "";
      const p = press.current;
      press.current = null;
      if (!p || p.moved) return;
      if (opened && p.uv) {
        const hit = hitBoxes.current.find(
          (box) => p.uv!.x >= box.u0 && p.uv!.x <= box.u1 && p.uv!.y >= box.v0 && p.uv!.y <= box.v1,
        );
        if (hit) {
          onAction(item.id, hit.id);
          return;
        }
        return;
      }
      onToggleOpen();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  const boardColor = color;
  const pagesColor = "#efe4cc";

  return (
    <group
      ref={group}
      onPointerOver={(event) => {
        event.stopPropagation();
        if (!selected) onHover(item.id);
        document.body.style.cursor = selected ? "grab" : "pointer";
      }}
      onPointerOut={(event) => {
        event.stopPropagation();
        onHover(null);
        if (!press.current) document.body.style.cursor = "";
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (!selected) onSelect(item.id);
      }}
      onPointerDown={handlePointerDown}
    >
      {/* page block */}
      <mesh position={[0, 0, -0.004]}>
        <boxGeometry args={[T - 0.012, H - 0.016, D - 0.012]} />
        <meshStandardMaterial color={pagesColor} roughness={0.95} />
      </mesh>
      {/* back board */}
      <mesh position={[-T / 2 + 0.003, 0, 0]}>
        <boxGeometry args={[0.006, H, D]} />
        <meshStandardMaterial color={boardColor} roughness={0.7} />
      </mesh>
      {/* spine */}
      <mesh position={[0, 0, D / 2 - 0.003]}>
        <boxGeometry args={[T, H, 0.006]} />
        <meshStandardMaterial color={boardColor} roughness={0.7} />
      </mesh>
      <mesh position={[0, 0, D / 2 + 0.0002]}>
        <planeGeometry args={[T, H]} />
        <meshStandardMaterial
          map={spine}
          roughness={0.7}
          emissive={hovered ? accent : "#000000"}
          emissiveIntensity={hovered ? 0.18 : 0}
        />
      </mesh>
      {/* first page, under the front cover */}
      {page ? (
        <mesh position={[T / 2 - 0.0055, 0, -0.004]} rotation={[0, Math.PI / 2, 0]} userData={{ page: true }}>
          <planeGeometry args={[D - 0.014, H - 0.02]} />
          <meshStandardMaterial map={page.texture} roughness={0.95} />
        </mesh>
      ) : null}
      {/* front board, hinged at the spine */}
      <group ref={hinge} position={[T / 2 - 0.003, 0, D / 2]}>
        <mesh position={[0, 0, -D / 2]}>
          <boxGeometry args={[0.006, H, D]} />
          <meshStandardMaterial color={boardColor} roughness={0.7} />
        </mesh>
        {cover ? (
          <mesh position={[0.0032, 0, -D / 2]} rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[D, H]} />
            <meshStandardMaterial map={cover} roughness={0.6} />
          </mesh>
        ) : null}
        {/* the inside of the cover, seen when it is open */}
        <mesh position={[-0.0032, 0, -D / 2]} rotation={[0, -Math.PI / 2, 0]}>
          <planeGeometry args={[D, H]} />
          <meshStandardMaterial color="#e6d8bb" roughness={0.95} />
        </mesh>
      </group>
    </group>
  );
}

function ShelfSign({
  shelf,
  text,
  wood,
  ink,
  active,
  onFocusShelf,
}: {
  shelf: ShelfId;
  text: string;
  wood: string;
  ink: string;
  active: boolean;
  onFocusShelf: (shelf: ShelfId | null) => void;
}) {
  const texture = useMemo(() => makeSignTexture({ text, wood, ink }), [text, wood, ink]);
  useEffect(() => () => texture.dispose(), [texture]);
  const x = CASE_X[shelf];
  return (
    <group position={[x, 4.12, CASE_Z + 0.36]}>
      {[-0.7, 0.7].map((dx) => (
        <mesh key={dx} position={[dx, 0.24, -0.02]}>
          <cylinderGeometry args={[0.006, 0.006, 0.36, 6]} />
          <meshStandardMaterial color="#5a4632" metalness={0.4} roughness={0.5} />
        </mesh>
      ))}
      <mesh
        onClick={(event) => {
          event.stopPropagation();
          onFocusShelf(active ? null : shelf);
        }}
        onPointerOver={() => {
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          document.body.style.cursor = "";
        }}
      >
        <boxGeometry args={[1.9, 0.36, 0.03]} />
        <meshStandardMaterial attach="material-0" color={wood} />
        <meshStandardMaterial attach="material-1" color={wood} />
        <meshStandardMaterial attach="material-2" color={wood} />
        <meshStandardMaterial attach="material-3" color={wood} />
        <meshStandardMaterial attach="material-4" map={texture} roughness={0.8} />
        <meshStandardMaterial attach="material-5" color={wood} />
      </mesh>
    </group>
  );
}

function ShelfNote({ lines }: { lines: string[] }) {
  const texture = useMemo(() => makeNoteTexture(lines), [lines]);
  useEffect(() => () => texture.dispose(), [texture]);
  const floor = SESSION_ROWS[0]! * ROW_H + 0.03;
  return (
    <mesh position={[CASE_X.join, floor + 0.18, CASE_Z + 0.2]} rotation={[-0.12, 0, 0]}>
      <planeGeometry args={[0.54, 0.36]} />
      <meshStandardMaterial map={texture} roughness={0.95} />
    </mesh>
  );
}

/** Walks the camera between the whole room and one bookcase, with a little pointer sway. */
function CameraRig({ focusShelf, selected, reducedMotion }: { focusShelf: ShelfId | null; selected: boolean; reducedMotion: boolean }) {
  const { camera, invalidate } = useThree();
  const pointer = useRef(new THREE.Vector2(0, 0));
  const look = useRef(new THREE.Vector3(0, 1.5, -4.5));
  const goalPos = useMemo(() => new THREE.Vector3(), []);
  const goalLook = useMemo(() => new THREE.Vector3(), []);
  const light = useRef<THREE.PointLight>(null);

  useEffect(() => {
    function onMove(event: PointerEvent) {
      pointer.current.set(event.clientX / window.innerWidth - 0.5, event.clientY / window.innerHeight - 0.5);
      invalidate();
    }
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [invalidate]);

  useEffect(() => {
    invalidate();
  }, [focusShelf, selected, invalidate]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 3.2);
    const sway = selected ? 0.05 : focusShelf ? 0.15 : 0.45;
    if (focusShelf) {
      const side = focusShelf === "mine" ? -1 : 1;
      goalPos.set(side * 1.55 + pointer.current.x * sway, 1.78 - pointer.current.y * sway * 0.4, 0.4);
      goalLook.set(side * 3.1, 1.72, CASE_Z);
    } else {
      goalPos.set(pointer.current.x * sway, 1.65 - pointer.current.y * 0.25, 4.2);
      goalLook.set(0, 1.5, -4.5);
    }
    camera.position.lerp(goalPos, k);
    look.current.lerp(goalLook, k);
    camera.lookAt(look.current);
    if (light.current) {
      light.current.position.copy(camera.position).add(new THREE.Vector3(0.4, 0.5, 0));
      const goal = selected ? 3 : 0;
      light.current.intensity += (goal - light.current.intensity) * k;
    }
    const settling =
      camera.position.distanceToSquared(goalPos) > 1e-6 ||
      look.current.distanceToSquared(goalLook) > 1e-6 ||
      (light.current ? Math.abs((selected ? 3 : 0) - light.current.intensity) > 1e-3 : false);
    if (settling) invalidate();
  });

  return <pointLight ref={light} intensity={0} distance={5} decay={2} color="#fff1dc" />;
}

export default function ShelfStage({
  palette,
  books,
  emptyJoinText,
  hoveredId,
  selectedId,
  opened,
  focusShelf,
  reducedMotion,
  onHover,
  onSelect,
  onToggleOpen,
  onAction,
  onFocusShelf,
}: ShelfStageProps) {
  const slots = useMemo(() => layoutSlots(books), [books]);
  const turn = useRef<Turn>({ yaw: 0, pitch: 0, goalYaw: 0, goalPitch: 0 });
  const accent = palette.lamp;

  useEffect(() => {
    turn.current = { yaw: 0, pitch: 0, goalYaw: 0, goalPitch: 0 };
  }, [selectedId]);

  useEffect(() => {
    // An open book faces you so its page can be read.
    if (opened) {
      turn.current.goalYaw = 0;
      turn.current.goalPitch = 0;
    }
  }, [opened]);

  useEffect(() => () => {
    document.body.style.cursor = "";
  }, []);

  const signInk = useMemo(() => {
    const c = new THREE.Color(palette.shelf);
    return c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722 > 0.4 ? "#2a1d12" : "#f1e2c4";
  }, [palette.shelf]);
  const signWood = useMemo(() => new THREE.Color(palette.shelf).multiplyScalar(0.8).getStyle(), [palette.shelf]);

  return (
    <>
      <CameraRig focusShelf={focusShelf} selected={selectedId !== null} reducedMotion={reducedMotion} />
      <ShelfSign shelf="mine" text="My sessions" wood={signWood} ink={signInk} active={focusShelf === "mine"} onFocusShelf={onFocusShelf} />
      <ShelfSign shelf="join" text="Join a session" wood={signWood} ink={signInk} active={focusShelf === "join"} onFocusShelf={onFocusShelf} />
      {emptyJoinText ? <ShelfNote lines={emptyJoinText} /> : null}
      {books.map((item) => {
        const slot = slots.get(item.id);
        if (!slot) return null;
        const color = item.color ?? palette.spines[item.seed % palette.spines.length]!;
        return (
          <ShelfBook
            key={item.id}
            item={item}
            slot={slot}
            color={color}
            accent={accent}
            hovered={hoveredId === item.id}
            selected={selectedId === item.id}
            opened={opened}
            turn={turn}
            reducedMotion={reducedMotion}
            onHover={onHover}
            onSelect={onSelect}
            onToggleOpen={onToggleOpen}
            onAction={onAction}
          />
        );
      })}
    </>
  );
}
