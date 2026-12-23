// three's physical material, taught to read the painted textures, the baked
// light (with its main direction, so bumps still catch light) and the room probe.
import * as T from 'three'
import type { MaterialDoc } from '../../../src/core/schema.ts'
import { color as toColor } from './color.ts'
import type { Painted } from './textures.ts'

export const SPEC = 16
export const shared = () => ({
  uDirMap: { value: null as T.Texture | null }, uMeanE: { value: 1 }, uGi: { value: 1 }, uSpecN: { value: 0 },
  uSpecPos: { value: Array.from({ length: SPEC }, () => new T.Vector4()) }, uSpecCol: { value: Array.from({ length: SPEC }, () => new T.Vector4()) }, uSpecDir: { value: Array.from({ length: SPEC }, () => new T.Vector4()) },
  uBoxMin: { value: new T.Vector3(-1e3, -1e3, -1e3) }, uBoxMax: { value: new T.Vector3(1e3, 1e3, 1e3) }, uProbe: { value: new T.Vector3() }, uReflect: { value: 1 }, uExposure: { value: 1 }, uFill: { value: new T.Vector3() },
})
export type Shared = ReturnType<typeof shared>
export type RoomMaterial = T.MeshPhysicalMaterial & { userData: { shift: { value: T.Vector2 }; base: { emissive: number; opacity: number } } }

export function makeMaterial(doc: MaterialDoc, tex: Painted | null, g: Shared, lightmapped: boolean): RoomMaterial {
  const glass = !!doc.glass, cut = !!doc.cutout && !!tex, opacity = doc.opacity ?? (glass ? 0.18 : 1)
  const m = new T.MeshPhysicalMaterial({
    color: toColor(doc.color ?? '#ffffff'), roughness: doc.roughness ?? 0.6, metalness: doc.metalness ?? 0, map: tex?.color ?? null, normalMap: tex?.surface ?? null,
    emissive: toColor(doc.emissive ?? '#000000'), emissiveIntensity: doc.emissive ? doc.emissiveIntensity ?? 1 : 0, clearcoat: doc.clearcoat ?? 0, clearcoatRoughness: 0.08, sheen: doc.sheen ?? 0, sheenRoughness: 0.45, sheenColor: toColor(doc.sheenColor ?? doc.color ?? '#ffffff'),
    transparent: glass || (opacity < 1 && !cut), opacity, depthWrite: !(glass || opacity < 1), alphaTest: cut ? 0.5 : 0, side: glass ? T.DoubleSide : T.FrontSide,
  }) as RoomMaterial
  if (glass) m.premultipliedAlpha = true
  const n = doc.normalStrength ?? 1; m.normalScale.set(n, n)
  if (cut) { m.alphaToCoverage = true }
  const shift = { value: new T.Vector2() }; m.userData = { shift, base: { emissive: m.emissiveIntensity, opacity } }
  const flags = [cut && 'CUTOUT', glass && 'GLASS', doc.emissiveMap && tex && 'GLOW_MAP', tex && doc.roughness !== undefined && 'ROUGH_SET', lightmapped && 'BAKED'].filter(Boolean) as string[]
  m.defines = { ...m.defines, ...Object.fromEntries(flags.map(f => [f, 1])) }
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, g, { uShift: shift })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 uShift; varying vec3 vRoomPos;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv += uShift;\n#endif\n#ifdef USE_NORMALMAP\n vNormalMapUv += uShift;\n#endif')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vRoomPos = (modelMatrix*vec4(transformed,1.)).xyz;')
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */`#include <common>
      varying vec3 vRoomPos; uniform sampler2D uDirMap; uniform float uMeanE, uGi, uReflect; uniform int uSpecN; uniform vec4 uSpecPos[${SPEC}], uSpecCol[${SPEC}], uSpecDir[${SPEC}]; uniform vec3 uBoxMin, uBoxMax, uProbe, uFill;
      vec3 throughRoom(vec3 r){ vec3 p = clamp(vRoomPos, uBoxMin + .01, uBoxMax - .01); vec3 a = (uBoxMax - p)/r, b = (uBoxMin - p)/r, f = max(a, b); float d = min(min(f.x, f.y), f.z); return p + r*d - uProbe; }`)
      .replace('#include <map_fragment>', /* glsl */`#ifdef USE_MAP
        vec4 paint = texture2D(map, vMapUv); paint.rgb = pow(paint.rgb, vec3(2.2));
        #ifdef CUTOUT
          diffuseColor *= paint;
        #elif defined(GLOW_MAP)
          diffuseColor.rgb *= paint.rgb;
        #else
          diffuseColor.rgb *= mix(vec3(1.), paint.rgb, paint.a);
        #endif
      #endif`)
      .replace('#include <roughnessmap_fragment>', /* glsl */`float roughnessFactor = roughness;
        #ifdef USE_NORMALMAP
          vec4 surf = texture2D(normalMap, vNormalMapUv);
          #ifdef ROUGH_SET
            roughnessFactor = clamp(roughness + (surf.z - .5)*.22, .03, 1.);
          #else
            roughnessFactor = surf.z;
          #endif
        #endif`)
      .replace('#include <normal_fragment_maps>', /* glsl */`#ifdef USE_NORMALMAP
          vec3 mapN = vec3((surf.xy*2. - 1.)*normalScale, 0.); mapN.z = sqrt(max(.02, 1. - dot(mapN.xy, mapN.xy))); normal = normalize(tbn*mapN);
        #endif`)
      .replace('#include <emissivemap_fragment>', '#if defined(GLOW_MAP) && defined(USE_MAP)\n totalEmissiveRadiance *= paint.rgb*paint.a;\n#endif')
      .replace('#include <envmap_physical_pars_fragment>', T.ShaderChunk.envmap_physical_pars_fragment.replace('envMapRotation * reflectVec', 'envMapRotation * throughRoom(reflectVec)'))
      .replace('#include <lights_fragment_maps>', /* glsl */`
        float seen = 1.; vec3 worldN = inverseTransformDirection(normal, viewMatrix);
        #if defined(USE_LIGHTMAP) && defined(BAKED)
          vec3 baked = texture2D(lightMap, vLightMapUv).rgb; vec4 bd = texture2D(uDirMap, vLightMapUv); vec3 D = bd.w > 1e-6 ? bd.xyz/bd.w : vec3(0.); float dl = length(D);
          vec3 worldG = inverseTransformDirection(nonPerturbedNormal, viewMatrix); vec3 Dh = D/max(dl, 1e-4);
          float bump = mix(1., clamp(max(dot(worldN, Dh), 0.)/max(dot(worldG, Dh), .18), 0., 2.2), dl*.85);
          irradiance += baked*bump*uGi + uFill; float bl = dot(baked, vec3(.2126,.7152,.0722));
          seen = mix(1., clamp(bl/max(uMeanE, 1e-4)*1.6, 0., 1.), smoothstep(.06, .4, material.roughness)*.9);
          // Baked lamps have no real-time light, so their highlights are added here. How
          // much of the lamp reaches this point is read back from the baked light itself.
          for(int i=0;i<${SPEC};i++){ if(i >= uSpecN) break; vec3 l = uSpecPos[i].xyz - vRoomPos; float d2 = dot(l,l), d = sqrt(d2); l /= d; float cone = uSpecDir[i].w > -1.5 ? smoothstep(uSpecDir[i].w, mix(uSpecDir[i].w, 1., .4), dot(-l, uSpecDir[i].xyz)) : 1.; if(uSpecPos[i].w > .5) cone = max(dot(-l, uSpecDir[i].xyz), 0.);
            float cs = max(dot(worldN, l), 0.), cg = max(dot(worldG, l), 0.); vec3 c = uSpecCol[i].rgb*cone/max(d2, .01); float want = dot(c, vec3(.2126,.7152,.0722))*cg; if(want < 1e-5) continue;
            float vis = smoothstep(.25, .85, bl/want); float spread = min(.6, uSpecCol[i].w/d*.5); PhysicalMaterial soft = material; soft.roughness = clamp(material.roughness + spread, .05, 1.); float norm = pow2(pow2(material.roughness)/max(pow2(soft.roughness),1e-4)); norm = mix(norm, 1., .35);
            vec3 vl = normalize((viewMatrix*vec4(l,0.)).xyz); reflectedLight.directSpecular += c*cs*vis*norm*BRDF_GGX(vl, geometryViewDir, geometryNormal, soft); }
        #else
          irradiance += uFill + vec3(uMeanE*.8);
        #endif
        #if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
          radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness)*seen*uReflect;
          #ifdef USE_CLEARCOAT
            clearcoatRadiance += getIBLRadiance(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness)*uReflect*mix(seen,1.,.4);
          #endif
        #endif
        `)
    if (glass) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', /* glsl */`
        // Clear glass adds reflections and hardly dims what is behind it; frosted or deep glass also shows its own colour.
        float body = max(smoothstep(.15, .6, roughnessFactor), smoothstep(.15, .5, opacity)*.6);
        gl_FragColor = vec4(totalDiffuse*diffuseColor.a*body + totalSpecular + totalEmissiveRadiance, diffuseColor.a*mix(.3, 1., body));`).replace('#include <premultiplied_alpha_fragment>', '')
  }
  m.customProgramCacheKey = () => 'room:' + flags.join()
  return m
}
