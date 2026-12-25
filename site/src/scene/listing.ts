// draws the printout behind the front page. it draws when something moves and not otherwise.
import { link, lookAt, multiply, orthographic, perspective, SMALL, timeOf, unit, type Vec3 } from "./gl";
import { letterWidth, prepare, print, sharedStart, TILE, underline, type PrintedReview } from "./pages";
import { FLOOR_FRAGMENT, FLOOR_VERTEX, PAPER_FRAGMENT, PAPER_VERTEX, SHADOW_FRAGMENT } from "./shaders";
import { Sheets, type Floor } from "./sheets";
import { ease, FLOATS, ROWS, Strip } from "./strip";

// where the camera is at one point of the story. at is a page, the angles are in radians
interface Shot {
  at: number;
  // how far behind that page it looks
  behind: number;
  lift: number;
  distance: number;
  pitch: number;
  yaw: number;
  shift: readonly [number, number];
  fold: number;
  pencil: number;
  through: number;
  reach: number;
  // how wide the light is on the floor
  pool: number;
}

const WIDE: readonly Shot[] = [
  { at: 36, behind: 0, lift: 0, distance: 3, pitch: 0.5, yaw: 0.26, shift: [0.5, -0.05], fold: 0.62, pencil: 1, through: 0, reach: 15, pool: 30 },
  { at: 23, behind: 0, lift: 0.05, distance: 2, pitch: 0.8, yaw: -0.14, shift: [0.48, -0.02], fold: 0.4, pencil: 1, through: 0, reach: 9, pool: 30 },
  { at: 40.5, behind: 0, lift: 0, distance: 3.9, pitch: 1.06, yaw: -0.3, shift: [0.46, 0.04], fold: 0.24, pencil: 1, through: 0, reach: 13, pool: 30 },
  { at: 34.4, behind: 0, lift: 0.18, distance: 2.1, pitch: 0.3, yaw: -0.3, shift: [0.5, -0.02], fold: 0.985, pencil: 1, through: 1, reach: 9, pool: 30 },
  // torn apart and sorted: by day, by whether they are verified, by what they say, by what they
  // are about, by stars
  { at: 34.4, behind: 4, lift: 0, distance: 8.6, pitch: 0.82, yaw: 0.2, shift: [0.44, 0.02], fold: 0.985, pencil: 1, through: 0, reach: 26, pool: 70 },
  { at: 34.4, behind: 3.5, lift: 0, distance: 8.9, pitch: 0.98, yaw: -0.12, shift: [0.46, 0], fold: 0.985, pencil: 1, through: 0, reach: 28, pool: 70 },
  { at: 34.4, behind: 2.6, lift: 0, distance: 8.3, pitch: 0.86, yaw: 0.1, shift: [0.49, 0], fold: 0.985, pencil: 1, through: 0, reach: 26, pool: 70 },
  { at: 34.4, behind: 2.4, lift: 0, distance: 9.1, pitch: 1, yaw: -0.12, shift: [0.47, 0], fold: 0.985, pencil: 1, through: 0, reach: 28, pool: 70 },
  { at: 34.4, behind: 4.3, lift: 0, distance: 10.4, pitch: 0.94, yaw: -0.14, shift: [0.46, 0.05], fold: 0.985, pencil: 1, through: 0, reach: 30, pool: 80 },
  // and put back together
  { at: 27, behind: 0, lift: 0, distance: 4.4, pitch: 0.42, yaw: 0.42, shift: [0.42, -0.1], fold: 0.3, pencil: 1, through: 0, reach: 17, pool: 30 },
];
// on a phone the words are above and the paper below
const TALL: readonly Shot[] = [
  { at: 34.6, behind: 0, lift: 0, distance: 3.1, pitch: 0.36, yaw: 0.2, shift: [0.02, -0.56], fold: 0.62, pencil: 1, through: 0, reach: 13, pool: 30 },
  { at: 23, behind: 0, lift: 0.05, distance: 2.6, pitch: 0.66, yaw: -0.08, shift: [0, -0.5], fold: 0.4, pencil: 1, through: 0, reach: 7, pool: 30 },
  { at: 40, behind: 0, lift: 0, distance: 4.6, pitch: 0.8, yaw: -0.16, shift: [0, -0.46], fold: 0.24, pencil: 1, through: 0, reach: 11, pool: 30 },
  { at: 34.4, behind: 0, lift: 0.18, distance: 3, pitch: 0.3, yaw: -0.2, shift: [0.02, -0.4], fold: 0.985, pencil: 1, through: 1, reach: 9, pool: 30 },
  { at: 34.4, behind: 4, lift: 0, distance: 15, pitch: 0.86, yaw: 0.14, shift: [0, -0.48], fold: 0.985, pencil: 1, through: 0, reach: 44, pool: 70 },
  { at: 34.4, behind: 2.6, lift: 0, distance: 15, pitch: 0.96, yaw: -0.06, shift: [0, -0.48], fold: 0.985, pencil: 1, through: 0, reach: 44, pool: 70 },
  { at: 34.4, behind: 2, lift: 0, distance: 14, pitch: 0.86, yaw: 0.08, shift: [0, -0.48], fold: 0.985, pencil: 1, through: 0, reach: 44, pool: 70 },
  { at: 34.4, behind: 2.2, lift: 0, distance: 16, pitch: 0.98, yaw: -0.08, shift: [0, -0.48], fold: 0.985, pencil: 1, through: 0, reach: 44, pool: 70 },
  { at: 34.4, behind: 3.6, lift: 0, distance: 16, pitch: 0.92, yaw: 0.08, shift: [0, -0.48], fold: 0.985, pencil: 1, through: 0, reach: 44, pool: 70 },
  { at: 27, behind: 0, lift: 0, distance: 5, pitch: 0.42, yaw: 0.3, shift: [0.05, -0.45], fold: 0.3, pencil: 1, through: 0, reach: 17, pool: 30 },
];

const SUN = unit([-0.62, 0.7, 0.42]);
const ARRIVE = 2.4;
// between the words and the paper, in css pixels
const CLEARING = 64;
// as many as there are paragraphs on the screen at once, and as the shader has room for
const BOXES = 6;
// how far above the point the camera looks at the paper ends in the first shot on a phone, half
// a screen being 1
const FAR_END = 0.47;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
// the light is wider over the whole floor than over the strip
const isSorted = (shot: Shot) => shot.pool > 30;

function between(shots: readonly Shot[], story: number): Shot {
  const index = Math.min(shots.length - 1, Math.max(0, Math.floor(story)));
  const a = shots[index]!;
  const b = shots[Math.min(shots.length - 1, index + 1)]!;
  // rests at every stop instead of sliding past it
  const t = ease(Math.min(1, Math.max(0, story - index)));
  const value = (key: Exclude<keyof Shot, "shift">) => mix(a[key], b[key], t);
  return {
    at: value("at"),
    behind: value("behind"),
    lift: value("lift"),
    distance: value("distance"),
    pitch: value("pitch"),
    yaw: value("yaw"),
    fold: value("fold"),
    pencil: value("pencil"),
    through: value("through"),
    reach: value("reach"),
    pool: value("pool"),
    shift: [mix(a.shift[0], b.shift[0], t), mix(a.shift[1], b.shift[1], t)],
  };
}

function rgb(value: string): [number, number, number] {
  const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
  return [(parts[0] ?? 0) / 255, (parts[1] ?? 0) / 255, (parts[2] ?? 0) / 255];
}

// where some words are on the screen, in css pixels
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Reach {
  right: number;
  bottom: number;
}

export interface Listing {
  // one picture to a stop. somebody asked for that, or it can't be drawn any faster
  readonly still: boolean;
  // 0 is the first stop of the story, 1 the second, and halves are on the way. sorted says which
  // of the floors the pages belong on, null is the strip in one piece
  tell(story: number, sorted: number | null, words: readonly Box[]): void;
  // where the words of the first stop are before anybody scrolls, whether the paper goes beside
  // them or under them, and how far the numbers reach that the pages are sorted by
  resize(opening: Box, beside: boolean, numbers: Reach): void;
  recolour(): void;
}

export function createListing(
  canvas: HTMLCanvasElement,
  reviews: readonly PrintedReview[],
  repeat: readonly [number, number],
  floors: readonly Floor[],
  calm: boolean,
  // when it turns out to be too much for this machine, and stops moving
  rested: () => void,
): Listing | null {
  const wishes: WebGLContextAttributes = { alpha: false, antialias: true, powerPreference: "low-power" };
  const quick = canvas.getContext("webgl2", { ...wishes, failIfMajorPerformanceCaveat: true });
  const gl = quick ?? canvas.getContext("webgl2", wishes);
  if (gl === null) {
    return null;
  }
  const strip = new Strip(reviews.length, repeat);
  // the first row of them starts where the pile was
  strip.update({ fold: 0.985, stir: 0, time: 0 });
  const [pileX, , pileZ] = strip.point(repeat[0] + 1.4);
  const sheets = new Sheets(reviews.length, [pileX, pileZ]);
  const paper = link(gl, PAPER_VERTEX, PAPER_FRAGMENT);
  const shadow = link(gl, PAPER_VERTEX, SHADOW_FRAGMENT);
  const floor = link(gl, FLOOR_VERTEX, FLOOR_FRAGMENT);

  // every row of points twice, for the two edges of the paper
  const edges = new Float32Array(strip.rows.length * 2);
  const paperBuffer = gl.createBuffer();
  const paperArray = gl.createVertexArray();
  gl.bindVertexArray(paperArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, paperBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, edges.byteLength, gl.DYNAMIC_DRAW);
  for (const [slot, size, offset] of [[0, 3, 0], [1, 3, 12], [2, 3, 24]] as const) {
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot, size, gl.FLOAT, false, FLOATS * 4, offset);
  }
  const triangles: number[] = [];
  for (let page = 0; page < reviews.length; page += 1) {
    for (let row = 0; row < ROWS - 1; row += 1) {
      const first = (page * ROWS + row) * 2;
      triangles.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
    }
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(triangles), gl.STATIC_DRAW);

  const floorArray = gl.createVertexArray();
  gl.bindVertexArray(floorArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const small = Math.min(screen.width, screen.height) < 700;
  const scale = small ? 0.6 : 1;
  const tiles = [8, Math.ceil(reviews.length / 8)] as const;
  const tile = [Math.round(TILE[0] * scale), Math.round(TILE[1] * scale)] as const;
  const printed = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, printed);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const sheet = [tile[0] * tiles[0], tile[1] * tiles[1]] as const;
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ...sheet, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(sheet[0] * sheet[1]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 5);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const sharper = gl.getExtension("EXT_texture_filter_anisotropic");
  if (sharper !== null) {
    gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharper.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  }
  const strokes = new Float32Array(18);
  const page = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  prepare(page, scale);
  reviews.forEach((review, index) => {
    print(page, review);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, (index % tiles[0]) * tile[0], Math.floor(index / tiles[0]) * tile[1], gl.RED, gl.UNSIGNED_BYTE, page.canvas);
  });
  gl.generateMipmap(gl.TEXTURE_2D);
  const copies = reviews.slice(repeat[0], repeat[1] + 1).map(({ text }) => text);
  underline(copies[0] ?? "", sharedStart(copies), letterWidth(page)).slice(0, 6).forEach(({ y, from, to }, index) => {
    strokes.set([y, from, to], index * 3);
  });

  const SHADE = small ? 1024 : 2048;
  const shade = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, shade);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADE, SHADE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  // what a depth texture does between two points is up to the driver, so it isn't asked
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const shadeTarget = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadeTarget);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shade, 0);
  gl.drawBuffers([gl.NONE]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  let colours = { paper: [0, 0, 0] as [number, number, number], dark: 0 };
  let opening: Box = { left: 0, top: 0, right: 0, bottom: 0 };
  let beside = true;
  let numbers: Reach = { right: 0, bottom: 0 };
  let words: readonly Box[] = [];
  const around = new Float32Array(BOXES * 4);
  let still = calm;
  let slow = false;
  // of the screen's own resolution. it goes down on a machine that can't keep up
  let quality = 1;
  // a still picture may take a moment, but no more dots than this
  let most = Infinity;
  let late = 0;
  let early = 0;
  let raises = 0;
  let due = 0;
  let story = 0;
  let wanted = 0;
  let stir = calm ? 0 : 1;
  // seconds since it was first drawn
  let time = calm ? 60 : 0;
  let last = 0;
  let frame = 0;
  const lean = { x: 0, y: 0, toX: 0, toY: 0 };

  function shots(): readonly Shot[] {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    if (beside) {
      // a window with little room next to the words gets the same view from further back
      const back = (right: number, much: number) => Math.min(1.9, Math.max(1, (much * height) / Math.max(1, width - right)));
      // the sorted pages are in the middle of what the numbers leave free
      const aside = (numbers.right + 40) / width - 0.46;
      return WIDE.map((shot) => {
        const by = isSorted(shot) ? back(numbers.right, 0.95) : back(opening.right, 0.88);
        const shift = isSorted(shot) ? [shot.shift[0] + aside, shot.shift[1]] as const : shot.shift;
        return { ...shot, distance: shot.distance * by, reach: shot.reach * by, shift };
      });
    }
    // the far end of the paper starts right below the buttons, however many lines the words take
    const [first, ...rest] = TALL as [Shot, ...Shot[]];
    const top = 1 - (2 * (opening.bottom + 20)) / height;
    const under = Math.max(-0.7, -numbers.bottom / height);
    return [
      { ...first, shift: [first.shift[0], Math.max(-1.1, Math.min(-0.2, top - FAR_END))] },
      ...rest.map((shot) => (isSorted(shot) ? { ...shot, shift: [shot.shift[0], under] as const } : shot)),
    ];
  }

  function draw(): void {
    if (gl === null || canvas.width === 0) {
      return;
    }
    const aspect = canvas.width / canvas.height;
    const shot = between(shots(), story);
    // it comes in along the paper, and the pencil follows
    const away = (1 - Math.min(1, time / ARRIVE)) ** 3;
    strip.update({ fold: shot.fold, stir, time });
    // before the pages that left are moved, or the camera would go with them
    const [x, , z] = strip.point(shot.at - away * 5);
    sheets.place(strip.rows, time);
    for (let row = 0; row < strip.rows.length / FLOATS; row += 1) {
      const from = strip.rows.subarray(row * FLOATS, (row + 1) * FLOATS);
      edges.set(from, row * 2 * FLOATS);
      edges.set(from, (row * 2 + 1) * FLOATS);
    }
    const target: Vec3 = [x, shot.lift, z - shot.behind];
    const pitch = shot.pitch + lean.y * 0.05;
    const yaw = shot.yaw + lean.x * 0.07;
    const eye: Vec3 = [
      target[0] + shot.distance * Math.sin(yaw) * Math.cos(pitch),
      target[1] + shot.distance * Math.sin(pitch),
      target[2] + shot.distance * Math.cos(yaw) * Math.cos(pitch),
    ];
    const ratio = canvas.width / Math.max(1, canvas.clientWidth);
    around.fill(-9999);
    words.slice(0, BOXES).forEach(({ left, top, right, bottom }, index) => {
      around.set([left * ratio, canvas.height - bottom * ratio, right * ratio, canvas.height - top * ratio], index * 4);
    });
    const camera = multiply(perspective(1.7, aspect, 0.05, 60, shot.shift), lookAt(eye, target));
    const half = Math.min(9, 2.2 + shot.distance * 1.25);
    const sun = multiply(
      orthographic(half, 0.1, 30),
      lookAt([target[0] + SUN[0] * 14, target[1] + SUN[1] * 14, target[2] + SUN[2] * 14 - half * 0.35], [target[0], target[1], target[2] - half * 0.35]),
    );

    gl.bindVertexArray(paperArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, paperBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, edges);

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadeTarget);
    gl.viewport(0, 0, SHADE, SHADE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    let set = shadow.use();
    gl.uniformMatrix4fv(set("uCamera"), false, sun);
    gl.drawElements(gl.TRIANGLES, triangles.length, gl.UNSIGNED_SHORT, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(...colours.paper, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, shade);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, printed);
    for (const [program, array] of [[floor, floorArray], [paper, paperArray]] as const) {
      set = program.use();
      gl.uniformMatrix4fv(set("uCamera"), false, camera);
      gl.uniformMatrix4fv(set("uSun"), false, sun);
      gl.uniform1i(set("uShadow"), 1);
      gl.uniform3fv(set("uToSun"), SUN);
      gl.uniform3fv(set("uEye"), eye);
      gl.uniform3fv(set("uMiddle"), target);
      gl.uniform3fv(set("uPaper"), colours.paper);
      gl.uniform1f(set("uDark"), colours.dark);
      gl.uniform1f(set("uReach"), shot.reach);
      gl.uniform1f(set("uPool"), shot.pool);
      gl.uniform4fv(set("uWords"), around);
      gl.uniform1f(set("uSoft"), CLEARING * ratio);
      gl.bindVertexArray(array);
      if (program === floor) {
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        continue;
      }
      gl.uniform1i(set("uPrint"), 0);
      gl.uniform2f(set("uTiles"), ...tiles);
      gl.uniform2i(set("uRepeat"), ...repeat);
      gl.uniform1f(set("uPencil"), shot.pencil * ease((time - 0.9) / 2.8));
      gl.uniform1f(set("uThrough"), shot.through);
      gl.uniform3fv(set("uStrokes"), strokes);
      gl.drawElements(gl.TRIANGLES, triangles.length, gl.UNSIGNED_SHORT, 0);
    }
  }

  function tick(now: number): void {
    frame = 0;
    const took = last === 0 ? 16 : now - last;
    // a phone that saves its battery draws thirty times a second, and that isn't late
    late = took > 42 ? late + (took > 100 ? 3 : 1) : Math.max(0, late - 0.5);
    early = took < 22 ? early + 1 : 0;
    // fewer dots first. if that doesn't help for a while either, the pictures stop moving
    if (late > (quality < 0.5 ? 45 : 8)) {
      if (quality < 0.5) {
        rest();
        rested();
        return;
      }
      quality *= 0.75;
      late = 0;
      fit();
    } else if (quality < 1 && early > 120 && raises < 4) {
      // it may have been busy with something else
      quality = Math.min(1, quality / 0.75);
      early = 0;
      raises += 1;
      fit();
    }
    const step = Math.min(0.05, took / 1000);
    last = now;
    time += step;
    const before = story;
    story += (wanted - story) * (1 - Math.exp(-step * 9));
    stir = Math.min(1, stir * Math.exp(-step * 0.8) + Math.abs(story - before) * 0.6);
    lean.x += (lean.toX - lean.x) * (1 - Math.exp(-step * 5));
    lean.y += (lean.toY - lean.y) * (1 - Math.exp(-step * 5));
    draw();
    const moving = Math.abs(wanted - story) > 0.0005 || stir > 0.01 || time < 4 || sheets.moving(time) ||
      Math.abs(lean.toX - lean.x) + Math.abs(lean.toY - lean.y) > 0.002;
    if (moving) {
      wake();
    } else {
      last = 0;
    }
  }

  function wake(): void {
    if (frame === 0) {
      frame = requestAnimationFrame(tick);
    }
  }

  // one picture to a stop, and nothing in between
  function show(): void {
    due = 0;
    story = Math.round(wanted);
    draw();
  }

  function rest(): void {
    still = slow = true;
    quality = 0.75;
    stir = 0;
    time = 60;
    lean.x = lean.y = 0;
    sheets.settle();
    removeEventListener("pointermove", onPointer);
    fit();
    show();
  }

  function onPointer(event: PointerEvent): void {
    if (event.pointerType !== "mouse") {
      return;
    }
    lean.toX = (event.clientX / innerWidth) * 2 - 1;
    lean.toY = (event.clientY / innerHeight) * 2 - 1;
    wake();
  }

  function fit(): void {
    const full = Math.min(2, devicePixelRatio || 1) * quality;
    const ratio = Math.min(full, Math.sqrt(most / Math.max(1, canvas.clientWidth * canvas.clientHeight)));
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (width !== canvas.width || height !== canvas.height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  function recolour(): void {
    colours = {
      paper: rgb(getComputedStyle(canvas).backgroundColor),
      dark: matchMedia("(prefers-color-scheme: dark)").matches ? 1 : 0,
    };
    draw();
  }

  recolour();
  const took = timeOf(gl, draw);
  if (quick === null || took > 12) {
    most = (SMALL * 300) / took;
    rest();
  } else if (!still) {
    addEventListener("pointermove", onPointer, { passive: true });
    wake();
  }

  return {
    get still() {
      return still;
    },
    tell(to, sorted, boxes) {
      words = boxes;
      wanted = to;
      sheets.send(sorted === null ? null : floors[sorted] ?? null, still ? -Infinity : time);
      if (!still) {
        wake();
      } else if (slow) {
        // not at every step of the wheel
        due ||= setTimeout(show, 150);
      } else {
        show();
      }
    },
    resize(first, side, down) {
      opening = first;
      beside = side;
      numbers = down;
      fit();
      draw();
    },
    recolour,
  };
}
