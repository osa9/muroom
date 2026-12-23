// Paints a TextureDoc on the GPU: each layer is one pass over (colour, height,
// roughness), and the last pass turns height into a normal map.
// Results: `color` is sRGB-encoded RGBA8, `surface` packs normal.xy, roughness, metal-free spare.
import * as T from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { PATTERNS, type TextureDoc, type TextureLayer } from '../../../src/core/schema.ts'
import { srgb } from './color.ts'

export type Painted = { color: T.Texture; surface: T.Texture; size: number; aspect: number; dispose(): void }

const quad = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }'
const LAYER = /* glsl */`
precision highp float; precision highp int;
layout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oData;
varying vec2 vUv;
uniform sampler2D tColor, tData, tImage; uniform int uType, uBlend, uColors; uniform vec3 uC[4];
uniform vec2 uCount; uniform vec4 uRect; uniform float uOpacity, uGap, uBevel, uVar, uGrain, uContrast, uAngle, uSeed, uHeight, uRough, uAspect;
uint H(uvec3 v){ v = v*1664525u + 1013904223u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; v ^= v>>16u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; return v.x ^ v.z; }
float h2(vec2 p, float k){ return float(H(uvec3(ivec3(ivec2(floor(p)) + 4096, int(k*17. + uSeed*131.)))) >> 8u) / 16777215.; }
float pn(vec2 p, vec2 per, float k){ vec2 i = floor(p), f = p - i; f = f*f*f*(f*(f*6.-15.)+10.); vec2 a = mod(i, per), b = mod(i+1., per);
  return mix(mix(h2(a,k), h2(vec2(b.x,a.y),k), f.x), mix(h2(vec2(a.x,b.y),k), h2(b,k), f.x), f.y); }
float fbm(vec2 p, vec2 per, float k){ float s = 0., a = .5; for(int i=0;i<5;i++){ s += a*pn(p, per, k+float(i)); p *= 2.; per *= 2.; a *= .5; } return s/.96875; }
vec3 pick(float t){ t = clamp(t,0.,1.)*float(uColors-1); int i = int(min(floor(t), float(max(uColors-2,0)))); return uColors < 2 ? uC[0] : mix(uC[i], uC[i+1], clamp(t-float(i),0.,1.)); }
vec3 at(int i){ return uC[min(i, uColors-1)]; }
// p.x runs along the grain. Returns tone 0..1 and pore darkness.
vec2 wood(vec2 p, vec2 per, float k){
  float w = fbm(p*vec2(1.,1.), per, k), ring = fbm(vec2(p.x*.5, p.y) + 0., vec2(per.x*.5, per.y), k+9.);
  float lines = .5 + .5*sin((p.y*2. + w*5. + ring*6.)*3.14159);
  float fine = pn(p*vec2(3.,18.), per*vec2(3.,18.), k+20.), pores = smoothstep(.72,.95, pn(p*vec2(5.,40.), per*vec2(5.,40.), k+30.));
  return vec2(clamp(mix(w, lines, .38)*.8 + fine*.2, 0., 1.), pores);
}
float edge(vec2 d, float gap, float bevel, out float inside){ float m = min(d.x, d.y); inside = smoothstep(gap*.5 - fwidth(m)*.7, gap*.5 + fwidth(m)*.7, m); return smoothstep(gap*.5, gap*.5 + max(bevel, 1e-4), m); }
void main(){
  vec2 uv = vUv; vec4 prev = texture(tColor, uv), data = texture(tData, uv);
  vec3 c = uC[0]; float a = 1., h = 0., r = uRough; vec2 n = uCount;
  if(uType == 0){}
  else if(uType == 1){ float t = radians(uAngle); vec2 d = vec2(sin(t), cos(t)); c = pick(dot(uv-.5, d)/(abs(d.x)+abs(d.y)) + .5); }
  else if(uType == 2){ c = pick(length((uv-.5)*vec2(max(uAspect,1.), max(1./uAspect,1.)))*2.); }
  else if(uType == 3){ float f = fbm(uv*n, n, 1.); f = clamp((f-.5)*(1.+uContrast*2.)+.5, 0., 1.); c = pick(f); h = f; if(uColors < 2) a = f; }
  else if(uType == 4){ // planks along u
    float row = floor(uv.y*n.y), off = h2(vec2(row, 3.), 2.); float x = uv.x*n.x + off; vec2 id = vec2(mod(floor(x), n.x), row);
    vec2 f = vec2(fract(x), fract(uv.y*n.y)); float asp = (uAspect/n.x)*n.y; vec2 d = vec2(min(f.x,1.-f.x)*asp, min(f.y,1.-f.y));
    float ins, e = edge(d, uGap*2., uBevel*2., ins), hh = h2(id, 5.), shift = floor(h2(id, 6.)*64.);
    vec2 w = wood(vec2(uv.x*4.*n.x + shift, uv.y*n.y*2.), vec2(4.*n.x, n.y*2.), 10. + floor(hh*5.));
    c = mix(uC[0], pick(hh), uVar); c *= mix(1., .72 + .5*w.x, uGrain); c *= 1. - w.y*.28*uGrain; c *= mix(1., .82 + .36*h2(id, 8.), uVar);
    c *= mix(.22, 1., ins*(.55 + .45*e)); h = e*.85 + w.x*.1*uGrain - w.y*.06; r += (w.y*.12 + (1.-e)*.3) + (h2(id,9.)-.5)*.08; }
  else if(uType == 5){ // herringbone, planks 5:1
    float L = 5.; vec2 N = n*2.*L, p = uv*N, i = floor(p), f = p - i; float d = mod(i.x - i.y, 2.*L); vec2 id, q; float al;
    if(d < L){ id = vec2(i.x - d, i.y); q = vec2((d + f.x), f.y); al = 0.; } else { float e = 2.*L - 1. - d; id = vec2(i.x, i.y - e); q = vec2(e + f.y, f.x); al = 1.; }
    id = mod(id, N); vec2 dd = vec2(min(q.x, L - q.x), min(q.y, 1.-q.y)); float ins, e = edge(dd, uGap*2., uBevel*2., ins), hh = h2(id + al*577., 5.);
    vec2 w = wood(vec2(q.x*.45 + floor(hh*60.)*7., q.y*2. + floor(h2(id,7.)*40.)*5.), vec2(512.), 11.);
    c = mix(uC[0], pick(hh), uVar)*mix(1., .74 + .46*w.x, uGrain)*(1. - w.y*.25*uGrain)*mix(1., .84+.32*h2(id+al*31.,8.), uVar); c *= mix(.25, 1., ins*(.6+.4*e)); h = e*.8 + w.x*.1; r += w.y*.1 + (1.-e)*.3; }
  else if(uType == 6){ vec2 w = wood(uv*n, n, 10.); c = mix(uC[0], at(1), clamp((w.x-.25)*1.35,0.,1.)*uGrain); c *= 1. - w.y*.22*uGrain; h = w.x*.12 - w.y*.1; r += w.y*.12; }
  else if(uType == 7 || uType == 8){ // tiles, brick
    vec2 g = uv*n; if(uType == 8) g.x += .5*mod(floor(g.y), 2.); vec2 id = vec2(mod(floor(g.x), n.x), floor(g.y)), f = fract(g); float asp = uAspect*n.y/n.x;
    vec2 d = vec2(min(f.x,1.-f.x)*asp, min(f.y,1.-f.y)); if(uType == 8) d += (pn(uv*n*6., n*6., 3.)-.5)*.05*uGrain;
    float ins, e = edge(d, uGap, uBevel, ins), rough = fbm(uv*n*4., n*4., 6.);
    c = mix(uC[0], at(1), h2(id,4.)*uVar + (1.-uVar)*0.); c *= mix(1., .75 + .5*rough, uGrain); c *= mix(1., .9+.2*h2(id,7.), uVar);
    c = mix(at(2)*(.85 + .3*rough), c, ins); h = e*.9 + rough*.25*uGrain + (h2(id,11.)-.5)*.0; r = mix(.92, uRough + (rough-.5)*.2*uGrain, ins); }
  else if(uType == 9){ vec2 g = floor(uv*n); c = mod(g.x+g.y, 2.) < .5 ? uC[0] : at(1); }
  else if(uType == 10){ float t = radians(uAngle), k = abs(sin(t)) > .7 ? uv.y*n.y : abs(cos(t)) > .9 ? uv.x*n.x : (uv.x*n.x + sign(sin(t))*uv.y*n.x); float f = fract(k), w = fwidth(k), g = uGap > 0. ? uGap : .5; float s = smoothstep(-w,w,f-g*.0)*smoothstep(w,-w,f-g); if(uColors > 1) c = mix(at(1), uC[0], s); else a = s; h = s; }
  else if(uType == 11){ vec2 g = uv*n; g.x += .5*mod(floor(g.y),2.)*step(.01,uVar); vec2 f = fract(g)-.5; f.x *= uAspect*n.y/n.x; float d = length(f), w = fwidth(d), s = smoothstep(uGap+w, uGap-w, d); if(uColors > 1) c = mix(at(1), uC[0], s); else a = s; h = s; }
  else if(uType == 12){ // plain weave
    vec2 g = uv*n, f = fract(g)-.5, i = floor(g); float o = mod(i.x+i.y,2.); float hx = cos(f.x*3.14159)*(.6+.4*cos(f.y*3.14159)), hy = cos(f.y*3.14159)*(.6+.4*cos(f.x*3.14159)); h = o < .5 ? hx : hy;
    float v = o < .5 ? h2(vec2(i.x,1.),3.) : h2(vec2(1.,i.y),4.); c = mix(at(1), uC[0], clamp(h*1.1,0.,1.)); c *= 1. - uVar*.35*v; c *= .9 + .2*pn(uv*n*3., n*3., 5.); }
  else if(uType == 13){ // one tatami mat, cloth edges along u
    float st = uv.x*430., s = .5+.5*cos(fract(st)*6.28318), warp = .5+.5*cos(uv.y*58.*6.28318 + (mod(floor(st),2.))*3.14159), v = h2(vec2(mod(floor(st),430.), floor(uv.y*3.)),2.), big = fbm(uv*vec2(8.,4.), vec2(8.,4.), 7.);
    c = mix(uC[0], at(1), .25*v + .5*big*uGrain)*(.80 + .2*s)*(.9+.1*warp); h = s*.35 + warp*.25; float d = min(uv.y, 1.-uv.y), b = smoothstep(uGap+.0008, uGap-.0008, d);
    float w2 = .5+.5*cos(uv.x*600.*6.28318)*cos(uv.y*300.*6.28318); c = mix(c, at(2)*(.8+.3*w2), b); h = mix(h, .9 + .1*w2, b); c *= 1. - .35*smoothstep(.004,.0,min(uv.x,1.-uv.x)) - .3*smoothstep(.0025,0.,abs(d-uGap)); r = mix(r, .95, b); }
  else if(uType == 14){ float f = pn(uv*n, n, 2.), g = pn(uv*n*2.3 + 0., floor(n*2.3), 3.); g = pn(uv*n*3., n*3., 3.); h = f*.6+g*.4; c = mix(at(1), uC[0], h)*(.86+.28*fbm(uv*4., vec2(4.), 8.)); }
  else if(uType == 15){ float f = fbm(uv*n*3., n*3., 2.), g = fbm(uv*n, n, 5.); h = f*.8 + smoothstep(.45,.6,g)*.3; c = mix(at(1), uC[0], clamp(g*.6+f*.5,0.,1.)); }
  else if(uType == 16){ float f = fbm(uv*n, n, 2.), g = fbm(uv*n*8., n*8., 5.); vec2 cell = uv*n*14.; vec2 ii = floor(cell); float hole = smoothstep(.16*h2(mod(ii,n*14.),9.), 0., length(fract(cell)-.3-.4*vec2(h2(mod(ii,n*14.),6.),h2(mod(ii,n*14.),7.))))*step(.72,h2(mod(ii,n*14.),8.));
    c = mix(uC[0], at(1), clamp((f-.3)*1.6,0.,1.)); c *= .9 + .2*g*uGrain; c *= 1. - hole*.45; h = f*.25 + g*.25 - hole*.6; r += (g-.5)*.15; }
  else if(uType == 17){ vec2 p = uv*n; vec2 q = vec2(fbm(p,n,2.), fbm(p+3.,n,4.)); float v1 = abs(pn(p*2.+floor(q*0.)+q*3.2, n*2., 6.)-.5), v2 = abs(fbm(p*3.+q*2.5, n*3., 9.)-.5);
    float v = smoothstep(.09,.0,v1)*.75*smoothstep(.3,.7,q.x) + smoothstep(.035,0.,v2)*.4; c = mix(uC[0], at(1), clamp(v,0.,1.)); c = mix(c, at(1), .12*q.y); h = 0.; }
  else if(uType == 18){ vec2 p = uv*n; float f = pn(vec2(uv.x*3., p.y), vec2(3., n.y), 3.)*.5 + pn(vec2(uv.x*7., p.y*2.), vec2(7., n.y*2.), 4.)*.5; c = mix(at(1), uC[0], f); h = f*.3; r += (f-.5)*.25; }
  else if(uType == 19){ vec2 p = uv*n, i = floor(p); float d1 = 9., d2 = 9.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g = i + vec2(x,y), m = mod(g,n); float d = length(g + .15 + .7*vec2(h2(m,2.),h2(m,3.)) - p); if(d < d1){ d2 = d1; d1 = d; } else d2 = min(d2,d); }
    float e = smoothstep(.0,.28,d2-d1); h = e*.7 + .1*pn(p*4.,n*4.,6.); c = mix(at(1)*.8, uC[0], e*.7+.3); r += (1.-e)*.2; }
  else { vec2 q = vec2((uv.x-uRect.x)/uRect.z, 1. - ((1.-uv.y)-uRect.y)/uRect.w); vec4 t = texture(tImage, q); a = t.a*step(0.,q.x)*step(q.x,1.)*step(0.,q.y)*step(q.y,1.); c = t.a > 0. ? t.rgb/t.a : t.rgb; h = dot(c, vec3(.3,.6,.1)); }
  a *= uOpacity; vec3 b = prev.rgb, m = c;
  if(uBlend == 1) m = b*c; else if(uBlend == 2) m = 1.-(1.-b)*(1.-c); else if(uBlend == 3) m = mix(2.*b*c, 1.-2.*(1.-b)*(1.-c), step(.5,b)); else if(uBlend == 4) m = b + c;
  if(uBlend == 0){ float oa = a + prev.a*(1.-a); oColor = vec4(oa > 0. ? (m*a + b*prev.a*(1.-a))/oa : m, oa); } else oColor = vec4(mix(b, m, a), prev.a);
  bool cover = uBlend == 0; bool picture = uType >= 20 || uType <= 2 || (uType >= 9 && uType <= 11);
  float hh = uType >= 20 || uType <= 2 ? 0. : h*uHeight; oData = vec4(cover && !picture ? mix(data.x, hh, a) : data.x + hh*a, uRough >= 0. ? mix(data.y, clamp(r,0.,1.), a) : data.y, 0., 1.);
}`
const FINISH = /* glsl */`
precision highp float; layout(location = 0) out vec4 oColor; layout(location = 1) out vec4 oData; varying vec2 vUv; uniform sampler2D tColor, tData; uniform float uSize, uStrength, uAspect;
void main(){ oColor = texture(tColor, vUv); vec2 e = vec2(1./uSize, 0.);
  float x = texture(tData, vUv + e.xy).x - texture(tData, vUv - e.xy).x, y = texture(tData, vUv + e.yx).x - texture(tData, vUv - e.yx).x;
  vec3 n = normalize(vec3(-vec2(x, y*uAspect)*uStrength*uSize/1024.*2.2, 1.)); oData = vec4(n.xy*.5+.5, texture(tData, vUv).y, 1.); }`

const defaults: Partial<Record<TextureLayer['type'], Partial<{ gap: number; bevel: number; variation: number; grain: number; count: [number, number]; colors: string[]; rough: number }>>> = {
  planks: { gap: 0.012, bevel: 0.02, count: [2, 10], colors: ['#b98252', '#8d5c35'], rough: 0.45 }, herringbone: { gap: 0.02, bevel: 0.03, count: [4, 4], colors: ['#b27b4c', '#8f5d35'], rough: 0.42 }, wood: { count: [2, 12], colors: ['#b98455', '#8c5a33'], rough: 0.5, grain: 0.7 },
  tiles: { gap: 0.03, bevel: 0.03, count: [6, 6], colors: ['#f3f1ec', '#e6e3dc', '#b9b4aa'], rough: 0.2, grain: 0 }, brick: { gap: 0.06, bevel: 0.05, count: [4, 12], colors: ['#a4553b', '#7f3d2b', '#c9bcae'], rough: 0.88, grain: 0.6 },
  dots: { gap: 0.25, count: [8, 8], variation: 0 }, stripes: { gap: 0.5, count: [8, 8] }, checker: { count: [8, 8] }, weave: { count: [48, 48], rough: 0.92 }, tatami: { gap: 0.03, rough: 0.8, colors: ['#b7b878', '#9ba463', '#3f5a3a'] }, carpet: { count: [90, 90], rough: 1 },
  plaster: { count: [7, 7], rough: 0.9 }, concrete: { rough: 0.82, colors: ['#a9a7a3', '#86847f'] }, marble: { count: [2, 2], rough: 0.12, colors: ['#f4f2ef', '#8d8b8c'] }, scratches: { count: [1, 120], rough: 0.32 }, leather: { count: [26, 26], rough: 0.46 },
}
const cache = new Map<string, Promise<Painted>>()

export class TexturePainter {
  private pass = new T.ShaderMaterial({ vertexShader: quad, fragmentShader: LAYER, glslVersion: T.GLSL3, depthTest: false, depthWrite: false, uniforms: Object.fromEntries(['tColor', 'tData', 'tImage', 'uType', 'uBlend', 'uColors', 'uC', 'uCount', 'uRect', 'uOpacity', 'uGap', 'uBevel', 'uVar', 'uGrain', 'uContrast', 'uAngle', 'uSeed', 'uHeight', 'uRough', 'uAspect'].map(k => [k, { value: null }])) })
  private finish = new T.ShaderMaterial({ vertexShader: quad, fragmentShader: FINISH, glslVersion: T.GLSL3, depthTest: false, depthWrite: false, uniforms: { tColor: { value: null }, tData: { value: null }, uSize: { value: 0 }, uStrength: { value: 1 }, uAspect: { value: 1 } } })
  private quad = new FullScreenQuad()
  private renderer: T.WebGLRenderer; private maxSize: number; private anisotropy: number
  private asset: (hash: string) => string
  constructor(renderer: T.WebGLRenderer, maxSize: number, asset: (hash: string) => string) {
    this.asset = asset;
    this.renderer = renderer; this.maxSize = maxSize; this.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    for (const m of [this.pass, this.finish]) m.vertexShader = quad.replace('varying', 'out'), m.fragmentShader = m.fragmentShader.replaceAll('varying', 'in')
  }
  paint(doc: TextureDoc): Promise<Painted> {
    const key = JSON.stringify(doc)
    let p = cache.get(key)
    if (!p) { p = this.run(doc); cache.set(key, p); p.catch(() => cache.delete(key)) }
    return p
  }
  /** Drops cached textures that the current room no longer uses. */
  keep(docs: TextureDoc[]) { const used = new Set(docs.map(d => JSON.stringify(d))); for (const [k, p] of cache) if (!used.has(k)) { cache.delete(k); p.then(t => t.dispose(), () => {}) } }
  private target(size: number, final: boolean) {
    const t = new T.WebGLRenderTarget(size, size, { count: 2, depthBuffer: false, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, generateMipmaps: final, minFilter: final ? T.LinearMipmapLinearFilter : T.LinearFilter, magFilter: T.LinearFilter, anisotropy: final ? this.anisotropy : 1 })
    if (!final) t.textures[1].type = T.HalfFloatType
    return t
  }
  private async run(doc: TextureDoc): Promise<Painted> {
    const size = Math.min(doc.size, this.maxSize), images = await Promise.all(doc.layers.map(l => l.type === 'svg' || l.type === 'image' ? loadImage(l, size, this.asset) : null))
    const r = this.renderer, was = r.getRenderTarget(), auto = r.autoClear
    let a = this.target(size, false), b = this.target(size, false)
    r.autoClear = false
    const clearColor = r.getClearColor(new T.Color()), clearAlpha = r.getClearAlpha()
    r.setRenderTarget(a); r.setClearColor(0x000000, 0); r.clear()
    const u = this.pass.uniforms
    doc.layers.forEach((l, i) => {
      const d = defaults[l.type] ?? {}, colors = (l.colors ?? d.colors ?? ['#ffffff']).map(srgb)
      u.tColor.value = a.textures[0]; u.tData.value = a.textures[1]; u.tImage.value = images[i]
      u.uType.value = PATTERNS.indexOf(l.type); u.uBlend.value = ['normal', 'multiply', 'screen', 'overlay', 'add'].indexOf(l.blend); u.uColors.value = colors.length; u.uC.value = [0, 1, 2, 3].map(k => colors[Math.min(k, colors.length - 1)])
      u.uCount.value = new T.Vector2(...(l.count ?? d.count ?? [4, 4])); if (l.type === 'brick') u.uCount.value.y += u.uCount.value.y % 2
      u.uRect.value = new T.Vector4(...(l.rect ?? [0, 0, 1, 1])); u.uOpacity.value = l.opacity; u.uGap.value = l.gap ?? d.gap ?? 0; u.uBevel.value = l.bevel ?? d.bevel ?? 0.02; u.uVar.value = l.variation ?? d.variation ?? 0.5; u.uGrain.value = l.grain ?? d.grain ?? 0.6
      u.uContrast.value = l.contrast ?? 1; u.uAngle.value = l.angle ?? 0; u.uSeed.value = l.seed; u.uHeight.value = l.height; u.uRough.value = l.roughness ?? d.rough ?? (i ? -1 : 0.6); u.uAspect.value = doc.aspect
      this.quad.material = this.pass; r.setRenderTarget(b); this.quad.render(r); [a, b] = [b, a]
    })
    const out = this.target(size, true), f = this.finish.uniforms
    f.tColor.value = a.textures[0]; f.tData.value = a.textures[1]; f.uSize.value = size; f.uStrength.value = doc.normalStrength; f.uAspect.value = doc.aspect
    this.quad.material = this.finish; r.setRenderTarget(out); this.quad.render(r)
    r.setRenderTarget(was); r.autoClear = auto; r.setClearColor(clearColor, clearAlpha); a.dispose(); b.dispose(); images.forEach(t => t?.dispose())
    return { color: out.textures[0], surface: out.textures[1], size, aspect: doc.aspect, dispose: () => out.dispose() }
  }
}
async function loadImage(l: TextureLayer, size: number, asset: (hash: string) => string): Promise<T.Texture> {
  const [, , w, h] = l.rect ?? [0, 0, 1, 1], W = Math.max(8, Math.min(2048, Math.round(size * w))), H = Math.max(8, Math.min(2048, Math.round(size * h)))
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H
  const img = new Image(); let url = ''
  if (l.svg) {
    let svg = l.svg.trim()
    if (!/^<[^>]*xmlns=/.test(svg.replace(/^<\?xml[^>]*>\s*/, ''))) svg = svg.replace(/<svg/, '<svg xmlns="http://www.w3.org/2000/svg"')
    // Browsers disagree about an svg without a size, so give it one matching what is drawn.
    const open = svg.match(/<svg[^>]*>/)![0], box = /viewBox=/.test(open), size0 = [/\swidth="([\d.]+)/, /\sheight="([\d.]+)/].map(q => Number(open.match(q)?.[1] ?? 0))
    let next = open.replace(/\s(width|height)="[^"]*"/g, '').replace('<svg', `<svg width="${W}" height="${H}" preserveAspectRatio="${/preserveAspectRatio="([^"]*)"/.exec(open)?.[1] ?? 'none'}"`)
    if (!box && size0[0] && size0[1]) next = next.replace('<svg', `<svg viewBox="0 0 ${size0[0]} ${size0[1]}"`)
    const seen = new Set<string>(); next = next.replace(/\s([\w:-]+)="[^"]*"/g, (m, name) => seen.has(name) ? '' : (seen.add(name), m))
    url = URL.createObjectURL(new Blob([svg.replace(open, next)], { type: 'image/svg+xml' }))
  } else url = asset(l.asset!)
  try {
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(Error('image could not be read')); img.src = url })
    canvas.getContext('2d')!.drawImage(img, 0, 0, W, H)
  } catch (e) { console.warn('texture layer skipped', e) } finally { if (l.svg) URL.revokeObjectURL(url) }
  const t = new T.CanvasTexture(canvas); t.colorSpace = T.NoColorSpace; t.premultiplyAlpha = true; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter
  return t
}
