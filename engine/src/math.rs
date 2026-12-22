//! Small vectors and random numbers.
use std::ops::*;

#[derive(Clone, Copy, Default, Debug, PartialEq)]
#[repr(C)]
pub struct V3 { pub x: f32, pub y: f32, pub z: f32 }
pub const fn v3(x: f32, y: f32, z: f32) -> V3 { V3 { x, y, z } }
pub const fn all(x: f32) -> V3 { V3 { x, y: x, z: x } }
pub const ZERO: V3 = all(0.);
pub const ONE: V3 = all(1.);
macro_rules! op { ($t:ident, $f:ident, $a:ident, $g:ident, $o:tt) => {
    impl $t for V3 { type Output = V3; #[inline(always)] fn $f(self, b: V3) -> V3 { v3(self.x $o b.x, self.y $o b.y, self.z $o b.z) } }
    impl $t<f32> for V3 { type Output = V3; #[inline(always)] fn $f(self, b: f32) -> V3 { v3(self.x $o b, self.y $o b, self.z $o b) } }
    impl $a for V3 { #[inline(always)] fn $g(&mut self, b: V3) { *self = *self $o b } }
    impl $a<f32> for V3 { #[inline(always)] fn $g(&mut self, b: f32) { *self = *self $o b } }
} }
op!(Add, add, AddAssign, add_assign, +);
op!(Sub, sub, SubAssign, sub_assign, -);
op!(Mul, mul, MulAssign, mul_assign, *);
op!(Div, div, DivAssign, div_assign, /);
impl Neg for V3 { type Output = V3; #[inline(always)] fn neg(self) -> V3 { v3(-self.x, -self.y, -self.z) } }
impl V3 {
    #[inline(always)] pub fn dot(self, b: V3) -> f32 { self.x * b.x + self.y * b.y + self.z * b.z }
    #[inline(always)] pub fn cross(self, b: V3) -> V3 { v3(self.y * b.z - self.z * b.y, self.z * b.x - self.x * b.z, self.x * b.y - self.y * b.x) }
    #[inline(always)] pub fn len(self) -> f32 { self.dot(self).sqrt() }
    #[inline(always)] pub fn unit(self) -> V3 { let l = self.len(); if l > 1e-20 { self / l } else { v3(0., 1., 0.) } }
    #[inline(always)] pub fn min(self, b: V3) -> V3 { v3(self.x.min(b.x), self.y.min(b.y), self.z.min(b.z)) }
    #[inline(always)] pub fn max(self, b: V3) -> V3 { v3(self.x.max(b.x), self.y.max(b.y), self.z.max(b.z)) }
    #[inline(always)] pub fn top(self) -> f32 { self.x.max(self.y).max(self.z) }
    #[inline(always)] pub fn lum(self) -> f32 { self.x * 0.2126 + self.y * 0.7152 + self.z * 0.0722 }
    #[inline(always)] pub fn abs(self) -> V3 { v3(self.x.abs(), self.y.abs(), self.z.abs()) }
    pub fn pow(self, p: f32) -> V3 { v3(self.x.max(0.).powf(p), self.y.max(0.).powf(p), self.z.max(0.).powf(p)) }
    pub fn ok(self) -> bool { (self.x + self.y + self.z).is_finite() }
    pub fn at(s: &[f32], i: usize) -> V3 { v3(s[i], s[i + 1], s[i + 2]) }
}
#[inline(always)] pub fn mix(a: f32, b: f32, t: f32) -> f32 { a + (b - a) * t }
#[inline(always)] pub fn mix3(a: V3, b: V3, t: f32) -> V3 { a + (b - a) * t }
#[inline(always)] pub fn clamp(x: f32, a: f32, b: f32) -> f32 { x.max(a).min(b) }
#[inline(always)] pub fn sat(x: f32) -> f32 { clamp(x, 0., 1.) }
#[inline(always)] pub fn smooth(a: f32, b: f32, x: f32) -> f32 { let t = sat((x - a) / (b - a)); t * t * (3. - 2. * t) }
#[inline(always)] pub fn step(e: f32, x: f32) -> f32 { if x < e { 0. } else { 1. } }
#[inline(always)] pub fn fract(x: f32) -> f32 { x - x.floor() }
#[inline(always)] pub fn modf(a: f32, b: f32) -> f32 { a - b * (a / b).floor() }

/// Two axes at right angles to a direction.
#[inline(always)] pub fn basis(n: V3) -> (V3, V3) {
    let s = if n.z >= 0. { 1. } else { -1. }; let a = -1. / (s + n.z); let b = n.x * n.y * a;
    (v3(1. + s * n.x * n.x * a, s * b, -s * n.x), v3(b, s + n.y * n.y * a, -n.y))
}
/// Cosine and sine of a share of a full turn, good to about 1e-5. Only for picking directions.
#[inline(always)] pub fn turn(u: f32) -> (f32, f32) {
    let x = fract(u) * 4.; let k = x.floor(); let a = (x - k - 0.5) * std::f32::consts::FRAC_PI_2; let q = a * a; let s = a * (1. - q * (1. / 6. - q * (1. / 120. - q / 5040.))); let c = 1. - q * (0.5 - q * (1. / 24. - q / 720.));
    match k as i32 { 0 => (c, s), 1 => (-s, c), 2 => (-c, -s), _ => (s, -c) }
}
/// Direction around n, more likely where light counts more (cosine).
#[inline(always)] pub fn hemi(n: V3, u: f32, v: f32) -> V3 {
    let (c, s) = turn(u); let q = v.sqrt(); let (t, b) = basis(n);
    (t * (c * q) + b * (s * q) + n * (1. - v).max(0.).sqrt()).unit()
}

#[derive(Clone, Copy)]
pub struct Rng(pub u32);
impl Rng {
    pub fn new(x: u32, y: u32, z: u32) -> Rng { Rng(scramble(x, y, z)) }
    #[inline(always)] pub fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(747796405).wrapping_add(2891336453); let s = self.0;
        let w = ((s >> ((s >> 28) + 4)) ^ s).wrapping_mul(277803737); (((w >> 22) ^ w) >> 8) as f32 / 16777216.
    }
}
pub fn scramble3(x: u32, y: u32, z: u32) -> (u32, u32, u32) {
    let f = |v: u32| v.wrapping_mul(1664525).wrapping_add(1013904223); let (mut x, mut y, mut z) = (f(x), f(y), f(z));
    x = x.wrapping_add(y.wrapping_mul(z)); y = y.wrapping_add(z.wrapping_mul(x)); z = z.wrapping_add(x.wrapping_mul(y));
    x ^= x >> 16; y ^= y >> 16; z ^= z >> 16;
    x = x.wrapping_add(y.wrapping_mul(z)); y = y.wrapping_add(z.wrapping_mul(x)); z = z.wrapping_add(x.wrapping_mul(y)); (x, y, z)
}
pub fn scramble(x: u32, y: u32, z: u32) -> u32 { scramble3(x, y, z).0 }
