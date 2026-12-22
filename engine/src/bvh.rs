//! Finds what a ray hits. A tree of boxes, four children per node, tested four
//! at a time; leaves hold triangles in groups of four.
use crate::math::*;
use std::arch::wasm32::*;

/// Who may see a triangle. A ray carries one of these; `CULL` hides its back.
pub const CAMERA: u32 = 1;
pub const MIRROR: u32 = 2;
pub const LIGHT: u32 = 4;
pub const CULL: u32 = 8;
pub const CUTOUT: u32 = 16;

#[repr(C, align(16))]
#[derive(Clone, Copy)]
struct Node { min: [v128; 3], max: [v128; 3], child: [u32; 4] }
#[repr(C, align(16))]
#[derive(Clone, Copy)]
struct Tri4 { v: [v128; 3], a: [v128; 3], b: [v128; 3], id: [u32; 4], flags: [u32; 4] }
const NONE: u32 = u32::MAX;
const LEAF: u32 = 1 << 31;

pub struct Bvh { nodes: Vec<Node>, tris: Vec<Tri4>, root: u32 }
#[derive(Clone, Copy)]
pub struct Hit { pub t: f32, pub u: f32, pub v: f32, pub tri: u32 }

struct Item { min: V3, max: V3, id: u32 }
struct Build<'a> { items: Vec<Item>, pos: &'a [f32], idx: &'a [u32], flags: &'a dyn Fn(usize) -> u32, nodes: Vec<Node>, tris: Vec<Tri4> }

fn area(a: V3, b: V3) -> f32 { let d = b - a; if d.x < 0. { 0. } else { d.x * d.y + d.y * d.z + d.z * d.x } }
const BINS: usize = 16;
impl Build<'_> {
    fn bounds(&self, a: usize, b: usize) -> (V3, V3) { let mut lo = all(1e30); let mut hi = all(-1e30); for i in &self.items[a..b] { lo = lo.min(i.min); hi = hi.max(i.max) } (lo, hi) }
    /// Splits a range where the two halves are cheapest to test.
    fn split(&mut self, a: usize, b: usize) -> usize {
        let (mut lo, mut hi) = (all(1e30), all(-1e30)); for i in &self.items[a..b] { let c = i.min + i.max; lo = lo.min(c); hi = hi.max(c) }
        let d = hi - lo; let mut best = (f32::MAX, 0usize, 0usize);
        for ax in 0..3 {
            let (l, e) = ([lo.x, lo.y, lo.z][ax], [d.x, d.y, d.z][ax]); if e < 1e-7 { continue }
            let mut bin = [(all(1e30), all(-1e30), 0u32); BINS];
            for i in &self.items[a..b] { let c = i.min + i.max; let k = ((([c.x, c.y, c.z][ax] - l) / e * BINS as f32) as usize).min(BINS - 1); let q = &mut bin[k]; q.0 = q.0.min(i.min); q.1 = q.1.max(i.max); q.2 += 1 }
            let mut right = [0f32; BINS]; let (mut rl, mut rh, mut n) = (all(1e30), all(-1e30), 0);
            for k in (1..BINS).rev() { rl = rl.min(bin[k].0); rh = rh.max(bin[k].1); n += bin[k].2; right[k] = area(rl, rh) * ((n + 3) / 4) as f32 }
            let (mut ll, mut lh, mut n) = (all(1e30), all(-1e30), 0);
            for k in 1..BINS { ll = ll.min(bin[k - 1].0); lh = lh.max(bin[k - 1].1); n += bin[k - 1].2; if n == 0 || n as usize == b - a { continue } let c = area(ll, lh) * ((n + 3) / 4) as f32 + right[k]; if c < best.0 { best = (c, ax, k) } }
        }
        if best.0 == f32::MAX { return (a + b) / 2 }
        let (l, e) = ([lo.x, lo.y, lo.z][best.1], [d.x, d.y, d.z][best.1]); let mut m = a;
        for i in a..b { let c = self.items[i].min + self.items[i].max; let k = ((([c.x, c.y, c.z][best.1] - l) / e * BINS as f32) as usize).min(BINS - 1); if k < best.2 { self.items.swap(i, m); m += 1 } }
        if m == a || m == b { (a + b) / 2 } else { m }
    }
    fn leaf(&mut self, a: usize, b: usize) -> u32 {
        let mut v = [[0f32; 4]; 9]; let mut id = [NONE; 4]; let mut flags = [0u32; 4];
        for (k, i) in self.items[a..b].iter().enumerate() {
            let t = i.id as usize * 3; let p = |q: usize| V3::at(self.pos, self.idx[t + q] as usize * 3); let (o, e, f) = (p(0), p(1) - p(0), p(2) - p(0));
            for (q, x) in [o.x, o.y, o.z, e.x, e.y, e.z, f.x, f.y, f.z].into_iter().enumerate() { v[q][k] = x } id[k] = i.id; flags[k] = (self.flags)(i.id as usize)
        }
        let s = |q: usize| f32x4(v[q][0], v[q][1], v[q][2], v[q][3]);
        self.tris.push(Tri4 { v: [s(0), s(1), s(2)], a: [s(3), s(4), s(5)], b: [s(6), s(7), s(8)], id, flags }); LEAF | (self.tris.len() - 1) as u32
    }
    fn node(&mut self, a: usize, b: usize) -> u32 {
        if b - a <= 4 { return self.leaf(a, b) }
        // Two rounds of splitting make up to four children.
        let mut parts = vec![(a, b)];
        while parts.len() < 4 {
            let Some(k) = (0..parts.len()).filter(|&k| parts[k].1 - parts[k].0 > 4).max_by(|&p, &q| { let f = |k: usize| { let (l, h) = self.bounds(parts[k].0, parts[k].1); area(l, h) }; f(p).total_cmp(&f(q)) }) else { break };
            let (x, y) = parts[k]; let m = self.split(x, y); parts[k] = (x, m); parts.push((m, y))
        }
        let at = self.nodes.len(); let (inf, neg) = (f32x4_splat(1e30), f32x4_splat(-1e30)); self.nodes.push(Node { min: [inf; 3], max: [neg; 3], child: [NONE; 4] });
        let mut lo = [[1e30f32; 4]; 3]; let mut hi = [[-1e30f32; 4]; 3]; let mut child = [NONE; 4];
        for (k, &(x, y)) in parts.iter().enumerate() { let (l, h) = self.bounds(x, y); let pad = 1e-5; for (q, (m, n)) in [(l.x, h.x), (l.y, h.y), (l.z, h.z)].into_iter().enumerate() { lo[q][k] = m - pad; hi[q][k] = n + pad } child[k] = self.node(x, y) }
        let s = |v: [f32; 4]| f32x4(v[0], v[1], v[2], v[3]); self.nodes[at] = Node { min: lo.map(s), max: hi.map(s), child }; at as u32
    }
}
impl Bvh {
    pub fn new(pos: &[f32], idx: &[u32], flags: &dyn Fn(usize) -> u32) -> Bvh {
        let n = idx.len() / 3; let mut items = Vec::with_capacity(n);
        for i in 0..n { let p = |q: usize| V3::at(pos, idx[i * 3 + q] as usize * 3); let (a, b, c) = (p(0), p(1), p(2)); if (b - a).cross(c - a).len() > 1e-14 { items.push(Item { min: a.min(b).min(c), max: a.max(b).max(c), id: i as u32 }) } }
        let end = items.len(); let mut b = Build { items, pos, idx, flags, nodes: Vec::with_capacity(end / 5), tris: Vec::with_capacity(end * 2 / 5) };
        let root = if end == 0 { NONE } else { b.node(0, end) }; Bvh { nodes: b.nodes, tris: b.tris, root }
    }
    /// Nearest hit before `far`, or any hit at all when ANY is set. `solid` can reject a hit (cut-out leaves).
    #[inline(always)]
    pub fn cast<const ANY: bool>(&self, o: V3, d: V3, far: f32, mask: u32, solid: impl Fn(u32, f32, f32) -> bool) -> Option<Hit> {
        if self.root == NONE { return None }
        let safe = |x: f32| if x.abs() < 1e-9 { 1e-9f32.copysign(x) } else { x }; let inv = v3(1. / safe(d.x), 1. / safe(d.y), 1. / safe(d.z));
        let s = f32x4_splat; let (ox, oy, oz, dx, dy, dz) = (s(o.x), s(o.y), s(o.z), s(d.x), s(d.y), s(d.z)); let (ix, iy, iz) = (s(inv.x), s(inv.y), s(inv.z));
        let (kx, ky, kz) = (s(-o.x * inv.x), s(-o.y * inv.y), s(-o.z * inv.z)); let (nx, ny, nz) = (d.x < 0., d.y < 0., d.z < 0.); let mut best = Hit { t: far, u: 0., v: 0., tri: NONE };
        let mut stack = [(0u32, 0f32); 96]; stack[0] = (self.root, 0.); let mut n = 1;
        while n > 0 {
            n -= 1; let (c, near) = stack[n]; if near > best.t { continue }
            if c & LEAF != 0 {
                let t = unsafe { self.tris.get_unchecked((c & !LEAF) as usize) };
                let cross = |a: [v128; 3], b: [v128; 3]| [f32x4_relaxed_nmadd(a[2], b[1], f32x4_mul(a[1], b[2])), f32x4_relaxed_nmadd(a[0], b[2], f32x4_mul(a[2], b[0])), f32x4_relaxed_nmadd(a[1], b[0], f32x4_mul(a[0], b[1]))];
                let dot = |a: [v128; 3], b: [v128; 3]| f32x4_relaxed_madd(a[2], b[2], f32x4_relaxed_madd(a[1], b[1], f32x4_mul(a[0], b[0])));
                let dir = [dx, dy, dz]; let p = cross(dir, t.b); let det = dot(t.a, p); let k = f32x4_div(s(1.), det);
                let r = [f32x4_sub(ox, t.v[0]), f32x4_sub(oy, t.v[1]), f32x4_sub(oz, t.v[2])]; let u = f32x4_mul(dot(r, p), k); let q = cross(r, t.a); let v = f32x4_mul(dot(dir, q), k); let z = f32x4_mul(dot(t.b, q), k);
                let zero = s(0.); let ok = v128_and(v128_and(v128_and(f32x4_ge(u, zero), f32x4_ge(v, zero)), f32x4_le(f32x4_add(u, v), s(1.))), v128_and(f32x4_gt(z, s(1e-6)), f32x4_lt(z, s(best.t))));
                let mut m = i32x4_bitmask(ok) as u32; if m == 0 { continue }
                let (mut zs, mut us, mut vs, mut ds) = ([0f32; 4], [0f32; 4], [0f32; 4], [0f32; 4]);
                unsafe { v128_store(zs.as_mut_ptr() as *mut v128, z); v128_store(us.as_mut_ptr() as *mut v128, u); v128_store(vs.as_mut_ptr() as *mut v128, v); v128_store(ds.as_mut_ptr() as *mut v128, det) }
                while m != 0 {
                    let i = m.trailing_zeros() as usize; m &= m - 1; let f = t.flags[i];
                    if f & mask == 0 || zs[i] >= best.t || (f & CULL != 0 && mask & LIGHT == 0 && ds[i] < 0.) { continue }
                    if f & CUTOUT != 0 && !solid(t.id[i], us[i], vs[i]) { continue }
                    best = Hit { t: zs[i], u: us[i], v: vs[i], tri: t.id[i] }; if ANY { return Some(best) }
                }
                continue
            }
            let b = unsafe { self.nodes.get_unchecked(c as usize) };
            let slab = |lo: v128, hi: v128, neg: bool, o: v128, i: v128| { let (a, b) = if neg { (hi, lo) } else { (lo, hi) }; (f32x4_relaxed_madd(a, i, o), f32x4_relaxed_madd(b, i, o)) };
            let (ax, bx) = slab(b.min[0], b.max[0], nx, kx, ix); let (ay, by) = slab(b.min[1], b.max[1], ny, ky, iy); let (az, bz) = slab(b.min[2], b.max[2], nz, kz, iz);
            let t0 = f32x4_pmax(f32x4_pmax(ax, ay), f32x4_pmax(az, s(0.))); let t1 = f32x4_pmin(f32x4_pmin(bx, by), f32x4_pmin(bz, s(best.t)));
            let mut m = i32x4_bitmask(f32x4_le(t0, t1)) as u32; if m == 0 { continue }
            let mut ts = [0f32; 4]; unsafe { v128_store(ts.as_mut_ptr() as *mut v128, t0) }; let from = n;
            while m != 0 {
                let i = m.trailing_zeros() as usize; m &= m - 1; if b.child[i] == NONE || n >= 96 { continue }
                // Kept sorted, so the nearest box is looked into first.
                let mut k = n; while k > from && stack[k - 1].1 < ts[i] { stack[k] = stack[k - 1]; k -= 1 } stack[k] = (b.child[i], ts[i]); n += 1
            }
        }
        if best.tri == NONE { None } else { Some(best) }
    }
}
