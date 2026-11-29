// The views' light (SPEC "Rig", docs/LIGHT.md): what the previews draw for a frame, the LEDs' light at full output
// through the calibration, and the screen's encode. Only the views read it; the LEDs' own output is light.ts's.
import { luma } from './colour.ts';
import { ledByte, type Light } from './light.ts';

/** The light a view shows for value `v` (0..1 of the screen's white) on a colour of `balance`: the LEDs' own at
 * full output, v^gamma × balance, not quantised but off where they round to off, and at least the floor, as the
 * output transform orders them, through the calibration's response, × the exposure. Trims stay out (the views draw
 * the rig whole). */
export function shownLight(v: number, light: Light, balance = 1) {
  const { gamma, floor, calibration: { response } } = light;
  if (!ledByte(v, gamma, balance, floor)) return 0;
  const lit = Math.min(1, v ** gamma * balance) ** response;
  return (floor ? Math.max(lit, (floor / 255) ** response) : lit) * light.preview.exposure;
}

/** A frame's light for the views, once, before either draws: each colour's shownLight × its calibrated white, the
 * calibration's saturation about the luminance, × `gain` (the flash guard's dim: linear, after the curve),
 * × `dim` on each LED that `mask` leaves out (0 there; null: none). */
export function previewChannels(rgb: ArrayLike<number>, light: Light, out: Float32Array, gain = 1,
  mask: ArrayLike<number> | null = null, dim = 1) {
  const { white: [w0, w1, w2], saturation: s } = light.calibration, [b0, b1, b2] = light.balance;
  for (let k = 0, n = out.length / 3; k < n; k++) {
    const g = mask && !mask[k] ? gain * dim : gain, c = 3 * k;
    if (!(g > 0)) { out[c] = out[c + 1] = out[c + 2] = 0; continue; }
    out[c] = shownLight(rgb[c], light, b0) * w0; out[c + 1] = shownLight(rgb[c + 1], light, b1) * w1;
    out[c + 2] = shownLight(rgb[c + 2], light, b2) * w2;
    const y = s !== 1 ? luma(out, c) : 0;
    for (let i = c; i < c + 3; i++) out[i] = (s !== 1 ? Math.max(0, y + s * (out[i] - y)) : out[i]) * g;
  }
  return out;
}

/** Light (0..1) to the screen's sRGB code (0..1), as the views' shaders do (`ENCODE`): Ian Taylor's fit of the
 * sRGB curve, within a quarter of a code of it, since a software renderer's pow is slow. */
export function encode(x: number) {
  const c = Math.min(1, Math.max(0, x)), s1 = Math.sqrt(c), s2 = Math.sqrt(s1);
  return c < 0.0031308 ? 12.92 * c : 0.662 * s1 + 0.684 * s2 - 0.3236 * Math.sqrt(s2) - 0.02254 * c;
}
/** The views' one screen encode, GLSL: as `encode`. */
export const ENCODE = `vec3 encode(vec3 c) {
  c = clamp(c, 0., 1.);
  vec3 s1 = sqrt(c), s2 = sqrt(s1);
  return mix(12.92 * c, .662 * s1 + .684 * s2 - .3236 * sqrt(s2) - .02254 * c, step(.0031308, c));
}
`;
