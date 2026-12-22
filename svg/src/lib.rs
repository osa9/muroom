//! Turns SVG drawings and small pictures into pixels. Imports nothing at all.
use resvg::{tiny_skia, usvg};
use std::sync::Arc;
static mut FONTS: Option<Arc<usvg::fontdb::Database>> = None;
#[allow(static_mut_refs)]
fn fonts() -> &'static mut Arc<usvg::fontdb::Database> { unsafe { FONTS.get_or_insert_with(Default::default) } }
fn take(p: *mut u8, n: usize) -> Vec<u8> { unsafe { Vec::from_raw_parts(p, n, n) } }

#[no_mangle] pub extern "C" fn reserve(n: usize) -> *mut u8 { let mut v = vec![0u8; n].into_boxed_slice(); let p = v.as_mut_ptr(); std::mem::forget(v); p }
/// role: 0 any, 1 sans-serif, 2 monospace, 3 serif
#[no_mangle] pub extern "C" fn font(p: *mut u8, n: usize, role: u32) {
    let db = Arc::make_mut(fonts()); let before = db.len(); db.load_font_data(take(p, n)); let Some(name) = db.faces().nth(before).and_then(|f| f.families.first().map(|x| x.0.clone())) else { return };
    match role { 1 => { db.set_sans_serif_family(&name); db.set_cursive_family(&name); db.set_fantasy_family(name) } 2 => db.set_monospace_family(name), 3 => db.set_serif_family(name), _ => {} }
}
/// Pixels are RGBA with colour already multiplied by alpha. Returns null when the drawing cannot be read.
#[no_mangle] pub extern "C" fn draw(p: *mut u8, n: usize, w: u32, h: u32) -> *const u8 {
    let data = take(p, n); let opt = usvg::Options { fontdb: fonts().clone(), font_family: "sans-serif".into(), ..Default::default() };
    let Ok(tree) = usvg::Tree::from_data(&data, &opt) else { return std::ptr::null() }; let Some(mut map) = tiny_skia::Pixmap::new(w, h) else { return std::ptr::null() }; let s = tree.size();
    resvg::render(&tree, tiny_skia::Transform::from_scale(w as f32 / s.width(), h as f32 / s.height()), &mut map.as_mut()); let v = map.take().into_boxed_slice(); let q = v.as_ptr(); std::mem::forget(v); q
}
