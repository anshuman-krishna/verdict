// colours are mixed in linear light and written back out as srgb, so the empty parts of the
// scene come out as exactly the colour of the page around it

export const PAPER_VERTEX = `
layout(location = 0) in vec3 aAt;
layout(location = 1) in vec3 aTurn;
layout(location = 2) in vec3 aOn;
uniform mat4 uCamera;
uniform mat4 uSun;
out vec3 vAt;
out vec3 vNormal;
out vec2 vOn;
out vec3 vShade;
flat out int vPage;
flat out float vLight;
void main() {
  float side = float(gl_VertexID % 2) * 2.0 - 1.0;
  float s = sin(aTurn.z), c = cos(aTurn.z);
  vec3 across = vec3(c, 0.0, s);
  vec3 along = vec3(s * aTurn.y, aTurn.x, -c * aTurn.y);
  vAt = aAt + across * side * 0.5;
  vNormal = cross(across, along);
  vOn = vec2(side * 0.5 + 0.5, aOn.y);
  vPage = int(aOn.x + 0.5);
  vLight = aOn.z;
  vec4 lit = uSun * vec4(vAt + vNormal * 0.004, 1.0);
  vShade = lit.xyz * 0.5 + 0.5;
  gl_Position = uCamera * vec4(vAt, 1.0);
}`;

export const SHADOW_FRAGMENT = `
in vec2 vOn;
void main() {}`;

const LIGHT = `
uniform highp sampler2DShadow uShadow;
uniform vec3 uToSun;
uniform vec3 uEye;
uniform vec3 uPaper;
uniform float uDark;
uniform float uReach;
uniform float uPool;
// left, bottom, right and top of the words on the screen, and how softly the scene gives way
uniform vec4 uWords[6];
uniform float uSoft;
float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float sunlit(vec3 at, float spread) {
  if (any(lessThan(at, vec3(0.0))) || any(greaterThan(at, vec3(1.0)))) return 1.0;
  // how fast this surface falls away from the light, or a wide look around would find the
  // surface itself and call it a shadow
  vec3 dx = dFdx(at), dy = dFdy(at);
  float det = dx.x * dy.y - dx.y * dy.x;
  vec2 fall = abs(det) < 1e-12 ? vec2(0.0) : vec2(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / det;
  fall = clamp(fall, -2.0, 2.0);
  float turn = hash(gl_FragCoord.xy) * 6.2831853;
  float sum = 0.0;
  for (int i = 0; i < 14; i++) {
    float r = sqrt((float(i) + 0.5) / 14.0) * spread;
    float a = float(i) * 2.3999632 + turn;
    vec2 by = vec2(cos(a), sin(a)) * r;
    sum += texture(uShadow, vec3(at.xy + by, at.z + dot(fall, by) - 0.0009));
  }
  return sum / 14.0;
}
vec3 linear(vec3 c) { return pow(c, vec3(2.2)); }
// nothing is drawn behind the words
float clearing() {
  float seen = 1.0;
  for (int i = 0; i < 6; i++) {
    vec4 box = uWords[i];
    vec2 off = max(max(box.xy - gl_FragCoord.xy, gl_FragCoord.xy - box.zw), 0.0);
    seen = min(seen, smoothstep(0.15, 1.0, length(off) / uSoft));
  }
  return seen;
}
vec4 finish(vec3 color, float seen) {
  color = mix(linear(uPaper), color, seen);
  color = pow(max(color, 0.0), vec3(1.0 / 2.2));
  return vec4(color + (hash(gl_FragCoord.xy + 7.0) - 0.5) / 255.0, 1.0);
}
// how much of a thing is left at a distance
float haze(vec3 at) {
  float d = distance(at, uEye) / uReach;
  return exp(-d * d);
}`;

export const FLOOR_VERTEX = `
layout(location = 0) in vec2 aCorner;
uniform mat4 uCamera;
uniform mat4 uSun;
uniform vec3 uMiddle;
out vec3 vAt;
out vec3 vShade;
void main() {
  vAt = vec3(uMiddle.x + aCorner.x * 40.0, 0.0, uMiddle.z + aCorner.y * 40.0);
  vShade = (uSun * vec4(vAt, 1.0)).xyz * 0.5 + 0.5;
  gl_Position = uCamera * vec4(vAt, 1.0);
}`;

export const FLOOR_FRAGMENT = `${LIGHT}
in vec3 vAt;
in vec3 vShade;
uniform vec3 uMiddle;
out vec4 color;
void main() {
  float light = mix(1.0, sunlit(vShade, 0.012), clearing());
  float pool = exp(-dot(vAt.xz - uMiddle.xz, vAt.xz - uMiddle.xz) / uPool);
  vec3 ground = linear(uPaper);
  // by day the floor is the page and only the shadow shows. by night a lamp stands over it
  ground = mix(ground * (1.0 - 0.2 * pool) * mix(0.52, 1.0, light), ground * (1.0 + pool * (0.35 + 1.9 * light)), uDark);
  color = finish(ground, haze(vAt));
}`;

export const PAPER_FRAGMENT = `${LIGHT}
in vec3 vAt;
in vec3 vNormal;
in vec2 vOn;
in vec3 vShade;
flat in int vPage;
flat in float vLight;
uniform sampler2D uPrint;
uniform vec2 uTiles;
uniform ivec2 uRepeat;
uniform float uPencil;
uniform float uThrough;
uniform vec3 uStrokes[6];
out vec4 color;

float print(int page, vec2 on) {
  vec2 tile = vec2(page % int(uTiles.x), page / int(uTiles.x));
  // keeps the small copies of one page from bleeding into the next
  on = clamp(on, vec2(0.012), vec2(0.988));
  return textureGrad(uPrint, (tile + on) / uTiles, dFdx(vOn) * vec2(1.0, -1.0) / uTiles, dFdy(vOn) * vec2(1.0, -1.0) / uTiles).r;
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1, 0), vec2(127.1, 311.7)), dot(i + vec2(0, 1), vec2(127.1, 311.7)), dot(i + vec2(1, 1), vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
void main() {
  vec3 toEye = normalize(uEye - vAt);
  vec3 n = normalize(vNormal);
  bool front = dot(n, toEye) > 0.0;
  if (!front) n = -n;
  // from the top of the page, the way it was printed
  vec2 on = vec2(vOn.x, 1.0 - vOn.y);
  vec2 grain = fwidth(vOn);

  // the holes the printer pulled it along by, six to a page
  vec2 hole = vec2(min(vOn.x, 1.0 - vOn.x) - 0.026, (fract(vOn.y * 6.0) - 0.5) / 6.0 * ${"0.625"});
  float punched = length(hole) - 0.0105;
  if (punched < 0.0 && grain.x < 0.008) discard;

  vec3 sheet = vec3(0.93, 0.945, 0.9);
  float band = fract(on.y * 4.0) - 0.5;
  float edge = max(grain.y * 4.0, 0.004);
  float bar = smoothstep(-edge, edge, band) * (1.0 - smoothstep(0.5 - edge, 0.5, band));
  float inside = smoothstep(0.05, 0.05 + max(grain.x, 0.001), min(vOn.x, 1.0 - vOn.x));
  bar = mix(bar, 0.5, clamp(grain.y * 5.0 - 0.4, 0.0, 1.0)) * inside;
  if (front) sheet = mix(sheet, vec3(0.56, 0.77, 0.61), bar * 0.8);

  // where it tears: across between pages, and down both sides
  float tear = min(vOn.y, 1.0 - vOn.y) * ${"0.625"};
  float dash = step(0.5, fract(vOn.x * 60.0));
  float across = (1.0 - smoothstep(0.0, max(grain.y * 0.6, 0.0022), tear)) * mix(dash, 0.5, clamp(grain.x * 60.0, 0.0, 1.0));
  float down = 1.0 - smoothstep(0.0, max(grain.x, 0.0014), abs(min(vOn.x, 1.0 - vOn.x) - 0.05));
  sheet *= 1.0 - 0.4 * max(across, down * 0.6 * step(0.5, fract(vOn.y * 40.0)));

  bool copy = vPage >= uRepeat.x && vPage <= uRepeat.y;
  float ink = print(vPage, on);
  // the pile held against the light: what is the same on all of them stays black
  if (copy && uThrough > 0.0 && vPage == uRepeat.x) {
    float all = 0.0;
    for (int i = 0; i < 7; i++) all += print(uRepeat.x + i, on);
    ink = mix(ink, all / 7.0, uThrough);
  }
  if (front) {
    sheet = mix(sheet, vec3(0.035, 0.06, 0.05), ink * 0.94);
    if (copy) {
      float order = float(vPage - uRepeat.x) / float(uRepeat.y - uRepeat.x + 1);
      float mark = 0.0;
      for (int i = 0; i < 6; i++) {
        vec3 stroke = uStrokes[i];
        if (stroke.z <= stroke.y) continue;
        // drawn line by line, page by page
        float drawn = clamp((uPencil - order * 0.7) * 20.0 - float(i), 0.0, 1.0);
        float end = mix(stroke.y, stroke.z, drawn);
        float wobble = (noise(vec2(on.x * 14.0, stroke.x * 90.0 + float(vPage) * 5.0)) - 0.5) * 0.012;
        float d = abs(on.y - stroke.x - wobble) * ${"0.625"};
        float body = 1.0 - smoothstep(0.0024, 0.0042 + grain.x, d);
        mark = max(mark, body * step(stroke.y - 0.006, on.x) * step(on.x, end) * step(0.001, drawn));
      }
      float tooth = 0.62 + 0.38 * noise(on * vec2(520.0, 330.0));
      sheet = mix(sheet, vec3(0.5, 0.018, 0.012), mark * mix(tooth, 0.85, clamp(grain.x * 300.0, 0.0, 1.0)));
    }
  } else {
    sheet = mix(sheet, vec3(0.5, 0.56, 0.52), ink * 0.2);
  }

  float facing = dot(n, uToSun);
  float shade = facing > 0.0 ? sunlit(vShade, 0.0045) : 1.0;
  // paper lets some of it through
  float sun = max(facing, 0.0) * shade + max(-facing, 0.0) * 0.32;
  float sky = 0.5 + 0.5 * n.y;
  vec3 day = sheet * (vec3(0.29, 0.34, 0.33) * mix(0.55, 1.0, sky) + vec3(0.9, 0.87, 0.78) * sun);
  vec3 night = sheet * (vec3(0.03, 0.042, 0.038) * mix(0.5, 1.0, sky) + vec3(0.9, 0.92, 0.8) * sun);
  // sorted by something, the pages that don't count for it fade by day and are in the dark by night
  day = mix(mix(linear(uPaper) * 0.93, day, 0.34), day, vLight);
  night *= mix(0.26, 1.0, vLight);
  vec3 lit = mix(day, night, uDark);
  if (copy) {
    float held = 1.0 - smoothstep(0.1, 0.75, length((on - vec2(0.5, 0.52)) * vec2(1.0, 0.8)));
    lit += sheet * vec3(1.0, 0.95, 0.76) * uThrough * mix(0.18, 0.55, held) * float(vPage == uRepeat.x);
  }
  color = finish(lit, haze(vAt));
  color.a = clearing();
}`;
