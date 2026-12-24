// Orbit from outside, or stand inside and look around. Both can travel with
// WASD / arrow keys and work with touch.
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { floorPoints, leanAt, standing, wallFrames, within, type WallFrame } from '../../src/core/compile.ts'
import type { CameraView, RoomDoc, Vec2 } from '../../src/core/schema.ts'

export class Controls {
  inside = false; readonly target = new T.Vector3(); onUser: () => void = () => {}
  private orbit: OrbitControls; private keys = new Set<string>(); private yaw = 0; private pitch = 0; private cam: T.PerspectiveCamera; private dom: HTMLElement; private room: RoomDoc | null = null; private walls: WallFrame[] = []
  private flight: { p0: T.Vector3; p1: T.Vector3; t0: T.Vector3; t1: T.Vector3; f0: number; f1: number; at: number } | null = null; private touches = new Map<number, { x: number; y: number }>()
  constructor(cam: T.PerspectiveCamera, dom: HTMLElement) {
    this.cam = cam; this.dom = dom; const o = this.orbit = new OrbitControls(cam, dom); o.enableDamping = true; o.dampingFactor = 0.09; o.rotateSpeed = 0.65; o.zoomToCursor = true; o.addEventListener('start', () => { this.flight = null; this.onUser() })
    dom.addEventListener('pointerdown', e => { if (this.inside) { this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); dom.setPointerCapture(e.pointerId); this.flight = null; this.onUser() } })
    dom.addEventListener('pointermove', e => {
      const was = this.touches.get(e.pointerId); if (!this.inside || !was) return
      const dx = e.clientX - was.x, dy = e.clientY - was.y; this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); const k = this.cam.fov / 60 * 0.0042
      if (this.touches.size > 1) this.walk(-dx * 0.004, dy * 0.006, 0); else { this.yaw += dx * k; this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + dy * k)) }
    })
    for (const n of ['pointerup', 'pointercancel'] as const) dom.addEventListener(n, e => this.touches.delete(e.pointerId))
    dom.addEventListener('wheel', e => { if (!this.inside) return; e.preventDefault(); this.cam.fov = Math.max(18, Math.min(95, this.cam.fov * (1 + e.deltaY * 0.0008))); this.cam.updateProjectionMatrix(); this.onUser() }, { passive: false })
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)
    addEventListener('keydown', e => { if (!typing(e) && !e.metaKey && !e.ctrlKey && MOVE[e.code]) { this.keys.add(e.code); this.flight = null; this.onUser(); if (e.code.startsWith('Arrow')) e.preventDefault() } }); addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => { this.keys.clear(); this.touches.clear() })
  }
  private far = 30; private narrow = (aspect: number) => aspect < 1.25 ? Math.min(3, 1.25 / aspect) : 1
  limits(r: RoomDoc) { this.room = r; this.walls = wallFrames(r.layout); const v = r.view, o = this.orbit; o.minDistance = v.minDistance; this.far = Math.max(v.maxDistance, v.minDistance); o.maxDistance = this.far * this.narrow(this.cam.aspect); o.minPolarAngle = v.minPolar * Math.PI / 180; o.maxPolarAngle = Math.max(v.maxPolar, v.minPolar) * Math.PI / 180; o.autoRotateSpeed = v.autoRotate / 6 }
  set autoRotate(on: boolean) { this.orbit.autoRotate = on }
  get moving() { return !!this.flight || this.keys.size > 0 }
  /** Goes to a saved view, gliding unless told otherwise. */
  go(v: Pick<CameraView, 'position' | 'target' | 'fov'>, jump = false) {
    this.leave(); const p = new T.Vector3(...v.position), t = new T.Vector3(...v.target)
    // Views are composed for wide screens; step back on narrow ones so the room still fits.
    const a = this.cam.aspect; const back = p.distanceTo(t) > 4 ? this.narrow(a) : 1; p.sub(t).multiplyScalar(back).add(t); this.orbit.maxDistance = Math.max(this.far * this.narrow(a), p.distanceTo(t))
    this.flight = { p0: this.cam.position.clone(), p1: p, t0: this.target.clone(), t1: t, f0: this.cam.fov, f1: v.fov, at: jump ? -1e9 : performance.now() }; if (jump) this.update(0)
  }
  focus(p: T.Vector3) { if (this.inside) return; const d = p.clone().sub(this.target); this.flight = { p0: this.cam.position.clone(), p1: this.cam.position.clone().add(d), t0: this.target.clone(), t1: p.clone(), f0: this.cam.fov, f1: this.cam.fov, at: performance.now() } }
  /** Stands up in the room: where the Muse put a camera at eye level, or else at the end of the longest view. */
  enter() {
    const r = this.room!, l = r.layout, floor = floorPoints(l), eye = Math.min(1.5, l.height * 0.6), own = r.cameras.find(c => c.fov >= 50 && c.position[1] > 0.4 && c.position[1] < Math.min(2, l.height) && within(floor, c.position[0], c.position[2]))
    let from = new T.Vector3(l.width * 0.28, eye, l.depth * 0.34), to = new T.Vector3(-l.width * 0.22, eye * 0.72, -l.depth * 0.3)
    if (own) { from.set(...own.position); to.set(...own.target) }
    else if (l.floor.points) { const v = standing(l); from = new T.Vector3(v.from[0], eye, v.from[1]); to = new T.Vector3(v.to[0], eye * 0.72, v.to[1]) }
    this.flight = null; this.inside = true; this.orbit.enabled = false; this.cam.position.copy(from); this.cam.fov = this.cam.aspect < 1 ? Math.max(78, own?.fov ?? 0) : own?.fov ?? 64; const v = to.sub(from).normalize(); this.yaw = Math.atan2(-v.x, -v.z); this.pitch = Math.asin(v.y); this.cam.updateProjectionMatrix(); this.update(0)
  }
  /** Walls are solid from either side, except for doors and openings one can walk through. */
  private bump(from: T.Vector3) {
    const at = this.cam.position
    for (let pass = 0; pass < 2; pass++) for (const f of this.walls) {
      const { wall: w, matrix, length, height } = f, near = 0.14 + leanAt(f, at.y)
      if (at.y > w.base + height || at.y < w.base) continue; const e = matrix.elements, local = (p: T.Vector3) => [(p.x - e[12]) * e[0] + (p.z - e[14]) * e[2], (p.x - e[12]) * e[8] + (p.z - e[14]) * e[10]], [x, z] = local(at), [, was] = local(from), front = was > -w.thickness / 2
      if (x < 0 || x > length || w.openings.some(o => o.kind !== 'window' && o.y < 0.3 && x > o.x + 0.05 && x < o.x + o.width - 0.05)) continue
      const push = front ? near - z : -w.thickness - 0.14 - z; if (front ? push > 0 : push < 0) { at.x += e[8] * push; at.z += e[10] * push }
    }
  }
  leave() { this.inside = false; this.orbit.enabled = true; this.touches.clear() }
  private walk(side: number, ahead: number, up: number) {
    const f = this.cam.getWorldDirection(new T.Vector3()).setY(0).normalize(), r = new T.Vector3(-f.z, 0, f.x), d = r.multiplyScalar(side).addScaledVector(f, ahead), was = this.cam.position.clone(); d.y += up; this.cam.position.add(d); if (!this.inside) this.target.add(d)
    if (this.inside && this.room) { const l = this.room.layout; this.bump(was); this.cam.position.y = Math.max(0.15, Math.min(l.ceiling.enabled ? l.height - 0.1 : l.height + 3, this.cam.position.y)); this.cam.position.x = Math.max(-l.width, Math.min(l.width, this.cam.position.x)); this.cam.position.z = Math.max(-l.depth, Math.min(l.depth, this.cam.position.z)) }
  }
  update(dt: number) {
    if (this.keys.size) { const v = [0, 0, 0]; for (const k of this.keys) MOVE[k].forEach((x, i) => { v[i] += x }); const s = dt * (this.inside ? 1.6 : 2.6) * (this.keys.has('ShiftLeft') ? 2.5 : 1); this.walk(v[0] * s, v[1] * s, v[2] * s) }
    const f = this.flight
    if (f) { const t = Math.min(1, (performance.now() - f.at) / 1100), e = t * t * t * (t * (6 * t - 15) + 10); this.cam.position.lerpVectors(f.p0, f.p1, e); this.target.lerpVectors(f.t0, f.t1, e); this.cam.fov = f.f0 + (f.f1 - f.f0) * e; this.cam.updateProjectionMatrix(); this.cam.lookAt(this.target); this.orbit.target.copy(this.target); if (t >= 1) this.flight = null; return }
    if (this.inside) { this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); return }
    this.orbit.target.copy(this.target); this.orbit.update(dt); this.target.copy(this.orbit.target)
  }
}
const MOVE: Record<string, [number, number, number]> = { KeyW: [0, 1, 0], ArrowUp: [0, 1, 0], KeyS: [0, -1, 0], ArrowDown: [0, -1, 0], KeyA: [-1, 0, 0], ArrowLeft: [-1, 0, 0], KeyD: [1, 0, 0], ArrowRight: [1, 0, 0], KeyE: [0, 0, 1], KeyQ: [0, 0, -1], ShiftLeft: [0, 0, 0] }
