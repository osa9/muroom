// Soft things without surfaces: ray-marched volumes and particles. They are
// drawn after the solid scene, reading its depth so they fade against objects.
import * as T from 'three'
import type { ParticlesLayer, VolumeLayer } from '../../../src/core/schema.ts'
import { linear } from './color.ts'

export type EffectShared = { uDepth: { value: T.Texture | null }; uRes: { value: T.Vector2 }; uProjInv: { value: T.Matrix4 }; uTime: { value: number }; uAmb: { value: T.Vector3 }; uJit: { value: number }; uScale: { value: number } }
export const effectShared = (): EffectShared => ({ uDepth: { value: null }, uRes: { value: new T.Vector2(1, 1) }, uProjInv: { value: new T.Matrix4() }, uTime: { value: 0 }, uAmb: { value: new T.Vector3(1, 1, 1) }, uJit: { value: 0 }, uScale: { value: 1 } })
const DEPTH = 'uniform sampler2D uDepth; uniform vec2 uRes; uniform mat4 uProjInv; float sceneZ(vec2 f){ vec2 u = f/uRes; vec4 v = uProjInv*vec4(vec3(u, texture2D(uDepth,u).r)*2.-1., 1.); return -v.z/v.w; }'

export function volumeMesh(l: VolumeLayer, seed: number, g: EffectShared) {
  const kinds = ['steam', 'smoke', 'fire', 'fog', 'beam', 'glow'], c = linear(l.color), c2 = linear(l.color2 ?? (l.kind === 'fire' ? '#ff3b0a' : l.color))
  const m = new T.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, side: T.BackSide, premultipliedAlpha: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
    uniforms: { ...g, uKind: { value: kinds.indexOf(l.kind) }, uShape: { value: ['box', 'cylinder', 'cone', 'sphere'].indexOf(l.shape) }, uSize: { value: new T.Vector3(...l.size) }, uA: { value: c }, uB: { value: c2 }, uP: { value: new T.Vector4(l.density, l.speed, l.noise, l.noiseScale) }, uQ: { value: new T.Vector3(l.emissive || (l.kind === 'fire' ? 6 : l.kind === 'glow' ? 1 : 0), l.softness, (seed % 997) / 7) }, uAlpha: { value: 1 }, uInv: { value: new T.Matrix4() } },
    vertexShader: 'varying vec3 vP; varying float vZ; void main(){ vP = position; vec4 v = modelViewMatrix*vec4(position,1.); vZ = -v.z; gl_Position = projectionMatrix*v; }',
    fragmentShader: /* glsl */`varying vec3 vP; varying float vZ; ${DEPTH} uniform int uKind, uShape; uniform vec3 uSize, uA, uB, uAmb, uQ; uniform vec4 uP; uniform float uTime, uAlpha, uJit; uniform mat4 uInv;
      float h(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
      float n3(vec3 p){ vec3 i = floor(p), f = p-i; f = f*f*(3.-2.*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+1.),f.x),f.y),f.z); }
      float fb(vec3 p){ return n3(p)*.55 + n3(p*2.1+7.)*.28 + n3(p*4.3+3.)*.17; }
      float den(vec3 q, out float heat){ // q in -1..1
        float t = uTime*uP.y, y = q.y*.5+.5, r = length(q.xz), soft = max(uQ.y,.02), e; heat = y;
        if(uKind <= 2){ float w = uKind == 0 ? .55 : .8; vec2 sway = vec2(n3(vec3(y*2.2-t*.55,uQ.z,1.))-.5, n3(vec3(y*2.2-t*.55,uQ.z,9.))-.5)*y*w; q.xz += sway*1.6; r = length(q.xz); }
        float R = uShape == 2 ? (uKind == 4 ? mix(1.,.04,y) : uKind == 2 ? mix(.95,.05,pow(y,.8)) : mix(.35,1.,y)) : 1.;
        if(uShape == 0) e = min(min(1.-abs(q.x), 1.-abs(q.z)), 1.-abs(q.y)); else if(uShape == 3) e = 1.-length(q); else e = min((R - r), (1.-abs(q.y))*1.5);
        float edge = smoothstep(0., soft, e); if(edge <= 0.) return 0.;
        vec3 s = q*uSize*.5*(uP.w*(uKind == 2 ? 14. : uKind < 2 ? 7. : 5.)/max(max(uSize.x,uSize.z)*2.,.2)); s.y = s.y*.5 - t*(uKind == 2 ? 2.6 : uKind == 3 ? .12 : .9); s.xz += uKind == 3 ? vec2(t*.15,0.) : vec2(0.); float f = fb(s + uQ.z);
        float d = mix(1., smoothstep(.32,.78,f)*1.9, uP.z);
        if(uKind == 0){ float a = atan(q.z,q.x); d *= smoothstep(0.,.1,y)*pow(1.-y,1.4)*.5*smoothstep(R, R*.1, r*(1.25-.35*y)); d *= mix(1., smoothstep(.35,.7,n3(vec3(a*1.2+t*.2, s.y*.8, r*3.+uQ.z))), .5*uP.z); } else if(uKind == 1) d *= smoothstep(0.,.08,y)*(1.-y*.7); else if(uKind == 2){ d *= 1.9*pow(1.-y,.7)*smoothstep(-.1,.5,f+.25-y*.55); heat = clamp((1.-y)*1.15 - r*.55 + f*.25,0.,1.); } else if(uKind == 4) d *= mix(.35,1.,y)*(.75+.25*f); else if(uKind == 5) d = pow(max(0.,1.-(uShape == 3 ? length(q) : r)),2.);
        return d*edge; }
      void main(){
        vec3 ro = (uInv*vec4(cameraPosition,1.)).xyz, rd = normalize(vP - ro), hs = uSize*.5, a = (-hs-ro)/rd, b = (hs-ro)/rd, lo = min(a,b), hi = max(a,b); float t0 = max(max(max(lo.x,lo.y),lo.z),0.), t1 = min(min(hi.x,hi.y),hi.z);
        // Distance along the ray grows with view depth, so scene depth converts by ratio.
        float full = length(vP - ro); t1 = min(t1, full*sceneZ(gl_FragCoord.xy)/vZ); if(t1 <= t0) discard;
        const int N = 28; float st = (t1-t0)/float(N), j = fract(h(vec3(gl_FragCoord.xy, uJit*61.7)) ); vec3 col = vec3(0.); float T = 1., k = uP.x*(uKind <= 2 ? 9./max(uSize.x,uSize.z)*.5 : uKind == 3 ? .8 : uKind == 4 ? 1.1 : 2.5);
        for(int i=0;i<N;i++){ vec3 p = ro + rd*(t0 + (float(i)+j)*st); float heat, d = den(p/hs, heat); if(d <= .001) continue; float al = 1.-exp(-d*k*st); vec3 c = uKind == 2 ? mix(uB, uA, smoothstep(.35,.95,heat))*uQ.x*mix(.35,1.6,heat*heat) : mix(uA, uB, clamp(p.y/uSize.y+.5,0.,1.))*(uAmb + uQ.x); col += T*al*c; T *= 1.-al*(uKind == 2 ? .45 : uKind == 5 ? .0 : 1.); if(T < .01) break; }
        gl_FragColor = vec4(col, 1.-T)*uAlpha; }`,
  })
  const mesh = new T.Mesh(new T.BoxGeometry(...l.size), m)
  mesh.onBeforeRender = () => { (m.uniforms.uInv.value as T.Matrix4).copy(mesh.matrixWorld).invert() }
  return mesh
}

export function particleMesh(l: Pick<ParticlesLayer, 'kind' | 'size' | 'count' | 'color' | 'color2' | 'particleSize' | 'speed' | 'emissive'>, seed: number, g: EffectShared, hole?: { min: T.Vector3; max: T.Vector3 }) {
  const n = l.count, id = new Float32Array(n * 4); let s = seed || 1
  const rnd = () => { s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 | 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296 }
  for (let i = 0; i < id.length; i++) id[i] = rnd()
  const geo = new T.InstancedBufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]); geo.setAttribute('id', new T.InstancedBufferAttribute(id, 4)); geo.instanceCount = n
  const kinds = ['dust', 'sparks', 'bubbles', 'snow', 'petals', 'fireflies', 'rain'], glow = l.emissive || (l.kind === 'sparks' ? 8 : l.kind === 'fireflies' ? 5 : 0)
  const m = new T.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, side: T.DoubleSide, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
    uniforms: { ...g, uKind: { value: kinds.indexOf(l.kind) }, uSize: { value: new T.Vector3(...l.size) }, uA: { value: linear(l.color) }, uB: { value: linear(l.color2 ?? l.color) }, uPs: { value: l.particleSize }, uSpeed: { value: l.speed }, uGlow: { value: glow }, uAlpha: { value: 1 }, uHoleA: { value: hole?.min ?? new T.Vector3(1, 1, 1) }, uHoleB: { value: hole?.max ?? new T.Vector3(-1, -1, -1) } },
    vertexShader: /* glsl */`attribute vec4 id; uniform int uKind; uniform vec3 uSize, uHoleA, uHoleB; uniform float uTime, uSpeed, uPs; varying vec2 vQ; varying float vZ, vA; varying vec4 vId;
      void main(){ float t = uTime*uSpeed; vec3 q = id.xyz; float a = 1., sz = uPs*(.5+id.w); vec2 st = vec2(1.); float spin = 0.;
        if(uKind == 0){ q += vec3(sin(t*.11+id.w*40.),sin(t*.09+id.x*50.),cos(t*.1+id.y*30.))*.06; a = .35+.65*abs(sin(t*.3+id.w*30.)); }
        else if(uKind == 1){ float k = fract(t*(.35+id.w*.5)+id.y); q = vec3(.5+(id.x-.5)*k, k*(1.-.35*k*id.z), .5+(id.z-.5)*k); a = 1.-k; sz *= 1.-k*.6; }
        else if(uKind == 2){ q.y = fract(id.y+t*(.08+id.w*.12)); q.x += sin(t+id.w*40.)*.03; a = smoothstep(0.,.1,q.y)*smoothstep(1.,.92,q.y); }
        else if(uKind == 3 || uKind == 4){ q.y = fract(id.y-t*(.035+id.w*.03)*(uKind == 4 ? .8 : 1.)); q.x = fract(q.x+sin(t*.35+id.w*30.)*.04+(uKind == 4 ? t*.012 : 0.)); q.z = fract(q.z+cos(t*.3+id.x*30.)*.04); spin = t*(1.+id.w*2.)+id.x*6.; if(uKind == 4) st = vec2(1., .25+.75*abs(sin(t*1.7+id.z*20.))); a = smoothstep(0.,.06,q.y)*smoothstep(1.,.94,q.y); }
        else if(uKind == 5){ q += vec3(sin(t*.31+id.w*40.)+sin(t*.17+id.y*9.),sin(t*.23+id.x*50.),cos(t*.27+id.y*30.))*.09; a = pow(max(0.,sin(t*(.6+id.w)+id.z*30.)),2.); }
        else { q.y = fract(id.y-t*(.9+id.w*.4)); st = vec2(.045, 1.); sz = uPs*(10.+id.w*8.); a = .5; }
        vec4 w = modelMatrix*vec4((q-.5)*uSize, 1.); if(all(greaterThan(w.xyz,uHoleA)) && all(lessThan(w.xyz,uHoleB))) a = 0.;
        vec4 v = viewMatrix*w; float c = cos(spin), s = sin(spin); vec2 p = position.xy*st; if(uKind == 3 || uKind == 4) p = mat2(c,s,-s,c)*p; float px = projectionMatrix[1][1]*400./max(-v.z,.05); float grow = max(1., 1.1/(sz*px)); if(uKind != 6){ sz *= grow; a /= grow*grow; } v.xy += p*sz; vQ = position.xy; vZ = -v.z; vA = a; vId = id; gl_Position = projectionMatrix*v; }`,
    fragmentShader: /* glsl */`varying vec2 vQ; varying float vZ, vA; varying vec4 vId; ${DEPTH} uniform int uKind; uniform vec3 uA, uB, uAmb; uniform float uGlow, uAlpha;
      void main(){ if(vA <= .002) discard; float r = length(vQ), a; if(uKind == 2){ a = smoothstep(1.,.9,r)*(.12+.6*smoothstep(.6,.95,r)) + smoothstep(.25,.0,length(vQ-vec2(-.35,.4)))*.9; } else if(uKind == 4){ a = smoothstep(1.,.85,length(vQ*vec2(1.5,1.)) + .25*vQ.y); } else if(uKind == 6) a = (1.-abs(vQ.x))*(1.-abs(vQ.y)); else a = pow(max(0.,1.-r), uKind == 1 || uKind == 5 ? 1.6 : 1.);
        a *= vA*uAlpha*smoothstep(0.,.03,sceneZ(gl_FragCoord.xy)-vZ); if(a <= .001) discard; vec3 c = mix(uA,uB,vId.w)*(uAmb+uGlow); gl_FragColor = vec4(c*a, uGlow > 0. ? a*.3 : a); }`,
  })
  const mesh = new T.Mesh(geo, m); mesh.frustumCulled = false; return mesh
}
