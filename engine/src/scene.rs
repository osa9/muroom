//! Everything about one picture that does not change while it is drawn.
//! scene.ts writes the numbers; the layouts here must match it.
use crate::{bvh::*, cache::*, math::*, sky::*, texture::*};

pub const GLASS: u32 = 1;
pub const CUT: u32 = 2;
pub const GLOW: u32 = 4;
pub const ROUGH_SET: u32 = 8;
pub const TWO_SIDED: u32 = 16;
pub const WINDOW: u32 = 32;
pub const MAT: usize = 28;
pub const LAMP: usize = 20;

#[derive(Clone, Copy, Default)]
pub struct Material {
    pub color: V3, pub rough: f32, pub metal: f32, pub emit: V3, pub opacity: f32, pub tex: i32, pub flags: u32, pub bump: f32, pub coat: f32, pub sheen: V3, pub rays: u32, pub mid: V3,
    /// For bounced light: colour without the texture, mean glow, and chance per area of being picked as a light.
    pub glow: f32, pub pick: f32,
}
#[derive(Clone, Copy, Default)]
pub struct Lamp { pub kind: i32, pub p: V3, pub down: V3, pub right: V3, pub fwd: V3, pub color: V3, pub lum: f32, pub radius: f32, pub outer: f32, pub inner: f32, pub w: f32, pub h: f32 }
#[derive(Clone, Copy)]
pub struct Portal { pub o: V3, pub u: V3, pub v: V3, pub n: V3, pub area: f32 }
#[derive(Clone, Copy)]
pub struct Glow { pub tri: u32, pub cdf: f32, pub pdf: f32 }

pub struct Surface { pub p: V3, pub n: V3, pub ng: V3, pub u: f32, pub v: f32, pub mat: u32, pub back: bool, pub tri: u32, pub t: f32, pub lift: f32 }

pub struct Scene {
    pub pos: Vec<f32>, pub nor: Vec<f32>, pub uv: Vec<f32>, /** Metres to step outwards before gathering light, so a face that a removable wall covers is not black. */ pub lift: Vec<f32>, pub idx: Vec<u32>, pub tri_mat: Vec<u16>,
    pub mats: Vec<Material>, pub lamps: Vec<Lamp>, pub portals: Vec<Portal>, pub glows: Vec<Glow>, pub tex: Vec<Texture>, pub bvh: Bvh, pub sky: Sky, pub dome: Dome, pub cache: Cache,
    pub cam: V3, pub right: V3, pub up: V3, pub fwd: V3, pub tan: f32, pub aspect: f32, pub w: usize, pub h: usize, pub lens: f32, pub focus: f32,
    pub sun: V3, pub sun_dir: V3, pub sun_soft: f32, pub bounce: f32, pub bounces: u32, pub fill: V3, pub gi: f32, pub reflect: f32, pub back: Option<(V3, V3)>, pub exposure: f32, pub pixel: f32,
}
impl Scene {
    /// Once the light is done only the camera is still needed; the room makes space for the finishing steps.
    pub fn strip(&mut self) { self.pos = vec![]; self.nor = vec![]; self.uv = vec![]; self.lift = vec![]; self.idx = vec![]; self.tri_mat = vec![]; self.tex = vec![]; self.glows = vec![]; self.bvh = Bvh::new(&[], &[], &|_| 0); self.cache = Cache::none() }
    pub fn new(pos: Vec<f32>, nor: Vec<f32>, uv: Vec<f32>, lift: Vec<f32>, idx: Vec<u32>, tri_mat: Vec<u16>, mats: &[f32], lamps: &[f32], portals: &[f32], tex: Vec<Texture>, g: &[f32]) -> Scene {
        let mut mats: Vec<Material> = mats.chunks_exact(MAT).map(|m| Material { color: V3::at(m, 0), rough: m[3], metal: m[4], emit: V3::at(m, 5), opacity: m[8], tex: m[9] as i32, flags: m[10] as u32, bump: m[11], coat: m[12], sheen: V3::at(m, 13), rays: m[16] as u32, mid: V3::at(m, 17), glow: 0., pick: 0. }).collect();
        for m in &mut mats { let mut e = m.emit; if m.flags & GLOW != 0 && m.tex >= 0 { e = e * tex[m.tex as usize].mean } m.glow = e.lum() }
        let lamps = lamps.chunks_exact(LAMP).map(|l| Lamp { kind: l[0] as i32, p: V3::at(l, 1), down: V3::at(l, 4), right: V3::at(l, 7), fwd: V3::at(l, 4).cross(V3::at(l, 7)), color: V3::at(l, 10), lum: V3::at(l, 10).lum(), radius: l[13], outer: l[14], inner: l[15], w: l[16], h: l[17] }).collect();
        let portals = portals.chunks_exact(9).map(|p| { let (u, v) = (V3::at(p, 3), V3::at(p, 6)); let n = u.cross(v); Portal { o: V3::at(p, 0), u, v, n: n.unit(), area: n.len() } }).collect();
        // Glowing triangles, chosen by power. Shapes with a huge number of them are only found by chance.
        let area = |t: usize| { let p = |k: usize| V3::at(&pos, idx[t * 3 + k] as usize * 3); (p(1) - p(0)).cross(p(2) - p(0)).len() / 2. };
        let mut count = vec![0u32; mats.len()]; for (t, &m) in tri_mat.iter().enumerate() { if mats[m as usize].glow > 1e-4 && mats[m as usize].rays & LIGHT != 0 && idx[t * 3] != idx[t * 3 + 1] { count[m as usize] += 1 } }
        let mut order: Vec<usize> = (0..mats.len()).filter(|&m| count[m] > 0).collect(); order.sort_by_key(|&m| count[m]); let mut room = 20000i64; let mut listed = vec![false; mats.len()]; for m in order { room -= count[m] as i64; if room >= 0 { listed[m] = true } }
        let mut glows: Vec<Glow> = vec![]; let mut total = 0.; for (t, &m) in tri_mat.iter().enumerate() { if listed[m as usize] { let a = area(t); if a > 1e-10 { total += a * mats[m as usize].glow; glows.push(Glow { tri: t as u32, cdf: total, pdf: 0. }) } } }
        for (m, l) in mats.iter_mut().zip(&listed) { if *l { m.pick = m.glow / total } }
        for q in &mut glows { q.cdf /= total; q.pdf = mats[tri_mat[q.tri as usize] as usize].pick } if let Some(q) = glows.last_mut() { q.cdf = 1. }
        let bvh = Bvh::new(&pos, &idx, &|t| mats[tri_mat[t] as usize].rays);
        let v = |i: usize| V3::at(g, i); let sky = Sky { top: v(32), horizon: v(35), ground: v(38), glow: v(41), sun_color: v(44), sun: v(47), back: v(50), intensity: g[53], glow_k: g[54], clouds: g[55], stars: g[56], moon: g[57], aurora: g[58], backdrop: g[59] as i32, lights: g[60], height: g[61], sun_k: g[62], seed: g[63] };
        let (w, h) = (g[0] as usize, g[1] as usize);
        Scene {
            pos, nor, uv, lift, idx, tri_mat, mats, lamps, portals, glows, tex, bvh, dome: Dome::new(&sky), cache: Cache::new(), sky, w, h, cam: v(2), right: v(5), up: v(8), fwd: v(11), tan: g[14], aspect: w as f32 / h as f32, lens: g[15], focus: g[16],
            sun: v(17), sun_dir: v(47), sun_soft: g[20], bounce: g[21], bounces: g[22] as u32, fill: v(23), gi: g[26], reflect: g[27], back: if g[28] > 0.5 { Some((v(64), v(67))) } else { None }, exposure: g[29], pixel: 2. * g[14] / h as f32,
        }
    }
    #[inline(always)] fn corner(&self, t: u32, k: usize) -> usize { unsafe { *self.idx.get_unchecked(t as usize * 3 + k) as usize } }
    pub fn uv_at(&self, t: u32, b: f32, c: f32) -> (f32, f32) { let a = 1. - b - c; let f = |k: usize| { let i = self.corner(t, k) * 2; (self.uv[i], self.uv[i + 1]) }; let (p, q, r) = (f(0), f(1), f(2)); (p.0 * a + q.0 * b + r.0 * c, p.1 * a + q.1 * b + r.1 * c) }
    /// Repeats of the texture per metre on a triangle.
    pub fn density(&self, t: u32) -> f32 { let f = |k: usize| { let i = self.corner(t, k); (V3::at(&self.pos, i * 3), self.uv[i * 2], self.uv[i * 2 + 1]) }; let (a, b, c) = (f(0), f(1), f(2)); let w = (b.0 - a.0).cross(c.0 - a.0).len().max(1e-12); let u = ((b.1 - a.1) * (c.2 - a.2) - (b.2 - a.2) * (c.1 - a.1)).abs(); (u / w).sqrt() }
    /// Are these the solid parts of a leaf or lace?
    fn solid(&self, t: u32, b: f32, c: f32) -> bool { let m = &self.mats[self.tri_mat[t as usize] as usize]; if m.tex < 0 { return true } let (u, v) = self.uv_at(t, b, c); self.tex[m.tex as usize].at(u, v, 0.).a * m.opacity >= 0.5 }
    #[inline(never)] pub fn blocked(&self, o: V3, d: V3, far: f32) -> bool { self.bvh.cast::<true>(o, d, far, LIGHT, |t, b, c| self.solid(t, b, c)).is_some() }
    #[inline(never)] pub fn hit(&self, o: V3, d: V3, mask: u32) -> Option<Surface> {
        let h = self.bvh.cast::<false>(o, d, 1e6, mask, |t, b, c| self.solid(t, b, c))?; let a = 1. - h.u - h.v; let (i, j, k) = (self.corner(h.tri, 0) * 3, self.corner(h.tri, 1) * 3, self.corner(h.tri, 2) * 3);
        let p = |q: usize| V3::at(&self.pos, q); let m = |q: usize| V3::at(&self.nor, q); let (p0, p1, p2) = (p(i), p(j), p(k)); let mut ng = (p1 - p0).cross(p2 - p0).unit(); let mut n = (m(i) * a + m(j) * h.u + m(k) * h.v).unit(); let back = ng.dot(d) > 0.;
        let mat = self.tri_mat[h.tri as usize] as u32; if back { ng = -ng; n = -n } if n.dot(d) > -0.02 { n = (n - d * (n.dot(d) + 0.02)).unit() }
        let (u, v) = self.uv_at(h.tri, h.u, h.v); Some(Surface { p: p0 * a + p1 * h.u + p2 * h.v, n, ng, u, v, mat, back, tri: h.tri, t: h.t, lift: self.lift[i / 3] * a + self.lift[j / 3] * h.u + self.lift[k / 3] * h.v })
    }
    /// Direction in which the texture's u grows, for bumps.
    pub fn tangent(&self, s: &Surface) -> (V3, V3) {
        let f = |k: usize| { let i = self.corner(s.tri, k); (V3::at(&self.pos, i * 3), self.uv[i * 2], self.uv[i * 2 + 1]) }; let (a, b, c) = (f(0), f(1), f(2)); let (e, g) = (b.0 - a.0, c.0 - a.0); let (u1, v1, u2, v2) = (b.1 - a.1, b.2 - a.2, c.1 - a.1, c.2 - a.2); let det = u1 * v2 - u2 * v1;
        if det.abs() < 1e-14 { return basis(s.n) } let t = (e * v2 - g * v1) / det; let w = (g * u1 - e * u2) / det; let t = (t - s.n * s.n.dot(t)).unit(); (t, (w - s.n * s.n.dot(w)).unit())
    }
    pub fn backdrop(&self, d: V3, x: f32, y: f32) -> V3 { match self.back { None => self.sky.look(d, true), Some((a, b)) => { let (p, q) = ((x - 0.5) * 1.1, (y - 0.62) * 1.25); mix3(a, b, smooth(0., 1., (p * p + q * q).sqrt())) / self.exposure } } }
}
