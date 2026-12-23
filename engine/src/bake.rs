//! Light for every surface at once, kept in one square picture (a lightmap), so
//! a browser can show the room without following light itself.
use crate::{bvh::*, math::*, scene::*, State};
const PI: f32 = std::f32::consts::PI;
const BACK: u32 = 1 << 31;
const NONE: u32 = u32::MAX;

/// The spot of the room a texel stands for: triangle (and side), and where on it.
#[derive(Clone, Copy)]
pub struct Texel { tri: u32, b: u16, c: u16 }
/// Direct sunlight is left out: the viewer draws it with a moving-sharp shadow of its own.
#[derive(Default)]
pub struct Bake {
    pub size: usize, pub texels: Vec<Texel>, pub way: Vec<f32>, /** Rays that started inside another object. */ pub bad: Vec<u16>, pub density: f32,
}
impl Bake {
    /// `uv`: four numbers for every corner, front place then back place, negative when it has none.
    pub fn new(scene: &Scene, uv: &[f32], size: usize, density: f32) -> Bake {
        let n = size * size; let mut texels = vec![Texel { tri: NONE, b: 0, c: 0 }; n]; let mut near = vec![f32::MAX; n]; let s = size as f32;
        for t in 0..scene.tri_mat.len() { for side in 0..2 {
            let p = |k: usize| { let i = scene.idx[t * 3 + k] as usize * 4 + side * 2; (uv[i] * s - 0.5, uv[i + 1] * s - 0.5, uv[i] >= 0.) }; let (p0, p1, p2) = (p(0), p(1), p(2)); if !(p0.2 && p1.2 && p2.2) { continue }
            let det = (p1.0 - p0.0) * (p2.1 - p0.1) - (p2.0 - p0.0) * (p1.1 - p0.1); if det.abs() < 1e-9 { continue }
            let span = |a: f32, b: f32, c: f32| ((a.min(b).min(c) - 0.6).ceil().max(0.) as usize, ((a.max(b).max(c) + 0.6).floor() as usize).min(size - 1)); let ((x0, x1), (y0, y1)) = (span(p0.0, p1.0, p2.0), span(p0.1, p1.1, p2.1));
            for y in y0..=y1 { for x in x0..=x1 {
                let (fx, fy) = (x as f32 - p0.0, y as f32 - p0.1); let b = (fx * (p2.1 - p0.1) - (p2.0 - p0.0) * fy) / det; let c = ((p1.0 - p0.0) * fy - fx * (p1.1 - p0.1)) / det;
                // Texels the triangle only grazes take its nearest point, unless another triangle covers them better.
                let (qb, qc) = { let (b, c) = (b.max(0.), c.max(0.)); let k = b + c; if k > 1. { (b / k, c / k) } else { (b, c) } }; let (ex, ey) = (p0.0 + (p1.0 - p0.0) * qb + (p2.0 - p0.0) * qc - x as f32, p0.1 + (p1.1 - p0.1) * qb + (p2.1 - p0.1) * qc - y as f32); let far = ex * ex + ey * ey;
                let i = y * size + x; if far < 0.6 && far < near[i] { near[i] = far; texels[i] = Texel { tri: t as u32 | if side == 1 { BACK } else { 0 }, b: (qb * 65535.) as u16, c: (qc * 65535.) as u16 } }
            } }
        } }
        Bake { size, texels, way: vec![0.; n], bad: vec![0; n], density }
    }
    /// Position, normal of the shape, smooth normal.
    pub fn place(&self, s: &Scene, i: usize) -> Option<(V3, V3, V3)> {
        let q = self.texels[i]; if q.tri == NONE { return None } let back = q.tri & BACK != 0; let t = (q.tri & !BACK) as usize * 3; let (b, c) = (q.b as f32 / 65535., q.c as f32 / 65535.); let a = (1. - b - c).max(0.);
        let k = [s.idx[t] as usize, s.idx[t + 1] as usize, s.idx[t + 2] as usize]; let p = k.map(|i| V3::at(&s.pos, i * 3)); let m = k.map(|i| V3::at(&s.nor, i * 3)); let mut n = (m[0] * a + m[1] * b + m[2] * c).unit(); let mut g = (p[1] - p[0]).cross(p[2] - p[0]).unit(); if g.dot(n) < 0. { g = -g }
        let mut at = p[0] * a + p[1] * b + p[2] * c; if back { n = -n; g = -g } else { at += n * (s.lift[k[0]] * a + s.lift[k[1]] * b + s.lift[k[2]] * c) } Some((at, g, n))
    }
}
const R2: [f32; 2] = [0.7548776662, 0.5698402910];
/// One more ray for every texel of a row.
pub fn row(s: &mut State, y: usize) {
    let c = s.scene.as_ref().unwrap(); let k = s.bake.as_mut().unwrap(); let w = k.size;
    for x in 0..w {
        let i = y * w + x; if s.rest[i] { continue } let Some((p, g, n)) = k.place(c, i) else { s.rest[i] = true; continue }; let f = s.count[i] as u32; s.count[i] += 1; let p = p + g * 6e-4;
        let mut r = Rng::new(x as u32, y as u32, f + 11); let (a, _, _) = scramble3(x as u32, y as u32, 7); let u = |k: usize, sh: u32| fract(((a >> sh) & 65535) as f32 / 65536. + f as f32 * R2[k]);
        let fit = |v: V3, m: f32| { let q = v.lum(); if !v.ok() { ZERO } else if q > m { v * (m / q) } else { v } };
        let a = c.direct(p, n, &mut r, 6, false); let d = hemi(n, u(0, 0), u(1, 16)); let around = c.around(p, n, d, c.bounces, &mut r, 0.02); if around.1 { k.bad[i] += 1 }
        let (e, q) = (fit(a.e, 400.), fit(around.0, 400.)); let l = q.lum(); s.diffuse[i] += e + q; if a.way.ok() { s.gloss[i] += a.way + d * l; k.way[i] += a.e.lum() + l } let t = (e + q).lum(); s.second[i] += t * t
    }
}
/// Averages, with places inside other objects marked by negative light.
pub fn gather(s: &mut State, y: usize) {
    let k = s.bake.as_ref().unwrap(); let w = k.size;
    for i in y * w..(y + 1) * w { let n = s.count[i]; s.temp[i] = if n == 0 || k.bad[i] * 4 > n { (all(-1.), ZERO) } else { (s.diffuse[i] / n as f32, if k.way[i] > 0. { s.gloss[i] / k.way[i] } else { ZERO }) } }
}
/// One cleaning step. 0: fill holes from their neighbours, -1: tame lone bright texels, 1 and up: blur over that distance where light is alike.
pub fn clean(s: &mut State, y: usize) {
    let c = s.scene.as_ref().unwrap(); let k = s.bake.as_ref().unwrap(); let w = k.size as i32; let step = s.arg as i32; let unit = 1. / k.density; let sigma = 0.12 + 2.2 / (s.passes.max(1) as f32).sqrt();
    for x in 0..w {
        let i = (y as i32 * w + x) as usize; let (l, d) = (s.diffuse[i], s.gloss[i]); let near = |r: i32, st: i32| (-r..=r).flat_map(move |j| (-r..=r).map(move |q| (q, j))).filter_map(move |(q, j)| { let (a, b) = (x + q * st, y as i32 + j * st); if a < 0 || b < 0 || a >= w || b >= w { None } else { Some((q, j, (b * w + a) as usize)) } });
        if step == 0 { // holes and the gaps between surfaces borrow light, so filtering in the viewer never meets black
            s.temp[i] = if l.x >= 0. { (l, d) } else { let (mut a, mut b, mut t) = (ZERO, ZERO, 0f32); for (q, j, o) in near(1, 1) { if s.diffuse[o].x >= 0. { let v = if q == 0 || j == 0 { 1. } else { 0.5 }; a += s.diffuse[o] * v; b += s.gloss[o] * v; t += v } } if t > 0. { (a / t, b / t) } else { (l, d) } }; continue
        }
        let Some((p0, _, n0)) = (if l.x >= 0. { k.place(c, i) } else { None }) else { s.temp[i] = (l, d); continue };
        if step < 0 {
            let (mut m, mut t, mut hi) = (ZERO, 0f32, 0); let l0 = l.lum(); for (q, j, o) in near(2, 1) { if (q == 0 && j == 0) || s.diffuse[o].x < 0. { continue } let Some((p, _, n)) = k.place(c, o) else { continue }; if (p - p0).len() > unit * 5. || n.dot(n0) < 0.8 { continue } let v = s.diffuse[o]; let u = v.lum(); let e = 1. / (0.02 + u); m += v * e; t += e; if u > l0 * 0.6 { hi += 1 } }
            let top = if t > 0. { (m / t).lum() * 1.35 + 0.004 } else { 1e9 }; s.temp[i] = (if l0 > top && hi < 5 { l * (top / l0) } else { l }, d); continue
        }
        let (mut a, mut b, mut t) = (ZERO, ZERO, 0f32); let l0 = l.lum(); let reach = unit * step as f32 * 3.2;
        for (q, j, o) in near(2, step) { let v = s.diffuse[o]; if v.x < 0. { continue } let Some((p, _, n)) = k.place(c, o) else { continue }; if (p - p0).len() > reach { continue } let dl = (v.lum() - l0).abs() / (l0 + 0.015); let e = (-((q * q + j * j) as f32) * 0.35 - dl * dl / (sigma * sigma)).exp() * n.dot(n0).max(0.).powi(24); a += v * e; b += s.gloss[o] * e; t += e }
        s.temp[i] = if t > 1e-6 { (a / t, b / t) } else { (l, d) }
    }
}
/// Eight-bit numbers for the viewer: colour with a shared multiplier, then the main direction of the light.
pub fn pack(s: &mut State, y: usize) {
    let w = s.bake.as_ref().unwrap().size; let n = w * w;
    for i in y * w..(y + 1) * w {
        let l = s.diffuse[i].max(ZERO); let c = v3((l.x / 64.).sqrt(), (l.y / 64.).sqrt(), (l.z / 64.).sqrt()); let m = (clamp(c.top(), 1e-4, 1.) * 255.).ceil() / 255.; let q = |x: f32| (sat(x) * 255. + 0.5) as u8; s.out[i] = [q(c.x / m), q(c.y / m), q(c.z / m), q(m)];
        // Direction only bends light over bumps, so 6 bits are plenty and pack far smaller.
        let six = |x: f32| { let v = q(x * 0.5 + 0.5); (v & 252) | (v >> 6) }; let d = s.gloss[i]; s.out[n + i] = [six(d.x), six(d.y), six(d.z), 255]
    }
}
impl Scene {
    /// Light from one direction as irradiance, and whether the ray met the inside of something solid.
    pub fn around(&self, p: V3, n: V3, d: V3, left: u32, r: &mut Rng, width: f32) -> (V3, bool) {
        let pb = n.dot(d).max(1e-4) / PI;
        let l = match self.hit(p, d, LIGHT) { None => { let w = if self.portals.is_empty() { 1. } else { pb / (pb + self.portal_pdf(p, d)) }; self.dome.at(d) * (self.bounce * w) } Some(s) => { if s.back && self.mats[s.mat as usize].flags & TWO_SIDED == 0 { return (ZERO, true) } let w = width + s.t * 0.3; self.leaving(&s, d, Some(pb), left, r, w) } };
        let k = l.lum(); (if !l.ok() { ZERO } else if k > 24. { l * (24. / k) * PI } else { l * PI }, false)
    }
}
