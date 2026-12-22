//! Follows light. Lamps, glowing surfaces, windows and the sun are aimed at
//! directly; one more ray per bounce gathers what other surfaces reflect.
use crate::{bvh::*, cache::*, math::*, scene::*};
const PI: f32 = std::f32::consts::PI;

/// Light arriving at a point, as irradiance. The chosen directions are kept so shiny surfaces can show them.
#[derive(Default)]
pub struct Arriving { pub e: V3, pub lamp: Option<(V3, V3, f32)> }

pub struct Look { pub albedo: V3, pub emit: V3, pub rough: f32, pub metal: f32, pub n: V3, pub f0: V3, pub opacity: f32 }
/// What one ray from the camera found, kept in parts so noise can be cleaned without blurring detail.
#[derive(Clone, Copy, Default)]
pub struct Seen { pub diffuse: V3, pub albedo: V3, pub gloss: V3, pub direct: V3, pub n: V3, pub depth: f32, pub rough: f32 }

impl Scene {
    fn portal_pdf(&self, p: V3, d: V3) -> f32 {
        if self.portals.is_empty() { return 0. } let mut s = 0.;
        for q in &self.portals { let c = d.dot(q.n); if c.abs() < 1e-4 { continue } let t = (q.o - p).dot(q.n) / c; if t <= 0. { continue } let r = p + d * t - q.o; let (a, b) = (r.dot(q.u) / q.u.dot(q.u), r.dot(q.v) / q.v.dot(q.v)); if (0. ..=1.).contains(&a) && (0. ..=1.).contains(&b) { s += t * t / (c.abs() * q.area) } } s / self.portals.len() as f32
    }
    pub fn sunlight(&self, p: V3, n: V3, r: &mut Rng) -> V3 {
        if self.sun.lum() <= 0. { return ZERO } let j = v3(r.next(), r.next(), r.next()) - 0.5; let l = (self.sun_dir + j * self.sun_soft).unit(); let c = n.dot(l); if c > 0. && !self.blocked(p, l, 1e4) { self.sun * c } else { ZERO }
    }
    /// Light straight from its sources, without the sun. With `one`, a single source is checked for shadow
    /// instead of one of each sort: enough where many paths come together.
    pub fn direct(&self, p: V3, n: V3, r: &mut Rng, tries: usize, one: bool) -> Arriving {
        // What each sort of source would add if nothing were in the way: light, direction, distance.
        let mut out = Arriving::default(); let mut way = [(ZERO, ZERO, 0f32); 3]; let mut size = 0.;
        if !self.lamps.is_empty() {
            // Judged by its middle, then aimed at a random point of the one chosen.
            let (mut best, mut bw, mut total) = (0usize, 0f32, 0f32);
            for (i, l) in self.lamps.iter().enumerate() {
                let d = l.p - p; let d2 = d.dot(d).max(1e-4); let k = 1. / d2.sqrt(); let half = if l.kind == 2 { (l.w + l.h) * 0.5 } else { l.radius } * k; let c = (n.dot(d) * k + half).min(1.); if c <= 0. { continue } let cl = -d.dot(l.down) * k;
                let f = match l.kind { 2 => cl.max(0.) * l.w * l.h, 1 => smooth(l.outer, l.inner, cl + half * 0.5) + if cl + half > l.outer { 0.02 } else { 0. }, _ => 1. }; let w = l.lum * f * c / d2.max(4e-4); if w <= 0. { continue } total += w; if r.next() * total < w { best = i; bw = w }
            }
            if bw > 0. {
                let l = &self.lamps[best]; let q = if l.kind == 2 { l.p + l.right * ((r.next() - 0.5) * l.w) + l.fwd * ((r.next() - 0.5) * l.h) } else { let z = r.next() * 2. - 1.; let (c, s) = turn(r.next()); let k = (1. - z * z).sqrt(); l.p + v3(c * k, z, s * k) * l.radius };
                let d = q - p; let d2 = d.dot(d).max(1e-4); let dist = d2.sqrt(); let d = d / dist; let c = n.dot(d);
                if c > 0. { let cl = -d.dot(l.down); let f = match l.kind { 2 => cl.max(0.) * l.w * l.h, 1 => smooth(l.outer, l.inner, cl), _ => 1. }; way[0] = (l.color * (f * c / d2.max(4e-4) * total / bw), d, dist - 2e-3); size = if l.kind == 2 { (l.w * l.h).sqrt() / 2. } else { l.radius } / dist }
            }
        }
        if !self.glows.is_empty() {
            let (mut best, mut bl, mut bw, mut total, mut bd) = (ZERO, ZERO, 0f32, 0f32, 0f32);
            for _ in 0..tries {
                let x = r.next(); let g = &self.glows[self.glows.partition_point(|g| g.cdf < x).min(self.glows.len() - 1)]; let i = |k: usize| self.idx[g.tri as usize * 3 + k] as usize * 3; let (a, b, c) = (V3::at(&self.pos, i(0)), V3::at(&self.pos, i(1)), V3::at(&self.pos, i(2)));
                let s = r.next().sqrt(); let t = r.next(); let (wb, wc) = (s * (1. - t), s * t); let q = a + (b - a) * wb + (c - a) * wc; let ln = (b - a).cross(c - a).unit(); let l = q - p; let d2 = l.dot(l).max(1e-6); let d = d2.sqrt(); let l = l / d; let m = &self.mats[self.tri_mat[g.tri as usize] as usize];
                let mut cl = -l.dot(ln); if m.flags & TWO_SIDED != 0 { cl = cl.abs() } let cs = n.dot(l); if cs <= 0. || cl <= 0. { continue }
                let e = self.shine(m, g.tri, wb, wc); let pl = g.pdf * d2 / cl; let pb = cs / PI; let v = e * (cs * cl / (d2 * g.pdf) * (pl / (pl + pb))); let k = v.lum(); if k <= 0. { continue } total += k; if r.next() * total < k { best = v; bw = k; bl = l; bd = d }
            }
            if bw > 0. { way[1] = (best * (total / (bw * tries as f32)), bl, bd - 1.5e-3) }
        }
        if !self.portals.is_empty() {
            let q = &self.portals[((r.next() * self.portals.len() as f32) as usize).min(self.portals.len() - 1)]; let l = (q.o + q.u * r.next() + q.v * r.next() - p).unit(); let c = n.dot(l);
            if c > 0. { let pl = self.portal_pdf(p, l); if pl > 0. { way[2] = (self.dome.at(l) * (self.bounce * c / (pl + c / PI)), l, 1e4) } }
        }
        if one {
            let k = way.map(|w| w.0.lum()); let sum = k[0] + k[1] + k[2]; if sum <= 0. { return out } let x = r.next() * sum; let i = if x < k[0] { 0 } else if x < k[0] + k[1] || k[2] <= 0. { 1 } else { 2 };
            if k[i] > 0. && !self.blocked(p, way[i].1, way[i].2) { out.e = way[i].0 * (sum / k[i]) } return out
        }
        for (i, w) in way.iter().enumerate() { if w.0.lum() > 0. && !self.blocked(p, w.1, w.2) { out.e += w.0; if i == 0 { out.lamp = Some((w.1, w.0, size)) } } }
        out
    }
    fn shine(&self, m: &Material, tri: u32, b: f32, c: f32) -> V3 { if m.flags & GLOW != 0 && m.tex >= 0 { let (u, v) = self.uv_at(tri, b, c); let s = self.tex[m.tex as usize].at(u, v, 1. / 32.); m.emit * s.color * s.a } else { m.emit } }

    /// Colour, shine and bumps where a ray landed. `width`: size of the ray there, in metres.
    pub fn look(&self, s: &Surface, width: f32, fine: bool) -> Look {
        let m = &self.mats[s.mat as usize]; let mut l = Look { albedo: m.color, emit: m.emit, rough: m.rough, metal: m.metal, n: s.n, f0: ZERO, opacity: m.opacity };
        if m.tex >= 0 {
            let t = self.tex[m.tex as usize].at(s.u, s.v, width * self.density(s.tri)); if m.flags & CUT != 0 { l.albedo *= t.color } else if m.flags & GLOW != 0 { l.albedo *= t.color; l.emit *= t.color * t.a } else { l.albedo *= mix3(ONE, t.color, t.a) }
            if fine { l.rough = if m.flags & ROUGH_SET != 0 { clamp(m.rough + (t.rough - 0.5) * 0.22, 0.03, 1.) } else { t.rough }; if m.bump > 0. && (t.nx != 0. || t.ny != 0.) { let (a, b) = self.tangent(s); let (x, y) = (t.nx * m.bump, t.ny * m.bump); l.n = (a * x + b * y + s.n * (1. - x * x - y * y).max(0.02).sqrt()).unit() } }
        }
        l.f0 = mix3(all(0.04), l.albedo, l.metal); l
    }
    /// Light leaving a surface towards a ray that came from another surface.
    /// `seen`: chance that the ray was aimed by its own surface, for glowing things that are also aimed at directly.
    fn leaving(&self, s: &Surface, d: V3, pb: Option<f32>, left: u32, r: &mut Rng, width: f32) -> V3 {
        let m = &self.mats[s.mat as usize]; if s.back && m.flags & TWO_SIDED == 0 { return ZERO }
        let l = self.look(s, width, false); let mut out = ZERO;
        if l.emit.lum() > 0. { let w = match pb { Some(pb) if m.pick > 0. => { let pl = m.pick * s.t * s.t / d.dot(s.ng).abs().max(1e-4); pb / (pb + pl) } _ => 1. }; out += l.emit * w }
        if left == 0 { return out }
        let p = s.p + s.ng * 6e-4;
        // Near a corner the cells are too coarse, so close hits are always worked out in full.
        let own = if s.t > Cache::CELL * 2.5 { self.cache.find(s.p, s.ng) } else { None };
        if let Some(i) = own { let n = self.cache.count(i); if n >= 24 && (n >= ENOUGH || r.next() > 0.12) {
            // Reading a random neighbour hides the edges between cells.
            let (t, b) = basis(s.ng); let q = s.p + (t * (r.next() - 0.5) + b * (r.next() - 0.5)) * Cache::CELL; let e = match self.cache.find(q, s.ng) { Some(j) if self.cache.count(j) >= 24 => self.cache.read(j), _ => self.cache.read(i) }; return out + cap(l.albedo.min(all(0.92)) * (1. - l.metal * 0.45) / PI * e)
        } }
        let mut e = self.direct(p, s.n, r, 2, true).e + self.sunlight(p, s.n, r);
        // Dark surfaces and later bounces matter less, so some paths end early and the others count for more.
        let keep = if left <= 2 { l.albedo.top().clamp(0.15, 0.95) } else { 1. }; if keep >= 1. || r.next() < keep { let (a, b) = (r.next(), r.next()); e += self.gather(p, s.n, a, b, left - 1, r, width.max(0.02)) / keep }
        if let Some(i) = own { if left + 1 >= self.bounces && e.ok() { self.cache.add(i, e, r) } }
        out + cap(l.albedo.min(all(0.92)) * (1. - l.metal * 0.45) / PI * e)
    }
    /// Light arriving from one direction, picked by (a, b), as irradiance.
    pub fn gather(&self, p: V3, n: V3, a: f32, b: f32, left: u32, r: &mut Rng, width: f32) -> V3 {
        let d = hemi(n, a, b); let pb = n.dot(d).max(1e-4) / PI;
        let l = match self.hit(p, d, LIGHT) { None => { let w = if self.portals.is_empty() { 1. } else { pb / (pb + self.portal_pdf(p, d)) }; self.dome.at(d) * (self.bounce * w) } Some(s) => { let w = width + s.t * 0.3; self.leaving(&s, d, Some(pb), left, r, w) } };
        let k = l.lum(); if !l.ok() { ZERO } else if k > 24. { l * (24. / k) * PI } else { l * PI }
    }
    fn window(&self, s: &Surface) -> V3 { let mid = self.mats[s.mat as usize].mid; let v = self.cam - mid; let eye = mid + v * (3.2 / v.len().max(0.001)).min(1.); self.sky.look((s.p - eye).unit(), true) }
    /// What a mirror-like ray sees.
    fn reflection(&self, mut p: V3, mut d: V3, r: &mut Rng, xy: (f32, f32), spread: f32) -> V3 {
        let mut k = ONE; let mut out = ZERO; let mut far = 0.;
        for _ in 0..4 {
            let Some(s) = self.hit(p, d, MIRROR) else { return out + k * self.backdrop(d, xy.0, xy.1) }; far += s.t; let m = &self.mats[s.mat as usize]; if m.flags & WINDOW != 0 { return out + k * self.window(&s) }
            if m.flags & GLASS != 0 || (m.opacity < 1. && m.flags & CUT == 0 && r.next() > m.opacity) { p = s.p + d * 6e-4; if m.flags & GLASS != 0 { k *= 1. - m.opacity * 0.3 } continue }
            let w = far * (self.pixel + spread * 0.7); let l = self.look(&s, w, false);
            if l.metal > 0.5 && l.rough < 0.3 { out += k * l.emit; k *= l.f0; p = s.p + s.ng * 6e-4; d = (d - s.n * (2. * d.dot(s.n))).unit(); continue }
            let mut c = self.leaving(&s, d, None, 2, r, w) + l.albedo * (1. - l.metal) * self.fill / PI; let q = c.lum(); if q > 40. { c = c * (40. / q) } return out + k * c
        }
        out
    }
    /// One ray from the camera through (x, y), 0..1 from the bottom left.
    pub fn seen(&self, x: f32, y: f32, lens: (f32, f32), ab: (f32, f32), r: &mut Rng) -> Seen {
        let mut o = self.cam; let mut d = self.fwd + self.right * ((x * 2. - 1.) * self.tan * self.aspect) + self.up * ((y * 2. - 1.) * self.tan);
        if self.lens > 0. { let a = lens.0 * 2. * PI; let q = lens.1.sqrt() * self.lens; let shift = self.right * (a.cos() * q) + self.up * (a.sin() * q); let at = o + d * self.focus; o += shift; d = (at - o) / self.focus }
        let d = d.unit(); let ahead = d.dot(self.fwd); let mut k = 1f32; let mut out = Seen { depth: 1e4, n: -self.fwd, ..Default::default() }; let mut far = 0.;
        for _ in 0..12 {
            let Some(s) = self.hit(o, d, CAMERA) else { out.direct += self.backdrop(d, x, y) * k; return out }; far += s.t; let m = &self.mats[s.mat as usize];
            if m.flags & WINDOW != 0 { out.direct += self.window(&s) * k; out.depth = far * ahead; return out }
            if m.opacity < 1. && m.flags & (GLASS | CUT) == 0 && r.next() > m.opacity { o = s.p + d * 6e-4; continue }
            let l = self.look(&s, far * self.pixel, true); let p = s.p + s.ng * (6e-4 + s.lift); let nv = clamp(-d.dot(l.n), 0.02, 1.);
            if m.flags & GLASS != 0 {
                // Clear glass reflects and hardly dims what is behind; frosted glass also shows its own colour.
                let body = smooth(0.15, 0.6, l.rough).max(smooth(0.15, 0.5, m.opacity) * 0.6); let (g, _) = self.gloss(&s, &l, d, p, nv, r, (x, y), k > 0.5); out.gloss += g * k; out.direct += l.emit * k; if body > 0.01 { let e = self.direct(p, l.n, r, 2, false).e + self.sunlight(p, l.n, r) + self.gather(p, l.n, ab.0, ab.1, 1, r, 0.02); out.gloss += l.albedo * (e * self.gi + self.fill) * (k * m.opacity * body / PI) }
                k *= 1. - m.opacity * mix(0.3, 1., body); o = s.p + d * 6e-4; continue
            }
            let (gloss, amb) = self.gloss(&s, &l, d, p, nv, r, (x, y), true);
            let a = self.direct(p, l.n, r, 6, false); let sun = self.sunlight(p, l.n, r); let e = a.e + self.gather(p, l.n, ab.0, ab.1, self.bounces, r, far * self.pixel); let mut shiny = gloss;
            // Lamps are too small for reflected rays to find, so their highlights are added here.
            if let Some((dir, c, size)) = a.lamp { shiny += c * self.highlight(l.n, -d, dir, l.f0, l.rough, size.min(1.2) * 0.5); if m.coat > 0. { shiny += c * self.highlight(s.n, -d, dir, all(0.04), 0.08, size.min(1.2) * 0.5) * m.coat } }
            if sun.lum() > 0. { shiny += sun * self.highlight(l.n, -d, self.sun_dir, l.f0, l.rough, 0.03); if m.coat > 0. { shiny += sun * self.highlight(s.n, -d, self.sun_dir, all(0.04), 0.08, 0.03) * m.coat } }
            let e = e * self.gi + sun + self.fill; if amb.top() > 0. { shiny += amb * (e - a.lamp.map_or(ZERO, |q| q.1) - sun).max(ZERO) / PI }
            let mut albedo = l.albedo * (1. - l.metal); if m.sheen.top() > 0. { let q = 0.06 + 0.5 * (1. - nv).powi(3); albedo = albedo * (1. - m.sheen.top() * q) + m.sheen * q }
            let fit = |v: V3, m: f32| { let q = v.lum(); if !v.ok() { ZERO } else if q > m { v * (m / q) } else { v } };
            out.diffuse = fit(e, 400.) * albedo * (k / PI); out.albedo = albedo * k; out.gloss += fit(shiny, 60.) * k; out.direct += l.emit * k; out.n = l.n; out.depth = far * ahead; out.rough = l.rough; return out
        }
        out
    }
    /// Reflections. Dull surfaces need no ray of their own: they show the light that reaches them, scaled by the second value.
    fn gloss(&self, s: &Surface, l: &Look, d: V3, p: V3, nv: f32, r: &mut Rng, xy: (f32, f32), full: bool) -> (V3, V3) {
        let m = &self.mats[s.mat as usize]; let mut out = ZERO; let (a, b) = env(l.rough, nv); let f = (l.f0 * a + b) * self.reflect; let mut amb = ZERO;
        if m.coat > 0. && full { let q = (d - s.n * (2. * d.dot(s.n))).unit(); let fr = 0.04 + 0.96 * (1. - clamp(-d.dot(s.n), 0., 1.)).powi(5); if q.dot(s.ng) > 0. && r.next() < 0.5 { out += self.reflection(p, q, r, xy, 0.08) * (fr * m.coat * self.reflect * 2.) } }
        if l.rough > 0.55 { amb = f } else {
            // Rare paths matter only for strong mirrors; the rest take turns.
            let keep = clamp(f.top() * 4., 0.25, 1.); if r.next() < keep {
                let al = (l.rough * l.rough).max(1e-3); let (u, v) = (r.next(), r.next()); let (t, w) = basis(l.n); let c = ((1. - u) / (1. + (al * al - 1.) * u)).sqrt(); let sn = (1. - c * c).max(0.).sqrt(); let (pc, ps) = turn(v); let h = (t * (pc * sn) + w * (ps * sn) + l.n * c).unit();
                let mut q = d - h * (2. * d.dot(h)); if q.dot(s.ng) <= 0.02 { q = q + s.ng * (0.04 - q.dot(s.ng)) } out += self.reflection(p, q.unit(), r, xy, l.rough * l.rough) * f / keep
            }
        }
        (out, amb)
    }
    fn highlight(&self, n: V3, v: V3, l: V3, f0: V3, rough: f32, size: f32) -> V3 {
        let ro = clamp(rough + size, 0.05, 1.); let h = (v + l).unit(); let (nl, nv, nh, vh) = (n.dot(l).max(1e-3), n.dot(v).max(1e-3), sat(n.dot(h)), sat(v.dot(h))); let a = ro * ro; let a2 = a * a; let q = nh * nh * (a2 - 1.) + 1.; let dd = a2 / (PI * q * q);
        let g = 0.5 / (nl * (a2 + (1. - a2) * nv * nv).sqrt() + nv * (a2 + (1. - a2) * nl * nl).sqrt()); let norm = mix((rough.max(0.05).powi(2) / (ro * ro)).powi(2), 1., 0.35); let f = f0 + (ONE - f0) * (1. - vh).powi(5); f * (dd * g * norm)
    }
    /// Average light in the room, for smoke and dust.
    pub fn average(&self, seed: u32) -> V3 {
        let mut r = Rng::new(seed, 7, 9); let n = self.tri_mat.len(); if n == 0 { return ZERO } let (mut s, mut k) = (ZERO, 0f32);
        for _ in 0..1500 { let t = (r.next() * n as f32) as usize % n; let m = &self.mats[self.tri_mat[t] as usize]; if m.rays & LIGHT == 0 { continue } let q = |k: usize| V3::at(&self.pos, self.idx[t * 3 + k] as usize * 3); let (a, b, c) = (q(0), q(1), q(2)); let ng = (b - a).cross(c - a); let w = ng.len().min(0.05); if w < 1e-9 { continue } let ng = ng.unit(); let p = (a + b + c) / 3. + ng * 1e-3; let (x, y) = (r.next(), r.next()); let e = self.direct(p, ng, &mut r, 3, false).e + self.gather(p, ng, x, y, 1, &mut r, 0.05); s += e.min(all(20.)) * w; k += w }
        if k > 0. { s / k } else { ZERO }
    }
}
/// Rare paths into a lamp's own housing would sparkle for thousands of rays.
fn cap(c: V3) -> V3 { let k = c.lum(); if k > 3. { c * (3. / k) } else { c } }
/// How much a surface reflects overall (Karis' fit): scale and offset for its base reflectance.
fn env(rough: f32, nv: f32) -> (f32, f32) { let r = (1. - rough, 0.0425 - 0.0275 * rough, 1.04 - 0.572 * rough, -0.04 + 0.022 * rough); let a = (r.0 * r.0).min((-9.28 * nv).exp2()) * r.0 + r.1; (-1.04 * a + r.2, 1.04 * a + r.3) }
