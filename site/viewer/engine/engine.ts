// Draws one published room. Its light was baked by the Muse beforehand; here it
// is only put on the surfaces, with shine, moving things and smoke added live.
import * as T from 'three'
import type { Bundle, CameraView, MaterialDoc, RenderDoc, TextureDoc } from '../../../src/core/schema.ts'
import { resolveEnvironment, resolveMaterial, resolveTexture, type Environment } from '../../../src/core/library.ts'
import { compileRoom, floorPoints, type Compiled, type Part } from '../../../src/core/compile.ts'
import { bounds } from '../../../src/core/geometry.ts'
import { atlasUv, lightCharts, type Atlas, type AtlasChart } from '../../../src/core/atlas.ts'
import type { SavedLight } from './saved.ts'
import { linear } from './color.ts'
import { pose, type Look } from './animate.ts'
import { effectShared, particleMesh, volumeMesh } from './effects.ts'
import { makeMaterial, shared, SPEC, type RoomMaterial } from './materials.ts'
import { Post } from './post.ts'
import { gradientMesh, SKY, skyMesh, skyUniforms, sunDirection } from './sky.ts'
import { TexturePainter, type Painted } from './textures.ts'

export type EngineOptions = { pixelRatio: number; maxTexture: number; msaa: number; shadow: number }
type Side = { part: Part; back: boolean; mat: number; first: number; baked: boolean }
type Mat = { doc: MaterialDoc; tex: Painted | null; solid: boolean; twoSided: boolean; tiled: boolean }
const FX = 1

export class Engine {
  readonly renderer: T.WebGLRenderer; readonly camera = new T.PerspectiveCamera(32, 1, 0.03, 400)
  options: EngineOptions; bundle: Bundle | null = null; render: RenderDoc | null = null; env: Environment | null = null
  time = 0
  private scene = new T.Scene(); private painter: TexturePainter; private post = new Post(); private g = shared(); private fx = effectShared()
  private compiled: Compiled | null = null; private nodes: T.Object3D[] = []; private looks: { pivot: number; apply(l: Look): void }[] = []
  private cuts = new Map<string, T.Object3D[]>(); private atlas: Atlas | null = null; private light: { light: T.Texture; dir: T.Texture; dispose(): void } | null = null
  private sun: T.DirectionalLight | null = null; private proxy: T.Mesh | null = null; private shadowDirty = true; private movingShadows = false
  private main!: T.WebGLRenderTarget; private fxTarget!: T.WebGLRenderTarget; private w = 1; private h = 1
  private pmrem: T.PMREMGenerator; private probe: T.WebGLRenderTarget | null = null; private trash: { dispose(): void }[] = []; private generation = 0; private sky: ReturnType<typeof skyUniforms> | null = null
  private failed = ''

  constructor(canvas: HTMLCanvasElement, options: EngineOptions, asset: (hash: string) => string) {
    this.options = options
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false })
    this.renderer.toneMapping = T.NoToneMapping; this.renderer.outputColorSpace = T.LinearSRGBColorSpace; this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = T.PCFShadowMap; this.renderer.shadowMap.autoUpdate = false; this.renderer.setPixelRatio(1)
    this.renderer.debug.onShaderError = (gl, program, v, f) => { this.failed = `shader: ${gl.getProgramInfoLog(program)} ${gl.getShaderInfoLog(v)} ${gl.getShaderInfoLog(f)}`; console.error(this.failed) }
    this.painter = new TexturePainter(this.renderer, options.maxTexture, asset); this.pmrem = new T.PMREMGenerator(this.renderer)
    this.camera.layers.enable(FX); this.resize(canvas.clientWidth || 1, canvas.clientHeight || 1)
  }
  get error() { return this.failed }
  resize(width: number, height: number, exact = false) {
    const r = exact ? 1 : this.options.pixelRatio; this.w = Math.max(2, Math.round(width * r)); this.h = Math.max(2, Math.round(height * r))
    this.renderer.setSize(this.w, this.h, false); this.main?.dispose(); this.main?.depthTexture?.dispose(); this.fxTarget?.dispose()
    this.main = this.target(this.w, this.h, this.options.msaa); this.fxTarget = new T.WebGLRenderTarget(this.w, this.h, { type: T.HalfFloatType, depthBuffer: false })
    this.camera.aspect = this.w / this.h; this.camera.updateProjectionMatrix()
  }
  private target(w: number, h: number, samples: number) { const t = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples }); t.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType); return t }

  // ------------------------------------------------------------- building
  async load(bundle: Bundle, saved: SavedLight) {
    const turn = ++this.generation, compiled = compileRoom(bundle), mats: Mat[] = [], keys = new Map<string, number>(), used: TextureDoc[] = []
    const matOf = async (p: Part) => {
      const doc = resolveMaterial(p.material, bundle.materials), { name: _n, base: _b, ...look } = doc, twoSided = !!doc.doubleSided || p.sheet, key = JSON.stringify(look) + twoSided
      let i = keys.get(key)
      if (i === undefined) {
        keys.set(key, i = mats.length); const t = doc.texture ? resolveTexture(doc.texture, bundle.textures) : undefined; if (t) used.push(t)
        mats.push({ doc, tex: null, solid: !doc.glass && !((doc.opacity ?? 1) < 1) , twoSided, tiled: !!t && !t.layers.some(l => l.type === 'svg' || l.type === 'image') })
        if (t) mats[i].tex = await this.painter.paint(t).catch(e => { console.warn('texture failed', e); return null })
      }
      return i
    }
    const index: number[] = []; for (const p of compiled.parts) index.push(await matOf(p))
    if (turn !== this.generation) return
    this.clear(); this.bundle = bundle; this.compiled = compiled; this.render = structuredClone(bundle.room.render); this.env = resolveEnvironment(bundle.room.environment); this.painter.keep(used)

    // Every visible side of every part, and its place in the baked light.
    const lit = lightCharts(compiled.parts, i => mats[index[i]].doc), first = new Map(lit.sides.map(s => [`${s.part}|${s.back}`, s.first])), sides: Side[] = []; if (saved.atlas.rects.length !== lit.charts.length * 5) throw Error('the baked light belongs to another version of this room')
    compiled.parts.forEach((part, i) => { for (const back of mats[index[i]].twoSided ? [false, true] : [false]) { const at = first.get(`${i}|${back}`); sides.push({ part, back, mat: index[i], first: at ?? 0, baked: at !== undefined }) } })
    this.atlas = saved.atlas; this.merge(sides, mats, lit.charts); this.setupSky(); this.setupLights(compiled); this.useSaved(saved); this.g.uDirMap.value = this.light!.dir
    for (const o of this.roomMeshes()) { const m = o.material as RoomMaterial; if (m.defines?.BAKED) { m.lightMap = this.light!.light; m.lightMap.channel = 1; m.needsUpdate = true } }
    this.pose(this.time); this.shadowDirty = true; this.measure(); this.updateProbe()
  }
  private *roomMeshes() { for (const o of this.walk) if (o instanceof T.Mesh && (o.material as RoomMaterial).userData?.shift) yield o }
  private get walk() { const list: T.Object3D[] = []; this.scene.traverse(o => list.push(o)); return list }

  private merge(sides: Side[], mats: Mat[], charts: AtlasChart[]) {
    const atlas = this.atlas!, groups = new Map<string, Side[]>()
    for (const s of sides) { const k = [s.part.pivot, s.part.cut ?? '', s.mat, s.baked].join('|'); groups.get(k)?.push(s) ?? groups.set(k, [s]) }
    for (const p of this.compiled!.pivots) { const o = new T.Object3D(); o.matrixAutoUpdate = false; (p.parent < 0 ? this.scene : this.nodes[p.parent]).add(o); this.nodes.push(o) }
    // Everything at rest in one piece, to throw the sun's shadow.
    const blocks = sides.filter(s => !s.back && mats[s.mat].solid && s.part.shadow && !s.part.moves && !mats[s.mat].doc.cutout), movers = this.compiled!.parts.some(p => p.pivot >= 0 && p.shadow), still = collect(blocks, s => s.part.world, () => {}, 'uv')
    for (const [key, list] of groups) {
      const [pivot, cut, mat, baked] = [list[0].part.pivot, list[0].part.cut, list[0].mat, list[0].baked], m = mats[mat]
      const geo = collect(list, s => s.part.matrix, (s, out, base) => uvs(s, m, out, base * 2), 'uv')
      if (baked) { const uv1 = new Float32Array(geo.attributes.position.count * 2); let base = 0; for (const s of list) { s.part.geo.charts.forEach((c, i) => { for (let v = c.start; v < c.start + c.count; v++) atlasUv(atlas, s.first + i, c, s.part.geo.lm[v * 2], s.part.geo.lm[v * 2 + 1], uv1, (base + v) * 2) }); base += s.part.geo.position.length / 3 } geo.setAttribute('uv1', new T.BufferAttribute(uv1, 2)) }
      const material = makeMaterial(m.doc, m.tex, this.g, baked), mesh = new T.Mesh(geo, material)
      mesh.name = key; mesh.receiveShadow = true; mesh.castShadow = pivot >= 0 && m.solid; mesh.renderOrder = m.solid ? 0 : 5; (pivot < 0 ? this.scene : this.nodes[pivot]).add(mesh); this.trash.push(geo, material); this.cutaway(cut, mesh)
      if (pivot >= 0) this.looks.push({ pivot, apply: l => { material.emissiveIntensity = material.userData.base.emissive * l.emissive; if (l.opacity !== 1 || material.transparent) { material.opacity = material.userData.base.opacity * l.opacity; if (!material.transparent && l.opacity < 0.999) { material.transparent = true; material.needsUpdate = true } } material.userData.shift.value.set(l.u, l.v) } })
    }
    this.movingShadows = movers
    const pm = new T.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: T.DoubleSide }); this.proxy = new T.Mesh(still, pm); this.proxy.castShadow = true; this.proxy.frustumCulled = false; this.scene.add(this.proxy); this.trash.push(still, pm)
    // Volumes and particles.
    for (const e of this.compiled!.effects) {
      const mesh = e.layer.type === 'volume' ? volumeMesh(e.layer, e.seed, this.fx) : particleMesh(e.layer, e.seed, this.fx); mesh.layers.set(FX); mesh.renderOrder = 20; mesh.matrixAutoUpdate = false; mesh.matrix.copy(e.matrix); (e.pivot < 0 ? this.scene : this.nodes[e.pivot]).add(mesh); this.trash.push(mesh.geometry, mesh.material as T.Material); this.cutaway(e.cut, mesh)
      if (e.pivot >= 0) this.looks.push({ pivot: e.pivot, apply: l => { (mesh.material as T.ShaderMaterial).uniforms.uAlpha.value = l.opacity * l.intensity } })
    }
  }
  private cutaway(cut: string | undefined, o: T.Object3D) { if (cut) this.cuts.get(cut)?.push(o) ?? this.cuts.set(cut, [o]) }
  private setupSky() {
    const e = this.env!, l = this.bundle!.room.layout; this.sky = skyUniforms(e); const pts = floorPoints(l), xs = pts.map(p => p[0]), zs = pts.map(p => p[1])
    this.g.uBoxMin.value.set(Math.min(...xs), 0, Math.min(...zs)); this.g.uBoxMax.value.set(Math.max(...xs), l.height, Math.max(...zs)); this.g.uProbe.value.addVectors(this.g.uBoxMin.value, this.g.uBoxMax.value).multiplyScalar(0.5).setY(Math.min(1.3, l.height * 0.5)); this.g.uReflect.value = this.render!.reflections; this.g.uGi.value = this.render!.giIntensity
    const dome = e.background === 'environment' ? skyMesh(this.sky) : gradientMesh(e.backgroundColor, e.backgroundColor2 === '#000000' ? e.backgroundColor : e.backgroundColor2, this.g.uExposure); this.scene.add(dome); this.trash.push(dome.geometry, dome.material as T.Material)
    this.g.uExposure.value = this.render!.exposure
    for (const p of this.compiled!.portals) { // a window shows a real view even when a distant, zoomed-in camera covers only a sliver of sky
      const shape = new T.ShapeGeometry(new T.Shape(p.outline.map(q => new T.Vector2(...q)))), mid = new T.Vector3(p.outline.reduce((s, q) => s + q[0], 0) / p.outline.length, p.outline.reduce((s, q) => s + q[1], 0) / p.outline.length, 0).applyMatrix4(p.matrix), m = new T.ShaderMaterial({ uniforms: { ...this.sky, mid: { value: mid } }, vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }', fragmentShader: `varying vec3 vW; uniform vec3 mid; ${SKY} void main(){ vec3 v = cameraPosition - mid, eye = mid + v*min(1., 3.2/max(length(v),.001)); gl_FragColor = vec4(environment(normalize(vW - eye), true), 1.); }` })
      const mesh = new T.Mesh(shape, m); mesh.matrixAutoUpdate = false; mesh.matrix.copy(p.matrix); this.scene.add(mesh); this.trash.push(shape, m); this.cutaway(p.cut || undefined, mesh)
    }
    if (e.weather !== 'none') { const a = e.weatherAmount, kind = e.weather, n = { rain: 5000, snow: 4200, petals: 900, fireflies: 260 }[kind], t = l.walls.length ? Math.max(...l.walls.map(w => w.thickness)) : 0
      const mesh = particleMesh({ kind, size: [26, 15, 26], count: Math.round(n * a), color: { rain: '#b9c9da', snow: '#ffffff', petals: '#ffc4d4', fireflies: '#d8ff7a' }[kind], color2: { rain: '#d5e2ee', snow: '#e8f0fa', petals: '#ff9dbb', fireflies: '#ffe27a' }[kind], particleSize: { rain: 0.02, snow: 0.028, petals: 0.035, fireflies: 0.02 }[kind], speed: 1, emissive: 0 }, 77, this.fx, { min: this.g.uBoxMin.value.clone().subScalar(t + 0.05).setY(-0.4), max: this.g.uBoxMax.value.clone().addScalar(t + 0.05) })
      // Weather is lit by the sky, not by the lamps in the room.
      ;(mesh.material as T.ShaderMaterial).uniforms.uAmb = { value: linear(e.skyHorizon).multiplyScalar(e.skyIntensity * 1.6).addScalar(0.05) }
      mesh.position.y = 5; mesh.layers.set(FX); this.scene.add(mesh); this.trash.push(mesh.geometry, mesh.material as T.Material) }
  }
  private setupLights(c: Compiled) {
    const e = this.env!, r = this.render!, fill = linear(r.ambientColor).multiplyScalar(r.ambient); this.g.uFill.value.copy(fill)
    if (e.sunIntensity > 0) {
      const l = this.sun = new T.DirectionalLight(new T.Color().setRGB(...linear(e.sunColor).toArray(), T.LinearSRGBColorSpace), e.sunIntensity), box = new T.Box3(this.g.uBoxMin.value.clone().subScalar(0.4), this.g.uBoxMax.value.clone().addScalar(0.4)), R = box.getSize(new T.Vector3()).length() / 2, mid = box.getCenter(new T.Vector3())
      l.castShadow = true; l.target.position.copy(mid); l.position.copy(sunDirection(e)).multiplyScalar(R + 12).add(mid); const s = l.shadow; s.mapSize.set(this.options.shadow, this.options.shadow); Object.assign(s.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.5, far: 2 * R + 14 }); s.bias = -0.0003; s.normalBias = 0.012; s.radius = 1 + e.sunSoftness * 1.5; this.scene.add(l, l.target); this.trash.push(l)
    }
    let live = 0; const spec: typeof c.lights = []
    for (const l of c.lights) {
      if (!l.animated) { if (l.intensity > 0) spec.push(l); continue }
      if (live++ >= 8) continue
      const col = new T.Color().setRGB(...linear(l.color).toArray(), T.LinearSRGBColorSpace), k = l.kind === 'area' ? l.intensity * l.size[0] * l.size[1] : l.intensity, light = l.kind === 'spot' ? new T.SpotLight(col, k, 0, l.angle * Math.PI / 180, l.penumbra) : new T.PointLight(col, k)
      const holder = new T.Object3D(); holder.matrixAutoUpdate = false; holder.matrix.copy(l.matrix); holder.add(light); light.position.set(0, 0, 0); if (light instanceof T.SpotLight) { light.target.position.set(0, -1, 0); holder.add(light.target) }
      (l.pivot < 0 ? this.scene : this.nodes[l.pivot]).add(holder); this.trash.push(light); if (l.pivot >= 0) this.looks.push({ pivot: l.pivot, apply: q => { light.intensity = k * q.intensity } })
    }
    spec.sort((a, b) => strength(b) - strength(a)); this.g.uSpecN.value = Math.min(SPEC, spec.length)
    spec.slice(0, SPEC).forEach((l, i) => { const p = new T.Vector3().setFromMatrixPosition(l.world), d = down(l.world), col = linear(l.color).multiplyScalar(strength(l)); this.g.uSpecPos.value[i].set(p.x, p.y, p.z, l.kind === 'area' ? 1 : 0); this.g.uSpecCol.value[i].set(col.x, col.y, col.z, l.kind === 'area' ? Math.sqrt(l.size[0] * l.size[1]) / 2 : l.radius); this.g.uSpecDir.value[i].set(d.x, d.y, d.z, l.kind === 'spot' ? Math.cos(l.angle * Math.PI / 180) : -2) })
  }
  private useSaved(s: SavedLight) {
    const t = new T.WebGLRenderTarget(s.atlas.size, s.atlas.size, { count: 2, type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter }), tex = (b: ImageBitmap) => { const x = new T.Texture(b as unknown as HTMLImageElement); x.minFilter = x.magFilter = T.NearestFilter; x.generateMipmaps = false; x.flipY = false; x.colorSpace = T.NoColorSpace; x.needsUpdate = true; return x }, a = tex(s.light), b = tex(s.dir)
    const m = new T.ShaderMaterial({ glslVersion: T.GLSL3, depthTest: false, depthWrite: false, uniforms: { a: { value: a }, b: { value: b } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy,0.,1.); }', fragmentShader: 'precision highp float; uniform sampler2D a, b; layout(location=0) out vec4 x; layout(location=1) out vec4 y; void main(){ ivec2 p = ivec2(gl_FragCoord.xy); int H = textureSize(a,0).y; vec4 c = texelFetch(a, ivec2(p.x, p.y), 0), k = texelFetch(a, ivec2(p.x, p.y + H/2), 0); vec3 v = c.rgb*k.r; x = vec4(v*v*64., 1.); vec4 d = texelFetch(b, p, 0); y = vec4(d.xyz*2.-1., 1.); }' })
    const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), m), scene = new T.Scene(); mesh.frustumCulled = false; scene.add(mesh); this.renderer.setRenderTarget(t); this.renderer.render(scene, new T.Camera()); this.renderer.setRenderTarget(null); m.dispose(); a.dispose(); b.dispose(); mesh.geometry.dispose()
    this.light = { light: t.textures[0], dir: t.textures[1], dispose: () => t.dispose() }
  }
  private clear() {
    this.light?.dispose(); this.light = null; for (const t of this.trash) t.dispose(); this.trash = []; this.scene.clear(); this.nodes = []; this.looks = []; this.cuts.clear(); this.sun = null; this.proxy = null; this.scene.environment = null
  }

  /** Whether the picture changes by itself. */
  get animated() { const c = this.compiled; return !!c && (c.pivots.length > 0 || c.effects.length > 0 || this.env?.weather !== 'none') }
  get ready() { return !!this.light }
  /** Average baked irradiance: lights smoke and dust, and scales reflection shadowing. */
  private measure() {
    if (!this.light) return
    const t = new T.WebGLRenderTarget(24, 24, { depthBuffer: false }), m = new T.ShaderMaterial({ uniforms: { a: { value: this.light.light } }, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }', fragmentShader: 'varying vec2 vUv; uniform sampler2D a; void main(){ vec4 s = vec4(0.); for(int i=0;i<36;i++){ vec4 v = texture2D(a, vUv + (vec2(float(i%6),float(i/6))-2.5)/6./24.); s += vec4(min(v.rgb,vec3(20.)),1.)*step(.5,v.a); } gl_FragColor = s.a > 0. ? vec4(sqrt(s.rgb/s.a/20.),1.) : vec4(0.); }' })
    const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), m), scene = new T.Scene(), was = this.renderer.getRenderTarget(); mesh.frustumCulled = false; scene.add(mesh); this.renderer.setRenderTarget(t); this.renderer.render(scene, new T.Camera()); const px = new Uint8Array(24 * 24 * 4); this.renderer.readRenderTargetPixels(t, 0, 0, 24, 24, px); this.renderer.setRenderTarget(was); t.dispose(); m.dispose(); mesh.geometry.dispose()
    const s = new T.Vector3(); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i + 3]) { s.add(new T.Vector3((px[i] / 255) ** 2, (px[i + 1] / 255) ** 2, (px[i + 2] / 255) ** 2)); n++ }
    s.multiplyScalar(20 / Math.max(1, n)); this.g.uMeanE.value = Math.max(0.002, s.x * 0.2126 + s.y * 0.7152 + s.z * 0.0722); this.fx.uAmb.value.copy(s).multiplyScalar(0.45).add(this.g.uFill.value)
  }
  private updateProbe() {
    const cube = new T.WebGLCubeRenderTarget(256, { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }), cam = new T.CubeCamera(0.05, 100, cube); cam.position.copy(this.g.uProbe.value); const keep = this.g.uReflect.value; this.g.uReflect.value = 0
    for (const list of this.cuts.values()) for (const o of list) o.visible = true
    this.shadows(); this.scene.environment = null; cam.update(this.renderer, this.scene); this.g.uReflect.value = keep
    const next = this.pmrem.fromCubemap(cube.texture); cube.dispose(); this.probe?.dispose(); this.probe = next; this.scene.environment = next.texture
  }
  private shadows() { if (this.proxy) this.proxy.visible = !!this.sun && (this.shadowDirty || this.movingShadows); this.renderer.shadowMap.needsUpdate = !!this.sun && (this.shadowDirty || this.movingShadows); this.shadowDirty = false }

  // ------------------------------------------------------------- drawing
  private pose(time: number, now = Date.now()) { const p = this.compiled?.pivots; if (!p) return; const looks = p.map((q, i) => pose(q, time, now, this.nodes[i])); for (const l of this.looks) l.apply(looks[l.pivot]) }
  private draw(to: T.WebGLRenderTarget, fx: T.WebGLRenderTarget) {
    const cam = this.camera; cam.updateMatrixWorld()
    for (const [id, list] of this.cuts) { const c = this.compiled!.cuts[id], show = !c || (cam.position.x - c.point[0]) * c.normal[0] + (cam.position.y - c.point[1]) * c.normal[1] + (cam.position.z - c.point[2]) * c.normal[2] > 0; for (const o of list) o.visible = show }
    this.shadows(); cam.layers.set(0); this.renderer.setRenderTarget(to); this.renderer.clear(); this.renderer.render(this.scene, cam)
    const has = !!this.compiled!.effects.length || this.env!.weather !== 'none'
    if (has) { this.fx.uDepth.value = to.depthTexture; this.fx.uRes.value.set(to.width, to.height); this.fx.uProjInv.value.copy(cam.projectionMatrixInverse); this.fx.uTime.value = this.time; cam.layers.set(FX); this.renderer.setRenderTarget(fx); const c = this.renderer.getClearColor(new T.Color()), a = this.renderer.getClearAlpha(); this.renderer.setClearColor(0, 0); this.renderer.clear(); this.renderer.render(this.scene, cam); this.renderer.setClearColor(c, a) }
    this.renderer.setRenderTarget(null); return has
  }
  /** One interactive frame. */
  frame(time: number) {
    if (!this.ready) return
    this.time = time; this.pose(time); const has = this.draw(this.main, this.fxTarget); this.post.render(this.renderer, this.main.texture, has ? this.fxTarget.texture : null, this.render!, this.w, this.h, null, time)
  }
  setView(v: Pick<CameraView, 'position' | 'target' | 'fov'>) { this.camera.position.set(...(v.position as [number, number, number])); this.camera.fov = v.fov; this.camera.up.set(0, 1, 0); this.camera.lookAt(...(v.target as [number, number, number])); this.camera.updateProjectionMatrix() }
  /** Applies looks that need no new light bake. */
  adjust(change: Partial<RenderDoc>) { if (this.render) { Object.assign(this.render, change); this.g.uReflect.value = this.render.reflections; this.g.uGi.value = this.render.giIntensity; this.g.uExposure.value = this.render.exposure } }
  /**
   * A still: many slightly different frames averaged, which gives clean edges,
   * true depth of field and soft sun shadows. Returns top-down RGBA pixels.
   */
  async photo(o: { width: number; height: number; samples: number; dof?: number; focus?: number; progress?: (p: number) => void }): Promise<Uint8ClampedArray<ArrayBuffer>> {
    const { width: w, height: h } = o, cam = this.camera, keep = { aspect: cam.aspect, pos: cam.position.clone() }, one = this.target(w, h, 0), fx = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false }), mix = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false }), sum = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false }), out = new T.WebGLRenderTarget(w, h, { depthBuffer: false })
    cam.aspect = w / h; cam.updateProjectionMatrix(); cam.updateMatrixWorld()
    const P = cam.projectionMatrix.clone(), right = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new T.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), dof = o.dof ?? 0, F = o.focus ?? 5, lens = dof * F * 0.022, sun = this.sun, sunAt = sun?.position.clone(), soft = this.env!.sunSoftness * 0.012, time = this.time; this.pose(time)
    this.renderer.setRenderTarget(sum); this.renderer.clear()
    for (let i = 0; i < o.samples; i++) {
      const r = (k: number) => (0.5 + i * [0.7548776662, 0.5698402910, 0.8191725134, 0.6710436067, 0.5497004779, 0.4503]![k]) % 1, a = r(2) * 2 * Math.PI, q = Math.sqrt(r(3)) * lens, ox = Math.cos(a) * q, oy = Math.sin(a) * q
      cam.projectionMatrix.copy(P); cam.projectionMatrix.elements[8] += (r(0) - 0.5) * 2 / w * 1.3 - P.elements[0] * ox / F; cam.projectionMatrix.elements[9] += (r(1) - 0.5) * 2 / h * 1.3 - P.elements[5] * oy / F; cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.position.copy(keep.pos).addScaledVector(right, ox).addScaledVector(up, oy); this.fx.uJit.value = i
      if (sun && sunAt) { const b = r(4) * 2 * Math.PI, d = Math.sqrt(r(5)) * soft * sunAt.length(); sun.position.copy(sunAt).add(new T.Vector3(Math.cos(b) * d, Math.sin(b) * d * 0.6, Math.sin(b * 2) * d * 0.5)); this.shadowDirty = true }
      const has = this.draw(one, fx); if (has) this.post.combine(this.renderer, one.texture, fx.texture, mix); this.post.accumulate(this.renderer, has ? mix.texture : one.texture, sum, i)
      if (i % 4 === 3) { o.progress?.((i + 1) / o.samples); await new Promise(r => setTimeout(r, 0)) }
    }
    this.post.render(this.renderer, sum.texture, null, this.render!, w, h, out, 1)
    const px = new Uint8Array(w * h * 4); await this.renderer.readRenderTargetPixelsAsync(out, 0, 0, w, h, px); const flip = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) flip.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4)
    if (sun && sunAt) sun.position.copy(sunAt); this.shadowDirty = true; this.fx.uJit.value = 0; cam.position.copy(keep.pos); cam.aspect = keep.aspect; cam.updateProjectionMatrix(); for (const t of [one, fx, mix, sum, out]) { t.depthTexture?.dispose(); t.dispose() }
    this.renderer.setRenderTarget(null); return flip
  }
  /** Distance to whatever is under a point of the picture (-1..1), for focusing. */
  distanceAt(x: number, y: number): number | null { const ray = new T.Raycaster(); ray.setFromCamera(new T.Vector2(x, y), this.camera); ray.layers.set(0); const hit = ray.intersectObjects([...this.roomMeshes()].filter(m => m.visible), false)[0]; return hit ? hit.distance : null }
  stats() { return { parts: this.compiled?.parts.length ?? 0, calls: this.renderer.info.render.calls, triangles: this.proxy?.geometry.index ? this.proxy.geometry.index.count / 3 : 0, atlas: this.atlas?.size, texel: this.atlas ? 1 / this.atlas.density : 0, meanLight: this.g.uMeanE.value, warnings: this.compiled?.warnings ?? [] } }
  dispose() { this.generation++; this.clear(); this.probe?.dispose(); this.pmrem.dispose(); this.renderer.dispose() }
}

const strength = (l: Compiled['lights'][number]) => l.kind === 'area' ? l.intensity * l.size[0] * l.size[1] : l.intensity
const down = (m: T.Matrix4) => new T.Vector3().setFromMatrixColumn(m, 1).normalize().negate()

function collect(list: Side[], matrix: (s: Side) => T.Matrix4, uv: (s: Side, out: Float32Array, base: number) => void, name: 'uv' | 'uv1') {
  let v = 0, n = 0; for (const s of list) { v += s.part.geo.position.length / 3; n += s.part.geo.index.length }
  const P = new Float32Array(v * 3), N = new Float32Array(v * 3), U = new Float32Array(v * 2), I = new Uint32Array(n), a = new T.Vector3(), nm = new T.Matrix3(); let bv = 0, bi = 0
  for (const s of list) {
    const m = matrix(s), g = s.part.geo, count = g.position.length / 3, flip = s.back ? -1 : 1; nm.getNormalMatrix(m)
    for (let i = 0; i < count; i++) { a.fromArray(g.position, i * 3).applyMatrix4(m).toArray(P, (bv + i) * 3); a.fromArray(g.normal, i * 3).applyMatrix3(nm).normalize().multiplyScalar(flip).toArray(N, (bv + i) * 3) }
    uv(s, U, bv); for (let i = 0; i < g.index.length; i += 3) { I[bi + i] = g.index[i] + bv; I[bi + i + 1] = g.index[i + (s.back ? 2 : 1)] + bv; I[bi + i + 2] = g.index[i + (s.back ? 1 : 2)] + bv }
    bv += count; bi += g.index.length
  }
  const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(P, 3)); geo.setAttribute('normal', new T.BufferAttribute(N, 3)); geo.setAttribute(name, new T.BufferAttribute(U, 2)); geo.setIndex(new T.BufferAttribute(I, 1)); return geo
}
/** Texture coordinates: metres divided by the tile size, or stretched once over the face. */
function uvs(s: Side, m: Mat, out: Float32Array, at: number) {
  const g = s.part.geo, d = m.doc, fit = d.mapping === 'fit', src = fit ? g.fit : g.uv, tile = d.tile ?? 1, [tx, ty] = Array.isArray(tile) ? tile : [tile, tile / (m.tex?.aspect ?? 1)], k = fit ? 1 : Math.cbrt(Math.abs(s.part.world.determinant())) || 1
  const r = (d.rotate ?? 0) * Math.PI / 180, c = Math.cos(r), n = Math.sin(r), o = d.offset ?? [0, 0], mid = fit ? 0.5 : 0, own = !fit && m.tiled && s.part.owner !== 'room', sx = own ? (s.part.seed % 977) / 97.7 : 0, sy = own ? (s.part.seed % 733) / 73.3 : 0
  for (let i = 0; i < src.length; i += 2) { let u = src[i] - mid, v = src[i + 1] - mid; if (s.back && fit) u = -u; const x = u * c - v * n + mid, y = u * n + v * c + mid; out[at + i] = (fit ? x : x * k / tx) + o[0] + sx; out[at + i + 1] = (fit ? y : y * k / ty) + o[1] + sy }
}
