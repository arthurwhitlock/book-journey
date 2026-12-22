import * as THREE from "three";

/**
 * The look of the room's own books, close to the books a reader adds to the
 * shelf (features/dashboard/three/shelfTextures.ts): a cloth spine with raised
 * bands, gilt rules and a rounded edge, and cream page edges on top.
 *
 * One texture serves every book. Its left part (u below PAGE_U) is the spine,
 * drawn in light greys so each book's own colour tints it; its right part is the
 * page edge, which keeps its paper colour. bookGeometry() points each face of a
 * box at the right part, and bookMaterial() leaves the page edge untinted.
 */

const PAGE_U = 0.75;
/** One for each sharpness, shared by every book and kept for as long as the page is open. */
const atlases = new Map<number, THREE.CanvasTexture>();

function spineAtlas(anisotropy: number): THREE.CanvasTexture {
  const made = atlases.get(anisotropy);
  if (made) return made;
  const w = 256;
  const h = 512;
  const spineW = w * PAGE_U;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // spine: near white, so the book's colour shows through
  ctx.fillStyle = "#f2f2f2";
  ctx.fillRect(0, 0, spineW, h);
  // cloth weave
  for (let y = 0; y < h; y += 2) {
    ctx.globalAlpha = 0.05 + ((y * 7) % 5) * 0.008;
    ctx.fillStyle = (y / 2) % 2 === 0 ? "#000" : "#fff";
    ctx.fillRect(0, y, spineW, 1);
  }
  for (let x = 0; x < spineW; x += 3) {
    ctx.globalAlpha = 0.035;
    ctx.fillStyle = x % 6 === 0 ? "#000" : "#fff";
    ctx.fillRect(x, 0, 1, h);
  }
  ctx.globalAlpha = 1;
  // wear at the head and tail
  const wear = ctx.createLinearGradient(0, 0, 0, h);
  wear.addColorStop(0, "rgba(0,0,0,0.32)");
  wear.addColorStop(0.04, "rgba(0,0,0,0)");
  wear.addColorStop(0.96, "rgba(0,0,0,0)");
  wear.addColorStop(1, "rgba(0,0,0,0.34)");
  ctx.fillStyle = wear;
  ctx.fillRect(0, 0, spineW, h);
  // raised bands
  const band = (y: number) => {
    const g = ctx.createLinearGradient(0, y - 5, 0, y + 5);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.35, "rgba(255,255,255,0.3)");
    g.addColorStop(0.6, "rgba(0,0,0,0.38)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 5, spineW, 10);
  };
  band(38);
  band(h - 42);
  // gilt rules and a title label block, kept pale so they read as foil on any colour
  ctx.fillStyle = "rgba(255, 236, 190, 0.85)";
  for (const y of [26, 30, 52, h - 56, h - 30, h - 26]) ctx.fillRect(18, y, spineW - 36, 2);
  ctx.fillStyle = "rgba(0,0,0,0.16)";
  ctx.fillRect(22, h * 0.3, spineW - 44, h * 0.26);
  ctx.fillStyle = "rgba(255, 236, 190, 0.55)";
  for (let i = 0; i < 5; i += 1) ctx.fillRect(40, h * 0.33 + i * 22, spineW - 80 - (i % 2) * 30, 5);
  // the curve: darker toward both edges
  const round = ctx.createLinearGradient(0, 0, spineW, 0);
  round.addColorStop(0, "rgba(0,0,0,0.5)");
  round.addColorStop(0.18, "rgba(0,0,0,0.08)");
  round.addColorStop(0.4, "rgba(255,255,255,0.1)");
  round.addColorStop(0.62, "rgba(0,0,0,0)");
  round.addColorStop(0.84, "rgba(0,0,0,0.12)");
  round.addColorStop(1, "rgba(0,0,0,0.5)");
  ctx.fillStyle = round;
  ctx.fillRect(0, 0, spineW, h);

  // page edge: cream paper with fine lines
  ctx.fillStyle = "#e9dcc0";
  ctx.fillRect(spineW, 0, w - spineW, h);
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? "rgba(120, 95, 60, 0.18)" : "rgba(255, 255, 255, 0.25)";
    ctx.fillRect(spineW, y, w - spineW, 1);
  }

  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = anisotropy;
  atlases.set(anisotropy, atlas);
  return atlas;
}

/**
 * A 1×1×1 box whose spine (+z) shows the spine art, and whose top, bottom and back show page edges.
 * `plain` leaves out the bottom and back, which the shelf hides: with no graphics card, hundreds
 * of books' corners cost more than their pixels.
 */
export function bookGeometry(plain = false): THREE.BoxGeometry {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  // BoxGeometry faces, four vertices each: +x, -x, +y, -y, +z, -z.
  for (let face = 0; face < 6; face += 1) {
    for (let k = 0; k < 4; k += 1) {
      const i = face * 4 + k;
      const u = uv.getX(i);
      const v = uv.getY(i);
      if (face === 4) {
        uv.setXY(i, u * (PAGE_U - 0.01), v); // spine
      } else if (face === 0 || face === 1) {
        uv.setXY(i, 0.3 + u * 0.05, 0.45 + v * 0.05); // covers: plain cloth
      } else {
        uv.setXY(i, PAGE_U + 0.02 + u * (0.98 - PAGE_U - 0.02), v); // page edges
      }
    }
  }
  uv.needsUpdate = true;
  if (plain) {
    const corners = Array.from(geometry.getIndex()!.array);
    geometry.setIndex([0, 1, 2, 4].flatMap((face) => corners.slice(face * 6, face * 6 + 6)));
    geometry.clearGroups();
  }
  return geometry;
}

/**
 * The books' material: each instance's colour tints the spine and covers but not the pages.
 * `plain` leaves out highlights and slanted-view sharpening, for the room's light level.
 */
export function bookMaterial(plain = false): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
  const material = plain
    ? new THREE.MeshLambertMaterial({ map: spineAtlas(1) })
    : new THREE.MeshStandardMaterial({ map: spineAtlas(4), roughness: 0.78 });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      `#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
        #ifdef USE_MAP
          float bjPage = step(${PAGE_U.toFixed(2)}, vMapUv.x);
          diffuseColor.rgb *= mix(vColor.rgb, vec3(1.0), bjPage);
        #else
          diffuseColor.rgb *= vColor.rgb;
        #endif
      #endif`,
    );
  };
  material.customProgramCacheKey = () => "bj-room-book";
  return material;
}
