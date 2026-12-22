//! Paints texture documents: layers of patterns over (colour, height,
//! roughness). Same patterns as the site, but painted straight into the
//! resolution this one picture needs.
use crate::math::*;

pub const LAYER: usize = 40; // numbers per layer, written by scene.ts
#[derive(Clone, Copy, Default)]
struct V4 { c: V3, a: f32 }
type P2 = (f32, f32);

struct Painter { seed: f32 }
impl Painter {
    fn h2(&self, x: f32, y: f32, k: f32) -> f32 { let (a, _, c) = scramble3((x.floor() as i32 + 4096) as u32, (y.floor() as i32 + 4096) as u32, (k * 17. + self.seed * 131.) as i32 as u32); ((a ^ c) >> 8) as f32 / 16777215. }
    fn pn(&self, x: f32, y: f32, px: f32, py: f32, k: f32) -> f32 {
        let (ix, iy) = (x.floor(), y.floor()); let f = |t: f32| t * t * t * (t * (t * 6. - 15.) + 10.); let (fx, fy) = (f(x - ix), f(y - iy)); let (ax, ay, bx, by) = (modf(ix, px), modf(iy, py), modf(ix + 1., px), modf(iy + 1., py));
        mix(mix(self.h2(ax, ay, k), self.h2(bx, ay, k), fx), mix(self.h2(ax, by, k), self.h2(bx, by, k), fx), fy)
    }
    fn fbm(&self, mut x: f32, mut y: f32, mut px: f32, mut py: f32, k: f32) -> f32 { let (mut s, mut a) = (0., 0.5); for i in 0..5 { s += a * self.pn(x, y, px, py, k + i as f32); x *= 2.; y *= 2.; px *= 2.; py *= 2.; a *= 0.5 } s / 0.96875 }
    /// Tone and pores of wood; x runs along the grain.
    fn wood(&self, x: f32, y: f32, px: f32, py: f32, k: f32) -> P2 {
        let w = self.fbm(x, y, px, py, k); let ring = self.fbm(x * 0.5, y, px * 0.5, py, k + 9.); let lines = 0.5 + 0.5 * ((y * 2. + w * 5. + ring * 6.) * 3.14159).sin();
        let fine = self.pn(x * 3., y * 18., px * 3., py * 18., k + 20.); let pores = smooth(0.72, 0.95, self.pn(x * 5., y * 40., px * 5., py * 40., k + 30.)); (sat(mix(w, lines, 0.38) * 0.8 + fine * 0.2), pores)
    }
}
/// Gap and bevel at the edge of a tile. g: how fast each distance changes from one pixel to the next.
fn edge(d: P2, g: P2, gap: f32, bevel: f32) -> (f32, f32) { let (m, w) = if d.0 < d.1 { (d.0, g.0) } else { (d.1, g.1) }; (smooth(gap * 0.5 - w * 0.7, gap * 0.5 + w * 0.7, m), smooth(gap * 0.5, gap * 0.5 + bevel.max(1e-4), m)) }

pub struct Image<'a> { pub w: usize, pub h: usize, pub px: &'a [u8] }
fn picture(im: &Image, x: f32, y: f32) -> V4 {
    if !(0. ..=1.).contains(&x) || !(0. ..=1.).contains(&y) || im.w == 0 { return V4::default() }
    let (u, v) = (x * im.w as f32 - 0.5, y * im.h as f32 - 0.5); let (ix, iy) = (u.floor(), v.floor()); let (fx, fy) = (u - ix, v - iy);
    let p = |i: i32, j: i32| { let o = ((iy as i32 + j).clamp(0, im.h as i32 - 1) as usize * im.w + (ix as i32 + i).clamp(0, im.w as i32 - 1) as usize) * 4; let q = &im.px[o..o + 4]; (v3(q[0] as f32, q[1] as f32, q[2] as f32) / 255., q[3] as f32 / 255.) };
    let ((a, b), (c, d)) = ((p(0, 0), p(1, 0)), (p(0, 1), p(1, 1))); V4 { c: mix3(mix3(a.0, b.0, fx), mix3(c.0, d.0, fx), fy), a: mix(mix(a.1, b.1, fx), mix(c.1, d.1, fx), fy) }
}

/// Colour with alpha, height and roughness at one place.
fn paint(layers: &[f32], images: &[Image], aspect: f32, u: f32, v: f32, px: f32) -> (V4, f32, f32) {
    let (mut prev, mut height, mut rough) = (V4::default(), 0f32, 0f32);
    for l in layers.chunks_exact(LAYER) {
        let (kind, blend, colors) = (l[0] as i32, l[1] as i32, l[2] as i32); let cs = [V3::at(l, 3), V3::at(l, 6), V3::at(l, 9), V3::at(l, 12)];
        let (nx, ny, opacity, gap, bevel, var, grain, contrast, angle, hk, ur) = (l[15], l[16], l[21], l[22], l[23], l[24], l[25], l[26], l[27], l[29], l[30]); let q = Painter { seed: l[28] };
        let at = |i: i32| cs[i.min(colors - 1) as usize]; let pick = |t: f32| { if colors < 2 { return cs[0] } let t = sat(t) * (colors - 1) as f32; let i = (t.floor() as i32).min(colors - 2); mix3(cs[i as usize], cs[i as usize + 1], sat(t - i as f32)) };
        let (mut c, mut a, mut h, mut r) = (cs[0], 1f32, 0f32, ur); let fr = fract;
        match kind {
            0 => {}
            1 => { let t = angle.to_radians(); let (x, y) = (t.sin(), t.cos()); c = pick(((u - 0.5) * x + (v - 0.5) * y) / (x.abs() + y.abs()) + 0.5) }
            2 => { let (x, y) = ((u - 0.5) * aspect.max(1.), (v - 0.5) * (1. / aspect).max(1.)); c = pick((x * x + y * y).sqrt() * 2.) }
            3 => { let f = sat((q.fbm(u * nx, v * ny, nx, ny, 1.) - 0.5) * (1. + contrast * 2.) + 0.5); c = pick(f); h = f; if colors < 2 { a = f } }
            4 => {
                let row = (v * ny).floor(); let x = u * nx + q.h2(row, 3., 2.); let id = (modf(x.floor(), nx), row); let f = (fr(x), fr(v * ny)); let asp = aspect / nx * ny;
                let (ins, e) = edge((f.0.min(1. - f.0) * asp, f.1.min(1. - f.1)), (nx * asp * px, ny * px), gap * 2., bevel * 2.); let hh = q.h2(id.0, id.1, 5.); let shift = (q.h2(id.0, id.1, 6.) * 64.).floor();
                let w = q.wood(u * 4. * nx + shift, v * ny * 2., 4. * nx, ny * 2., 10. + (hh * 5.).floor()); c = mix3(cs[0], pick(hh), var) * mix(1., 0.72 + 0.5 * w.0, grain) * (1. - w.1 * 0.28 * grain) * mix(1., 0.82 + 0.36 * q.h2(id.0, id.1, 8.), var) * mix(0.22, 1., ins * (0.55 + 0.45 * e));
                h = e * 0.85 + w.0 * 0.1 * grain - w.1 * 0.06; r += w.1 * 0.12 + (1. - e) * 0.3 + (q.h2(id.0, id.1, 9.) - 0.5) * 0.08
            }
            5 => {
                let ll = 5.; let (mx, my) = (nx * 2. * ll, ny * 2. * ll); let p = (u * mx, v * my); let i = (p.0.floor(), p.1.floor()); let f = (p.0 - i.0, p.1 - i.1); let d = modf(i.0 - i.1, 2. * ll);
                let (id, s, al) = if d < ll { ((i.0 - d, i.1), (d + f.0, f.1), 0.) } else { let e = 2. * ll - 1. - d; ((i.0, i.1 - e), (e + f.1, f.0), 1.) }; let id = (modf(id.0, mx), modf(id.1, my));
                let (ins, e) = edge((s.0.min(ll - s.0), s.1.min(1. - s.1)), (mx * px, my * px), gap * 2., bevel * 2.); let hh = q.h2(id.0 + al * 577., id.1 + al * 577., 5.); let w = q.wood(s.0 * 0.45 + (hh * 60.).floor() * 7., s.1 * 2. + (q.h2(id.0, id.1, 7.) * 40.).floor() * 5., 512., 512., 11.);
                c = mix3(cs[0], pick(hh), var) * mix(1., 0.74 + 0.46 * w.0, grain) * (1. - w.1 * 0.25 * grain) * mix(1., 0.84 + 0.32 * q.h2(id.0 + al * 31., id.1 + al * 31., 8.), var) * mix(0.25, 1., ins * (0.6 + 0.4 * e)); h = e * 0.8 + w.0 * 0.1; r += w.1 * 0.1 + (1. - e) * 0.3
            }
            6 => { let w = q.wood(u * nx, v * ny, nx, ny, 10.); c = mix3(cs[0], at(1), sat((w.0 - 0.25) * 1.35) * grain) * (1. - w.1 * 0.22 * grain); h = w.0 * 0.12 - w.1 * 0.1; r += w.1 * 0.12 }
            7 | 8 => {
                let gy = v * ny; let gx = u * nx + if kind == 8 { 0.5 * modf(gy.floor(), 2.) } else { 0. }; let id = (modf(gx.floor(), nx), gy.floor()); let f = (fr(gx), fr(gy)); let asp = aspect * ny / nx; let k = if kind == 8 { (q.pn(u * nx * 6., v * ny * 6., nx * 6., ny * 6., 3.) - 0.5) * 0.05 * grain } else { 0. };
                let (ins, e) = edge((f.0.min(1. - f.0) * asp + k, f.1.min(1. - f.1) + k), (nx * asp * px, ny * px), gap, bevel); let ro = q.fbm(u * nx * 4., v * ny * 4., nx * 4., ny * 4., 6.);
                c = mix3(cs[0], at(1), q.h2(id.0, id.1, 4.) * var) * mix(1., 0.75 + 0.5 * ro, grain) * mix(1., 0.9 + 0.2 * q.h2(id.0, id.1, 7.), var); c = mix3(at(2) * (0.85 + 0.3 * ro), c, ins); h = e * 0.9 + ro * 0.25 * grain; r = mix(0.92, ur + (ro - 0.5) * 0.2 * grain, ins)
            }
            9 => c = if modf((u * nx).floor() + (v * ny).floor(), 2.) < 0.5 { cs[0] } else { at(1) },
            10 => { let t = angle.to_radians(); let (k, w) = if t.sin().abs() > 0.7 { (v * ny, ny * px) } else if t.cos().abs() > 0.9 { (u * nx, nx * px) } else { (u * nx + t.sin().signum() * v * nx, 2. * nx * px) }; let f = fr(k); let g = if gap > 0. { gap } else { 0.5 }; let s = smooth(-w, w, f) * smooth(w, -w, f - g); if colors > 1 { c = mix3(at(1), cs[0], s) } else { a = s } h = s }
            11 => { let gy = v * ny; let gx = u * nx + 0.5 * modf(gy.floor(), 2.) * step(0.01, var); let (fx, fy) = ((fr(gx) - 0.5) * aspect * ny / nx, fr(gy) - 0.5); let w = ny * px * 1.2; let s = smooth(gap + w, gap - w, (fx * fx + fy * fy).sqrt()); if colors > 1 { c = mix3(at(1), cs[0], s) } else { a = s } h = s }
            12 => {
                let (gx, gy) = (u * nx, v * ny); let (fx, fy) = (fr(gx) - 0.5, fr(gy) - 0.5); let o = modf(gx.floor() + gy.floor(), 2.) < 0.5; let (cx, cy) = ((fx * 3.14159).cos(), (fy * 3.14159).cos()); h = if o { cx * (0.6 + 0.4 * cy) } else { cy * (0.6 + 0.4 * cx) };
                let w = if o { q.h2(gx, 1., 3.) } else { q.h2(1., gy, 4.) }; c = mix3(at(1), cs[0], sat(h * 1.1)) * (1. - var * 0.35 * w) * (0.9 + 0.2 * q.pn(gx * 3., gy * 3., nx * 3., ny * 3., 5.))
            }
            13 => {
                let st = u * 430.; let s = 0.5 + 0.5 * (fr(st) * 6.28318).cos(); let warp = 0.5 + 0.5 * (v * 58. * 6.28318 + modf(st.floor(), 2.) * 3.14159).cos(); let w = q.h2(modf(st.floor(), 430.), (v * 3.).floor(), 2.); let big = q.fbm(u * 8., v * 4., 8., 4., 7.);
                c = mix3(cs[0], at(1), 0.25 * w + 0.5 * big * grain) * ((0.80 + 0.2 * s) * (0.9 + 0.1 * warp)); h = s * 0.35 + warp * 0.25; let d = v.min(1. - v); let b = smooth(gap + 0.0008, gap - 0.0008, d); let w2 = 0.5 + 0.5 * (u * 600. * 6.28318).cos() * (v * 300. * 6.28318).cos();
                c = mix3(c, at(2) * (0.8 + 0.3 * w2), b); h = mix(h, 0.9 + 0.1 * w2, b); c *= 1. - 0.35 * smooth(0.004, 0., u.min(1. - u)) - 0.3 * smooth(0.0025, 0., (d - gap).abs()); r = mix(r, 0.95, b)
            }
            14 => { h = q.pn(u * nx, v * ny, nx, ny, 2.) * 0.6 + q.pn(u * nx * 3., v * ny * 3., nx * 3., ny * 3., 3.) * 0.4; c = mix3(at(1), cs[0], h) * (0.86 + 0.28 * q.fbm(u * 4., v * 4., 4., 4., 8.)) }
            15 => { let f = q.fbm(u * nx * 3., v * ny * 3., nx * 3., ny * 3., 2.); let g = q.fbm(u * nx, v * ny, nx, ny, 5.); h = f * 0.8 + smooth(0.45, 0.6, g) * 0.3; c = mix3(at(1), cs[0], sat(g * 0.6 + f * 0.5)) }
            16 => {
                let f = q.fbm(u * nx, v * ny, nx, ny, 2.); let g = q.fbm(u * nx * 8., v * ny * 8., nx * 8., ny * 8., 5.); let (x, y) = (u * nx * 14., v * ny * 14.); let (ix, iy) = (modf(x.floor(), nx * 14.), modf(y.floor(), ny * 14.)); let (ox, oy) = (fr(x) - 0.3 - 0.4 * q.h2(ix, iy, 6.), fr(y) - 0.3 - 0.4 * q.h2(ix, iy, 7.));
                let hole = smooth(0.16 * q.h2(ix, iy, 9.), 0., (ox * ox + oy * oy).sqrt()) * step(0.72, q.h2(ix, iy, 8.)); c = mix3(cs[0], at(1), sat((f - 0.3) * 1.6)) * (0.9 + 0.2 * g * grain) * (1. - hole * 0.45); h = f * 0.25 + g * 0.25 - hole * 0.6; r += (g - 0.5) * 0.15
            }
            17 => {
                let (x, y) = (u * nx, v * ny); let (sx, sy) = (q.fbm(x, y, nx, ny, 2.), q.fbm(x + 3., y + 3., nx, ny, 4.)); let v1 = (q.pn(x * 2. + sx * 3.2, y * 2. + sy * 3.2, nx * 2., ny * 2., 6.) - 0.5).abs(); let v2 = (q.fbm(x * 3. + sx * 2.5, y * 3. + sy * 2.5, nx * 3., ny * 3., 9.) - 0.5).abs();
                let w = smooth(0.09, 0., v1) * 0.75 * smooth(0.3, 0.7, sx) + smooth(0.035, 0., v2) * 0.4; c = mix3(cs[0], at(1), sat(w)); c = mix3(c, at(1), 0.12 * sy)
            }
            18 => { let y = v * ny; let f = q.pn(u * 3., y, 3., ny, 3.) * 0.5 + q.pn(u * 7., y * 2., 7., ny * 2., 4.) * 0.5; c = mix3(at(1), cs[0], f); h = f * 0.3; r += (f - 0.5) * 0.25 }
            19 => {
                let (x, y) = (u * nx, v * ny); let (ix, iy) = (x.floor(), y.floor()); let (mut d1, mut d2) = (9f32, 9f32);
                for j in -1..=1 { for i in -1..=1 { let g = (ix + i as f32, iy + j as f32); let m = (modf(g.0, nx), modf(g.1, ny)); let (dx, dy) = (g.0 + 0.15 + 0.7 * q.h2(m.0, m.1, 2.) - x, g.1 + 0.15 + 0.7 * q.h2(m.0, m.1, 3.) - y); let d = (dx * dx + dy * dy).sqrt(); if d < d1 { d2 = d1; d1 = d } else { d2 = d2.min(d) } } }
                let e = smooth(0., 0.28, d2 - d1); h = e * 0.7 + 0.1 * q.pn(x * 4., y * 4., nx * 4., ny * 4., 6.); c = mix3(at(1) * 0.8, cs[0], e * 0.7 + 0.3); r += (1. - e) * 0.2
            }
            _ => { let t = images.get(l[31] as usize).map(|im| picture(im, (u - l[17]) / l[19], ((1. - v) - l[18]) / l[20])).unwrap_or_default(); a = t.a; c = if t.a > 0. { t.c / t.a } else { ZERO } }
        }
        a *= opacity; let b = prev.c; let screen = ONE - (ONE - b) * (ONE - c);
        let m = match blend { 1 => b * c, 2 => screen, 3 => { let f = |b: f32, c: f32| if b < 0.5 { 2. * b * c } else { 1. - 2. * (1. - b) * (1. - c) }; v3(f(b.x, c.x), f(b.y, c.y), f(b.z, c.z)) } 4 => b + c, _ => c };
        let old = prev.a; prev = if blend == 0 { let oa = a + old * (1. - a); V4 { c: if oa > 0. { (m * a + b * (old * (1. - a))) / oa } else { m }, a: oa } } else { V4 { c: mix3(b, m, a), a: old } };
        prev.c = prev.c.max(ZERO).min(ONE);
        let flat = kind >= 20 || kind <= 2; let drawn = flat || (9..=11).contains(&kind); let hh = if flat { 0. } else { h * hk };
        height = if blend == 0 && !drawn { mix(height, hh, a) } else { height + hh * a }; if ur >= 0. { rough = mix(rough, sat(r), a) }
    }
    (prev, height, rough)
}

pub struct Texture { pub size: usize, pub color: Vec<Vec<[u8; 4]>>, pub surf: Vec<Vec<[u8; 4]>>, pub mean: V3 }
#[derive(Clone, Copy, Default)]
pub struct Sample { pub color: V3, pub a: f32, pub nx: f32, pub ny: f32, pub rough: f32 }
impl Texture {
    pub fn empty(size: usize) -> Texture { Texture { size, color: vec![vec![[0; 4]; size * size]], surf: vec![vec![[0; 4]; size * size]], mean: ONE } }
    /// Paints one row. `over` × `over` finer places are averaged into each pixel.
    pub fn row(&self, y: usize, over: usize, layers: &[f32], images: &[Image], aspect: f32, strength: f32, out: (*mut [u8; 4], *mut [u8; 4])) {
        let n = self.size * over; let e = 1. / n as f32; let bump = strength * n as f32 / 1024. * 2.2;
        // One row more on each side: slopes need the neighbours' height.
        let rows: Vec<Vec<(V4, f32, f32)>> = (0..over + 2).map(|j| { let v = (y * over + j) as f32 - 0.5; (0..n).map(|x| paint(layers, images, aspect, (x as f32 + 0.5) * e, fract(v * e), e)).collect() }).collect();
        for x in 0..self.size {
            let (mut c, mut a, mut nx, mut ny, mut r) = (ZERO, 0., 0., 0., 0.);
            for j in 1..=over { for i in 0..over {
                let k = x * over + i; let p = &rows[j][k]; c += p.0.c * p.0.a; a += p.0.a; r += p.2; let dx = rows[j][(k + 1) % n].1 - rows[j][(k + n - 1) % n].1; let dy = rows[j + 1][k].1 - rows[j - 1][k].1;
                let m = v3(-dx * bump, -dy * aspect * bump, 1.).unit(); nx += m.x; ny += m.y
            } }
            let k = 1. / (over * over) as f32; let b = |x: f32| (sat(x) * 255. + 0.5) as u8; if a > 0. { c = c / a }
            unsafe { *out.0.add(y * self.size + x) = [b(c.x), b(c.y), b(c.z), b(a * k)]; *out.1.add(y * self.size + x) = [b(nx * k * 0.5 + 0.5), b(ny * k * 0.5 + 0.5), b(r * k), 255] }
        }
    }
    pub fn finish(&mut self) {
        let half = |s: &Vec<[u8; 4]>, n: usize| { let m = n / 2; (0..m * m).map(|i| { let (x, y) = (i % m * 2, i / m * 2); let q = |c: usize| ((s[y * n + x][c] as u32 + s[y * n + x + 1][c] as u32 + s[(y + 1) * n + x][c] as u32 + s[(y + 1) * n + x + 1][c] as u32 + 2) / 4) as u8; [q(0), q(1), q(2), q(3)] }).collect::<Vec<_>>() };
        let mut n = self.size; while n > 1 { let (a, b) = (half(self.color.last().unwrap(), n), half(self.surf.last().unwrap(), n)); self.color.push(a); self.surf.push(b); n /= 2 }
        let mut s = ZERO; let k = self.color.len().saturating_sub(5); let l = &self.color[k]; for p in l { s += v3(p[0] as f32, p[1] as f32, p[2] as f32).div(255.).pow(2.2) * (p[3] as f32 / 255.) } self.mean = s / l.len() as f32
    }
    /// `width`: how much of the texture (in repeats) the pixel covers.
    pub fn at(&self, u: f32, v: f32, width: f32) -> Sample {
        let lod = (width * self.size as f32).max(1e-6).log2(); let k = clamp(lod + 0.25, 0., (self.color.len() - 1) as f32) as usize; let n = self.size >> k; let nf = n as f32;
        let (x, y) = (fract(u) * nf - 0.5, fract(v) * nf - 0.5); let (ix, iy) = (x.floor(), y.floor()); let (fx, fy) = (x - ix, y - iy); let mask = n as i32 - 1; let (x0, y0, x1, y1) = (ix as i32 & mask, iy as i32 & mask, (ix as i32 + 1) & mask, (iy as i32 + 1) & mask);
        let w = [(1. - fx) * (1. - fy), fx * (1. - fy), (1. - fx) * fy, fx * fy]; let o = [(y0 * n as i32 + x0) as usize, (y0 * n as i32 + x1) as usize, (y1 * n as i32 + x0) as usize, (y1 * n as i32 + x1) as usize];
        let (mut c, mut s) = ([0f32; 4], [0f32; 3]); for i in 0..4 { let (p, q) = (self.color[k][o[i]], self.surf[k][o[i]]); for j in 0..4 { c[j] += p[j] as f32 * w[i] } for j in 0..3 { s[j] += q[j] as f32 * w[i] } }
        Sample { color: (v3(c[0], c[1], c[2]) / 255.).pow(2.2), a: c[3] / 255., nx: s[0] / 127.5 - 1., ny: s[1] / 127.5 - 1., rough: s[2] / 255. }
    }
}
use std::ops::Div;
