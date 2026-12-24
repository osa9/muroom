// Turns authored geometry into triangles. Every primitive also emits lightmap
// charts (flat pieces measured in metres), so baked light needs no separate
// unwrapping step. Platform neutral: the server uses it to measure objects.
import { Euler, Matrix4, Quaternion, ShapeUtils, Vector2, Vector3 } from 'three'
import type { Geometry, Modifier, Repeat, SdfShape, Vec2, Vec3 } from './schema.ts'

export type Chart = { w: number; h: number; start: number; count: number }
export type Geo = {
  position: Float32Array; normal: Float32Array
  /** metres on the surface; `fit` is 0..1 across the face, upright and unmirrored */
  uv: Float32Array; fit: Float32Array
  /** chart-local lightmap position in metres */
  lm: Float32Array
  charts: Chart[]; index: Uint32Array
}
const D = Math.PI / 180
type P = [number, number, number]
const sub = (a: P, b: P): P => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: P, b: P): P => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a: P) => Math.hypot(a[0], a[1], a[2])
const unit = (a: P): P => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

class Builder {
  p: number[] = []; n: number[] = []; uv: number[] = []; fit: number[] = []; lm: number[] = []; idx: number[] = []; charts: Chart[] = []
  vertex(p: P, n: P, uv: Vec2, fit: Vec2, lm: Vec2) {
    this.p.push(...p); this.n.push(...n); this.uv.push(...uv); this.fit.push(...fit); this.lm.push(...lm)
    return this.p.length / 3 - 1
  }
  chart(start: number) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    const end = this.p.length / 3
    for (let i = start; i < end; i++) { const x = this.lm[i * 2], y = this.lm[i * 2 + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    for (let i = start; i < end; i++) { this.lm[i * 2] -= x0; this.lm[i * 2 + 1] -= y0 }
    if (end > start) this.charts.push({ w: x1 - x0, h: y1 - y0, start, count: end - start })
  }
  /** A (nu+1)x(nv+1) sheet. `at` returns position and normal; the outside is where u x v points. */
  grid(nu: number, nv: number, at: (i: number, j: number) => { p: P; n: P; uv?: Vec2; fit?: Vec2 }, swap = false) {
    const start = this.p.length / 3, pts: { p: P; n: P; uv?: Vec2; fit?: Vec2 }[] = []
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pts.push(at(i, j))
    const g = (i: number, j: number) => pts[j * (nu + 1) + i]
    const us = [0], vs = [0]
    for (let i = 1; i <= nu; i++) { let m = 0; for (let j = 0; j <= nv; j++) m = Math.max(m, len(sub(g(i, j).p, g(i - 1, j).p))); us.push(us[i - 1] + m) }
    for (let j = 1; j <= nv; j++) { let m = 0; for (let i = 0; i <= nu; i++) m = Math.max(m, len(sub(g(i, j).p, g(i, j - 1).p))); vs.push(vs[j - 1] + m) }
    const U = us[nu] || 1, V = vs[nv] || 1
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const q = g(i, j), m: Vec2 = [us[i], vs[j]]
      this.vertex(q.p, q.n, q.uv ?? (swap ? [m[1], m[0]] : m), q.fit ?? [us[i] / U, vs[j] / V], m)
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = start + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1
      const flat = (x: number, y: number, z: number) => {
        const A = pts[x - start].p, n = cross(sub(pts[y - start].p, A), sub(pts[z - start].p, A)); return len(n) < 1e-14
      }
      if (!flat(a, b, d)) this.idx.push(a, b, d)
      if (!flat(a, d, c)) this.idx.push(a, d, c)
    }
    this.chart(start)
  }
  /** Flat polygon with holes in a plane given by origin + x*ax + y*ay, facing ax x ay. */
  polygon(outer: Vec2[], holes: Vec2[][], to: (x: number, y: number) => P, n: P, uv?: (x: number, y: number) => Vec2, tris?: number[][]) {
    const all = [...outer, ...holes.flat()], start = this.p.length / 3
    if (!all.length) return
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of all) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    for (const [x, y] of all) this.vertex(to(x, y), n, uv ? uv(x, y) : [x, y], [(x - x0) / (x1 - x0 || 1), (y - y0) / (y1 - y0 || 1)], [x, y])
    for (const t of tris ?? triangulate(outer, holes)) this.push(start + t[0], start + t[1], start + t[2], n)
    this.chart(start)
  }
  /** Adds a triangle wound so it faces along n. */
  push(a: number, b: number, c: number, n: P) {
    const q = (i: number): P => [this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]]
    const f = cross(sub(q(b), q(a)), sub(q(c), q(a)))
    if (len(f) < 1e-14) return
    if (f[0] * n[0] + f[1] * n[1] + f[2] * n[2] >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b)
  }
  done(): Geo {
    const f = (a: number[]) => new Float32Array(a)
    return { position: f(this.p), normal: f(this.n), uv: f(this.uv), fit: f(this.fit), lm: f(this.lm), charts: this.charts, index: new Uint32Array(this.idx) }
  }
}
function triangulate(outer: Vec2[], holes: Vec2[][]) {
  return ShapeUtils.triangulateShape(outer.map(p => new Vector2(...p)), holes.map(h => h.map(p => new Vector2(...p))))
}

// -------------------------------------------------------------- primitives
function box(b: Builder, [w, h, d]: Vec3, bevel: number, segs?: number, shape?: (p: P) => P) {
  const H: P = [w / 2, h / 2, d / 2], r = Math.min(bevel, H[0], H[1], H[2])
  const k = r <= 1e-5 ? 0 : segs ?? (r < 0.008 ? 1 : r < 0.03 ? 2 : 5)
  const inner: P = [H[0] - r, H[1] - r, H[2] - r]
  // [axis, sign, u axis, u sign, v axis, v sign], u x v = outward
  const faces = [[2, 1, 0, 1, 1, 1], [2, -1, 0, -1, 1, 1], [0, 1, 2, -1, 1, 1], [0, -1, 2, 1, 1, 1], [1, 1, 0, 1, 2, -1], [1, -1, 0, 1, 2, 1]]
  const line = (half: number) => {
    const t: number[] = []
    for (let i = 0; i <= k; i++) t.push(-half + r - r * Math.tan((1 - i / (k || 1)) * Math.PI / 4))
    if (!k) t[0] = -half
    const mid = shape ? 12 : 1, a = t[t.length - 1]
    for (let i = 1; i < mid; i++) t.push(a * (1 - 2 * i / mid))
    for (let i = k; i >= 0; i--) t.push(-t[i])
    return t.filter((x, i) => !i || x - t[i - 1] > 1e-9)
  }
  for (const [a, s, ua, us, va, vs] of faces) {
    const U = line(H[ua]), V = line(H[va])
    b.grid(U.length - 1, V.length - 1, (i, j) => {
      const c: P = [0, 0, 0]; c[a] = s * H[a]; c[ua] = us * U[i]; c[va] = vs * V[j]
      const core = c.map((x, q) => Math.max(-inner[q], Math.min(inner[q], x))) as P
      const n = r > 1e-5 ? unit(sub(c, core)) : ([0, 0, 0].map((_, q) => q === a ? s : 0) as P)
      const p: P = r > 1e-5 ? [core[0] + n[0] * r, core[1] + n[1] * r, core[2] + n[2] * r] : c
      return { p, n, fit: [U[i] / (2 * H[ua]) + 0.5, V[j] / (2 * H[va]) + 0.5] }
    }, H[va] > H[ua] * 1.05)
  }
}
type Ring = { r: number; y: number; nr: number; ny: number }
function revolve(b: Builder, rings: Ring[], segs: number, arc: number) {
  // Going up while turning clockwise seen from above keeps the outside facing out.
  b.grid(segs, rings.length - 1, (i, j) => {
    const t = i / segs * arc * D, c = Math.sin(t), s = Math.cos(t), q = rings[j]
    return { p: [q.r * c, q.y, q.r * s], n: unit([q.nr * c, q.ny, q.nr * s]) }
  })
}
function disk(b: Builder, r: number, y: number, up: boolean, segs: number, arc: number) {
  if (r < 1e-5) return
  const pts: Vec2[] = []
  for (let i = 0; i < segs + (arc < 360 ? 1 : 0); i++) { const t = i / segs * arc * D; pts.push([r * Math.sin(t), -r * Math.cos(t)]) }
  if (arc < 360) pts.push([0, 0])
  b.polygon(pts, [], (x, z) => up ? [x, y, -z] : [x, y, -z], [0, up ? 1 : -1, 0])
}
const auto = (r: number) => Math.max(10, Math.min(64, Math.round(14 + Math.sqrt(r) * 60)))
function cylinder(b: Builder, r0: number, r1: number, h: number, bevel: number, segs: number, arc: number, open: boolean) {
  const e = Math.min(bevel, h / 2 - 1e-6, Math.max(r0, 1e-6), r1 > 1e-5 ? r1 : Infinity), k = open || e < 1e-5 ? 0 : e < 0.008 ? 1 : 3
  const slope = unit([h, r0 - r1, 0]), rings: Ring[] = [], c = k ? e : 0
  const start = Math.atan2(slope[1], slope[0])
  for (let i = 0; i <= k; i++) { const t = k ? -Math.PI / 2 + (start + Math.PI / 2) * i / k : start; rings.push({ r: r0 - c + Math.cos(t) * c, y: -h / 2 + c + Math.sin(t) * c, nr: Math.cos(t), ny: Math.sin(t) }) }
  if (r1 < 1e-5) rings.push({ r: 0, y: h / 2, nr: Math.cos(start), ny: Math.sin(start) })
  else for (let i = 0; i <= k; i++) { const t = k ? start + (Math.PI / 2 - start) * i / k : start; rings.push({ r: r1 - c + Math.cos(t) * c, y: h / 2 - c + Math.sin(t) * c, nr: Math.cos(t), ny: Math.sin(t) }) }
  revolve(b, rings, segs, arc)
  if (open) return
  disk(b, r0 - c, -h / 2, false, segs, arc)
  disk(b, r1 - c, h / 2, true, segs, arc)
  if (arc < 360) for (const [t, s] of [[0, -1], [arc * D, 1]]) {
    const dir: P = [Math.sin(t), 0, Math.cos(t)], n: P = [s * Math.cos(t), 0, -s * Math.sin(t)]
    b.polygon([[0, -h / 2], [r0, -h / 2], [r1, h / 2], [0, h / 2]], [], (x, y) => [dir[0] * x, y, dir[2] * x], n)
  }
}
function spline(points: P[], closed: boolean, per: number): P[] {
  const out: P[] = [], n = points.length, at = (i: number) => closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))]
  const same = (a: P, b: P) => len(sub(a, b)) < 1e-7
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p1 = at(i), p2 = at(i + 1)
    if (same(p1, p2)) continue // a doubled point is a hard corner
    let p0 = at(i - 1), p3 = at(i + 2)
    if (same(p0, p1)) p0 = p1.map((x, q) => 2 * x - p2[q]) as P
    if (same(p3, p2)) p3 = p2.map((x, q) => 2 * x - p1[q]) as P
    const d = (a: P, b: P) => Math.max(1e-5, Math.sqrt(len(sub(a, b))))
    const t1 = d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3)
    for (let s = 0; s < per; s++) {
      const t = t1 + (t2 - t1) * s / per
      const m = (a: P, c: P, ta: number, tc: number): P => a.map((x, q) => (x * (tc - t) + c[q] * (t - ta)) / (tc - ta)) as P
      const A1 = m(p0, p1, 0, t1), A2 = m(p1, p2, t1, t2), A3 = m(p2, p3, t2, t3)
      out.push(m(m(A1, A2, 0, t2), m(A2, A3, t1, t3), t1, t2))
    }
  }
  if (!closed) out.push(points[n - 1])
  return out
}
function lathe(b: Builder, profile: Vec2[], smooth: boolean, segs: number, arc: number) {
  let volume = 0
  for (let i = 1; i < profile.length; i++) volume += (profile[i][0] + profile[i - 1][0]) ** 2 * (profile[i][1] - profile[i - 1][1])
  const pts = (volume < 0 ? [...profile].reverse() : profile).map(p => [Math.max(0, p[0]), p[1], 0] as P)
  // Split at doubled points (and everywhere when not smooth) so those edges stay crisp.
  const runs: P[][] = [[]]
  pts.forEach((p, i) => {
    const run = runs[runs.length - 1], last = run[run.length - 1]
    if (last && len(sub(last, p)) < 1e-6) { runs.push([p]); return }
    run.push(p)
    if (!smooth && i && i < pts.length - 1) runs.push([p])
  })
  for (const run of runs) {
    if (run.length < 2) continue
    const line = smooth && run.length > 2 ? spline(run, false, 6).map(p => [Math.max(0, p[0]), p[1], 0] as P) : run
    revolve(b, line.map((p, i) => {
      const a = line[Math.max(0, i - 1)], c = line[Math.min(line.length - 1, i + 1)], t = unit(sub(c, a))
      return { r: p[0], y: p[1], nr: t[1], ny: -t[0] }
    }), segs, arc)
  }
}
export function parsePath(d: string): Vec2[][] {
  const out: Vec2[][] = [], tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0, cmd = '', prev = '', cur: Vec2[] = []
  const n = () => { const v = Number(tokens[i++]); if (!Number.isFinite(v)) throw Error('unreadable number in path'); return v }
  const cubic = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) => {
    for (let s = 1; s <= 10; s++) { const t = s / 10, u = 1 - t; cur.push([u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3]) }
    cx = x2; cy = y2; x = x3; y = y3
  }
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i])) cmd = tokens[i++]; else if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l'
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0
    if (C === 'M') { if (cur.length > 2) out.push(cur); x = sx = ox + n(); y = sy = oy + n(); cur = [[x, y]] }
    else if (C === 'L') { x = ox + n(); y = oy + n(); cur.push([x, y]) }
    else if (C === 'H') { x = ox + n(); cur.push([x, y]) }
    else if (C === 'V') { y = oy + n(); cur.push([x, y]) }
    else if (C === 'C') cubic(ox + n(), oy + n(), ox + n(), oy + n(), ox + n(), oy + n())
    else if (C === 'S') { const r = /[CS]/.test(prev); cubic(r ? 2 * x - cx : x, r ? 2 * y - cy : y, ox + n(), oy + n(), ox + n(), oy + n()) }
    else if (C === 'Q' || C === 'T') {
      const r = /[QT]/.test(prev), qx = C === 'Q' ? ox + n() : r ? 2 * x - cx : x, qy = C === 'Q' ? oy + n() : r ? 2 * y - cy : y, ex = ox + n(), ey = oy + n()
      cubic(x + (qx - x) * 2 / 3, y + (qy - y) * 2 / 3, ex + (qx - ex) * 2 / 3, ey + (qy - ey) * 2 / 3, ex, ey); cx = qx; cy = qy
    } else if (C === 'A') {
      let rx = Math.abs(n()), ry = Math.abs(n()); const rot = n() * D, large = n(), sweep = n(), ex = ox + n(), ey = oy + n()
      const c = Math.cos(rot), s = Math.sin(rot), dx = (x - ex) / 2, dy = (y - ey) / 2, px = c * dx + s * dy, py = -s * dx + c * dy
      const l = px * px / (rx * rx) + py * py / (ry * ry); if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l) }
      const q = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px) / (rx * rx * py * py + ry * ry * px * px || 1))) * (large === sweep ? -1 : 1)
      const ux = q * rx * py / ry, uy = -q * ry * px / rx, mx = c * ux - s * uy + (x + ex) / 2, my = s * ux + c * uy + (y + ey) / 2
      const a0 = Math.atan2((py - uy) / ry, (px - ux) / rx); let da = Math.atan2((-py - uy) / ry, (-px - ux) / rx) - a0
      if (sweep && da < 0) da += 2 * Math.PI; if (!sweep && da > 0) da -= 2 * Math.PI
      const k = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 12)))
      for (let j = 1; j <= k; j++) { const t = a0 + da * j / k; cur.push([mx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, my + rx * Math.cos(t) * s + ry * Math.sin(t) * c]) }
      x = ex; y = ey
    } else if (C === 'Z') { x = sx; y = sy; if (cur.length > 2) out.push(cur); cur = [[x, y]] }
    else throw Error(`unsupported path command "${cmd}"`)
    prev = C
  }
  if (cur.length > 2) out.push(cur)
  return out.map(clean).filter(p => p.length > 2)
}
const clean = (p: Vec2[]) => p.filter((q, i) => { const r = p[(i + p.length - 1) % p.length]; return Math.hypot(q[0] - r[0], q[1] - r[1]) > 1e-7 })
const area = (p: Vec2[]) => ShapeUtils.area(p.map(q => new Vector2(...q)))
const inside = (q: Vec2, p: Vec2[]) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > q[1]) !== (p[j][1] > q[1]) && q[0] < (p[j][0] - p[i][0]) * (q[1] - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c }

function extrudeOne(b: Builder, outer: Vec2[], holes: Vec2[][], depth: number, bevel: number) {
  outer = clean(outer); if (outer.length < 3) return
  if (area(outer) < 0) outer = [...outer].reverse()
  holes = holes.map(clean).filter(h => h.length > 2).map(h => area(h) > 0 ? [...h].reverse() : h)
  let small = Infinity
  for (const l of [outer, ...holes]) { const xs = l.map(p => p[0]), ys = l.map(p => p[1]); small = Math.min(small, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) }
  const e = Math.min(bevel, depth * 0.45, small * 0.2), z = depth / 2, tris = triangulate(outer, holes)
  const edgeN = (l: Vec2[], i: number): Vec2 => { const a = l[i], c = l[(i + 1) % l.length], d = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1; return [(c[1] - a[1]) / d, -(c[0] - a[0]) / d] }
  const inset = (l: Vec2[]): Vec2[] => l.map((p, i) => {
    const m = edgeN(l, (i + l.length - 1) % l.length), n = edgeN(l, i), k = e / Math.max(0.35, 1 + m[0] * n[0] + m[1] * n[1])
    return [p[0] - (m[0] + n[0]) * k, p[1] - (m[1] + n[1]) * k]
  })
  const o = e > 1e-6 ? inset(outer) : outer, h = e > 1e-6 ? holes.map(inset) : holes
  b.polygon(o, h, (x, y) => [x, y, z], [0, 0, 1], undefined, tris)
  b.polygon(o, h, (x, y) => [x, y, -z], [0, 0, -1], (x, y) => [-x, y], tris)
  for (const l of [outer, ...holes]) {
    const n = l.length, hard = l.map((_, i) => { const a = edgeN(l, (i + n - 1) % n), c = edgeN(l, i); return a[0] * c[0] + a[1] * c[1] < 0.8 })
    const first = Math.max(0, hard.indexOf(true)), breaks = hard.some(Boolean), ins = inset(l)
    for (let s = 0; s < n;) {
      let run = 1
      while (s + run < n && !(breaks && hard[(first + s + run) % n])) run++
      const at = (i: number) => (first + s + i) % n
      const normal = (i: number): Vec2 => {
        const j = at(i), a = edgeN(l, (j + n - 1) % n), c = edgeN(l, j)
        if (breaks && i === 0) return c; if (breaks && i === run) return a
        const q = Math.hypot(a[0] + c[0], a[1] + c[1]) || 1; return [(a[0] + c[0]) / q, (a[1] + c[1]) / q]
      }
      const zs = e > 1e-6 ? [[-z, 1, -1], [-z + e, 0, -0.35], [z - e, 0, 0.35], [z, 1, 1]] : [[-z, 0, 0], [z, 0, 0]]
      let total = 0; for (let i = 0; i < run; i++) total += Math.hypot(l[at(i + 1)][0] - l[at(i)][0], l[at(i + 1)][1] - l[at(i)][1])
      b.grid(run, zs.length - 1, (i, j) => {
        const q = zs[j][1] ? ins[at(i)] : l[at(i)], m = normal(i)
        // Viewed from outside, walking the outline counter-clockwise goes right and z comes up toward the viewer.
        return { p: [q[0], q[1], zs[j][0]], n: unit([m[0], m[1], zs[j][2] * (zs[j][1] ? 1 : 0.4)]) }
      }, depth > total)
      s += run
    }
  }
}
function extrude(b: Builder, g: Extract<Geometry, { type: 'extrude' }>) {
  if (g.path) {
    let loops = parsePath(g.path)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [x, y] of loops.flat()) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    loops = loops.map(l => l.map(([x, y]) => [(x - (x0 + x1) / 2) * g.pathScale, -(y - (y0 + y1) / 2) * g.pathScale] as Vec2))
    const depth = loops.map((l, i) => loops.filter((o, j) => j !== i && inside(l[0], o)).length)
    loops.forEach((l, i) => { if (depth[i] % 2 === 0) extrudeOne(b, l, loops.filter((h, j) => depth[j] === depth[i] + 1 && inside(h[0], l)), g.depth, g.bevel) })
  } else if (g.points) extrudeOne(b, g.points as Vec2[], (g.holes ?? []) as Vec2[][], g.depth, g.bevel)
}
function tube(b: Builder, g: Extract<Geometry, { type: 'tube' }>) {
  const raw = (g.points as P[]).filter((p, i, a) => !i || len(sub(p, a[i - 1])) > 1e-6)
  if (raw.length < 2) return
  let line: P[]
  if (g.straight) { // mitred polyline: double each corner very slightly apart so the tube keeps its width
    line = []
    raw.forEach((p, i) => {
      const a = raw[i - 1] ?? (g.closed ? raw[raw.length - 1] : undefined), c = raw[i + 1] ?? (g.closed ? raw[0] : undefined)
      if (!a || !c) { line.push(p); return }
      const r = Math.min(g.radius * 1.5, len(sub(a, p)) * 0.4, len(sub(c, p)) * 0.4), u = unit(sub(a, p)), v = unit(sub(c, p))
      for (let s = 0; s <= 4; s++) { const t = s / 4, k0 = (1 - t) * (1 - t) * r, k1 = t * t * r; line.push([p[0] + u[0] * k0 + v[0] * k1, p[1] + u[1] * k0 + v[1] * k1, p[2] + u[2] * k0 + v[2] * k1]) }
    })
    if (g.closed) line.push(line[0])
  } else { line = raw.length === 2 && !g.closed ? raw : spline(raw, g.closed, g.segments ? Math.max(1, Math.round(g.segments / raw.length)) : 8); if (g.closed) line.push(line[0]) }
  const n = line.length, tan = line.map((_, i) => unit(sub(line[Math.min(n - 1, i + 1)], line[Math.max(0, i - 1)])))
  if (g.closed) tan[0] = tan[n - 1] = unit(sub(line[1], line[n - 2]))
  let side = unit(cross(tan[0], Math.abs(tan[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]))
  const frames = tan.map(t => { const d = side[0] * t[0] + side[1] * t[1] + side[2] * t[2]; side = unit([side[0] - t[0] * d, side[1] - t[1] * d, side[2] - t[2] * d]); return { a: side, c: cross(t, side) } })
  const R = (i: number) => g.radius + ((g.radiusEnd ?? g.radius) - g.radius) * i / (n - 1)
  const ring = (i: number, k: number) => { const t = k / g.sides * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), f = frames[i]; return [f.a[0] * c + f.c[0] * s, f.a[1] * c + f.c[1] * s, f.a[2] * c + f.c[2] * s] as P }
  b.grid(g.sides, n - 1, (k, i) => { const m = ring(i, k), r = R(i); return { p: [line[i][0] + m[0] * r, line[i][1] + m[1] * r, line[i][2] + m[2] * r], n: m } }, true)
  if (!g.closed) for (const [i, s] of [[0, -1], [n - 1, 1]]) {
    const r = R(i), f = frames[i], t = tan[i]; if (r < 1e-5) continue
    const pts: Vec2[] = Array.from({ length: g.sides }, (_, k) => [r * Math.cos(k / g.sides * 2 * Math.PI), r * Math.sin(k / g.sides * 2 * Math.PI)])
    b.polygon(pts, [], (x, y) => [line[i][0] + f.a[0] * x + f.c[0] * y, line[i][1] + f.a[1] * x + f.c[1] * y, line[i][2] + f.a[2] * x + f.c[2] * y], [t[0] * s, t[1] * s, t[2] * s])
  }
}

// ------------------------------------------------- free meshes and unwrap
/** Groups connected triangles that face roughly the same way and lays each group flat. */
function unwrap(b: Builder, pos: P[], nor: P[], faces: [number, number, number][], corner?: (f: number, k: number) => P) {
  const fn = faces.map(f => unit(cross(sub(pos[f[1]], pos[f[0]]), sub(pos[f[2]], pos[f[0]]))))
  const ids = new Map<string, number>(), weld = pos.map(p => { const k = Math.round(p[0] * 1e5) + ',' + Math.round(p[1] * 1e5) + ',' + Math.round(p[2] * 1e5); let i = ids.get(k); if (i === undefined) ids.set(k, i = ids.size); return i })
  const edges = new Map<number, number[]>(), edge = (a: number, c: number) => a < c ? a * 4194304 + c : c * 4194304 + a
  faces.forEach((f, i) => { for (let k = 0; k < 3; k++) { const a = weld[f[k]], c = weld[f[(k + 1) % 3]], key = edge(a, c), l = edges.get(key); if (l) l.push(i); else edges.set(key, [i]) } })
  const group = new Int32Array(faces.length).fill(-1); let groups = 0
  let lo: P = [Infinity, Infinity, Infinity], hi: P = [-Infinity, -Infinity, -Infinity]
  for (const p of pos) { lo = lo.map((x, q) => Math.min(x, p[q])) as P; hi = hi.map((x, q) => Math.max(x, p[q])) as P }
  for (let s = 0; s < faces.length; s++) {
    if (group[s] >= 0) continue
    const axis = fn[s], members = [s]; group[s] = groups
    for (let q = 0; q < members.length; q++) { const f = faces[members[q]]; for (let k = 0; k < 3; k++) { const a = weld[f[k]], c = weld[f[(k + 1) % 3]]; for (const o of edges.get(edge(a, c))!) if (group[o] < 0 && fn[o][0] * axis[0] + fn[o][1] * axis[1] + fn[o][2] * axis[2] > 0.5) { group[o] = groups; members.push(o) } } }
    groups++
    // Upright frame: v follows world up unless the piece is horizontal.
    const m = unit(members.reduce((t, f) => [t[0] + fn[f][0], t[1] + fn[f][1], t[2] + fn[f][2]] as P, [0, 0, 0]))
    const u = unit(cross(Math.abs(m[1]) < 0.85 ? [0, 1, 0] : [0, 0, m[1] > 0 ? -1 : 1], m)), v = cross(m, u)
    const start = b.p.length / 3, made = new Map<string, number>()
    for (const f of members) for (let k = 0; k < 3; k++) {
      const i = faces[f][k], n = corner ? corner(f, k) : nor[i], key = i + (corner ? '|' + n.map(x => x.toFixed(3)).join() : '')
      let at = made.get(key)
      if (at === undefined) {
        const p = pos[i], q: Vec2 = [p[0] * u[0] + p[1] * u[1] + p[2] * u[2], p[0] * v[0] + p[1] * v[1] + p[2] * v[2]]
        made.set(key, at = b.vertex(p, n, q, [(p[0] - lo[0]) / (hi[0] - lo[0] || 1), (p[1] - lo[1]) / (hi[1] - lo[1] || 1)], q))
      }
      b.idx.push(at)
    }
    b.chart(start)
  }
}
function freeMesh(b: Builder, vertices: P[], polygons: number[][], crease: number) {
  const faces: [number, number, number][] = []
  for (const f of polygons) for (let i = 2; i < f.length; i++) if (f.every(k => k < vertices.length)) {
    const t: [number, number, number] = [f[0], f[i - 1], f[i]]
    if (len(cross(sub(vertices[t[1]], vertices[t[0]]), sub(vertices[t[2]], vertices[t[0]]))) > 1e-14) faces.push(t)
  }
  const big = faces.map(f => cross(sub(vertices[f[1]], vertices[f[0]]), sub(vertices[f[2]], vertices[f[0]]))), small = big.map(unit), at: number[][] = vertices.map(() => [])
  faces.forEach((f, i) => f.forEach(v => at[v].push(i)))
  const limit = Math.cos(crease * D)
  unwrap(b, vertices, [], faces, (f, k) => {
    const n = small[f], t: P = [0, 0, 0]
    for (const o of at[faces[f][k]]) if (small[o][0] * n[0] + small[o][1] * n[1] + small[o][2] * n[2] >= limit - 1e-6) { t[0] += big[o][0]; t[1] += big[o][1]; t[2] += big[o][2] }
    return unit(t)
  })
}
/** Math.hypot is many times slower than this, and blobs need millions of them. */
const hyp = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z)
/** Signed distance of a soft blend of simple shapes. */
export function sdf(shapes: SdfShape[]) {
  const items = shapes.map(s => {
    const q = new Quaternion().setFromEuler(new Euler(s.rotation[0] * D, s.rotation[1] * D, s.rotation[2] * D)).invert(), m = new Matrix4().makeRotationFromQuaternion(q).elements
    const z = Array.isArray(s.size) ? s.size : [s.size], a = z[0], c = z[1] ?? z[0], d = z[2] ?? z[1] ?? z[0]
    const to = s.to ? sub(s.to as P, s.position as P) : ([0, c, 0] as P), tt = to[0] ** 2 + to[1] ** 2 + to[2] ** 2 || 1, r1 = s.radiusEnd ?? a
    const reach = s.shape === 'capsule' ? Math.max(a, r1) + Math.sqrt(tt) : s.shape === 'torus' ? a + c : hyp(a, c, d)
    return { s, reach: reach + s.round + s.blend, dist: (X: number, Y: number, Z: number) => {
      X -= s.position[0]; Y -= s.position[1]; Z -= s.position[2]
      if (s.shape === 'capsule' && s.to) { const t = Math.max(0, Math.min(1, (X * to[0] + Y * to[1] + Z * to[2]) / tt)); return hyp(X - to[0] * t, Y - to[1] * t, Z - to[2] * t) - (a + (r1 - a) * t) }
      const x = m[0] * X + m[4] * Y + m[8] * Z, y = m[1] * X + m[5] * Y + m[9] * Z, z = m[2] * X + m[6] * Y + m[10] * Z
      switch (s.shape) {
        case 'sphere': return hyp(x, y, z) - a
        case 'ellipsoid': { const k0 = hyp(x / a, y / c, z / d), k1 = hyp(x / (a * a), y / (c * c), z / (d * d)); return k1 < 1e-9 ? -Math.min(a, c, d) : k0 * (k0 - 1) / k1 }
        case 'box': { const qx = Math.abs(x) - a / 2 + s.round, qy = Math.abs(y) - c / 2 + s.round, qz = Math.abs(z) - d / 2 + s.round; return hyp(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - s.round }
        case 'capsule': { const t = Math.max(0, Math.min(1, y / c)); return hyp(x, y - c * t, z) - (a + (r1 - a) * t) }
        case 'cylinder': { const qx = hyp(x, z) - a + s.round, qy = Math.abs(y) - c / 2 + s.round; return Math.min(Math.max(qx, qy), 0) + hyp(Math.max(qx, 0), Math.max(qy, 0)) - s.round }
        case 'torus': return hyp(hyp(x, z) - a, y) - c
        case 'cone': { const h = c, r = hyp(x, z), k = (y + h / 2) / h, R = a * (1 - Math.max(0, Math.min(1, k))); return Math.max((r - R) * h / hyp(h, a), Math.abs(y) - h / 2) - s.round }
      }
    } }
  })
  const f = (x: number, y: number, z: number) => {
    let d = 1e9
    for (const { s, dist } of items) {
      const e = dist(x, y, z), k = Math.max(1e-6, s.blend)
      const h = Math.max(k - Math.abs((s.op === 'add' ? d : -d) - e), 0) / k, soft = h * h * k * 0.25
      if (s.op === 'add') d = Math.min(d, e) - soft
      else if (s.op === 'subtract') d = Math.max(d, -e) + soft
      else { const g = Math.max(k - Math.abs(d - e), 0) / k; d = Math.max(d, e) + g * g * k * 0.25 }
    }
    return d
  }
  return { f, items }
}
function blob(b: Builder, shapes: SdfShape[], detail: number) {
  const { f, items } = sdf(shapes)
  const lo: P = [Infinity, Infinity, Infinity], hi: P = [-Infinity, -Infinity, -Infinity]
  for (const { s, reach } of items) if (s.op === 'add') for (const c of s.to ? [s.position, s.to] : [s.position]) {
    const r = s.to ? reach - len(sub(s.to as P, s.position as P)) : reach
    for (let q = 0; q < 3; q++) { lo[q] = Math.min(lo[q], c[q] - r); hi[q] = Math.max(hi[q], c[q] + r) }
  }
  if (!Number.isFinite(lo[0])) return
  const solve = (n: number, a: P, z: P) => {
    const cell = Math.max(z[0] - a[0], z[1] - a[1], z[2] - a[2]) / n, dim = [0, 1, 2].map(q => Math.ceil((z[q] - a[q]) / cell) + 3), o = a.map(x => x - cell) as P
    const [X, Y, Z] = dim, at = (i: number, j: number, k: number) => (k * Y + j) * X + i, d = new Float32Array(X * Y * Z)
    // In blocks: one look at the middle tells whether the surface can be near. Elsewhere only the sign matters.
    const B = 4, near = cell * ((B - 1) / 2 * Math.sqrt(3) + 1) * 1.5
    for (let K = 0; K < Z; K += B) for (let J = 0; J < Y; J += B) for (let I = 0; I < X; I += B) {
      const m = f(o[0] + (I + (B - 1) / 2) * cell, o[1] + (J + (B - 1) / 2) * cell, o[2] + (K + (B - 1) / 2) * cell), far = Math.abs(m) > near
      for (let k = K; k < Math.min(Z, K + B); k++) for (let j = J; j < Math.min(Y, J + B); j++) for (let i = I; i < Math.min(X, I + B); i++) d[at(i, j, k)] = far ? m : f(o[0] + i * cell, o[1] + j * cell, o[2] + k * cell)
    }
    return { cell, X, Y, Z, at, d, o }
  }
  // A coarse pass finds the true bounds so the fine grid is not wasted on air.
  const c = solve(22, lo, hi), l2: P = [Infinity, Infinity, Infinity], h2: P = [-Infinity, -Infinity, -Infinity]
  for (let k = 0; k < c.Z; k++) for (let j = 0; j < c.Y; j++) for (let i = 0; i < c.X; i++) if (c.d[c.at(i, j, k)] < c.cell) [i, j, k].forEach((v, q) => { l2[q] = Math.min(l2[q], c.o[q] + (v - 1) * c.cell); h2[q] = Math.max(h2[q], c.o[q] + (v + 1) * c.cell) })
  if (!Number.isFinite(l2[0])) return
  const { cell, X, Y, Z, at, d, o } = solve(detail, l2, h2)
  const vid = new Int32Array(X * Y * Z).fill(-1), pos: P[] = [], nor: P[] = [], faces: [number, number, number][] = [], e = cell * 0.05
  for (let k = 0; k < Z - 1; k++) for (let j = 0; j < Y - 1; j++) for (let i = 0; i < X - 1; i++) {
    // Most cells are all air or all solid.
    const w = at(i, j, k), h = d[w] < 0; if (h === d[w + 1] < 0 && h === d[w + X] < 0 && h === d[w + X + 1] < 0 && h === d[w + X * Y] < 0 && h === d[w + X * Y + 1] < 0 && h === d[w + X * Y + X] < 0 && h === d[w + X * Y + X + 1] < 0) continue
    let sx = 0, sy = 0, sz = 0, count = 0
    for (let a = 0; a < 12; a++) {
      const ax = a >> 2, u = a & 1, v = (a >> 1) & 1, p = [0, 0, 0]; p[(ax + 1) % 3] = u; p[(ax + 2) % 3] = v
      const q = [...p]; q[ax] = 1
      const da = d[at(i + p[0], j + p[1], k + p[2])], db = d[at(i + q[0], j + q[1], k + q[2])]
      if ((da < 0) === (db < 0)) continue
      const t = da / (da - db); p[ax] = t; sx += p[0]; sy += p[1]; sz += p[2]; count++
    }
    if (!count) continue
    let p: P = [o[0] + (i + sx / count) * cell, o[1] + (j + sy / count) * cell, o[2] + (k + sz / count) * cell], n: P = [0, 1, 0]
    for (let s = 0; s < 2; s++) {
      n = unit([f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)])
      const g = Math.max(-cell * 0.5, Math.min(cell * 0.5, f(...p))); if (!s) p = [p[0] - n[0] * g, p[1] - n[1] * g, p[2] - n[2] * g]
    }
    vid[at(i, j, k)] = pos.length; pos.push(p); nor.push(n)
  }
  for (let k = 1; k < Z - 1; k++) for (let j = 1; j < Y - 1; j++) for (let i = 1; i < X - 1; i++) for (let ax = 0; ax < 3; ax++) {
    const a = d[at(i, j, k)] < 0, z = d[at(i, j, k) + (ax ? ax === 1 ? X : X * Y : 1)] < 0
    if (a === z) continue
    const u = [0, 0, 0], v = [0, 0, 0]; u[(ax + 1) % 3] = 1; v[(ax + 2) % 3] = 1
    const q = [vid[at(i, j, k)], vid[at(i - u[0], j - u[1], k - u[2])], vid[at(i - u[0] - v[0], j - u[1] - v[1], k - u[2] - v[2])], vid[at(i - v[0], j - v[1], k - v[2])]]
    if (q.some(x => x < 0)) continue
    if (a) faces.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]); else faces.push([q[0], q[2], q[1]], [q[0], q[3], q[2]])
  }
  unwrap(b, pos, nor, faces)
}

// --------------------------------------------------------------- modifiers
const hash = (x: number, y: number, z: number, s: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 - 1274126177) ^ Math.imul(s, 1597334677); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
function noise3(x: number, y: number, z: number, s: number) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), w = (t: number) => t * t * (3 - 2 * t), u = w(x - i), v = w(y - j), t = w(z - k)
  const m = (a: number, b: number, q: number) => a + (b - a) * q, c = (a: number, b: number, d: number) => hash(i + a, j + b, k + d, s)
  return m(m(m(c(0, 0, 0), c(1, 0, 0), u), m(c(0, 1, 0), c(1, 1, 0), u), v), m(m(c(0, 0, 1), c(1, 0, 1), u), m(c(0, 1, 1), c(1, 1, 1), u), v), t) * 2 - 1
}
function deform(geo: Geo, f: (p: P) => P, h: number) {
  const { position: p, normal: n } = geo
  for (let i = 0; i < p.length; i += 3) {
    const at: P = [p[i], p[i + 1], p[i + 2]], N: P = [n[i], n[i + 1], n[i + 2]], a = unit(cross(N, Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), c = cross(N, a), q = f(at)
    const step = (d: P, s: number) => f([at[0] + d[0] * h * s, at[1] + d[1] * h * s, at[2] + d[2] * h * s])
    const m = unit(cross(sub(step(a, 1), step(a, -1)), sub(step(c, 1), step(c, -1))))
    p.set(q, i); n.set(m, i)
  }
}
/** Splits long triangles so a bend has something to bend. */
function subdivide(geo: Geo, max: number): Geo {
  const cols = [geo.position, geo.normal, geo.uv, geo.fit, geo.lm].map(a => Array.from(a)), sizes = [3, 3, 2, 2, 2]
  let tris = Array.from(geo.index)
  const owner = new Int32Array(geo.position.length / 3); geo.charts.forEach((c, i) => owner.fill(i, c.start, c.start + c.count))
  const own = Array.from(owner)
  for (let pass = 0; pass < 6 && tris.length < 360_000; pass++) {
    const mid = new Map<string, number>(), out: number[] = [], P = cols[0]; let split = false
    const L = (a: number, b: number) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2])
    const M = (a: number, b: number) => { const k = a < b ? a + '_' + b : b + '_' + a; let m = mid.get(k); if (m === undefined) { m = P.length / 3; cols.forEach((c, q) => { for (let s = 0; s < sizes[q]; s++) c.push((c[a * sizes[q] + s] + c[b * sizes[q] + s]) / 2) }); own.push(own[a]); mid.set(k, m) } return m }
    for (let i = 0; i < tris.length; i += 3) {
      const [a, b, c] = [tris[i], tris[i + 1], tris[i + 2]], e = [L(a, b), L(b, c), L(c, a)], w = e.indexOf(Math.max(...e))
      if (e[w] <= max) { out.push(a, b, c); continue }
      split = true
      // Every edge over the limit is split the same way from both sides, so no cracks open.
      const s = e.map(x => x > max), ab = s[0] ? M(a, b) : -1, bc = s[1] ? M(b, c) : -1, ca = s[2] ? M(c, a) : -1
      if (s[0] && s[1] && s[2]) out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
      else if (s[0] && s[1]) out.push(ab, b, bc, a, ab, bc, a, bc, c)
      else if (s[1] && s[2]) out.push(bc, c, ca, b, bc, ca, b, ca, a)
      else if (s[2] && s[0]) out.push(ca, a, ab, c, ca, ab, c, ab, b)
      else if (s[0]) out.push(a, ab, c, ab, b, c); else if (s[1]) out.push(b, bc, a, bc, c, a); else out.push(c, ca, b, ca, a, b)
    }
    tris = out; if (!split) break
  }
  // Charts must stay contiguous, so regroup the vertices by chart.
  const order = own.map((_, i) => i).sort((a, b) => own[a] - own[b] || a - b), to = new Uint32Array(order.length); order.forEach((o, i) => to[o] = i)
  const pack = (q: number) => { const a = new Float32Array(order.length * sizes[q]); order.forEach((o, i) => { for (let s = 0; s < sizes[q]; s++) a[i * sizes[q] + s] = cols[q][o * sizes[q] + s] }); return a }
  let start = 0
  const count = new Uint32Array(geo.charts.length); own.forEach(c => count[c]++)
  const charts = geo.charts.map((c, i) => { const r = { ...c, start, count: count[i] }; start += count[i]; return r })
  return { position: pack(0), normal: pack(1), uv: pack(2), fit: pack(3), lm: pack(4), charts, index: Uint32Array.from(tris, i => to[i]) }
}
export function bounds(position: ArrayLike<number>, m?: Matrix4) {
  const lo: P = [Infinity, Infinity, Infinity], hi: P = [-Infinity, -Infinity, -Infinity], v = new Vector3()
  for (let i = 0; i < position.length; i += 3) { v.set(position[i], position[i + 1], position[i + 2]); if (m) v.applyMatrix4(m); lo[0] = Math.min(lo[0], v.x); lo[1] = Math.min(lo[1], v.y); lo[2] = Math.min(lo[2], v.z); hi[0] = Math.max(hi[0], v.x); hi[1] = Math.max(hi[1], v.y); hi[2] = Math.max(hi[2], v.z) }
  return { min: lo, max: hi }
}
function modify(geo: Geo, m: Modifier): Geo {
  const { min, max } = bounds(geo.position), size = sub(max, min), big = Math.max(...size), H = size[1] || 1e-6
  if (m.type === 'noise') {
    geo = subdivide(geo, Math.max(big / 28, m.scale * 0.6)); const k = 1 / m.scale
    // Displacement is a function of space, so touching edges move together and stay closed.
    deform(geo, p => { const n = (o: number) => noise3(p[0] * k + o, p[1] * k, p[2] * k, m.seed) * 0.7 + noise3(p[0] * k * 2.1, p[1] * k * 2.1 + o, p[2] * k * 2.1, m.seed) * 0.3; return [p[0] + n(0) * m.amount, p[1] + n(31) * m.amount, p[2] + n(67) * m.amount] }, big * 1e-3)
  } else {
    geo = subdivide(geo, H / 14)
    deform(geo, p => {
      const t = (p[1] - min[1]) / H
      if (m.type === 'taper') { const [a, c] = Array.isArray(m.top) ? m.top : [m.top, m.top]; return [p[0] * (1 + (a - 1) * t), p[1], p[2] * (1 + (c - 1) * t)] }
      if (m.type === 'twist') { const a = m.angle * D * t, c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], p[2] * c - p[0] * s] }
      const a = m.angle * D; if (Math.abs(a) < 1e-4) return p
      // Bends the +Y length of the shape: axis x leans toward +Z, axis z leans toward +X.
      const R = H / a, th = a * t, off = m.axis === 'x' ? p[2] : p[0], y = min[1] + Math.sin(th) * (R - off), o = R - Math.cos(th) * (R - off)
      return m.axis === 'x' ? [p[0], y, o] : [o, y, p[2]]
    }, big * 1e-3)
  }
  return geo
}

// -------------------------------------------------------------------- entry
const cache = new Map<string, Geo>()
export function buildGeometry(g: Geometry, modifiers: Modifier[] = []): Geo {
  const key = JSON.stringify([g, modifiers]), hit = cache.get(key)
  if (hit) return hit
  const b = new Builder()
  switch (g.type) {
    case 'box': box(b, g.size, g.bevel, g.bevelSegments); break
    case 'cushion': {
      const [w, h, d] = g.size, H = [w / 2, h / 2, d / 2], r = Math.min(...H) * 0.7
      box(b, g.size, r, 5, p => p)
      break
    }
    case 'cylinder': cylinder(b, g.radius, g.radiusTop ?? g.radius, g.height, g.bevel, g.segments ?? auto(Math.max(g.radius, g.radiusTop ?? 0)), g.arc, g.open); break
    case 'sphere': {
      const segs = g.segments ?? Math.max(16, auto(g.radius)), v = Math.max(8, Math.round(segs / 2)), [x, y, z] = g.scale ?? [1, 1, 1], a = Math.min(g.from, g.to), c = Math.max(g.from, g.to), r = g.radius
      b.grid(segs, v, (i, j) => { const t = i / segs * 2 * Math.PI, f = (c - (c - a) * j / v) * D, s = Math.sin(f), n: P = [s * Math.sin(t), Math.cos(f), s * Math.cos(t)]; return { p: [n[0] * r * x, n[1] * r * y, n[2] * r * z], n: unit([n[0] / x, n[1] / y, n[2] / z]) } })
      break
    }
    case 'capsule': {
      const segs = g.segments ?? auto(g.radius), rings: Ring[] = []
      for (let i = 0; i <= 6; i++) { const t = -Math.PI / 2 + i / 6 * Math.PI / 2; rings.push({ r: g.radius * Math.cos(t), y: -g.height / 2 + g.radius * Math.sin(t), nr: Math.cos(t), ny: Math.sin(t) }) }
      for (let i = 0; i <= 6; i++) { const t = i / 6 * Math.PI / 2; rings.push({ r: g.radius * Math.cos(t), y: g.height / 2 + g.radius * Math.sin(t), nr: Math.cos(t), ny: Math.sin(t) }) }
      revolve(b, rings, segs, 360); break
    }
    case 'torus': {
      const segs = g.segments ?? auto(g.radius), v = Math.max(8, Math.min(20, Math.round(segs / 3)))
      const rings: Ring[] = Array.from({ length: v + 1 }, (_, j) => { const t = j / v * 2 * Math.PI - Math.PI; return { r: g.radius + g.tube * Math.cos(t), y: g.tube * Math.sin(t), nr: Math.cos(t), ny: Math.sin(t) } })
      revolve(b, rings, segs, g.arc); break
    }
    case 'plane': {
      const [w, h] = g.size, a = g.bend * D, n = Math.abs(a) > 1e-3 ? 24 : 1
      b.grid(n, 1, (i, j) => {
        const x = (i / n - 0.5) * w, y = (j - 0.5) * h
        if (n === 1) return { p: [x, y, 0], n: [0, 0, 1] }
        const R = w / a, t = x / R; return { p: [Math.sin(t) * R, y, R - Math.cos(t) * R], n: [-Math.sin(t), 0, Math.cos(t)] }
      })
      break
    }
    case 'lathe': lathe(b, g.profile as Vec2[], g.smooth, g.segments ?? auto(Math.max(...g.profile.map(p => p[0]))), g.arc); break
    case 'extrude': extrude(b, g); break
    case 'tube': tube(b, g); break
    case 'mesh': freeMesh(b, g.vertices as P[], g.faces, g.crease); break
    case 'blob': blob(b, g.shapes, g.detail); break
  }
  let geo = b.done()
  if (g.type === 'cushion') {
    const [hx, hy, hz] = g.size.map(x => x / 2), k = g.puff, thin = Math.min(hx, hy, hz), ax = thin === hy ? 1 : thin === hz ? 2 : 0, H = [hx, hy, hz]
    deform(geo, p => {
      const q: P = [...p], [a, c] = [0, 1, 2].filter(i => i !== ax), u = p[a] / H[a], v = p[c] / H[c], edge = Math.max(u ** 4, v ** 4) * 0.55 + Math.min(1, u * u * v * v) * 0.25
      q[ax] *= 1 - k * edge * 0.75 + k * 0.1 * (1 - u * u) * (1 - v * v)
      const pull = 1 - k * 0.05 * (1 - Math.min(1, u * u * v * v)); q[a] *= Math.abs(u) > Math.abs(v) ? 1 - k * 0.05 * (1 - v * v) : pull; q[c] *= Math.abs(v) >= Math.abs(u) ? 1 - k * 0.05 * (1 - u * u) : pull
      return q
    }, thin * 0.01)
  }
  for (const m of modifiers) geo = modify(geo, m)
  if (cache.size > 400) cache.delete(cache.keys().next().value!)
  cache.set(key, geo)
  return geo
}

export const rad = (r: readonly number[]) => new Euler(r[0] * D, r[1] * D, r[2] * D)
export function transform(position: readonly number[], rotation: number | readonly number[], scale: number | readonly number[]) {
  const s = typeof scale === 'number' ? [scale, scale, scale] : scale
  return new Matrix4().compose(new Vector3(position[0], position[1], position[2]), new Quaternion().setFromEuler(rad(typeof rotation === 'number' ? [0, rotation, 0] : rotation)), new Vector3(s[0], s[1], s[2]))
}
/** All copies a layer makes, in its parent's space. */
export function copies(local: Matrix4, repeats: Repeat[] = []): Matrix4[] {
  let list = [local.clone()], n = 0
  for (const r of repeats) {
    const next: Matrix4[] = []
    for (let i = 0; i < r.count; i++) {
      const step = transform(r.offset.map(x => x * i), r.rotate.map(x => x * i), 1)
      for (const m of list) {
        const out = step.clone().multiply(m)
        if (r.scale !== 1) { const s = r.scale ** i; out.scale(new Vector3(s, s, s)) }
        if (r.jitter) { const j = r.jitter, h = (k: number) => hash(n, k, i, j.seed) * 2 - 1; out.multiply(transform(j.position.map((x, k) => x * h(k)), j.rotation.map((x, k) => x * h(k + 3)), 1 + j.scale * h(6))) }
        next.push(out); n++
        if (next.length > 4000) return next
      }
    }
    list = next
  }
  return list
}
export { hash }

// ----------------------------------------------------------- flat slabs
/** Splits a polygon-with-holes extruded from z0 to z1 (z1 is the front) into separately painted pieces. */
export function slab(outer: Vec2[], holes: Vec2[][], z0: number, z1: number, uv: (x: number, y: number) => Vec2 = (x, y) => [x, y]) {
  if (area(outer) < 0) outer = [...outer].reverse()
  holes = holes.map(h => area(h) > 0 ? [...h].reverse() : h)
  const tris = triangulate(outer, holes), front = new Builder(), back = new Builder(), side = new Builder(), reveal = new Builder()
  front.polygon(outer, holes, (x, y) => [x, y, z1], [0, 0, 1], uv, tris)
  back.polygon(outer, holes, (x, y) => [x, y, z0], [0, 0, -1], (x, y) => [-x, y], tris)
  const rim = (b: Builder, l: Vec2[]) => l.forEach((a, i) => {
    const c = l[(i + 1) % l.length], d = Math.hypot(c[0] - a[0], c[1] - a[1]); if (d < 1e-6) return
    const n: P = [(c[1] - a[1]) / d, -(c[0] - a[0]) / d, 0]
    b.grid(1, 1, (s, t) => ({ p: [s ? c[0] : a[0], s ? c[1] : a[1], t ? z1 : z0], n }))
  })
  rim(side, outer); holes.forEach(h => rim(reveal, h))
  return { front: front.done(), back: back.done(), side: side.done(), reveal: reveal.done() }
}
/** Cuts a flat front face at a height, for wainscots. */
export function splitAt(geo: Geo, y: number): { low: Geo; high: Geo } {
  const make = (keep: 1 | -1) => {
    const b = new Builder(), p = geo.position, u = geo.uv, start = 0
    for (let i = 0; i < geo.index.length; i += 3) {
      const poly = [0, 1, 2].map(k => { const v = geo.index[i + k]; return [p[v * 3], p[v * 3 + 1], p[v * 3 + 2], u[v * 2], u[v * 2 + 1]] }), out: number[][] = []
      poly.forEach((a, k) => { const c = poly[(k + 1) % 3], da = (a[1] - y) * keep, dc = (c[1] - y) * keep; if (da >= 0) out.push(a); if ((da > 0 && dc < 0) || (da < 0 && dc > 0)) { const t = da / (da - dc); out.push(a.map((x, q) => x + (c[q] - x) * t)) } })
      const at = out.map(a => b.vertex([a[0], a[1], a[2]], [0, 0, 1], [a[3], a[4]], [0, 0], [a[0], a[1]]))
      for (let k = 2; k < at.length; k++) b.push(at[0], at[k - 1], at[k], [0, 0, 1])
    }
    b.chart(start)
    return b.done()
  }
  return { low: make(-1), high: make(1) }
}
/** Cuts a shape along horizontal lines, keeping its charts, and may move its vertices; `band` counts the lines below each. */
export function bend(geo: Geo, lines: number[], move: (x: number, y: number, z: number, n: Vec3, band: number) => { p: Vec3; n: Vec3 }): Geo {
  const b = new Builder(), at = [...lines].sort((p, q) => p - q)
  const row = (v: number) => [...geo.position.subarray(v * 3, v * 3 + 3), ...geo.normal.subarray(v * 3, v * 3 + 3), ...geo.uv.subarray(v * 2, v * 2 + 2), ...geo.fit.subarray(v * 2, v * 2 + 2), ...geo.lm.subarray(v * 2, v * 2 + 2)]
  const clip = (poly: number[][], y: number, keep: 1 | -1) => poly.flatMap((a, k) => { const c = poly[(k + 1) % poly.length], da = (a[1] - y) * keep, dc = (c[1] - y) * keep, t = da / (da - dc); return [...(da >= -1e-7 ? [a] : []), ...((da > 1e-7 && dc < -1e-7) || (da < -1e-7 && dc > 1e-7) ? [a.map((x, q) => x + (c[q] - x) * t)] : [])] })
  for (const c of geo.charts) {
    const start = b.p.length / 3, seen = new Map<string, number>()
    for (let i = 0; i < geo.index.length; i += 3) {
      if (geo.index[i] < c.start || geo.index[i] >= c.start + c.count) continue
      const tri = [0, 1, 2].map(k => row(geo.index[i + k])), lo = Math.min(...tri.map(r => r[1])), hi = Math.max(...tri.map(r => r[1]))
      for (let band = 0; band <= at.length; band++) {
        const from = band ? at[band - 1] : -Infinity, to = band < at.length ? at[band] : Infinity; if (hi < from + 1e-7 && band && lo < from - 1e-7) continue; if (lo > to - 1e-7 && band < at.length) continue
        let poly = tri; if (from > -Infinity) poly = clip(poly, from, 1); if (to < Infinity) poly = clip(poly, to, -1); if (poly.length < 3) continue
        if (Math.abs(hi - lo) < 1e-7 && lo < from - 1e-7) continue
        const ids = poly.map(r => { const key = band + ':' + r.slice(0, 6).map(x => Math.round(x * 1e6)).join(); let id = seen.get(key); if (id === undefined) { const q = move(r[0], r[1], r[2], [r[3], r[4], r[5]], band); id = b.vertex(q.p, q.n, [r[6], r[7]], [r[8], r[9]], [r[10], r[11]]); seen.set(key, id) } return id })
        for (let k = 2; k < ids.length; k++) if (ids[0] !== ids[k - 1] && ids[k - 1] !== ids[k] && ids[0] !== ids[k]) b.idx.push(ids[0], ids[k - 1], ids[k])
        if (Math.abs(hi - lo) < 1e-7) break
      }
    }
    if (b.p.length / 3 > start) b.chart(start)
  }
  return b.done()
}
