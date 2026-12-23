//! The renderer, as WebAssembly. It imports one thing only: the memory it
//! shares with its own worker threads. It cannot open files or use a network.
//!
//! The host fills numbered inputs, then runs jobs. A job is a number of equal
//! pieces; every thread calls `work()` and takes pieces until none are left.
mod bake; mod bvh; mod cache; mod effects; mod math; mod post; mod scene; mod sky; mod texture; mod trace;
use bake::Bake; use math::*; use post::*; use scene::Scene; use std::{mem::take, sync::atomic::{AtomicUsize, Ordering::*}}; use texture::*;

struct Tex { size: usize, over: usize, aspect: f32, strength: f32, from: usize, to: usize }
#[derive(Default)]
struct State {
    input: Vec<Vec<u32>>, params: Vec<f32>, job: u32, arg: f32, n: usize,
    plan: Vec<Tex>, tex: Vec<Texture>, scene: Option<Scene>, amb: V3,
    diffuse: Vec<V3>, gloss: Vec<V3>, direct: Vec<V3>, depth: Vec<f32>, second: Vec<f32>,
    /// Running averages, kept small: albedo, and normal with roughness.
    albedo: Vec<[u16; 4]>, facing: Vec<[i16; 4]>,
    /// Rays each pixel has had, and whether it is clean enough to leave alone.
    count: Vec<u16>, rest: Vec<bool>,
    temp: Vec<(V3, V3)>, var: Vec<f32>, pic: Option<Pic>, glow: Option<Pic>, soft: Option<Pic>, out: Vec<[u8; 4]>,
    /// Set when surfaces are lit for a viewer instead of taking a picture.
    bake: Option<Bake>, passes: u16,
}
static mut STATE: Option<State> = None;
static NEXT: AtomicUsize = AtomicUsize::new(0);
/// Threads only ever write their own rows while a job runs; the host starts the next job after all of them are done.
#[allow(static_mut_refs)]
fn state() -> &'static mut State { unsafe { STATE.get_or_insert_with(State::default) } }
fn floats(v: &[u32]) -> &[f32] { unsafe { std::slice::from_raw_parts(v.as_ptr() as *const f32, v.len()) } }
fn own_floats(v: Vec<u32>) -> Vec<f32> { let mut v = std::mem::ManuallyDrop::new(v); unsafe { Vec::from_raw_parts(v.as_mut_ptr() as *mut f32, v.len(), v.capacity()) } }

/// Room for a thread's own stack.
#[no_mangle] pub extern "C" fn reserve(bytes: usize) -> *mut u8 { let mut v = vec![0u128; bytes / 16 + 1]; let p = v.as_mut_ptr() as *mut u8; std::mem::forget(v); p }
/// Inputs: 0 params, 1 positions, 2 normals, 3 uv, 4 indices, 5 material of each triangle, 6 materials, 7 lamps, 8 portals,
/// 9 texture list, 10 texture layers, 11 picture list, 12 picture bytes, 13 volumes, 14 particle systems, 15 particle ids, 16 lift of each corner,
/// 17 place of each corner in the lightmap; without it a picture is taken.
#[no_mangle] pub extern "C" fn input(slot: usize, words: usize) -> *mut u32 { let s = state(); if s.input.len() < 18 { s.input.resize_with(18, Vec::new) } s.input[slot] = vec![0; words]; s.input[slot].as_mut_ptr() }
/// Reads the texture list and reserves room for the pictures.
#[no_mangle] pub extern "C" fn plan() -> usize {
    let s = state(); s.params = own_floats(take(&mut s.input[0])); s.plan = floats(&s.input[9]).chunks_exact(6).map(|t| Tex { size: t[0] as usize, over: t[1] as usize, aspect: t[2], strength: t[3], from: t[4] as usize, to: t[5] as usize }).collect(); s.tex = s.plan.iter().map(|t| Texture::empty(t.size)).collect(); s.plan.iter().map(|t| t.size).sum()
}
#[no_mangle] pub extern "C" fn build() -> usize {
    let s = state(); for t in &mut s.tex { t.finish() } for k in 9..13 { s.input[k] = vec![] } let mats = take(&mut s.input[5]).into_iter().map(|m| m as u16).collect();
    let scene = Scene::new(own_floats(take(&mut s.input[1])), own_floats(take(&mut s.input[2])), own_floats(take(&mut s.input[3])), own_floats(take(&mut s.input[16])), take(&mut s.input[4]), mats, floats(&s.input[6]), floats(&s.input[7]), floats(&s.input[8]), take(&mut s.tex), &s.params);
    let n = scene.w * scene.h; let uv = take(&mut s.input[17]);
    if !uv.is_empty() { let k = Bake::new(&scene, floats(&uv), scene.w, s.params[90]); drop(uv); s.diffuse = vec![ZERO; n]; s.gloss = vec![ZERO; n]; s.second = vec![0.; n]; s.count = vec![0; n]; s.rest = vec![false; n]; s.bake = Some(k); let t = scene.tri_mat.len(); s.scene = Some(scene); return t }
    s.diffuse = vec![ZERO; n]; s.albedo = vec![[0; 4]; n]; s.gloss = vec![ZERO; n]; s.direct = vec![ZERO; n]; s.facing = vec![[0; 4]; n]; s.depth = vec![0.; n]; s.second = vec![0.; n]; s.count = vec![0; n]; s.rest = vec![false; n];
    s.amb = scene.average(3) * 0.45 + scene.fill; let t = scene.tri_mat.len(); s.scene = Some(scene); t
}
/// Jobs: 0 paint textures, 1 one more ray per pixel, 2 prepare cleaning, 3 clean (arg = step), 4 put together, 5 develop,
/// 6 leave clean pixels alone (arg = noise that is good enough). For lightmaps: 7 one more ray, 8 average, 9 clean (arg = step), 10 pack.
#[no_mangle] pub extern "C" fn start(job: u32, arg: f32) -> usize {
    let s = state(); s.job = job; s.arg = arg; let h = s.scene.as_ref().map_or(0, |c| c.h); let n = h * s.scene.as_ref().map_or(0, |c| c.w);
    match job {
        2 => { s.scene.as_mut().unwrap().strip(); s.temp = vec![(ZERO, ZERO); n]; s.var = vec![0.; n]; s.rest = vec![] }
        3 => for (i, t) in s.temp.iter().enumerate() { s.diffuse[i] = t.0; s.gloss[i] = t.1 }
        4 => { for (i, t) in s.temp.iter().enumerate() { s.diffuse[i] = t.0; s.gloss[i] = t.1 } s.temp = vec![]; let c = s.scene.as_ref().unwrap(); s.pic = Some(Pic::new(c.w, c.h)) }
        5 => { s.diffuse = vec![]; s.gloss = vec![]; let g = &s.params[72..]; s.glow = if g[6] > 0. { Some(bloom(s.pic.as_ref().unwrap(), g[8] / g[0], g[7])) } else { None }; s.soft = if g[11] > 0. || g[12] > 0. { Some(soften(s.pic.as_ref().unwrap())) } else { None }; s.out = vec![[0; 4]; n] }
        7 => s.passes += 1,
        8 => { s.temp = vec![(ZERO, ZERO); n]; s.second = vec![]; s.rest = vec![] }
        9 | 10 => { for (i, t) in s.temp.iter().enumerate() { s.diffuse[i] = t.0; s.gloss[i] = t.1 } if job == 10 { s.temp = vec![]; s.out = vec![[0; 4]; n * 2] } }
        _ => {}
    }
    s.n = if job == 0 { s.plan.iter().map(|t| t.size).sum() } else { h }; NEXT.store(0, SeqCst); s.n
}
#[no_mangle] pub extern "C" fn output() -> *const u8 { state().out.as_ptr() as *const u8 }
/// Average relative noise left in the picture, and the share of it still being worked on.
#[no_mangle] pub extern "C" fn noise() -> f32 { let s = state(); let mut t = 0.; for i in 0..s.second.len() { t += spread(s, i).sqrt() } t / s.second.len().max(1) as f32 }
#[no_mangle] pub extern "C" fn busy() -> f32 { let s = state(); s.rest.iter().filter(|r| !**r).count() as f32 / s.rest.len().max(1) as f32 }
/// Squared error of a pixel's average as it shows in the picture (0-1): the variance times the squared slope of a simple tone curve.
fn spread(s: &State, i: usize) -> f32 { let k = s.count[i].max(1) as f32; let (m, e) = if s.bake.is_some() { (s.diffuse[i].lum() / k, s.params[72] * 0.16) } else { ((s.diffuse[i] + s.gloss[i]).lum() / k, s.params[72]) }; let q = 1. / (1. + m * e); let d = e * q * q * (m * e * q + 0.01).powf(-0.545) / 2.2; (s.second[i] / k - m * m).max(0.) / (k - 1.).max(1.) * d * d }
/// A pixel may rest when its surroundings are clean too: a few lucky rays do not prove much.
fn settle(s: &mut State, y: usize) {
    let (w, h) = { let c = s.scene.as_ref().unwrap(); (c.w, c.h) }; let (a, b) = (y.saturating_sub(3), (y + 4).min(h)); let col = |x: usize| { let mut t = 0.; for j in a..b { t += spread(s, j * w + x) } t };
    let limit = s.arg * s.arg; let mut row = Vec::with_capacity(w); let mut sum = 0.; for x in 0..3.min(w) { sum += col(x) }
    for x in 0..w { if x + 3 < w { sum += col(x + 3) } if x > 3 { sum -= col(x - 4) } let n = ((x + 4).min(w) - x.saturating_sub(3)) * (b - a); row.push(sum / (n as f32) < limit) }
    s.rest[y * w..(y + 1) * w].copy_from_slice(&row)
}
#[no_mangle] pub extern "C" fn work() -> usize {
    let mut done = 0; loop { let s = state(); let i = NEXT.fetch_add(1, Relaxed); if i >= s.n { return done } done += 1; match s.job { 0 => paint(s, i), 1 => trace(s, i), 2 => prepare(s, i), 3 => clean(s, i), 4 => combine(s, i), 6 => settle(s, i), 7 => bake::row(s, i), 8 => bake::gather(s, i), 9 => bake::clean(s, i), 10 => bake::pack(s, i), _ => { let p = s.pic.as_ref().unwrap(); for x in 0..p.w { s.out[(p.h - 1 - i) * p.w + x] = develop(p.px[i * p.w + x], &s.glow, &s.soft, x, i, p.w, p.h, &s.params[72..]) } } } }
}
fn paint(s: &mut State, mut i: usize) {
    let mut k = 0; while i >= s.plan[k].size { i -= s.plan[k].size; k += 1 } let t = &s.plan[k]; let raw = unsafe { std::slice::from_raw_parts(s.input[12].as_ptr() as *const u8, s.input[12].len() * 4) };
    let images: Vec<Image> = floats(&s.input[11]).chunks_exact(3).map(|p| { let (w, h, o) = (p[0] as usize, p[1] as usize, p[2] as usize * 4); Image { w, h, px: &raw[o..o + w * h * 4] } }).collect(); let to = &s.tex[k];
    to.row(i, t.over, &floats(&s.input[10])[t.from * LAYER..t.to * LAYER], &images, t.aspect, t.strength, (to.color[0].as_ptr() as *mut _, to.surf[0].as_ptr() as *mut _))
}
fn colour(a: [u16; 4]) -> V3 { v3(a[0] as f32, a[1] as f32, a[2] as f32) / 65535. }
const R2: [f32; 6] = [0.7548776662, 0.5698402910, 0.8191725134, 0.6710436067, 0.5497004779, 0.4503];
fn trace(s: &mut State, y: usize) {
    let c = s.scene.as_ref().unwrap();
    for x in 0..c.w {
        let i = y * c.w + x; if s.rest[i] { continue } let f = s.count[i] as u32; s.count[i] += 1; let at = |k: usize, o: f32| fract(o + f as f32 * R2[k]); let mut r = Rng::new(x as u32, y as u32, f + 11); let (a, b, _) = scramble3(x as u32, y as u32, 7); let o = |v: u32, s: u32| ((v >> s) & 65535) as f32 / 65536.;
        let (jx, jy) = (at(0, o(a, 0)), at(1, o(a, 16))); let q = c.seen((x as f32 + jx) / c.w as f32, (y as f32 + jy) / c.h as f32, (r.next(), r.next()), (at(3, o(b, 0)), at(4, o(b, 16))), &mut r);
        s.diffuse[i] += q.diffuse; let t = 1. / (f + 1) as f32; let c = [q.albedo.x, q.albedo.y, q.albedo.z]; for j in 0..3 { let a = &mut s.albedo[i][j]; *a = (*a as f32 + (sat(c[j]) * 65535. - *a as f32) * t + r.next()) as u16 } let c = [q.n.x, q.n.y, q.n.z, q.rough]; for j in 0..4 { let a = &mut s.facing[i][j]; *a = (*a as f32 + (c[j] * 32000. - *a as f32) * t).round() as i16 } s.gloss[i] += q.gloss; s.direct[i] += q.direct; s.depth[i] = if f == 0 { q.depth } else { s.depth[i].min(q.depth) }; let l = (q.diffuse + q.gloss).lum(); s.second[i] += l * l
    }
}
/// Splits light from colour, so cleaning blurs the light but not the pattern of the wood.
fn prepare(s: &mut State, y: usize) {
    let w = s.scene.as_ref().unwrap().w;
    for i in y * w..(y + 1) * w { let k = s.count[i].max(1) as f32; let a = colour(s.albedo[i]); let d = s.diffuse[i] / k; let m = (s.diffuse[i] + s.gloss[i]).lum() / k; s.var[i] = (s.second[i] / k - m * m).max(0.) / (k - 1.).max(1.); s.temp[i] = (d / (a + 0.003), s.gloss[i] / k) }
}
fn clean(s: &mut State, y: usize) {
    let c = s.scene.as_ref().unwrap(); let (w, h) = (c.w, c.h); let step = s.arg as i32; let face = |i: usize| { let n = s.facing[i]; (v3(n[0] as f32, n[1] as f32, n[2] as f32).unit(), n[3] as f32 / 32000.) };
    for x in 0..w {
        let i = y * w + x; let (d0, g0, z0, (n0, r0), a0) = (s.diffuse[i], s.gloss[i], s.depth[i], face(i), colour(s.albedo[i])); if a0.top() <= 0. && g0.top() <= 0. { s.temp[i] = (d0, g0); continue }
        // Noise measured around this pixel decides how different a neighbour may be.
        let (mut v, mut vn) = (0., 0.); for j in -1i32..=1 { for q in -1i32..=1 { let (a, b) = (x as i32 + q, y as i32 + j); if a >= 0 && b >= 0 && a < w as i32 && b < h as i32 { v += s.var[b as usize * w + a as usize]; vn += 1. } } } let sd = (v / vn).sqrt() / step as f32; let al = a0.lum() + 0.003;
        let (sl, sg) = (sd / al * 4. + d0.lum() * 0.03 + 1e-4, sd * 3. + g0.lum() * 0.04 + 1e-4); let (l0, m0) = (d0.lum(), g0.lum()); let tight = 0.35 + r0 * 6.; let dz = z0 * c.pixel * step as f32; let (mut sum, mut wd, mut gs, mut wg) = (ZERO, 0f32, ZERO, 0f32);
        for j in -2i32..=2 { for q in -2i32..=2 {
            let (a, b) = (x as i32 + q * step, y as i32 + j * step); if a < 0 || b < 0 || a >= w as i32 || b >= h as i32 { continue } let o = b as usize * w + a as usize; let e = [0.375, 0.25, 0.0625]; let base = e[q.unsigned_abs() as usize] * e[j.unsigned_abs() as usize];
            let zz = (s.depth[o] - z0).abs() / (dz * 6. + 1e-4); let (n1, r1) = face(o); let nn = n0.dot(n1).max(0.).powi(48); let g = base * nn * (-zz).exp(); if g < 1e-5 { continue }
            let p = g * (-(s.diffuse[o].lum() - l0).abs() / sl).exp(); sum += s.diffuse[o] * p; wd += p; let far = ((q * q + j * j) as f32).sqrt() * step as f32 / tight.max(0.1); let p = g * (-(s.gloss[o].lum() - m0).abs() / sg - far * 0.35 - (r1 - r0).abs() * 12.).exp(); gs += s.gloss[o] * p; wg += p
        } }
        s.temp[i] = (if wd > 0. { sum / wd } else { d0 }, if wg > 0. { gs / wg } else { g0 })
    }
}
fn combine(s: &mut State, y: usize) {
    let c = s.scene.as_ref().unwrap(); let time = s.params[70]; let depth = &s.depth; let out = &mut s.pic.as_mut().unwrap().px[y * c.w..(y + 1) * c.w];
    for x in 0..c.w { let i = y * c.w + x; let a = colour(s.albedo[i]); let mut q = s.diffuse[i] * (a + 0.003) + s.gloss[i] + s.direct[i] / s.count[i].max(1) as f32; if s.input[13].len() > 0 { let (v, t) = c.volumes(floats(&s.input[13]), x, y, depth[i], time, s.amb); q = q * t + v } out[x] = q }
    let ids = floats(&s.input[15]); let mut from = 0; let row = std::cell::RefCell::new(out);
    for l in floats(&s.input[14]).chunks_exact(effects::PARTICLES + 1) { let n = l[effects::PARTICLES] as usize * 4; c.particles(l, &ids[from..from + n], y, y + 1, |i| depth[i], time, s.amb, |i, col, a| { let mut r = row.borrow_mut(); let p = &mut r[i - y * c.w]; *p = *p * (1. - a) + col }); from += n }
}
