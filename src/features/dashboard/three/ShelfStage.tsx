"use client";

import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import type { RoomPalette } from "@/components/background/themes";
import { freeBookBox, readBookInsets, subscribeBookInsets, watchBookInsets } from "../lib/bookFrame";
import { CASE_ROWS, placeBooks, type ShelfId } from "../lib/shelfLayout";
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

/**
 * What is written inside the open book: its own text set as pages, or a short note.
 * `index` is the open spread: spread 0 is the inside of the cover with the first page
 * beside it, and after that each spread shows two pages. Turned pages pile up on the left.
 */
export type ShelfInside = { pages: InsidePage[]; index: number; note?: string[] };

/**
 * The dashboard inside the 3D room. The two bookcases on the back wall hold My Books,
 * with a blank notebook to add one. Take a book out and it comes to you; drag it to tilt
 * it (it springs back when you let go), click it to open it. Inside the cover is what it is, with buttons to act on
 * it; the pages hold the book's own text, and the corners turn them.
 *
 * The page around it (ShelfDashboard) owns the state, so the same actions work
 * from the keyboard and screen readers.
 */

export type { ShelfId };

export type ShelfBookItem = {
  id: string;
  shelf: ShelfId;
  /** Lower shelf on the left case: tips and support live there. */
  lowShelf?: boolean;
  kind: "book" | "create" | "extra";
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
  /** A note on the empty shelf when there are no books yet. */
  emptyText: string[] | null;
  hoveredId: string | null;
  selectedId: string | null;
  opened: boolean;
  /** The pages inside the book in your hands. */
  inside: ShelfInside | null;
  focusShelf: ShelfId | null;
  reducedMotion: boolean;
  /** Smaller pictures and simpler surfaces on "light". */
  detail?: ShelfDetail;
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
const ROW_H = 3.9 / 6;
/** How far out books stand: spines line up here, and a cover's foot stands a little behind. */
const SPINE_FRONT = CASE_Z + 0.3;
const COVER_FRONT = CASE_Z + 0.27;
/** A book showing its cover leans back against the case, in radians. */
const COVER_LEAN = 0.1;
const INSPECT_DISTANCE = 1.25;
const INSPECT_SCALE = 2;
/** Open, the cover lies almost flat, so its page lines up with the right page as one spread. */
const OPEN_ANGLE = -Math.PI * 0.975;
const LEAF_SPEED = 5.2;
/** How many pages on each side of the open ones stay drawn. */
const KEEP_PAGES = 16;
/** Board thickness, how far the boards stand past the pages, and how far the spine bulges. */
const BOARD = 0.0075;
const SQUARE = 0.006;
const SPINE_BULGE = 0.42;

/** How much the room draws on this computer; "light" is for ones without a graphics card. */
export type ShelfDetail = "light" | "balanced" | "full";

/** A book's boards, spine and pages. The light level leaves out highlights, which barely show on cloth. */
function Cloth({
  plain,
  roughness,
  ...look
}: {
  plain: boolean;
  roughness: number;
  color?: THREE.ColorRepresentation;
  map?: THREE.Texture;
  side?: THREE.Side;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
}) {
  return plain ? <meshLambertMaterial {...look} /> : <meshStandardMaterial roughness={roughness} {...look} />;
}

type Slot = {
  position: THREE.Vector3;
  /** How it is turned while it stands on the shelf. */
  rest: THREE.Quaternion;
  facing: boolean;
  thickness: number;
  height: number;
  width: number;
};

/** Books are built with the spine toward the room; this turns the front cover there instead. */
const FACE_FRONT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
const LEAN_BACK = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -COVER_LEAN);

/** Where each book stands: left to right along the left case's shelves, then the right case's. */
function layoutSlots(books: ShelfBookItem[]) {
  const slots = new Map<string, Slot>();
  for (const [id, place] of placeBooks(books)) {
    const floor = place.row * ROW_H + 0.03;
    const { thickness, height, width, facing } = place;
    const x = CASE_X[place.shelf] + place.x;
    const sin = Math.sin(COVER_LEAN);
    const cos = Math.cos(COVER_LEAN);
    slots.set(id, {
      position: facing
        ? new THREE.Vector3(
            x,
            floor + (height / 2) * cos + (thickness / 2) * sin,
            COVER_FRONT - (height / 2) * sin - (thickness / 2) * cos,
          )
        : new THREE.Vector3(x, floor + height / 2, SPINE_FRONT - width / 2),
      rest: facing ? LEAN_BACK.clone().multiply(FACE_FRONT) : new THREE.Quaternion(),
      facing,
      thickness,
      height,
      width,
    });
  }
  return slots;
}

/**
 * Shared drag state for the book in your hands. The angle follows the goal on a
 * spring: stiff while you drag, softer when you let go and it swings back to rest.
 */
type Turn = {
  yaw: number;
  pitch: number;
  goalYaw: number;
  goalPitch: number;
  vYaw: number;
  vPitch: number;
  dragging: boolean;
};

const restingTurn = (): Turn => ({ yaw: 0, pitch: 0, goalYaw: 0, goalPitch: 0, vYaw: 0, vPitch: 0, dragging: false });

/** How far a drag may turn the book, in radians, closed and open. Past it the book resists. */
const TURN_LIMIT = { closed: { yaw: 1.15, pitch: 0.6 }, open: { yaw: 0.42, pitch: 0.26 } };
/** Spring while dragging (follows the hand) and after letting go (settles with a small overshoot). */
const SPRING_HELD = { stiffness: 320, damping: 36 };
const SPRING_FREE = { stiffness: 140, damping: 13 };

/** Turns `raw` into a value that eases toward ±limit instead of stopping hard. */
function rubberBand(raw: number, limit: number) {
  return limit * Math.tanh(raw / limit);
}

/** Moves one angle a step along its spring; returns the new angle and speed. */
function springStep(value: number, speed: number, goal: number, dt: number, spring: { stiffness: number; damping: number }) {
  // A few small steps keep the spring steady when a frame runs long.
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / steps;
  for (let i = 0; i < steps; i += 1) {
    speed += (spring.stiffness * (goal - value) - spring.damping * speed) * h;
    value += speed * h;
  }
  return [value, speed] as const;
}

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
  plain,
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
  /** The light level: smaller pictures and simpler surfaces. */
  plain: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  onToggleOpen: () => void;
  onAction: (bookId: string, actionId: string) => void;
}) {
  const group = useRef<THREE.Group>(null);
  const hinge = useRef<THREE.Group>(null);
  const { invalidate } = useThree();
  const { thickness: T, height: H, width: D, facing } = slot;

  const spine = useMemo(
    () => makeSpineTexture({ title: item.title, color, live: item.live, accent }),
    [item.title, color, item.live, accent],
  );
  useEffect(() => () => spine.dispose(), [spine]);

  // On the shelf only books that face the room need their cover; in your hands it is drawn larger.
  const coverSize = selected ? "hand" : facing ? "shelf" : null;
  const cover = useMemo(
    () =>
      coverSize
        ? makeCoverTexture({
            title: item.title,
            subtitle: item.subtitle,
            color,
            accent,
            badge: item.live ? "LIVE" : undefined,
            coverUrl: item.coverUrl,
            blank: item.kind === "create",
            size: coverSize,
            small: plain,
            onUpdate: invalidate,
          })
        : null,
    [coverSize, item.title, item.subtitle, item.coverUrl, item.live, item.kind, color, accent, plain, invalidate],
  );
  useEffect(() => {
    if (!cover) return;
    const stop = cover.load();
    return () => {
      stop();
      cover.texture.dispose();
    };
  }, [cover]);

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

  // The book's own pages, drawn when first seen and kept while you read near them.
  const insidePages = inside?.pages ?? null;
  const insideNote = inside?.note ?? null;
  const pageCount = insideNote ? 0 : insidePages?.length ?? 0;
  /** Spread 0 is the cover's inside and page 1; then pages 2–3, 4–5 and so on. */
  const spreadCount = Math.floor(pageCount / 2) + 1;
  const pageCache = useMemo(() => {
    const made = new Map<string, ReturnType<typeof makeInsidePageTexture>>();
    const get = (index: number, side: "left" | "right") => {
      const key = `${index}:${side}`;
      let found = made.get(key);
      if (!found) {
        found = makeInsidePageTexture({
          page: insidePages?.[index] ?? null,
          number: index + 1,
          total: insideNote ? 0 : insidePages?.length ?? 0,
          title: item.title,
          note: index === 0 ? insideNote ?? undefined : undefined,
          accent,
          side,
        });
        made.set(key, found);
        // A long book: pages far from the open ones are let go, and drawn again if you come back.
        for (const [other, old] of made) {
          if (Math.abs(parseInt(other, 10) - index) <= KEEP_PAGES) continue;
          old.texture.dispose();
          made.delete(other);
        }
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
  const leftMat = useRef<THREE.MeshStandardMaterial>(null);
  const leftPage = useRef<THREE.Mesh>(null);
  const leftPile = useRef<THREE.Mesh>(null);
  const rightPage = useRef<THREE.Mesh>(null);
  const rightBlock = useRef<THREE.Mesh>(null);
  const leafMat = useRef<THREE.MeshStandardMaterial>(null);
  const leafBackMat = useRef<THREE.MeshStandardMaterial>(null);
  const leafGroup = useRef<THREE.Group>(null);
  const shown = useRef({ left: 0, right: 0 });
  const textBoxes = useRef<PageHitBox[]>([]);
  const leftBoxes = useRef<PageHitBox[]>([]);
  // A page in flight: it turns from one angle to the other, then the side it lands on settles.
  const leaf = useRef<{ from: number; to: number; t: number; settle: { side: "left" | "right"; spread: number } } | null>(
    null,
  );
  const wantedSpread = selected && inside ? Math.max(0, Math.min(inside.index, spreadCount - 1)) : 0;

  // How much of the page block has been turned over to the left, from 0 to 1.
  const pagesW = Math.max(0.01, T - BOARD * 2 - 0.004);
  const turnedShare = (spread: number) => (spreadCount > 1 ? spread / (spreadCount - 1) : 0);
  /**
   * Where a turning page comes to rest: just above the pages piled on the open cover.
   * The pile stands higher than the right page by the board and twice what was turned,
   * and the cover's slight tilt lifts its far edge a little more.
   */
  const leafEnd = (spread: number) => {
    const across = D - 0.004;
    const lift = BOARD + 0.002 + 2 * pagesW * turnedShare(spread);
    const rise = Math.min(0.95, lift / across + Math.sin(Math.PI + OPEN_ANGLE) + 0.02);
    return -(Math.PI - Math.asin(rise));
  };

  /** The right side: its top page and the pages still to read under it. */
  function showRight(spread: number) {
    shown.current.right = spread;
    const made = pageCache.get(spread * 2, "right");
    textBoxes.current = made.boxes;
    if (rightMat.current) {
      rightMat.current.map = made.texture;
      rightMat.current.needsUpdate = true;
    }
    const width = Math.max(0.0015, pagesW * (1 - turnedShare(spread)));
    const edge = -pagesW / 2 + width;
    if (rightBlock.current) {
      rightBlock.current.scale.x = width / pagesW;
      rightBlock.current.position.x = -pagesW / 2 + width / 2;
    }
    if (rightPage.current) rightPage.current.position.x = edge + 0.0008;
    if (leafGroup.current) leafGroup.current.position.x = edge + 0.0014;
  }

  /** The left side: the pages already turned, piled on the inside of the cover. */
  function showLeft(spread: number) {
    shown.current.left = spread;
    const width = spread > 0 ? Math.max(0.0015, pagesW * turnedShare(spread)) : 0;
    if (leftPile.current) {
      leftPile.current.visible = width > 0;
      leftPile.current.scale.x = Math.max(width, 0.0001);
      leftPile.current.position.x = -BOARD / 2 - width / 2 - 0.0002;
    }
    if (leftPage.current) {
      leftPage.current.visible = spread > 0;
      leftPage.current.position.x = -BOARD / 2 - width - 0.0008;
    }
    if (spread > 0) {
      const made = pageCache.get(spread * 2 - 1, "left");
      leftBoxes.current = made.boxes;
      if (leftMat.current) {
        leftMat.current.map = made.texture;
        leftMat.current.needsUpdate = true;
      }
    } else {
      leftBoxes.current = [];
    }
  }

  // A new set of pages (another book, or the text has loaded) starts without a turn.
  useEffect(() => {
    if (!selected) return;
    leaf.current = null;
    if (leafGroup.current) leafGroup.current.visible = false;
    showRight(wantedSpread);
    showLeft(wantedSpread);
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCache, selected, spreadCount]);

  // Turning on: the right page lifts off and lands on the pile at the left, its back
  // now the left page. Turning back: the top of the pile comes over to the right.
  useEffect(() => {
    if (!selected) return;
    const from = leaf.current ? leaf.current.settle.spread : shown.current.right;
    if (wantedSpread === shown.current.right && wantedSpread === shown.current.left) return;
    if (leaf.current) {
      // A turn still in flight lands at once.
      const { side, spread } = leaf.current.settle;
      if (side === "left") showLeft(spread);
      else showRight(spread);
      leaf.current = null;
    }
    if (reducedMotion || !opened || !leafMat.current || !leafBackMat.current || !leafGroup.current) {
      showRight(wantedSpread);
      showLeft(wantedSpread);
      if (leafGroup.current) leafGroup.current.visible = false;
      invalidate();
      return;
    }
    const forward = wantedSpread > from;
    // The leaf that turns: forward, the old right page; back, the page that becomes the right one.
    const front = forward ? (wantedSpread - 1) * 2 : wantedSpread * 2;
    leafMat.current.map = pageCache.get(front, "right").texture;
    leafMat.current.needsUpdate = true;
    leafBackMat.current.map = pageCache.get(front + 1, "left").texture;
    leafBackMat.current.needsUpdate = true;
    if (forward) {
      showRight(wantedSpread);
      leaf.current = { from: 0, to: leafEnd(wantedSpread), t: 0, settle: { side: "left", spread: wantedSpread } };
    } else {
      showLeft(wantedSpread);
      leaf.current = { from: leafEnd(from), to: 0, t: 0, settle: { side: "right", spread: wantedSpread } };
    }
    leafGroup.current.visible = true;
    leafGroup.current.rotation.y = leaf.current.from;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedSpread]);

  const goalPos = useMemo(() => new THREE.Vector3(), []);
  const goalQuat = useMemo(() => new THREE.Quaternion(), []);
  const turnQuat = useMemo(() => new THREE.Quaternion(), []);
  const turnEuler = useMemo(() => new THREE.Euler(0, 0, 0, "YXZ"), []);
  const dir = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  const right = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    // Start on the shelf.
    group.current?.position.copy(slot.position);
    group.current?.quaternion.copy(slot.rest);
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
      // The whole book fits in the space the header, the notebook and the bars leave free.
      const perPixel = (2 * distance * Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2))) / state.size.height;
      const box = freeBookBox(state.gl.domElement.getBoundingClientRect(), readBookInsets());
      up.set(0, 1, 0).applyQuaternion(camera.quaternion).multiplyScalar(-box.cy * perPixel);
      right.set(1, 0, 0).applyQuaternion(camera.quaternion).multiplyScalar(box.cx * perPixel);
      goalPos.copy(camera.position).addScaledVector(dir, distance).add(up).add(right);
      const t = turn.current!;
      if (reducedMotion) {
        t.yaw = t.goalYaw;
        t.pitch = t.goalPitch;
        t.vYaw = 0;
        t.vPitch = 0;
      } else {
        const spring = t.dragging ? SPRING_HELD : SPRING_FREE;
        [t.yaw, t.vYaw] = springStep(t.yaw, t.vYaw, t.goalYaw, dt, spring);
        [t.pitch, t.vPitch] = springStep(t.pitch, t.vPitch, t.goalPitch, dt, spring);
      }
      turnEuler.set(t.pitch, t.yaw, 0);
      turnQuat.setFromEuler(turnEuler);
      goalQuat.copy(camera.quaternion).multiply(turnQuat).multiply(FACE_FRONT);
      // Open, the spread is two covers wide; closed, leave room to turn it in your hands.
      const across = opened ? 2.04 * D : 1.25 * Math.max(D, T);
      goalScale = Math.min(
        INSPECT_SCALE * (distance / INSPECT_DISTANCE),
        (box.height * perPixel) / H,
        (box.width * perPixel) / across,
      );
      // Open, the two pages meet at the spine; move the book so the spread is centred.
      if (opened) {
        right.set(1, 0, 0).applyQuaternion(camera.quaternion);
        goalPos.addScaledVector(right, (D / 2) * goalScale);
      }
    } else {
      goalPos.copy(slot.position);
      if (hovered) goalPos.z += facing ? 0.08 : 0.12;
      // Pointed at, a leaning book stands up straight to look at you.
      goalQuat.copy(hovered && facing ? FACE_FRONT : slot.rest);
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
        if (flying.settle.side === "left") showLeft(flying.settle.spread);
        else showRight(flying.settle.spread);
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
      (selected &&
        (Math.abs(t.goalYaw - t.yaw) > 1e-4 ||
          Math.abs(t.goalPitch - t.pitch) > 1e-4 ||
          Math.abs(t.vYaw) > 1e-3 ||
          Math.abs(t.vPitch) > 1e-3));
    if (moving) invalidate();
  });

  // Dragging turns the book; a click without moving opens it, or presses a page button.
  const press = useRef<{
    x: number;
    y: number;
    moved: boolean;
    uv: THREE.Vector2 | null;
    side: "info" | "text" | "left" | null;
  } | null>(null);

  function handlePointerDown(event: ThreeEvent<PointerEvent>) {
    event.stopPropagation();
    if (!selected) return;
    const side = event.object.userData.page as "info" | "text" | "left" | undefined;
    press.current = {
      x: event.clientX,
      y: event.clientY,
      moved: false,
      uv: side && event.uv ? event.uv.clone() : null,
      side: side ?? null,
    };
    // Every drag starts from rest: the book turns as far as the hand moves, within limits.
    const limit = opened ? TURN_LIMIT.open : TURN_LIMIT.closed;
    document.body.style.cursor = "grabbing";

    const onMove = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (!p.moved && Math.hypot(dx, dy) > 5) p.moved = true;
      if (p.moved) {
        const t = turn.current!;
        t.dragging = true;
        t.goalYaw = rubberBand(dx * 0.006, limit.yaw);
        t.goalPitch = rubberBand(dy * 0.004, limit.pitch);
        invalidate();
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.style.cursor = "";
      // Let go, and the book springs back to face you.
      const t = turn.current!;
      t.dragging = false;
      t.goalYaw = 0;
      t.goalPitch = 0;
      invalidate();
      const p = press.current;
      press.current = null;
      if (!p || p.moved) return;
      if (opened && p.uv) {
        const boxes =
          p.side === "text" ? textBoxes.current : p.side === "left" ? leftBoxes.current : hitBoxes.current;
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
    const pagesD = inner - SQUARE;
    const pages = new THREE.BoxGeometry(pagesW, H - SQUARE * 2, pagesD);
    // The turned pages, one unit wide; scaled to how many have been turned.
    const pile = new THREE.BoxGeometry(1, H - SQUARE * 2, pagesD);
    const spineShape = new THREE.CylinderGeometry(T / 2, T / 2, H, 24, 1, true, -Math.PI / 2, Math.PI);
    return { board, pages, pile, pagesD, spine: spineShape };
  }, [T, H, inner, pagesW]);
  useEffect(
    () => () => {
      shapes.board.dispose();
      shapes.pages.dispose();
      shapes.pile.dispose();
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
      {/* page block: paper lines on the edges; in your hands the sides under the boards are plain, as you can see them */}
      <mesh
        key={selected ? "hand" : "shelf"}
        ref={rightBlock}
        geometry={shapes.pages}
        position={[0, 0, spineZ - shapes.pagesD / 2 - 0.001]}
      >
        {selected ? (
          <>
            <meshStandardMaterial attach="material-0" color="#efe4cc" roughness={0.95} />
            <meshStandardMaterial attach="material-1" color="#efe4cc" roughness={0.95} />
            <meshStandardMaterial attach="material-2" map={edge} roughness={0.92} />
            <meshStandardMaterial attach="material-3" map={edge} roughness={0.92} />
            <meshStandardMaterial attach="material-4" color="#e2d4b6" roughness={0.95} />
            <meshStandardMaterial attach="material-5" map={edge} roughness={0.92} />
          </>
        ) : (
          <Cloth plain={plain} map={edge} roughness={0.92} />
        )}
      </mesh>
      {/* back board */}
      <mesh geometry={shapes.board} position={[-T / 2 + BOARD / 2, 0, boardZ]}>
        <Cloth plain={plain} color={boardDark} roughness={0.68} />
      </mesh>
      {/* rounded spine */}
      <mesh geometry={shapes.spine} position={[0, 0, spineZ]} scale={[1, 1, SPINE_BULGE]}>
        <Cloth
          plain={plain}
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
          ref={rightPage}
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
            <meshStandardMaterial ref={leafBackMat} color="#ffffff" roughness={0.95} />
          </mesh>
        </group>
      ) : null}
      {/* front board, hinged at the spine */}
      <group ref={hinge} position={[T / 2 - BOARD / 2, 0, spineZ]}>
        <mesh geometry={shapes.board} position={[0, 0, -inner / 2]}>
          <Cloth plain={plain} color={boardDark} roughness={0.68} />
        </mesh>
        {cover ? (
          <mesh position={[BOARD / 2 + 0.0004, 0, -inner / 2]} rotation={[0, Math.PI / 2, 0]}>
            <planeGeometry args={[inner - 0.003, H - 0.003]} />
            {/* a satin finish: enough sheen to look printed, not so much that glare hides the picture */}
            {selected && !plain ? (
              <meshPhysicalMaterial map={cover.texture} roughness={0.72} clearcoat={0.12} clearcoatRoughness={0.5} />
            ) : (
              <Cloth plain={plain} map={cover.texture} roughness={0.72} />
            )}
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
            <Cloth key="plain" plain={plain} color="#e6d8bb" roughness={0.95} />
          )}
        </mesh>
        {/* the pages already turned, piled on the inside of the cover, and the top one */}
        {selected ? (
          <mesh ref={leftPile} geometry={shapes.pile} position={[-BOARD / 2, 0, -shapes.pagesD / 2 - 0.001]} visible={false}>
            <meshStandardMaterial attach="material-0" color="#efe4cc" roughness={0.95} />
            <meshStandardMaterial attach="material-1" color="#efe4cc" roughness={0.95} />
            <meshStandardMaterial attach="material-2" map={edge} roughness={0.92} />
            <meshStandardMaterial attach="material-3" map={edge} roughness={0.92} />
            <meshStandardMaterial attach="material-4" color="#e2d4b6" roughness={0.95} />
            <meshStandardMaterial attach="material-5" map={edge} roughness={0.92} />
          </mesh>
        ) : null}
        {selected ? (
          <mesh
            ref={leftPage}
            position={[-BOARD / 2 - 0.0008, 0, -inner / 2 - 0.002]}
            rotation={[0, -Math.PI / 2, 0]}
            userData={{ page: "left" }}
            visible={false}
          >
            <planeGeometry args={[inner - SQUARE - 0.006, H - SQUARE * 2 - 0.006]} />
            <meshStandardMaterial ref={leftMat} color="#ffffff" roughness={0.95} />
          </mesh>
        ) : null}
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
  const floor = CASE_ROWS.mine[0]! * ROW_H + 0.03;
  return (
    <mesh position={[CASE_X.mine - 0.9, floor + 0.18, CASE_Z + 0.2]} rotation={[-0.12, 0, 0]}>
      <planeGeometry args={[0.54, 0.36]} />
      <meshStandardMaterial map={texture} roughness={0.95} />
    </mesh>
  );
}

/** How close the camera stands to the focused bookcase: 0 is a step back, 1 is nose to the books. */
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
      farPos.set(side * 2.4 + pointer.current.x * sway, 1.78 - pointer.current.y * sway * 0.4, 0.4);
      farLook.set(side * 3.3, 1.72, CASE_Z);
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
  emptyText,
  hoveredId,
  selectedId,
  opened,
  inside,
  focusShelf,
  reducedMotion,
  detail = "balanced",
  onHover,
  onSelect,
  onToggleOpen,
  onAction,
  onFocusShelf,
  zoom,
}: ShelfStageProps) {
  const slots = useMemo(() => layoutSlots(books), [books]);
  const turn = useRef<Turn>(restingTurn());
  const accent = palette.lamp;

  useEffect(() => {
    turn.current = restingTurn();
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

  // The book in your hands moves when a panel opens, closes or changes size.
  const { invalidate } = useThree();
  useEffect(() => watchBookInsets(), []);
  useEffect(() => subscribeBookInsets(() => invalidate()), [invalidate]);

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
      <ShelfSign shelf="mine" text="My Books" wood={signWood} ink={signInk} active={focusShelf === "mine"} onFocusShelf={onFocusShelf} />
      <ShelfSign shelf="join" text="More books" wood={signWood} ink={signInk} active={focusShelf === "join"} onFocusShelf={onFocusShelf} />
      {emptyText ? <ShelfNote lines={emptyText} /> : null}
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
            plain={detail === "light"}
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
