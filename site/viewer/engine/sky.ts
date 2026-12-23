// The world outside. One GLSL function answers "what is in this direction", and
// is used for the background, for windows, for reflections and for baked light.
import * as T from 'three'
import type { Environment } from '../../../src/core/library.ts'
import { linear } from './color.ts'

export const SKY = /* glsl */`
uniform vec3 skyTop, skyHorizon, skyGround, skyGlow, skySunColor, skySunDir, skyBackColor; uniform vec4 skyA, skyB, skyC; // A: intensity glow clouds stars, B: moon aurora backdrop lights, C: height sunIntensity seed time
float sh1(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float sn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(sh1(vec3(i,1.)), sh1(vec3(i+vec2(1,0),1.)), f.x), mix(sh1(vec3(i+vec2(0,1),1.)), sh1(vec3(i+1.,1.)), f.x), f.y); }
float sf(vec2 p){ float s = 0., a = .5; for(int i=0;i<5;i++){ s += a*sn(p); p = p*2.03 + 17.; a *= .5; } return s; }
float ridge(float a, float k, float s){ float f = 0., m = .5, q = k; for(int i=0;i<5;i++){ f += m*sn(vec2(cos(a)*q + s, sin(a)*q + s*1.7)); q *= 2.1; m *= .5; } return f; }
vec3 environment(vec3 d, bool sun){
  if(skyB.z < .5 && skyA.w > .95) d.y = abs(d.y); // open space has no ground
  float el = asin(clamp(d.y,-1.,1.)), az = atan(d.x, -d.z), up = clamp(d.y,0.,1.); float I = skyA.x;
  vec3 c = mix(skyHorizon, skyTop, pow(up, .55));
  float s = max(dot(d, skySunDir), 0.); c += skyGlow*skyA.y*(pow(s, 6.)*.6 + exp(-abs(el)*7.)*(.35+.65*pow(s,2.)));
  if(skyA.w > 0. && d.y > -.05){ vec3 q = d*150.; vec3 i = floor(q); float h = sh1(i); if(h > .985){ vec3 o = i + .3 + .4*vec3(sh1(i+3.),sh1(i+5.),sh1(i+7.)); float r = length(q-o), b = pow(sh1(i+11.), 6.)*7. + .5; c += mix(vec3(.7,.8,1.),vec3(1.,.85,.7),sh1(i+13.))*b*smoothstep(.34,.0,r)*skyA.w*smoothstep(-.02,.2,d.y); }
    c += vec3(.35,.4,.7)*.10*skyA.w*pow(sf(vec2(d.x*3.+d.y*4.,d.z*3.)),3.); }
  if(skyB.y > 0. && d.y > 0.){ vec2 p = d.xz/(d.y+.25); float w = sf(p*1.3 + skyC.w*.02), b = pow(max(0.,1.-abs(fract(p.y*.55+w*1.3)-.5)*2.6),2.)*sf(vec2(p.x*5.+w*3., p.y)); c += (vec3(.12,.95,.5)*b + vec3(.45,.2,.9)*b*b)*skyB.y*smoothstep(.02,.35,d.y)*1.6; }
  if(skyA.z > 0. && d.y > .01){ vec2 p = d.xz/(d.y+.12)*1.15 + 4. + skyC.w*.006; float n = sf(p*1.4), m = smoothstep(1.-skyA.z*.85, 1.25-skyA.z*.7, n + .28); float shade = sf(p*1.4 + skySunDir.xz*.35);
    float lum = dot(skyHorizon, vec3(.3,.6,.1)); vec3 lit = mix(skyHorizon*1.05 + skySunColor*skyC.y*.05, skyHorizon*.55 + skyTop*.15, smoothstep(.35,.8,shade)); c = mix(c, lit, m*smoothstep(.01,.16,d.y)*.9); }
  if(sun && skyC.y > 0.){ float disc = smoothstep(.99985,.99996, dot(d,skySunDir)); c += skySunColor*disc*min(skyC.y*12.,60.)*step(.9,1.-skyB.x*.5); c += skySunColor*pow(s,900.)*skyC.y*.12; }
  if(skyB.x > 0.){ float r = acos(clamp(dot(d,skySunDir),-1.,1.)); float disc = smoothstep(.030,.028,r); c = mix(c, vec3(.95,.95,.85)*(.75+.35*sf(d.xy*70.))*2.2*skyB.x, disc) + vec3(.35,.42,.6)*skyB.x*exp(-r*9.)*.35; }
  vec3 haze = mix(skyHorizon, skyHorizon + skyGlow*skyA.y*.3, .5);
  vec3 g = mix(haze, skyGround, smoothstep(0., .38, -d.y)); int B = int(skyB.z + .5);
  if(B == 4){ float t = clamp(-d.y,0.,1.); vec2 p = d.xz/max(-d.y,.012); float w = sf(p*vec2(1.2,2.4) + skyC.w*.05); g = mix(skyBackColor*1.25 + skyHorizon*.22, skyBackColor*.55, smoothstep(0.,.5,t))*(.82+.4*w*smoothstep(.0,.04,t)); g += skySunColor*skyC.y*.22*pow(max(0., dot(normalize(vec3(d.x,0.,d.z)+1e-4), normalize(vec3(skySunDir.x,0.,skySunDir.z)+1e-4))),40.)*smoothstep(.55,.8,sf(p*9.+skyC.w*.3))*smoothstep(0.,.03,t); g = mix(skyHorizon*.92, g, smoothstep(0.,.012,t)); }
  c = mix(c, g, smoothstep(.002,-.002,d.y));
  if(B > 0 && B != 4){ float H = skyC.x;
    for(int k=0;k<4;k++){ float fk = float(k), far = 1. - fk/3.; vec3 body = mix(skyBackColor, haze, far*.62);
      if(B == 1){ float N = 84. - fk*14., a = (az/6.28318+.5)*N + fk*7.3, id = mod(floor(a),N), f = fract(a); float h = (.18 + .82*pow(sh1(vec3(id,fk,skyC.z)),2.2))*H*(.55+.15*fk)*mix(1.25,.85,fk/3.); float wd = .5 + .48*sh1(vec3(id,fk,4.)); float e = tan(el);
          if(abs(f-.5) < wd*.5 && e < h && e > -.25 - .1*fk){ c = mix(body, body*1.25, step(.5+wd*.18, f)); float gx = f*(9.+floor(sh1(vec3(id,fk,6.))*6.)), gy = e*(250.-fk*40.); vec2 q = fract(vec2(gx,gy)), qi = floor(vec2(gx,gy)); float on = step(.66 - .1*sin(id), sh1(vec3(qi, id+fk*31.))); vec3 w = mix(vec3(1.,.62,.28), vec3(.7,.85,1.), step(.72,sh1(vec3(qi+9.,id)))); c += w*on*step(.22,q.x)*step(q.x,.78)*step(.3,q.y)*step(q.y,.75)*skyB.w*(.25+.75*sh1(vec3(qi+3.,id)))*(1.-far*.5); c = mix(c, g, smoothstep(-.02, -.24-.1*fk, e)); if(h > H*.55*(.55+.15*fk) && abs(e-h)<.004 && abs(f-.5)<.03) c += vec3(1.,.08,.05)*skyB.w*1.5; } }
      else { float n = ridge(az, B == 5 ? 1.4+fk*.8 : 2.2+fk*1.6, fk*13.+skyC.z), h; if(B == 3){ float tr = az*(34.+fk*-6.); float cell = floor(tr*3.), ff = abs(fract(tr*3.)-.5)*2.; h = H*(.22 + .3*n) *(.75+.12*fk) + H*.22*sh1(vec3(cell,fk,2.))*(1.-pow(ff,1.4)) + .012*sn(vec2(az*260.,el*120.)); h *= mix(1.15,.8,fk/3.); } else if(B == 5) h = H*(.28*n)*(1.3-.25*fk); else h = H*(pow(n,1.6)*1.15)*(1.2-.28*fk);
        float e = tan(el); if(e < h && e > -.02*(fk+1.)-.05*fk){ c = mix(body, haze, smoothstep(h,-.06,e)*.45*(.4+far*.6)); if(B == 2) c = mix(c, haze*1.15, smoothstep(.72,1.,e/max(h,.001))*.18*far); if(B == 3 || B == 5) c *= .86 + .28*sn(vec2(az*90.*(1.+far), el*130.)); c = mix(c, g, smoothstep(0., -.02*(fk+1.)-.05*fk, e)); } } } }
  return max(c, 0.)*I;
}`

export type SkyUniforms = Record<'skyTop' | 'skyHorizon' | 'skyGround' | 'skyGlow' | 'skySunColor' | 'skySunDir' | 'skyBackColor' | 'skyA' | 'skyB' | 'skyC', { value: T.Vector3 | T.Vector4 }>
export function sunDirection(e: Environment) { const a = e.sunAzimuth * Math.PI / 180, h = e.sunElevation * Math.PI / 180; return new T.Vector3(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)) }
export function skyUniforms(e: Environment): SkyUniforms {
  return {
    skyTop: { value: linear(e.skyTop) }, skyHorizon: { value: linear(e.skyHorizon) }, skyGround: { value: linear(e.ground) }, skyGlow: { value: linear(e.glow) }, skySunColor: { value: linear(e.sunColor) }, skySunDir: { value: sunDirection(e) }, skyBackColor: { value: linear(e.backdropColor) },
    skyA: { value: new T.Vector4(e.skyIntensity, e.glowIntensity, e.clouds, e.stars) }, skyB: { value: new T.Vector4(e.moon, e.aurora, ['none', 'city', 'mountains', 'forest', 'ocean', 'hills'].indexOf(e.backdrop), e.backdropLights) }, skyC: { value: new T.Vector4(e.backdropHeight, e.sunIntensity, 5, 0) },
  }
}
/** Sky dome; follows the camera and never clips. */
export function skyMesh(uniforms: SkyUniforms) {
  const m = new T.ShaderMaterial({ uniforms, side: T.BackSide, depthWrite: false, depthTest: true, vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix*vec4(mat3(modelViewMatrix)*position, 1.); gl_Position = p.xyww; }', fragmentShader: `varying vec3 vDir; ${SKY} void main(){ gl_FragColor = vec4(environment(normalize(vDir), true), 1.); }` })
  const mesh = new T.Mesh(new T.SphereGeometry(1, 32, 16), m); mesh.frustumCulled = false; mesh.renderOrder = -10; return mesh
}
/** Plain backdrop. Exposure is taken out again, so it keeps the colour that was asked for. */
export function gradientMesh(top: string, bottom: string, exposure: { value: number }) {
  const m = new T.ShaderMaterial({ uniforms: { a: { value: linear(top) }, b: { value: linear(bottom) }, ex: exposure }, depthWrite: false, depthTest: true, vertexShader: 'varying vec2 v; void main(){ v = position.xy*.5+.5; gl_Position = vec4(position.xy, 1., 1.); }', fragmentShader: 'varying vec2 v; uniform vec3 a, b; uniform float ex; void main(){ float t = clamp(length((v-vec2(.5,.62))*vec2(1.1,1.25)), 0., 1.); gl_FragColor = vec4(mix(a, b, smoothstep(0.,1.,t))/ex, 1.); }' })
  const mesh = new T.Mesh(new T.PlaneGeometry(2, 2), m); mesh.frustumCulled = false; mesh.renderOrder = -10; return mesh
}
