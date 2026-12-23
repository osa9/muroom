import * as T from 'three'
import type { Track } from '../../../src/core/schema.ts'
import type { Pivot } from '../../../src/core/compile.ts'
import { hash, rad } from '../../../src/core/geometry.ts'

const EASE: Record<string, (t: number) => number> = { linear: t => t, smooth: t => t * t * (3 - 2 * t), in: t => t * t, out: t => 1 - (1 - t) ** 2, step: t => t < 1 ? 0 : 1, bounce: t => { const n = 7.5625, d = 2.75; return t < 1 / d ? n * t * t : t < 2 / d ? n * (t -= 1.5 / d) * t + 0.75 : t < 2.5 / d ? n * (t -= 2.25 / d) * t + 0.9375 : n * (t -= 2.625 / d) * t + 0.984375 } }
const triple = (v: number | number[]): number[] => typeof v === 'number' ? [v, v, v] : [v[0], v[1] ?? 0, v[2] ?? v[1] ?? 0]
function sample(t: Extract<Track, { mode: 'keys' }>, time: number): number[] {
  let p = (time - t.delay) / t.duration
  p = t.loop === 'once' ? Math.max(0, Math.min(1, p)) : t.loop === 'repeat' ? p - Math.floor(p) : 1 - Math.abs((p / 2 - Math.floor(p / 2)) * 2 - 1)
  const k = t.keys; let i = k.findIndex(q => q.t > p); if (i < 0) return triple(k[k.length - 1].v as number | number[]); if (i === 0) return triple(k[0].v as number | number[])
  const a = k[i - 1], b = k[i], e = EASE[b.ease]((p - a.t) / Math.max(1e-6, b.t - a.t)), x = triple(a.v as number | number[]), y = triple(b.v as number | number[])
  return x.map((q, j) => q + (y[j] - q) * e)
}
export type Look = { emissive: number; opacity: number; intensity: number; u: number; v: number }
const q1 = new T.Quaternion(), e1 = new T.Euler(), v1 = new T.Vector3()
/** Writes the pose of one animated layer at a time; returns how its look changes. All values are offsets from (or multiples of) the authored pose. */
export function pose(p: Pivot, time: number, now: number, node: T.Object3D): Look {
  const look: Look = { emissive: 1, opacity: 1, intensity: 1, u: 0, v: 0 }, D = Math.PI / 180
  const pos = new T.Vector3(...p.position), quat = new T.Quaternion().setFromEuler(rad(p.rotation)), scale = new T.Vector3(...p.scale)
  const apply = (target: string, v: number[], single: number) => {
    if (target === 'position') pos.add(v1.set(v[0], v[1], v[2])); else if (target === 'rotation') quat.multiply(q1.setFromEuler(e1.set(v[0] * D, v[1] * D, v[2] * D)))
    else if (target === 'scale') scale.multiply(v1.set(v[0], v[1], v[2])); else if (target === 'uv') { look.u += v[0]; look.v += v[1] } else look[target as 'emissive' | 'opacity' | 'intensity'] *= Math.max(0, single)
  }
  for (const t of p.tracks) {
    if (t.mode === 'keys') { const v = sample(t, time); apply(t.target, v, v[0]) }
    else if (t.mode === 'spin') quat.multiply(q1.setFromAxisAngle(v1.set(...t.axis).normalize(), time * t.rpm / 60 * 2 * Math.PI))
    else if (t.mode === 'sway') { const s = Math.sin((time / t.period + t.phase) * 2 * Math.PI), a = triple(t.amount as number | number[]), mul = t.target !== 'position' && t.target !== 'rotation' && t.target !== 'uv'; apply(t.target, a.map((x, i) => mul ? 1 + (typeof t.amount === 'number' ? t.amount : a[i]) * s : typeof t.amount === 'number' && t.target === 'position' && i !== 1 ? 0 : x * s), 1 + a[0] * s) }
    else if (t.mode === 'flicker') { const x = time * t.speed, i = Math.floor(x), f = x - i, n = (k: number) => hash(k, 3, 7, p.seed & 0xffff), m = n(i) + (n(i + 1) - n(i)) * f * f * (3 - 2 * f); look[t.target] *= t.min + (t.max - t.min) * m }
    else if (t.mode === 'scroll') { look.u += (t.speed[0] * time) % 1; look.v += (t.speed[1] * time) % 1 }
    else { const s = now / 1000 + t.utcOffset * 3600, turn = t.hand === 'second' ? Math.floor(s) % 60 / 60 : t.hand === 'minute' ? s % 3600 / 3600 : s % 43200 / 43200; quat.multiply(q1.setFromAxisAngle(v1.set(...t.axis).normalize(), -turn * 2 * Math.PI)) }
  }
  scale.x = Math.max(1e-4, scale.x); scale.y = Math.max(1e-4, scale.y); scale.z = Math.max(1e-4, scale.z)
  node.matrix.compose(pos, quat, scale).premultiply(p.pre); node.matrixWorldNeedsUpdate = true
  return look
}
