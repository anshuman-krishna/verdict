// the few lines of webgl and of matrix arithmetic the scene needs, instead of a library for them

export type Mat4 = Float32Array;
export type Vec3 = readonly [number, number, number];

export interface Program {
  use(): (name: string) => WebGLUniformLocation | null;
}

export function link(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (shader === null) {
      throw new Error("the context went away");
    }
    gl.shaderSource(shader, `#version 300 es\nprecision highp float;\n${source}`);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(program)?.map((shader) => gl.getShaderInfoLog(shader)) ?? [];
    throw new Error([...logs, gl.getProgramInfoLog(program)].filter(Boolean).join("\n") || "no link");
  }
  const found = new Map<string, WebGLUniformLocation | null>();
  const locate = (name: string) => {
    if (!found.has(name)) {
      found.set(name, gl.getUniformLocation(program, name));
    }
    return found.get(name) ?? null;
  };
  return {
    use() {
      gl.useProgram(program);
      return locate;
    },
  };
}

// how many milliseconds a small picture takes, the quickest of a few. some browsers draw without a
// graphics chip and don't say so
export const SMALL = 640 * 400;
export function timeOf(gl: WebGL2RenderingContext, draw: () => void): number {
  gl.canvas.width = 640;
  gl.canvas.height = 400;
  const dot = new Uint8Array(4);
  let best = Infinity;
  for (let turn = 0; turn < 5; turn += 1) {
    const began = performance.now();
    draw();
    // asking for a dot waits until the picture is finished
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, dot);
    // the first one also gets the shaders ready
    if (turn === 0) {
      continue;
    }
    best = Math.min(best, performance.now() - began);
    if (best > 100) {
      break;
    }
  }
  return best;
}

export function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Float32Array(16);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) {
        sum += a[k * 4 + row]! * b[column * 4 + k]!;
      }
      out[column * 4 + row] = sum;
    }
  }
  return out;
}

const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

export function lookAt(eye: Vec3, target: Vec3, up: Vec3 = [0, 1, 0]): Mat4 {
  const back = unit(minus(eye, target));
  const right = unit(cross(up, back));
  const above = cross(back, right);
  return new Float32Array([
    right[0], above[0], back[0], 0,
    right[1], above[1], back[1], 0,
    right[2], above[2], back[2], 0,
    -dot(right, eye), -dot(above, eye), -dot(back, eye), 1,
  ]);
}

// shift says where on the screen the camera is pointing, as a lens moved sideways would, so the
// scene can keep to one side of the words without turning
export function perspective(focal: number, aspect: number, near: number, far: number, shift: readonly [number, number]): Mat4 {
  const depth = near - far;
  return new Float32Array([
    focal / aspect, 0, 0, 0,
    0, focal, 0, 0,
    -shift[0], -shift[1], (far + near) / depth, -1,
    0, 0, (2 * far * near) / depth, 0,
  ]);
}

export function orthographic(half: number, near: number, far: number): Mat4 {
  return new Float32Array([
    1 / half, 0, 0, 0,
    0, 1 / half, 0, 0,
    0, 0, 2 / (near - far), 0,
    0, 0, (far + near) / (near - far), 1,
  ]);
}
