//! The arithmetic of `net.ts`, four numbers at a time. Built by `scripts/scan/kernel.sh` into
//! `kernel.wasm`, which is kept in git, so building the app does not need this.
//! Pictures are kept a channel after another, each `h` rows of `w`.
#![no_std]
use core::arch::wasm32::*;

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    unreachable()
}

const P: usize = 8; // pixels at a time
static mut PACK: [f32; P * 512] = [0.0; P * 512];

/// 1x1: every output channel is a sum of all the input channels. `relu` cuts what is below zero.
#[no_mangle]
pub unsafe extern "C" fn point(x: *const f32, k: *const f32, bias: *const f32, y: *mut f32, ci: usize, co: usize, n: usize, relu: u32) {
    let pack = &raw mut PACK as *mut f32;
    let low = f32x4_splat(if relu != 0 { 0.0 } else { f32::NEG_INFINITY });
    let mut at = 0;
    while at < n {
        let m = if n - at < P { n - at } else { P };
        for c in 0..ci {
            let (from, to) = (x.add(c * n + at), pack.add(c * P));
            if m == P {
                v128_store(to as *mut v128, v128_load(from as *const v128));
                v128_store(to.add(4) as *mut v128, v128_load(from.add(4) as *const v128));
            } else {
                for i in 0..P { *to.add(i) = if i < m { *from.add(i) } else { 0.0 } }
            }
        }
        let mut o = 0;
        while o < co {
            let g = if co - o < 4 { co - o } else { 4 };
            let mut a = [f32x4_splat(0.0); 8];
            for j in 0..g { let b = f32x4_splat(*bias.add(o + j)); a[j * 2] = b; a[j * 2 + 1] = b }
            if g == 4 {
                let [mut a0, mut a1, mut a2, mut a3, mut a4, mut a5, mut a6, mut a7] = a;
                let (k0, k1, k2, k3) = (k.add(o * ci), k.add((o + 1) * ci), k.add((o + 2) * ci), k.add((o + 3) * ci));
                for c in 0..ci {
                    let (u, v) = (v128_load(pack.add(c * P) as *const v128), v128_load(pack.add(c * P + 4) as *const v128));
                    let w = v128_load32_splat(k0.add(c) as *const u32); a0 = f32x4_add(a0, f32x4_mul(w, u)); a1 = f32x4_add(a1, f32x4_mul(w, v));
                    let w = v128_load32_splat(k1.add(c) as *const u32); a2 = f32x4_add(a2, f32x4_mul(w, u)); a3 = f32x4_add(a3, f32x4_mul(w, v));
                    let w = v128_load32_splat(k2.add(c) as *const u32); a4 = f32x4_add(a4, f32x4_mul(w, u)); a5 = f32x4_add(a5, f32x4_mul(w, v));
                    let w = v128_load32_splat(k3.add(c) as *const u32); a6 = f32x4_add(a6, f32x4_mul(w, u)); a7 = f32x4_add(a7, f32x4_mul(w, v));
                }
                a = [a0, a1, a2, a3, a4, a5, a6, a7];
            } else {
                for j in 0..g {
                    for c in 0..ci {
                        let w = f32x4_splat(*k.add((o + j) * ci + c));
                        a[j * 2] = f32x4_add(a[j * 2], f32x4_mul(w, v128_load(pack.add(c * P) as *const v128)));
                        a[j * 2 + 1] = f32x4_add(a[j * 2 + 1], f32x4_mul(w, v128_load(pack.add(c * P + 4) as *const v128)));
                    }
                }
            }
            for j in 0..g {
                let to = y.add((o + j) * n + at);
                let (u, v) = (f32x4_pmax(low, a[j * 2]), f32x4_pmax(low, a[j * 2 + 1]));
                if m == P {
                    v128_store(to as *mut v128, u);
                    v128_store(to.add(4) as *mut v128, v);
                } else {
                    let mut t = [0f32; P];
                    v128_store(t.as_mut_ptr() as *mut v128, u);
                    v128_store(t.as_mut_ptr().add(4) as *mut v128, v);
                    for i in 0..m { *to.add(i) = t[i] }
                }
            }
            o += g;
        }
        at += m;
    }
}

/// 3x3 with a border of zeros, added to what is in `y`: one input channel into one output channel.
#[inline(always)]
unsafe fn three(x: *const f32, k: *const f32, y: *mut f32, h: usize, w: usize, s: usize) {
    let (oh, ow) = (h.div_ceil(s), w.div_ceil(s));
    for r in 0..oh {
        let row = r * s;
        let to = y.add(r * ow);
        for dy in 0..3usize {
            if row + dy < 1 || row + dy > h { continue }
            let from = x.add((row + dy - 1) * w);
            let (a, b, c) = (*k.add(dy * 3), *k.add(dy * 3 + 1), *k.add(dy * 3 + 2));
            let one = |i: usize| -> f32 {
                let p = i * s;
                (if p > 0 { *from.add(p - 1) * a } else { 0.0 }) + *from.add(p) * b + (if p + 1 < w { *from.add(p + 1) * c } else { 0.0 })
            };
            *to += one(0);
            let mut i = 1;
            let (va, vb, vc) = (f32x4_splat(a), f32x4_splat(b), f32x4_splat(c));
            if s == 1 {
                while i + 4 < ow {
                    let sum = f32x4_add(f32x4_add(f32x4_mul(va, v128_load(from.add(i - 1) as *const v128)), f32x4_mul(vb, v128_load(from.add(i) as *const v128))), f32x4_mul(vc, v128_load(from.add(i + 1) as *const v128)));
                    v128_store(to.add(i) as *mut v128, f32x4_add(v128_load(to.add(i) as *const v128), sum));
                    i += 4;
                }
            } else {
                while i * 2 + 9 < w {
                    let p = from.add(i * 2);
                    let (l0, l1) = (v128_load(p.sub(1) as *const v128), v128_load(p.add(3) as *const v128));
                    let (r0, r1) = (v128_load(p.add(1) as *const v128), v128_load(p.add(5) as *const v128));
                    let (left, mid, right) = (i32x4_shuffle::<0, 2, 4, 6>(l0, l1), i32x4_shuffle::<1, 3, 5, 7>(l0, l1), i32x4_shuffle::<0, 2, 4, 6>(r0, r1));
                    let sum = f32x4_add(f32x4_add(f32x4_mul(va, left), f32x4_mul(vb, mid)), f32x4_mul(vc, right));
                    v128_store(to.add(i) as *mut v128, f32x4_add(v128_load(to.add(i) as *const v128), sum));
                    i += 4;
                }
            }
            while i < ow { *to.add(i) += one(i); i += 1 }
        }
    }
}

unsafe fn fill(y: *mut f32, n: usize, v: f32) { for i in 0..n { *y.add(i) = v } }
unsafe fn cut(y: *mut f32, n: usize) { for i in 0..n { if *y.add(i) < 0.0 { *y.add(i) = 0.0 } } }

/// 3x3, each channel by itself, and what is below zero cut.
#[no_mangle]
pub unsafe extern "C" fn depth(x: *const f32, k: *const f32, bias: *const f32, y: *mut f32, c: usize, h: usize, w: usize, s: usize) {
    let n = h.div_ceil(s) * w.div_ceil(s);
    for i in 0..c {
        fill(y.add(i * n), n, *bias.add(i));
        three(x.add(i * h * w), k.add(i * 9), y.add(i * n), h, w, s);
        cut(y.add(i * n), n);
    }
}

/// 3x3, every channel from all of them, and what is below zero cut.
#[no_mangle]
pub unsafe extern "C" fn full(x: *const f32, k: *const f32, bias: *const f32, y: *mut f32, ci: usize, co: usize, h: usize, w: usize, s: usize) {
    let n = h.div_ceil(s) * w.div_ceil(s);
    for o in 0..co {
        fill(y.add(o * n), n, *bias.add(o));
        for i in 0..ci { three(x.add(i * h * w), k.add((o * ci + i) * 9), y.add(o * n), h, w, s) }
        cut(y.add(o * n), n);
    }
}

/// Adds `x` to `y`.
#[no_mangle]
pub unsafe extern "C" fn add(x: *const f32, y: *mut f32, n: usize) {
    for i in 0..n { *y.add(i) += *x.add(i) }
}

/// Adds `x`, twice as large, to `y`, which has `h` rows of `w`.
#[no_mangle]
pub unsafe extern "C" fn add_doubled(x: *const f32, y: *mut f32, c: usize, h: usize, w: usize) {
    for i in 0..c { for r in 0..h { for q in 0..w { *y.add((i * h + r) * w + q) += *x.add((i * (h / 2) + r / 2) * (w / 2) + q / 2) } } }
}
