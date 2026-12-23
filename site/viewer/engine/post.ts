// Lens and film: bloom, tone mapping, grading, vignette, grain.
import * as T from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import type { RenderDoc } from '../../../src/core/schema.ts'

const V = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.,1.); }', LEVELS = 6
const mat = (fragmentShader: string, uniforms: Record<string, unknown>) => new T.ShaderMaterial({ vertexShader: V, fragmentShader: 'varying vec2 vUv;' + fragmentShader, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }])), depthTest: false, depthWrite: false, toneMapped: false })
export class Post {
  private quad = new FullScreenQuad(); private chain: T.WebGLRenderTarget[] = []; private haze: T.WebGLRenderTarget[] = []; private w = 0; private h = 0
  private down = mat('uniform sampler2D t; uniform vec2 px; uniform float first, th; vec3 s(vec2 o){ vec3 c = min(texture2D(t, vUv+o*px).rgb, vec3(60.)); if(first > .5){ float l = max(c.r,max(c.g,c.b)); c *= smoothstep(th*.55, th*1.6, l)/(1.+l*.04); } return c; } void main(){ vec3 a = s(vec2(0.))*4. + s(vec2(-1.,-1.)) + s(vec2(1.,-1.)) + s(vec2(-1.,1.)) + s(vec2(1.,1.)); vec3 b = s(vec2(2.,0.)) + s(vec2(-2.,0.)) + s(vec2(0.,2.)) + s(vec2(0.,-2.)); gl_FragColor = vec4(a/8.*.7 + b/4.*.3, 1.); }', { t: null, px: new T.Vector2(), first: 0, th: 1 })
  private blend = mat('uniform sampler2D t; void main(){ gl_FragColor = vec4(texture2D(t,vUv).rgb, .62); }', { t: null })
  private up = mat('uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec3 c = vec3(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) c += texture2D(t, vUv+vec2(x,y)*px).rgb*float((2-abs(x))*(2-abs(y))); gl_FragColor = vec4(c/16.*k, k); }', { t: null, px: new T.Vector2(), k: 0.7 })
  private final = mat(/* glsl */`uniform sampler2D tMain, tFx, tBloom, tSoft; uniform float bloom, soft, edges, exposure, contrast, saturation, warm, tint, vignette, grain, seed, hasFx, aspect; uniform int mode; uniform vec2 res;
    ${T.ShaderChunk.tonemapping_pars_fragment}
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    void main(){ vec3 c = texture2D(tMain,vUv).rgb; if(hasFx > .5){ vec4 f = texture2D(tFx,vUv); c = c*(1.-f.a) + f.rgb; } c += texture2D(tBloom,vUv).rgb*bloom;
      vec2 e = vUv*2.-1.; float reach = 1.02 - edges*.72, white = clamp(edges*3.,0.,1.)*.97*smoothstep(reach, reach+.5, pow(e.x*e.x*e.x*e.x + e.y*e.y*e.y*e.y, .25)*.55 + length(e)*.45);
      if(soft + edges > 0.){ vec3 b = texture2D(tSoft,vUv).rgb; c = mix(c, b, max(soft*.6, clamp(white*2.,0.,1.))) + b*soft*.55; }
      vec2 q = (vUv-.5)*vec2(min(aspect,1.4),1.); c *= 1. - vignette*smoothstep(.25,1.05,length(q)*1.35); c *= exp2(vec3(warm*.45+tint*.12, -tint*.3, -warm*.55+tint*.12)); c *= exposure;
      if(mode == 0) c = AgXToneMapping(c); else if(mode == 1) c = ACESFilmicToneMapping(c); else if(mode == 2) c = NeutralToneMapping(c); else c = clamp(c,0.,1.);
      c = pow(max(c,0.), vec3(1./2.2)); float l = dot(c,vec3(.2126,.7152,.0722)); c = mix(vec3(l), c, saturation); c = mix(c, c*c*(3.-2.*c), clamp((contrast-1.)*1.6,-1.,1.)); if(contrast > 1.6) c = clamp((c-.5)*(contrast-.6)+.5,0.,1.);
      c = mix(c, vec3(1.), clamp(soft*.1 + white, 0., 1.));
      float g = h(floor(vUv*res)+seed)-.5; c += g*(grain*.12*(1.-l*.7) + 1./255.); gl_FragColor = vec4(clamp(c,0.,1.),1.); }`,
    { tMain: null, tFx: null, tBloom: null, tSoft: null, bloom: 0, soft: 0, edges: 0, exposure: 1, toneMappingExposure: 1, contrast: 1, saturation: 1, warm: 0, tint: 0, vignette: 0, grain: 0, seed: 0, hasFx: 0, aspect: 1, mode: 0, res: new T.Vector2() })
  private merge = mat('uniform sampler2D tMain, tFx; void main(){ vec4 f = texture2D(tFx,vUv); gl_FragColor = vec4(texture2D(tMain,vUv).rgb*(1.-f.a)+f.rgb, 1.); }', { tMain: null, tFx: null })
  private add = mat('uniform sampler2D t; uniform float k; void main(){ gl_FragColor = vec4(min(texture2D(t,vUv).rgb,vec3(200.)), k); }', { t: null, k: 1 })
  constructor() { Object.assign(this.up, { transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor }); Object.assign(this.blend, { transparent: true, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor }); Object.assign(this.add, { transparent: true, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor }) }
  private size(w: number, h: number) {
    if (w === this.w && h === this.h) return
    this.w = w; this.h = h; for (const t of [...this.chain, ...this.haze]) t.dispose(); this.chain = []; this.haze = []
    for (let i = 0; i < LEVELS; i++) { w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); this.chain.push(new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, depthBuffer: false })) }
  }
  private pass(r: T.WebGLRenderer, m: T.ShaderMaterial, to: T.WebGLRenderTarget | null) { const auto = r.autoClear; r.autoClear = false; this.quad.material = m; r.setRenderTarget(to); this.quad.render(r); r.autoClear = auto }
  /** Puts effects over the solid image. */
  combine(r: T.WebGLRenderer, main: T.Texture, fx: T.Texture, to: T.WebGLRenderTarget) { this.merge.uniforms.tMain.value = main; this.merge.uniforms.tFx.value = fx; this.pass(r, this.merge, to) }
  /** Running average used by photos: sample n of many. */
  accumulate(r: T.WebGLRenderer, from: T.Texture, to: T.WebGLRenderTarget, n: number) { this.add.uniforms.t.value = from; this.add.uniforms.k.value = 1 / (n + 1); this.pass(r, this.add, to) }
  render(r: T.WebGLRenderer, main: T.Texture, fx: T.Texture | null, d: RenderDoc, w: number, h: number, to: T.WebGLRenderTarget | null, time: number) {
    this.size(w, h); let from = main; const soft = d.softFocus > 0 || d.whiteEdges > 0
    if (d.bloom > 0) {
      this.chain.forEach((t, i) => { const u = this.down.uniforms, s = from.image as { width: number; height: number }; u.t.value = from; u.px.value.set(1 / s.width, 1 / s.height); u.first.value = i ? 0 : 1; u.th.value = d.bloomThreshold / d.exposure; this.pass(r, this.down, t); from = t.texture })
      for (let i = LEVELS - 1; i > 0; i--) { const u = this.up.uniforms, s = this.chain[i]; u.t.value = s.texture; u.px.value.set(1 / s.width, 1 / s.height); u.k.value = 0.35 + d.bloomRadius * 0.75; this.pass(r, this.up, this.chain[i - 1]) }
    }
    if (soft) { // the whole picture out of focus
      if (!this.haze.length) this.haze = this.chain.map(t => new T.WebGLRenderTarget(t.width, t.height, { type: T.HalfFloatType, depthBuffer: false })); from = main
      for (const t of this.haze) { const u = this.down.uniforms, s = from.image as { width: number; height: number }; u.t.value = from; u.px.value.set(1 / s.width, 1 / s.height); u.first.value = 0; this.pass(r, this.down, t); from = t.texture }
      for (let i = LEVELS - 1; i > 0; i--) { this.blend.uniforms.t.value = this.haze[i].texture; this.pass(r, this.blend, this.haze[i - 1]) }
    }
    const u = this.final.uniforms, v = { tSoft: soft ? this.haze[0].texture : null, soft: d.softFocus, edges: d.whiteEdges, tMain: main, tFx: fx, tBloom: d.bloom > 0 ? this.chain[0].texture : null, bloom: d.bloom > 0 ? d.bloom * 0.8 : 0, exposure: d.exposure, contrast: d.contrast, saturation: d.saturation, warm: d.temperature, tint: d.tint, vignette: d.vignette, grain: d.grain, seed: Math.floor(time * 24) % 997, hasFx: fx ? 1 : 0, aspect: w / h, mode: ['agx', 'aces', 'neutral', 'linear'].indexOf(d.toneMapping) }
    for (const [k, x] of Object.entries(v)) u[k].value = x
    u.res.value.set(w, h); this.pass(r, this.final, to)
  }
}
