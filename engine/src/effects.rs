//! Smoke, steam, fire, fog and particles, drawn over the finished solids.
use crate::{math::*, scene::Scene};
pub const VOLUME: usize = 40;
pub const PARTICLES: usize = 40;

fn h(p: V3) -> f32 { let mut p = v3(fract(p.x * 0.1031), fract(p.y * 0.1030), fract(p.z * 0.0973)); let k = p.dot(v3(p.y, p.x, p.z) + 33.33); p += k; fract((p.x + p.y) * p.z) }
fn n3(p: V3) -> f32 {
    let i = v3(p.x.floor(), p.y.floor(), p.z.floor()); let f = p - i; let f = v3(f.x * f.x * (3. - 2. * f.x), f.y * f.y * (3. - 2. * f.y), f.z * f.z * (3. - 2. * f.z)); let q = |x: f32, y: f32, z: f32| h(i + v3(x, y, z));
    mix(mix(mix(q(0., 0., 0.), q(1., 0., 0.), f.x), mix(q(0., 1., 0.), q(1., 1., 0.), f.x), f.y), mix(mix(q(0., 0., 1.), q(1., 0., 1.), f.x), mix(q(0., 1., 1.), q(1., 1., 1.), f.x), f.y), f.z)
}
fn fb(p: V3) -> f32 { n3(p) * 0.55 + n3(p * 2.1 + 7.) * 0.28 + n3(p * 4.3 + 3.) * 0.17 }
fn point(m: &[f32], p: V3) -> V3 { v3(m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12], m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13], m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14]) }
fn turn(m: &[f32], p: V3) -> V3 { v3(m[0] * p.x + m[4] * p.y + m[8] * p.z, m[1] * p.x + m[5] * p.y + m[9] * p.z, m[2] * p.x + m[6] * p.y + m[10] * p.z) }

// l: 0 kind, 1 shape, 2..5 size, 5..8 colour, 8..11 colour2, 11 density, 12 speed, 13 noise, 14 noise scale, 15 glow, 16 softness, 17 seed, 18 alpha, 20..36 world to local
fn density(l: &[f32], mut q: V3, time: f32) -> (f32, f32) {
    let (kind, shape, size, noise, scale, soft, seed) = (l[0] as i32, l[1] as i32, V3::at(l, 2), l[13], l[14], l[16].max(0.02), l[17]); let t = time * l[12]; let y = q.y * 0.5 + 0.5; let mut heat = y;
    if kind <= 2 { let w = if kind == 0 { 0.55 } else { 0.8 }; q.x += (n3(v3(y * 2.2 - t * 0.55, seed, 1.)) - 0.5) * y * w * 1.6; q.z += (n3(v3(y * 2.2 - t * 0.55, seed, 9.)) - 0.5) * y * w * 1.6 }
    let r = (q.x * q.x + q.z * q.z).sqrt(); let rr = if shape == 2 { match kind { 4 => mix(1., 0.04, y), 2 => mix(0.95, 0.05, y.max(0.).powf(0.8)), _ => mix(0.35, 1., y) } } else { 1. };
    let e = match shape { 0 => (1. - q.x.abs()).min(1. - q.z.abs()).min(1. - q.y.abs()), 3 => 1. - q.len(), _ => (rr - r).min((1. - q.y.abs()) * 1.5) }; let edge = smooth(0., soft, e); if edge <= 0. { return (0., heat) }
    let mut s = q * size * (0.5 * scale * (match kind { 2 => 14., 0 | 1 => 7., _ => 5. }) / (size.x.max(size.z) * 2.).max(0.2)); s.y = s.y * 0.5 - t * match kind { 2 => 2.6, 3 => 0.12, _ => 0.9 }; if kind == 3 { s.x += t * 0.15 } let f = fb(s + seed);
    let mut d = mix(1., smooth(0.32, 0.78, f) * 1.9, noise);
    match kind {
        0 => { let a = q.z.atan2(q.x); d *= smooth(0., 0.1, y) * (1. - y).max(0.).powf(1.4) * 0.5 * smooth(rr, rr * 0.1, r * (1.25 - 0.35 * y)); d *= mix(1., smooth(0.35, 0.7, n3(v3(a * 1.2 + t * 0.2, s.y * 0.8, r * 3. + seed))), 0.5 * noise) }
        1 => d *= smooth(0., 0.08, y) * (1. - y * 0.7),
        2 => { d *= 1.9 * (1. - y).max(0.).powf(0.7) * smooth(-0.1, 0.5, f + 0.25 - y * 0.55); heat = sat((1. - y) * 1.15 - r * 0.55 + f * 0.25) }
        4 => d *= mix(0.35, 1., y) * (0.75 + 0.25 * f), 5 => d = (1. - if shape == 3 { q.len() } else { r }).max(0.).powi(2), _ => {}
    }
    (d * edge, heat)
}
impl Scene {
    fn ray(&self, x: f32, y: f32) -> V3 { self.fwd + self.right * ((x * 2. - 1.) * self.tan * self.aspect) + self.up * ((y * 2. - 1.) * self.tan) }
    /// Colour added and light let through by every volume along one pixel; depth is where the solids start.
    pub fn volumes(&self, list: &[f32], px: usize, py: usize, depth: f32, time: f32, amb: V3) -> (V3, f32) {
        let (mut out, mut through) = (ZERO, 1f32); let mut r = Rng::new(px as u32, py as u32, 91);
        for l in list.chunks_exact(VOLUME) {
            let kind = l[0] as i32; let size = V3::at(l, 2); let hs = size * 0.5; let m = &l[20..36]; let (mut col, mut left) = (ZERO, 0f32); const ROUNDS: usize = 3;
            for _ in 0..ROUNDS {
                let d = self.ray((px as f32 + r.next()) / self.w as f32, (py as f32 + r.next()) / self.h as f32); let ro = point(m, self.cam); let rd = turn(m, d); let scale = rd.len(); let rd = rd / scale; // depth is measured along the view axis, where d moves 1 per unit
                let inv = v3(1. / rd.x, 1. / rd.y, 1. / rd.z); let (a, b) = ((-hs - ro) * inv, (hs - ro) * inv); let (lo, hi) = (a.min(b), a.max(b)); let t0 = lo.top().max(0.); let t1 = hi.x.min(hi.y).min(hi.z).min(depth * scale); if t1 <= t0 { left += 1.; continue }
                let n = 28; let st = (t1 - t0) / n as f32; let j = r.next(); let mut t = 1f32; let k = l[11] * match kind { 0..=2 => 4.5 / size.x.max(size.z), 3 => 0.8, 4 => 1.1, _ => 2.5 }; let (ca, cb, glow) = (V3::at(l, 5), V3::at(l, 8), l[15]);
                for i in 0..n { let p = ro + rd * (t0 + (i as f32 + j) * st); let (d, heat) = density(l, p / hs, time); if d <= 0.001 { continue } let al = 1. - (-d * k * st).exp(); let c = if kind == 2 { mix3(cb, ca, smooth(0.35, 0.95, heat)) * (glow * mix(0.35, 1.6, heat * heat)) } else { mix3(ca, cb, sat(p.y / size.y + 0.5)) * (amb + glow) }; col += c * (t * al); t *= 1. - al * match kind { 2 => 0.45, 5 => 0., _ => 1. }; if t < 0.01 { break } }
                left += t
            }
            let k = 1. / ROUNDS as f32; let (col, t) = (col * (k * l[18]), 1. - (1. - left * k) * l[18]); out = col + out * t; through *= t
        }
        (out, through)
    }
    /// Draws particles into (colour, let through) with the depth of the solids. Rows y0..y1 only, so rows can be shared out.
    pub fn particles(&self, l: &[f32], ids: &[f32], y0: usize, y1: usize, depth: impl Fn(usize) -> f32, time: f32, amb: V3, put: impl Fn(usize, V3, f32)) {
        // l: 0 kind, 1..4 size, 4..7 colour, 7..10 colour2, 10 particle size, 11 speed, 12 glow, 13 alpha, 14..17 hole min, 17..20 hole max, 20..36 matrix, 36 lit by its own colour (37..40)
        let kind = l[0] as i32; let (size, ca, cb, ps, glow) = (V3::at(l, 1), V3::at(l, 4), V3::at(l, 7), l[10], l[12]); let t = time * l[11]; let amb = if l[36] > 0.5 { V3::at(l, 37) } else { amb }; let (ha, hb) = (V3::at(l, 14), V3::at(l, 17)); let pi = 1. / self.tan;
        for id in ids.chunks_exact(4) {
            let (x, y, z, w) = (id[0], id[1], id[2], id[3]); let mut q = v3(x, y, z); let (mut a, mut sz, mut st, mut spin) = (1f32, ps * (0.5 + w), (1f32, 1f32), 0f32);
            match kind {
                0 => { q += v3((t * 0.11 + w * 40.).sin(), (t * 0.09 + x * 50.).sin(), (t * 0.1 + y * 30.).cos()) * 0.06; a = 0.35 + 0.65 * (t * 0.3 + w * 30.).sin().abs() }
                1 => { let k = fract(t * (0.35 + w * 0.5) + y); q = v3(0.5 + (x - 0.5) * k, k * (1. - 0.35 * k * z), 0.5 + (z - 0.5) * k); a = 1. - k; sz *= 1. - k * 0.6 }
                2 => { q.y = fract(y + t * (0.08 + w * 0.12)); q.x += (t + w * 40.).sin() * 0.03; a = smooth(0., 0.1, q.y) * smooth(1., 0.92, q.y) }
                3 | 4 => { let p = kind == 4; q.y = fract(y - t * (0.035 + w * 0.03) * if p { 0.8 } else { 1. }); q.x = fract(q.x + (t * 0.35 + w * 30.).sin() * 0.04 + if p { t * 0.012 } else { 0. }); q.z = fract(q.z + (t * 0.3 + x * 30.).cos() * 0.04); spin = t * (1. + w * 2.) + x * 6.; if p { st = (1., 0.25 + 0.75 * (t * 1.7 + z * 20.).sin().abs()) } a = smooth(0., 0.06, q.y) * smooth(1., 0.94, q.y) }
                5 => { q += v3((t * 0.31 + w * 40.).sin() + (t * 0.17 + y * 9.).sin(), (t * 0.23 + x * 50.).sin(), (t * 0.27 + y * 30.).cos()) * 0.09; a = (t * (0.6 + w) + z * 30.).sin().max(0.).powi(2) }
                _ => { q.y = fract(y - t * (0.9 + w * 0.4)); st = (0.045, 1.); sz = ps * (10. + w * 8.); a = 0.5 }
            }
            let p = point(&l[20..36], (q - 0.5) * size); if p.x > ha.x && p.y > ha.y && p.z > ha.z && p.x < hb.x && p.y < hb.y && p.z < hb.z { continue }
            let e = p - self.cam; let vz = e.dot(self.fwd); if vz < 0.03 { continue } let px = pi * 400. / vz.max(0.05); let grow = (1.1 / (sz * px)).max(1.); if kind != 6 { sz *= grow; a /= grow * grow } if a <= 0.002 { continue }
            let (cx, cy) = ((e.dot(self.right) / (vz * self.tan * self.aspect) * 0.5 + 0.5) * self.w as f32, (e.dot(self.up) / (vz * self.tan) * 0.5 + 0.5) * self.h as f32); let f = self.h as f32 * 0.5 / (vz * self.tan); let (c, s) = (spin.cos(), spin.sin()); let rad = sz * f * 1.42;
            if rad < 0.05 || cy + rad < y0 as f32 || cy - rad > y1 as f32 { continue } let (x0, x1) = ((cx - rad).floor().max(0.) as usize, (cx + rad).ceil().clamp(0., self.w as f32) as usize); let (ya, yb) = ((cy - rad).floor().max(y0 as f32) as usize, (cy + rad).ceil().clamp(0., y1 as f32) as usize); let col = mix3(ca, cb, w) * (amb + glow);
            for yy in ya..yb { for xx in x0..x1 {
                let (dx, dy) = ((xx as f32 + 0.5 - cx) / (sz * f), (yy as f32 + 0.5 - cy) / (sz * f)); let (qx, qy) = ((dx * c - dy * s) / st.0, (dx * s + dy * c) / st.1); if qx.abs() > 1. || qy.abs() > 1. { continue } let r = (qx * qx + qy * qy).sqrt();
                let m = match kind { 2 => smooth(1., 0.9, r) * (0.12 + 0.6 * smooth(0.6, 0.95, r)) + smooth(0.25, 0., ((qx + 0.35).powi(2) + (qy - 0.4).powi(2)).sqrt()) * 0.9, 4 => smooth(1., 0.85, (qx * qx * 2.25 + qy * qy).sqrt() + 0.25 * qy), 6 => (1. - qx.abs()) * (1. - qy.abs()), _ => (1. - r).max(0.).powf(if kind == 1 || kind == 5 { 1.6 } else { 1. }) };
                let i = yy * self.w + xx; let al = m * a * l[13] * smooth(0., 0.03, depth(i) - vz); if al > 0.001 { put(i, col * al, if glow > 0. { al * 0.3 } else { al }) }
            } }
        }
    }
}
