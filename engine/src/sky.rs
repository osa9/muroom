//! The world outside: what is seen in a direction. Same formulas as the site.
use crate::math::*;

#[derive(Clone, Copy, Default)]
pub struct Sky {
    pub top: V3, pub horizon: V3, pub ground: V3, pub glow: V3, pub sun_color: V3, pub sun: V3, pub back: V3,
    pub intensity: f32, pub glow_k: f32, pub clouds: f32, pub stars: f32, pub moon: f32, pub aurora: f32, pub backdrop: i32, pub lights: f32, pub height: f32, pub sun_k: f32, pub seed: f32,
}
fn h(p: V3) -> f32 { let mut p = v3(fract(p.x * 0.1031), fract(p.y * 0.1030), fract(p.z * 0.0973)); let k = p.dot(v3(p.y, p.x, p.z) + 33.33); p += k; fract((p.x + p.y) * p.z) }
fn sn(x: f32, y: f32) -> f32 { let (ix, iy) = (x.floor(), y.floor()); let (fx, fy) = (x - ix, y - iy); let (fx, fy) = (fx * fx * (3. - 2. * fx), fy * fy * (3. - 2. * fy)); mix(mix(h(v3(ix, iy, 1.)), h(v3(ix + 1., iy, 1.)), fx), mix(h(v3(ix, iy + 1., 1.)), h(v3(ix + 1., iy + 1., 1.)), fx), fy) }
fn sf(mut x: f32, mut y: f32) -> f32 { let (mut s, mut a) = (0., 0.5); for _ in 0..5 { s += a * sn(x, y); x = x * 2.03 + 17.; y = y * 2.03 + 17.; a *= 0.5 } s }
fn ridge(a: f32, k: f32, s: f32) -> f32 { let (mut f, mut m, mut q) = (0., 0.5, k); for _ in 0..5 { f += m * sn(a.cos() * q + s, a.sin() * q + s * 1.7); q *= 2.1; m *= 0.5 } f }

impl Sky {
    pub fn look(&self, mut d: V3, sun: bool) -> V3 {
        if self.backdrop == 0 && self.stars > 0.95 { d.y = d.y.abs() } // open space has no ground
        let el = clamp(d.y, -1., 1.).asin(); let az = d.x.atan2(-d.z); let up = sat(d.y);
        let mut c = mix3(self.horizon, self.top, up.powf(0.55)); let s = d.dot(self.sun).max(0.);
        c += self.glow * (self.glow_k * (s.powi(6) * 0.6 + (-el.abs() * 7.).exp() * (0.35 + 0.65 * s * s)));
        if self.stars > 0. && d.y > -0.05 {
            let q = d * 150.; let i = v3(q.x.floor(), q.y.floor(), q.z.floor()); if h(i) > 0.985 { let o = i + 0.3 + v3(h(i + 3.), h(i + 5.), h(i + 7.)) * 0.4; let r = (q - o).len(); let b = h(i + 11.).powi(6) * 7. + 0.5; c += mix3(v3(0.7, 0.8, 1.), v3(1., 0.85, 0.7), h(i + 13.)) * (b * smooth(0.34, 0., r) * self.stars * smooth(-0.02, 0.2, d.y)) }
            c += v3(0.35, 0.4, 0.7) * (0.10 * self.stars * sf(d.x * 3. + d.y * 4., d.z * 3.).powi(3))
        }
        if self.aurora > 0. && d.y > 0. { let (px, py) = (d.x / (d.y + 0.25), d.z / (d.y + 0.25)); let w = sf(px * 1.3, py * 1.3); let b = (1. - (fract(py * 0.55 + w * 1.3) - 0.5).abs() * 2.6).max(0.).powi(2) * sf(px * 5. + w * 3., py); c += (v3(0.12, 0.95, 0.5) * b + v3(0.45, 0.2, 0.9) * (b * b)) * (self.aurora * smooth(0.02, 0.35, d.y) * 1.6) }
        if self.clouds > 0. && d.y > 0.01 {
            let (px, py) = (d.x / (d.y + 0.12) * 1.15 + 4., d.z / (d.y + 0.12) * 1.15 + 4.); let n = sf(px * 1.4, py * 1.4); let m = smooth(1. - self.clouds * 0.85, 1.25 - self.clouds * 0.7, n + 0.28); let shade = sf(px * 1.4 + self.sun.x * 0.35, py * 1.4 + self.sun.z * 0.35);
            let lit = mix3(self.horizon * 1.05 + self.sun_color * (self.sun_k * 0.05), self.horizon * 0.55 + self.top * 0.15, smooth(0.35, 0.8, shade)); c = mix3(c, lit, m * smooth(0.01, 0.16, d.y) * 0.9)
        }
        if sun && self.sun_k > 0. { let disc = smooth(0.99985, 0.99996, d.dot(self.sun)); c += self.sun_color * (disc * (self.sun_k * 12.).min(60.) * step(0.9, 1. - self.moon * 0.5)); c += self.sun_color * (s.powf(900.) * self.sun_k * 0.12) }
        if self.moon > 0. { let r = clamp(d.dot(self.sun), -1., 1.).acos(); let disc = smooth(0.030, 0.028, r); c = mix3(c, v3(0.95, 0.95, 0.85) * ((0.75 + 0.35 * sf(d.x * 70., d.y * 70.)) * 2.2 * self.moon), disc) + v3(0.35, 0.42, 0.6) * (self.moon * (-r * 9.).exp() * 0.35) }
        let haze = mix3(self.horizon, self.horizon + self.glow * (self.glow_k * 0.3), 0.5); let mut g = mix3(haze, self.ground, smooth(0., 0.38, -d.y));
        if self.backdrop == 4 {
            let t = sat(-d.y); let k = (-d.y).max(0.012); let (px, py) = (d.x / k, d.z / k); let w = sf(px * 1.2, py * 2.4);
            g = mix3(self.back * 1.25 + self.horizon * 0.22, self.back * 0.55, smooth(0., 0.5, t)) * (0.82 + 0.4 * w * smooth(0., 0.04, t));
            let along = (v3(d.x, 0., d.z) + 1e-4).unit().dot((v3(self.sun.x, 0., self.sun.z) + 1e-4).unit()).max(0.); g += self.sun_color * (self.sun_k * 0.22 * along.powi(40) * smooth(0.55, 0.8, sf(px * 9., py * 9.)) * smooth(0., 0.03, t)); g = mix3(self.horizon * 0.92, g, smooth(0., 0.012, t))
        }
        c = mix3(c, g, smooth(0.002, -0.002, d.y));
        if self.backdrop > 0 && self.backdrop != 4 {
            let hh = self.height; let e = el.tan();
            for k in 0..4 {
                let fk = k as f32; let far = 1. - fk / 3.; let body = mix3(self.back, haze, far * 0.62);
                if self.backdrop == 1 {
                    let n = 84. - fk * 14.; let a = (az / 6.28318 + 0.5) * n + fk * 7.3; let id = modf(a.floor(), n); let f = fract(a);
                    let top = (0.18 + 0.82 * h(v3(id, fk, self.seed)).powf(2.2)) * hh * (0.55 + 0.15 * fk) * mix(1.25, 0.85, fk / 3.); let wd = 0.5 + 0.48 * h(v3(id, fk, 4.));
                    if (f - 0.5).abs() < wd * 0.5 && e < top && e > -0.25 - 0.1 * fk {
                        c = mix3(body, body * 1.25, step(0.5 + wd * 0.18, f)); let gx = f * (9. + (h(v3(id, fk, 6.)) * 6.).floor()); let gy = e * (250. - fk * 40.); let (qx, qy) = (fract(gx), fract(gy)); let (ix, iy) = (gx.floor(), gy.floor());
                        let on = step(0.66 - 0.1 * id.sin(), h(v3(ix, iy, id + fk * 31.))); let w = mix3(v3(1., 0.62, 0.28), v3(0.7, 0.85, 1.), step(0.72, h(v3(ix + 9., iy + 9., id))));
                        c += w * (on * step(0.22, qx) * step(qx, 0.78) * step(0.3, qy) * step(qy, 0.75) * self.lights * (0.25 + 0.75 * h(v3(ix + 3., iy + 3., id))) * (1. - far * 0.5)); c = mix3(c, g, smooth(-0.02, -0.24 - 0.1 * fk, e));
                        if top > hh * 0.55 * (0.55 + 0.15 * fk) && (e - top).abs() < 0.004 && (f - 0.5).abs() < 0.03 { c += v3(1., 0.08, 0.05) * (self.lights * 1.5) }
                    }
                } else {
                    let n = ridge(az, if self.backdrop == 5 { 1.4 + fk * 0.8 } else { 2.2 + fk * 1.6 }, fk * 13. + self.seed);
                    let top = match self.backdrop {
                        3 => { let tr = az * (34. - fk * 6.); let cell = (tr * 3.).floor(); let ff = (fract(tr * 3.) - 0.5).abs() * 2.; (hh * (0.22 + 0.3 * n) * (0.75 + 0.12 * fk) + hh * 0.22 * h(v3(cell, fk, 2.)) * (1. - ff.powf(1.4)) + 0.012 * sn(az * 260., el * 120.)) * mix(1.15, 0.8, fk / 3.) }
                        5 => hh * (0.28 * n) * (1.3 - 0.25 * fk), _ => hh * (n.powf(1.6) * 1.15) * (1.2 - 0.28 * fk),
                    };
                    if e < top && e > -0.02 * (fk + 1.) - 0.05 * fk {
                        c = mix3(body, haze, smooth(top, -0.06, e) * 0.45 * (0.4 + far * 0.6)); if self.backdrop == 2 { c = mix3(c, haze * 1.15, smooth(0.72, 1., e / top.max(0.001)) * 0.18 * far) }
                        if self.backdrop == 3 || self.backdrop == 5 { c *= 0.86 + 0.28 * sn(az * 90. * (1. + far), el * 130.) } c = mix3(c, g, smooth(0., -0.02 * (fk + 1.) - 0.05 * fk, e))
                    }
                }
            }
        }
        c.max(ZERO) * self.intensity
    }
}
/// The sky painted once into a picture; diffuse light does not need more.
pub struct Dome { px: Vec<V3> }
const W: usize = 256;
const H: usize = 128;
impl Dome {
    pub fn new(s: &Sky) -> Dome {
        let mut px = Vec::with_capacity(W * H);
        for y in 0..H { for x in 0..W { let mut c = ZERO; for i in 0..9 { let u = (x as f32 + (i % 3) as f32 / 3. + 0.17) / W as f32; let v = (y as f32 + (i / 3) as f32 / 3. + 0.17) / H as f32; let (a, e) = ((u - 0.5) * 6.2831853, (v - 0.5) * 3.1415927); c += s.look(v3(a.sin() * e.cos(), e.sin(), -a.cos() * e.cos()), false) } px.push(c / 9.) } }
        Dome { px }
    }
    pub fn at(&self, d: V3) -> V3 {
        let u = (d.x.atan2(-d.z) / 6.2831853 + 0.5) * W as f32 - 0.5; let v = (clamp(d.y, -1., 1.).asin() / 3.1415927 + 0.5) * H as f32 - 0.5; let (x, y) = (u.floor(), v.floor()); let (fx, fy) = (u - x, v - y);
        let p = |i: i32, j: i32| self.px[(y as i32 + j).clamp(0, H as i32 - 1) as usize * W + (x as i32 + i).rem_euclid(W as i32) as usize]; mix3(mix3(p(0, 0), p(1, 0), fx), mix3(p(0, 1), p(1, 1), fx), fy)
    }
}
