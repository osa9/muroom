import * as T from 'three'
/** "#rrggbb" or "2700K" -> sRGB-encoded 0..1 */
export function srgb(s: string): T.Vector3 {
  if (s.endsWith('K')) {
    const t = Math.max(1000, Math.min(20000, parseInt(s))) / 100, c = (x: number) => Math.max(0, Math.min(255, x)) / 255
    return new T.Vector3(t <= 66 ? 1 : c(329.7 * (t - 60) ** -0.1332), c(t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755), t >= 66 ? 1 : t <= 19 ? 0 : c(138.52 * Math.log(t - 10) - 305.04))
  }
  const h = s.length === 4 ? s.slice(1).replace(/./g, '$&$&') : s.slice(1), n = parseInt(h, 16)
  return new T.Vector3((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}
/** The same colour as linear light, which is what every lighting shader uses. */
export function linear(s: string): T.Vector3 { const v = srgb(s), f = (x: number) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; return v.set(f(v.x), f(v.y), f(v.z)) }
export const color = (s: string) => { const v = linear(s); return new T.Color().setRGB(v.x, v.y, v.z, T.LinearSRGBColorSpace) }
