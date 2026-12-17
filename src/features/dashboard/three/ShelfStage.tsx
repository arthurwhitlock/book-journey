"use client";

import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import type { RoomPalette } from "@/components/background/themes";
import {
  getPageEdgeTexture,
  makeCoverTexture,
  makeInsidePageTexture,
  makeNoteTexture,
  makePageTexture,
  makeSignTexture,
  makeSpineTexture,
  type InsidePage,
  type PageButton,
  type PageHitBox,
} from "./shelfTextures";

/** What is written inside the open book: its own text set as pages, or a short note. */
export type ShelfInside = { pages: InsidePage[]; index: number; note?: string[] };

/**
 * The dashboard inside the 3D room. The two bookcases on the back wall are the
 * menu: the left one holds the sessions you host (and a blank notebook to start a
 * new one), the right one holds sessions you can join. Each session is a book.
 * Take one out and it comes to you; drag it to turn it around, click it to open
 * it. Inside the cover is what it is, with buttons to act on it; the right-hand
 * page holds the book's own text from where the group is reading, and the
 * corners turn the pages.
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
  /** Where the text inside the book comes from: a session's shared book file. */
  source?: {
    sessionId: string;
    format?: "epub" | "pdf";
    passage?: { section: number; start: number; end: number };
    synopsis?: string;
    /** Only people in the session can open its book file. */
    member: boolean;
    ended?: boolean;
  };
};

export type ShelfStageProps = {
  palette: RoomPalette;
  isDark: boolean;
  books: ShelfBookItem[];
  emptyJoinText: string[] | null;
  hoveredId: string | null;
  selectedId: string | null;
  opened: boolean;
  /** The pages inside the book in your hands. */
  inside: ShelfInside | null;
  focusShelf: ShelfId | null;
  reducedMotion: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  onToggleOpen: () => void;
  onAction: (bookId: string, actionId: string) => void;
  onFocusShelf: (shelf: ShelfId | null) => void;
  /** Camera distance to the focused shelf; changed by the wheel here and by the page's buttons. */
  zoom: ShelfZoom;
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
/** Screen kept free for the page header above a held book, and for its buttons below it, in pixels. */
const HELD_TOP = 138;
const HELD_BOTTOM = 142;
const OPEN_ANGLE = -Math.PI * 0.86;
/** A turning page comes to rest just above the open cover. */
const LEAF_END = -Math.PI * 0.84;
const LEAF_SPEED = 5.2;
/** Board thickness, how far the boards stand past the pages, and how far the spine bulges. */
const BOARD = 0.0075;
const SQUARE = 0.006;
const SPINE_BULGE = 0.42;

type Slot = { position: THREE.Vector3; thickness: number; height: number };

function bookSize(item: ShelfBookItem) {
  const thickness = item.kind === "create" ? 0.1 : 0.07 + (item.seed % 5) * 0.008;
  const height = item.kind === "create" ? 0.46 : 0.5 - (item.seed % 4) * 0.022;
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
  inside,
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
  inside: ShelfInside | null;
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
            side: "left",
          })
        : null,
    [selected, item.page, item.title, accent],
  );
  useEffect(() => () => page?.texture.dispose(), [page]);
  const hitBoxes = useRef<PageHitBox[]>([]);
  hitBoxes.current = page?.boxes ?? [];

  // The book's own pages, drawn when first seen and kept while the book is open.
  const insidePages = inside?.pages ?? null;
  const insideNote = inside?.note ?? null;
  const pageCache = useMemo(() => {
    const made = new Map<number, ReturnType<typeof makeInsidePageTexture>>();
    const get = (index: number) => {
      let found = made.get(index);
      if (!found) {
        found = makeInsidePageTexture({
          page: insidePages?.[index] ?? null,
          number: index + 1,
          total: insideNote ? 0 : insidePages?.length ?? 0,
          title: item.title,
          note: insideNote ?? undefined,
          accent,
        });
        made.set(index, found);
      }
      return found;
    };
    return { get, made };
  }, [insidePages, insideNote, item.title, accent]);
  useEffect(
    () => () => {
      for (const made of pageCache.made.values()) made.texture.dispose();
    },
    [pageCache],
  );

  const rightMat = useRef<THREE.MeshStandardMaterial>(null);
  const leafMat = useRef<THREE.MeshStandardMaterial>(null);
  const leafGroup = useRef<THREE.Group>(null);
  const shownIndex = useRef(0);
  const textBoxes = useRef<PageHitBox[]>([]);
  // A page in flight: it turns from one angle to the other, then the page under it settles.
  const leaf = useRef<{ from: number; to: number; t: number; settle: number | null } | null>(null);
  const wantedIndex = selected && inside ? Math.max(0, Math.min(inside.index, (inside.pages.length || 1) - 1)) : 0;

  function showRight(index: number) {
    shownIndex.current = index;
    const made = pageCache.get(index);
    textBoxes.current = made.boxes;
    if (rightMat.current) {
      rightMat.current.map = made.texture;
      rightMat.current.needsUpdate = true;
    }
  }

  // A new set of pages (another book, or the text has loaded) starts without a turn.
  useEffect(() => {
    if (!selected) return;
    leaf.current = null;
    if (leafGroup.current) leafGroup.current.visible = false;
    showRight(wantedIndex);
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCache, selected]);

  // Turning to another page: forward, the old page lifts off and travels to the left;
  // back, the earlier page comes over from the left and lands on the right.
  useEffect(() => {
    if (!selected) return;
    const from = shownIndex.current;
    if (wantedIndex === from) return;
    if (reducedMotion || !opened || !leafMat.current || !leafGroup.current) {
      showRight(wantedIndex);
      invalidate();
      return;
    }
    const forward = wantedIndex > from;
    leafMat.current.map = pageCache.get(forward ? from : wantedIndex).texture;
    leafMat.current.needsUpdate = true;
    if (forward) {
      showRight(wantedIndex);
      leaf.current = { from: 0, to: LEAF_END, t: 0, settle: null };
    } else {
      leaf.current = { from: LEAF_END, to: 0, t: 0, settle: wantedIndex };
    }
    leafGroup.current.visible = true;
    leafGroup.current.rotation.y = leaf.current.from;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedIndex]);

  const goalPos = useMemo(() => new THREE.Vector3(), []);
  const goalQuat = useMemo(() => new THREE.Quaternion(), []);
  const faceCamera = useMemo(() => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2), []);
  const turnQuat = useMemo(() => new THREE.Quaternion(), []);
  const turnEuler = useMemo(() => new THREE.Euler(0, 0, 0, "YXZ"), []);
  const dir = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  const right = useMemo(() => new THREE.Vector3(), []);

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
      // Close to the shelf there is less room, so the book comes nearer and is drawn smaller.
      const room = (camera.position.z - (CASE_Z + 0.42)) / Math.max(0.3, -dir.z);
      const distance = THREE.MathUtils.clamp(room, 0.45, INSPECT_DISTANCE);
      // The whole book stays between the header and the buttons, whatever its height.
      const perPixel = (2 * distance * Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2))) / state.size.height;
      const free = Math.max(240, state.size.height - HELD_TOP - HELD_BOTTOM) * perPixel;
      up.set(0, 1, 0).applyQuaternion(camera.quaternion).multiplyScalar(((HELD_BOTTOM - HELD_TOP) / 2) * perPixel);
      goalPos.copy(camera.position).addScaledVector(dir, distance).add(up);
      const t = turn.current!;
      const tk = reducedMotion ? 1 : 1 - Math.exp(-dt * 10);
      t.yaw += (t.goalYaw - t.yaw) * tk;
      t.pitch += (t.goalPitch - t.pitch) * tk;
      turnEuler.set(t.pitch, t.yaw, 0);
      turnQuat.setFromEuler(turnEuler);
      goalQuat.copy(camera.quaternion).multiply(turnQuat).multiply(faceCamera);
      goalScale = Math.min(INSPECT_SCALE * (distance / INSPECT_DISTANCE), free / H);
      // Open, the two pages meet at the spine; move the book so the spread is centred.
      if (opened) {
        right.set(1, 0, 0).applyQuaternion(camera.quaternion);
        goalPos.addScaledVector(right, (D / 2) * goalScale);
      }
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

    let turning = false;
    const flying = leaf.current;
    if (flying && leafGroup.current) {
      flying.t = Math.min(1, flying.t + dt * LEAF_SPEED * 0.5);
      const e = flying.t < 0.5 ? 2 * flying.t * flying.t : 1 - Math.pow(-2 * flying.t + 2, 2) / 2;
      leafGroup.current.rotation.y = flying.from + (flying.to - flying.from) * e;
      if (flying.t >= 1) {
        if (flying.settle !== null) showRight(flying.settle);
        leaf.current = null;
        leafGroup.current.visible = false;
      }
      turning = true;
    }

    const t = turn.current!;
    const moving =
      turning ||
      g.position.distanceToSquared(goalPos) > 1e-7 ||
      Math.abs(g.quaternion.angleTo(goalQuat)) > 1e-4 ||
      Math.abs(goalScale - s) > 1e-4 ||
      (hinge.current ? Math.abs(hingeGoal - hinge.current.rotation.y) > 1e-4 : false) ||
      (selected && (Math.abs(t.goalYaw - t.yaw) > 1e-4 || Math.abs(t.goalPitch - t.pitch) > 1e-4));
    if (moving) invalidate();
  });

  // Dragging turns the book; a click without moving opens it, or presses a page button.
  const press = useRef<{
    x: number;
    y: number;
    moved: boolean;
    uv: THREE.Vector2 | null;
    side: "info" | "text" | null;
  } | null>(null);

  function handlePointerDown(event: ThreeEvent<PointerEvent>) {
    event.stopPropagation();
    if (!selected) return;
    const side = event.object.userData.page as "info" | "text" | undefined;
    press.current = {
      x: event.clientX,
      y: event.clientY,
      moved: false,
      uv: side && event.uv ? event.uv.clone() : null,
      side: side ?? null,
    };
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
        const boxes = p.side === "text" ? textBoxes.current : hitBoxes.current;
        const hit = boxes.find(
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

  // Shapes: two rounded boards, a page block set in between them, and a spine
  // that bulges out a little like a real hardback.
  const inner = D - 0.004;
  const shapes = useMemo(() => {
    const board = new RoundedBoxGeometry(BOARD, H, inner, 2, 0.0028);
    // Leaves room under the front board for the text page and the page being turned.
    const pagesW = Math.max(0.01, T - BOARD * 2 - 0.004);
    const pagesD = inner - SQUARE;
    const pages = new THREE.BoxGeometry(pagesW, H - SQUARE * 2, pagesD);
    const spineShape = new THREE.CylinderGeometry(T / 2, T / 2, H, 24, 1, true, -Math.PI / 2, Math.PI);
    return { board, pages, pagesD, spine: spineShape };
  }, [T, H, inner]);
  useEffect(
    () => () => {
      shapes.board.dispose();
      shapes.pages.dispose();
      shapes.spine.dispose();
    },
    [shapes],
  );
  const edge = useMemo(() => getPageEdgeTexture(), []);
  const boardDark = useMemo(() => new THREE.Color(color).multiplyScalar(0.82).getStyle(), [color]);
  const spineZ = D / 2 - 0.004;
  const boardZ = spineZ - inner / 2;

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
      {/* page block: plain sides under the boards, paper lines on the top, bottom and fore-edge */}
      <mesh geometry={shapes.pages} position={[0, 0, spineZ - shapes.pagesD / 2 - 0.001]}>
        <meshStandardMaterial attach="material-0" color="#efe4cc" roughness={0.95} />
        <meshStandardMaterial attach="material-1" color="#efe4cc" roughness={0.95} />
        <meshStandardMaterial attach="material-2" map={edge} roughness={0.92} />
        <meshStandardMaterial attach="material-3" map={edge} roughness={0.92} />
        <meshStandardMaterial attach="material-4" color="#e2d4b6" roughness={0.95} />
        <meshStandardMaterial attach="material-5" map={edge} roughness={0.92} />
      </mesh>
      {/* back board */}
      <mesh geometry={shapes.board} position={[-T / 2 + BOARD / 2, 0, boardZ]}>
        <meshStandardMaterial color={boardDark} roughness={0.68} />
      </mesh>
      {/* rounded spine */}
      <mesh geometry={shapes.spine} position={[0, 0, spineZ]} scale={[1, 1, SPINE_BULGE]}>
        <meshStandardMaterial
          map={spine}
          roughness={0.62}
          side={THREE.DoubleSide}
          emissive={hovered ? accent : "#000000"}
          emissiveIntensity={hovered ? 0.22 : 0}
        />
      </mesh>
      {/* right-hand page under the front cover: the book's own text */}
      {selected ? (
        <mesh
          position={[T / 2 - BOARD - 0.0012, 0, spineZ - inner / 2 - 0.002]}
          rotation={[0, Math.PI / 2, 0]}
          userData={{ page: "text" }}
        >
          <planeGeometry args={[inner - SQUARE - 0.006, H - SQUARE * 2 - 0.006]} />
          <meshStandardMaterial ref={rightMat} color="#ffffff" roughness={0.95} />
        </mesh>
      ) : null}
      {/* a page being turned, hinged at the spine; clicks go through it to the pages below, as it stays in place when hidden */}
      {selected ? (
        <group ref={leafGroup} position={[T / 2 - BOARD - 0.0006, 0, spineZ - 0.002]} visible={false}>
          <mesh position={[0.0004, 0, -inner / 2]} rotation={[0, Math.PI / 2, 0]} raycast={() => null}>
            <planeGeometry args={[inner - SQUARE - 0.006, H - SQUARE * 2 - 0.006]} />
            <meshStandardMaterial ref={leafMat} color="#ffffff" roughness={0.95} />
          </mesh>
          <mesh position={[-0.0004, 0, -inner / 2]} rotation={[0, -Math.PI / 2, 0]} raycast={() => null}>
            <planeGeometry args={[inner - SQUARE - 0.006, H - SQUARE * 2 - 0.006]} />
            <meshStandardMaterial color="#efe5d1" roughness={0.95} />
          </mesh>
        </group>
      ) : null}
      {/* front board, hinged at the spine */}
      <group ref={hinge} position={[T / 2 - BOARD / 2, 0, spineZ]}>
        <mesh geometry={shapes.board} position={[0, 0, -inner / 2]}>
          <meshStandardMaterial color={boardDark} roughness={0.68} />
        </mesh>
        {cover ? (
          <mesh position={[BOARD / 2 + 0.0004, 0, -inner / 2]} rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[inner - 0.003, H - 0.003]} />
            <meshPhysicalMaterial map={cover} roughness={0.5} clearcoat={0.35} clearcoatRoughness={0.45} />
          </mesh>
        ) : null}
        {/* the inside of the cover, seen when it is open: what this book is, with its buttons */}
        <mesh
          position={[-BOARD / 2 - 0.0004, 0, -inner / 2]}
          rotation={[0, -Math.PI / 2, 0]}
          userData={page ? { page: "info" } : undefined}
        >
          <planeGeometry args={[inner - 0.003, H - 0.003]} />
          {page ? (
            <meshStandardMaterial key="page" map={page.texture} roughness={0.95} />
          ) : (
            <meshStandardMaterial key="plain" color="#e6d8bb" roughness={0.95} />
          )}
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

/** How close the camera stands to the focused bookcase: 0 is a step back, 1 is nose to the spines. */
export type ShelfZoom = { goal: number; value: number };
export const SHELF_ZOOM_DEFAULT = 0.5;

function edgePan(p: number) {
  // The middle of the screen stays still so books can be aimed at; near the
  // edges the camera looks further along the shelf.
  const a = Math.min(1, Math.max(0, (Math.abs(p) - 0.16) / 0.32));
  return Math.sign(p) * a * a * (3 - 2 * a);
}

/**
 * Walks the camera between the whole room and one bookcase. The scroll wheel
 * (or a trackpad pinch) moves it in toward the books and back out again; from
 * the whole room, scrolling in walks up to the bookcase under the pointer.
 */
function CameraRig({
  focusShelf,
  selected,
  reducedMotion,
  zoom,
  onFocusShelf,
}: {
  focusShelf: ShelfId | null;
  selected: boolean;
  reducedMotion: boolean;
  zoom: ShelfZoom;
  onFocusShelf: (shelf: ShelfId | null) => void;
}) {
  const { camera, invalidate, gl } = useThree();
  const pointer = useRef(new THREE.Vector2(0, 0));
  const look = useRef(new THREE.Vector3(0, 1.5, -4.5));
  const pan = useRef(new THREE.Vector2(0, 0));
  const goalPos = useMemo(() => new THREE.Vector3(), []);
  const goalLook = useMemo(() => new THREE.Vector3(), []);
  const farPos = useMemo(() => new THREE.Vector3(), []);
  const farLook = useMemo(() => new THREE.Vector3(), []);
  const nearPos = useMemo(() => new THREE.Vector3(), []);
  const nearLook = useMemo(() => new THREE.Vector3(), []);
  const lightOffset = useMemo(() => new THREE.Vector3(0.4, 0.5, 0), []);
  const light = useRef<THREE.PointLight>(null);
  const live = useRef({ focusShelf, selected, onFocusShelf });
  live.current = { focusShelf, selected, onFocusShelf };

  useEffect(() => {
    function onMove(event: PointerEvent) {
      pointer.current.set(event.clientX / window.innerWidth - 0.5, event.clientY / window.innerHeight - 0.5);
      invalidate();
    }
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [invalidate]);

  useEffect(() => {
    const el = gl.domElement;
    let outAtEdge = 0;
    function onWheel(event: WheelEvent) {
      const now = live.current;
      if (now.selected) return;
      event.preventDefault();
      const lines = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? 400 : 1;
      // A trackpad pinch arrives as a wheel event with ctrlKey and small steps.
      const step = (event.ctrlKey ? 0.01 : 0.0012) * event.deltaY * lines;
      if (!now.focusShelf) {
        if (step < 0) {
          const shelf: ShelfId = pointer.current.x < 0 ? "mine" : "join";
          now.onFocusShelf(shelf);
          zoom.goal = 0.2;
        }
      } else if (step > 0 && zoom.goal <= 0) {
        outAtEdge += step;
        if (outAtEdge > 0.15) {
          outAtEdge = 0;
          now.onFocusShelf(null);
        }
      } else {
        outAtEdge = 0;
        zoom.goal = THREE.MathUtils.clamp(zoom.goal - step, 0, 1);
      }
      invalidate();
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [gl, invalidate, zoom]);

  useEffect(() => {
    invalidate();
  }, [focusShelf, selected, invalidate]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const k = reducedMotion ? 1 : 1 - Math.exp(-dt * 3.2);
    zoom.value += (zoom.goal - zoom.value) * (reducedMotion ? 1 : 1 - Math.exp(-dt * 5));
    const z = zoom.value;
    const ease = z * z * (3 - 2 * z);

    if (focusShelf) {
      const side = focusShelf === "mine" ? -1 : 1;
      if (!selected) {
        const pk = reducedMotion ? 1 : 1 - Math.exp(-dt * 2.5);
        pan.current.x += (edgePan(pointer.current.x) - pan.current.x) * pk;
        pan.current.y += (edgePan(pointer.current.y) - pan.current.y) * pk;
      }
      const sway = selected ? 0.03 : 0.12;
      farPos.set(side * 1.55 + pointer.current.x * sway, 1.78 - pointer.current.y * sway * 0.4, 0.4);
      farLook.set(side * 3.1, 1.72, CASE_Z);
      const px = CASE_X[focusShelf] + pan.current.x * 1.35 * ease;
      const py = 1.72 - pan.current.y * 0.85 * ease;
      nearPos.set(px, py, CASE_Z + 1.05);
      nearLook.set(px, py - 0.04, CASE_Z);
      goalPos.copy(farPos).lerp(nearPos, ease);
      goalLook.copy(farLook).lerp(nearLook, ease);
    } else {
      pan.current.set(0, 0);
      const sway = selected ? 0.05 : 0.45;
      goalPos.set(pointer.current.x * sway, 1.65 - pointer.current.y * 0.25, 4.2);
      goalLook.set(0, 1.5, -4.5);
    }
    camera.position.lerp(goalPos, k);
    look.current.lerp(goalLook, k);
    camera.lookAt(look.current);
    const lightGoal = selected ? 3 : focusShelf ? 0.6 + ease * 0.9 : 0;
    if (light.current) {
      light.current.position.copy(camera.position).add(lightOffset);
      light.current.intensity += (lightGoal - light.current.intensity) * k;
    }
    const settling =
      camera.position.distanceToSquared(goalPos) > 1e-6 ||
      look.current.distanceToSquared(goalLook) > 1e-6 ||
      Math.abs(zoom.goal - zoom.value) > 1e-4 ||
      (light.current ? Math.abs(lightGoal - light.current.intensity) > 1e-3 : false);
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
  inside,
  focusShelf,
  reducedMotion,
  onHover,
  onSelect,
  onToggleOpen,
  onAction,
  onFocusShelf,
  zoom,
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
      <CameraRig
        focusShelf={focusShelf}
        selected={selectedId !== null}
        reducedMotion={reducedMotion}
        zoom={zoom}
        onFocusShelf={onFocusShelf}
      />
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
            inside={selectedId === item.id ? inside : null}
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
