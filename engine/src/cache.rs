//! Light that arrived at places rays have already visited. Bounced light reads
//! it instead of following every path to its end. The room is divided into
//! small cells, one set per facing direction; every thread adds to them.
use crate::math::*;
use std::sync::atomic::{AtomicU32, Ordering::Relaxed};

const BITS: u32 = 18;
const CELL: f32 = 0.09;
const SCALE: f32 = 1024.;
pub const ENOUGH: u32 = 1500;
#[derive(Default)]
struct Cell { key: AtomicU32, n: AtomicU32, r: AtomicU32, g: AtomicU32, b: AtomicU32 }
pub struct Cache { cells: Vec<Cell> }
impl Cache {
    pub fn new() -> Cache { Cache { cells: (0..1 << BITS).map(|_| Cell::default()).collect() } }
    pub fn none() -> Cache { Cache { cells: vec![] } }
    /// Index of the cell for a place and facing, or none when the table is crowded there.
    pub fn find(&self, p: V3, n: V3) -> Option<usize> {
        let q = |x: f32| (x / CELL).floor() as i32 as u32; let a = n.abs(); let side = if a.x > a.y && a.x > a.z { if n.x > 0. { 0 } else { 1 } } else if a.y > a.z { if n.y > 0. { 2 } else { 3 } } else if n.z > 0. { 4 } else { 5 };
        let (h, k, _) = scramble3(q(p.x), q(p.y).wrapping_add(side * 7919), q(p.z)); let key = k | 1; let mask = (1usize << BITS) - 1;
        for i in 0..6 { let at = (h as usize + i) & mask; let c = &self.cells[at]; let v = c.key.load(Relaxed); if v == key { return Some(at) } if v == 0 { match c.key.compare_exchange(0, key, Relaxed, Relaxed) { Ok(_) => return Some(at), Err(v) if v == key => return Some(at), _ => {} } } } None
    }
    pub fn count(&self, at: usize) -> u32 { self.cells[at].n.load(Relaxed) }
    pub fn read(&self, at: usize) -> V3 { let c = &self.cells[at]; let k = 1. / (SCALE * c.n.load(Relaxed).max(1) as f32); v3(c.r.load(Relaxed) as f32, c.g.load(Relaxed) as f32, c.b.load(Relaxed) as f32) * k }
    pub fn add(&self, at: usize, e: V3, r: &mut Rng) { let c = &self.cells[at]; let mut f = |x: f32| (clamp(x, 0., 60.) * SCALE + r.next()) as u32; c.r.fetch_add(f(e.x), Relaxed); c.g.fetch_add(f(e.y), Relaxed); c.b.fetch_add(f(e.z), Relaxed); c.n.fetch_add(1, Relaxed); }
    pub const CELL: f32 = CELL;
}
