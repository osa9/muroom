//! Lens and film: glow around bright things, tone curve, colour grading, grain.
use crate::math::*;

pub struct Pic { pub w: usize, pub h: usize, pub px: Vec<V3> }
impl Pic {
    pub fn new(w: usize, h: usize) -> Pic { Pic { w, h, px: vec![ZERO; w * h] } }
    fn at(&self, u: f32, v: f32) -> V3 {
        let (x, y) = (u * self.w as f32 - 0.5, v * self.h as f32 - 0.5); let (ix, iy) = (x.floor(), y.floor()); let (fx, fy) = (x - ix, y - iy); let c = |i: i32, n: usize| i.clamp(0, n as i32 - 1) as usize;
        let p = |i: i32, j: i32| self.px[c(iy as i32 + j, self.h) * self.w + c(ix as i32 + i, self.w)]; mix3(mix3(p(0, 0), p(1, 0), fx), mix3(p(0, 1), p(1, 1), fx), fy)
    }
    /// Half the size; the first step keeps only what is bright enough to glow.
    fn down(&self, bright: Option<f32>) -> Pic {
        let mut o = Pic::new((self.w >> 1).max(2), (self.h >> 1).max(2)); let (px, py) = (1. / self.w as f32, 1. / self.h as f32);
        for y in 0..o.h { for x in 0..o.w {
            let (u, v) = ((x as f32 + 0.5) / o.w as f32, (y as f32 + 0.5) / o.h as f32); let s = |a: f32, b: f32| { let mut c = self.at(u + a * px, v + b * py).min(all(60.)); if let Some(th) = bright { let l = c.top(); c = c * (smooth(th * 0.55, th * 1.6, l) / (1. + l * 0.04)) } c };
            let a = s(0., 0.) * 4. + s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.); let b = s(2., 0.) + s(-2., 0.) + s(0., 2.) + s(0., -2.); o.px[y * o.w + x] = a / 8. * 0.7 + b / 4. * 0.3
        } } o
    }
}
pub fn bloom(main: &Pic, threshold: f32, radius: f32) -> Pic {
    let mut c = vec![main.down(Some(threshold))]; for _ in 1..6 { let n = c.last().unwrap().down(None); c.push(n) }
    for i in (1..6).rev() { let (a, b) = c.split_at_mut(i); let (to, s) = (&mut a[i - 1], &b[0]); let (px, py) = (1. / s.w as f32, 1. / s.h as f32); let k = (0.35 + radius * 0.75) / 16.;
        for y in 0..to.h { for x in 0..to.w { let (u, v) = ((x as f32 + 0.5) / to.w as f32, (y as f32 + 0.5) / to.h as f32); let mut q = ZERO; for j in -1i32..=1 { for i in -1i32..=1 { q += s.at(u + i as f32 * px, v + j as f32 * py) * ((2 - i.abs()) * (2 - j.abs())) as f32 } } to.px[y * to.w + x] += q * k } } }
    c.swap_remove(0)
}
/// The whole picture out of focus, for soft focus and white edges.
pub fn soften(main: &Pic) -> Pic {
    let mut c = vec![main.down(None)]; for _ in 1..6 { let n = c.last().unwrap().down(None); c.push(n) }
    for i in (1..6).rev() { let (a, b) = c.split_at_mut(i); let (to, s) = (&mut a[i - 1], &b[0]); for y in 0..to.h { for x in 0..to.w { let q = s.at((x as f32 + 0.5) / to.w as f32, (y as f32 + 0.5) / to.h as f32); let p = &mut to.px[y * to.w + x]; *p = mix3(*p, q, 0.62) } } }
    c.swap_remove(0)
}
fn m3(a: V3, b: V3, c: V3, v: V3) -> V3 { a * v.x + b * v.y + c * v.z }
fn agx(c: V3) -> V3 {
    let c = m3(v3(0.6274, 0.0691, 0.0164), v3(0.3293, 0.9195, 0.0880), v3(0.0433, 0.0113, 0.8956), c); let c = m3(v3(0.856627153, 0.137318973, 0.111898213), v3(0.0951212405, 0.761241991, 0.0767994186), v3(0.0482516061, 0.101439036, 0.811302368), c);
    let f = |x: f32| { let x = sat((x.max(1e-10).log2() + 12.47393) / (4.026069 + 12.47393)); let x2 = x * x; let x4 = x2 * x2; 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232 };
    let c = m3(v3(1.1271005818, -0.1413297635, -0.1413297635), v3(-0.1106066431, 1.1578237022, -0.1106066431), v3(-0.0164939387, -0.0164939387, 1.2519364066), v3(f(c.x), f(c.y), f(c.z))).pow(2.2);
    m3(v3(1.6605, -0.1246, -0.0182), v3(-0.5876, 1.1329, -0.1006), v3(-0.0728, -0.0083, 1.1187), c).max(ZERO).min(ONE)
}
fn aces(c: V3) -> V3 { let c = m3(v3(0.59719, 0.07600, 0.02840), v3(0.35458, 0.90834, 0.13383), v3(0.04823, 0.01566, 0.83777), c / 0.6); let c = (c * (c + 0.0245786) - 0.000090537) / (c * (c * 0.983729 + 0.4329510) + 0.238081); m3(v3(1.60475, -0.10208, -0.00327), v3(-0.53108, 1.10813, -0.07276), v3(-0.07367, -0.00605, 1.07602), c).max(ZERO).min(ONE) }
fn neutral(mut c: V3) -> V3 { let x = c.x.min(c.y).min(c.z); c = c - if x < 0.08 { x - 6.25 * x * x } else { 0.04 }; let p = c.top(); if p < 0.76 { return c } let d = 0.24; let q = 1. - d * d / (p + d - 0.76); c = c * (q / p); mix3(c, all(q), 1. - 1. / (0.15 * (p - q) + 1.)) }
/// g: exposure, tone curve, contrast, saturation, temperature, tint, bloom, (radius, threshold), vignette, grain, soft focus, white edges
pub fn develop(mut c: V3, glow: &Option<Pic>, soft: &Option<Pic>, x: usize, y: usize, w: usize, h: usize, g: &[f32]) -> [u8; 4] {
    let (u, v) = ((x as f32 + 0.5) / w as f32, (y as f32 + 0.5) / h as f32); if let Some(b) = glow { c += b.at(u, v) * (g[6] * 0.8) }
    let (ex, ey) = (u * 2. - 1., v * 2. - 1.); let reach = 1.02 - g[12] * 0.72; let edge = sat(g[12] * 3.) * 0.97 * smooth(reach, reach + 0.5, (ex.powi(4) + ey.powi(4)).sqrt().sqrt() * 0.55 + (ex * ex + ey * ey).sqrt() * 0.45);
    if let Some(b) = soft { let b = b.at(u, v); c = mix3(c, b, (g[11] * 0.6).max(sat(edge * 2.))) + b * (g[11] * 0.55) }
    let (qx, qy) = ((u - 0.5) * (w as f32 / h as f32).min(1.4), v - 0.5); c = c * (1. - g[9] * smooth(0.25, 1.05, (qx * qx + qy * qy).sqrt() * 1.35)); let (warm, tint) = (g[4], g[5]); c = c * v3((warm * 0.45 + tint * 0.12).exp2(), (-tint * 0.3).exp2(), (-warm * 0.55 + tint * 0.12).exp2()) * g[0];
    c = match g[1] as i32 { 0 => agx(c), 1 => aces(c), 2 => neutral(c), _ => c.max(ZERO).min(ONE) }; c = c.pow(1. / 2.2); let l = c.lum(); c = mix3(all(l), c, g[3]); c = mix3(c, c * c * (all(3.) - c * 2.), clamp((g[2] - 1.) * 1.6, -1., 1.)); if g[2] > 1.6 { c = ((c - 0.5) * (g[2] - 0.6) + 0.5).max(ZERO).min(ONE) }
    c = mix3(c, ONE, sat(g[11] * 0.1 + edge));
    let mut r = Rng::new(x as u32, y as u32, 5); c += (r.next() - 0.5) * (g[10] * 0.12 * (1. - l * 0.7) + 1. / 255.); let b = |x: f32| (sat(x) * 255. + 0.5) as u8; [b(c.x), b(c.y), b(c.z), 255]
}
