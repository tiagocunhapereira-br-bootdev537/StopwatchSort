/*
 * Stopwatch Sort
 * Copyright (c) 2026 Tiago
 * Licensed under the MIT License.
 */
use std::num::NonZeroUsize;
use std::thread;

pub const SMALL_THRESHOLD: usize = 2048;
pub const PARALLEL_THRESHOLD: usize = 250_000;

#[derive(Clone, Copy)]
struct SendPtr(*mut u32);
unsafe impl Send for SendPtr {}
unsafe impl Sync for SendPtr {}

pub fn sort(input: &mut [f32]) {
    let n = input.len();
    if n <= 1 {
        return;
    }
    if n < SMALL_THRESHOLD {
        input.sort_by(|a, b| a.total_cmp(b));
        return;
    }
    let raw = unsafe { std::slice::from_raw_parts_mut(input.as_mut_ptr() as *mut u32, n) };
    sort_impl(raw, 0);
}

pub fn sort_i32(input: &mut [i32]) {
    let n = input.len();
    if n <= 1 {
        return;
    }
    if n < SMALL_THRESHOLD {
        input.sort_unstable();
        return;
    }
    let raw = unsafe { std::slice::from_raw_parts_mut(input.as_mut_ptr() as *mut u32, n) };
    sort_impl(raw, 1);
}

pub fn sort_u32(input: &mut [u32]) {
    let n = input.len();
    if n <= 1 {
        return;
    }
    if n < SMALL_THRESHOLD {
        input.sort_unstable();
        return;
    }
    sort_impl(input, 2);
}

fn sort_impl(raw: &mut [u32], type_mode: u8) {
    let n = raw.len();
    if n < PARALLEL_THRESHOLD {
        sort_single(raw, type_mode);
        return;
    }

    let hw = thread::available_parallelism()
        .map(NonZeroUsize::get)
        .unwrap_or(1);
    let num_workers = (hw / 2).clamp(1, 8);

    let mut work = vec![0u32; n];
    let mut hists = vec![0i32; num_workers * 65536];
    let per_worker = n.div_ceil(num_workers);

    let mut first = raw[0];
    if type_mode == 0 {
        if (first & 0x7FFF_FFFF) > 0x7F80_0000 {
            first = 0x7FC0_0000;
        }
        first ^= if (first & 0x8000_0000) != 0 {
            0xFFFF_FFFF
        } else {
            0x8000_0000
        };
    } else if type_mode == 1 {
        first ^= 0x8000_0000;
    }

    let raw_ptr = SendPtr(raw.as_mut_ptr());
    let work_ptr = SendPtr(work.as_mut_ptr());

    thread::scope(|s| {
        for (id, hist) in hists.chunks_mut(65536).enumerate() {
            let start = (id * per_worker).min(n);
            let end = (start + per_worker).min(n);
            s.spawn(move || {
                let p = raw_ptr;
                let slice = unsafe { std::slice::from_raw_parts_mut(p.0.add(start), end - start) };
                let unroll_end = slice.len() & !3;
                let mut i = 0;

                if type_mode == 0 {
                    while i < unroll_end {
                        let mut b0 = slice[i];
                        let mut b1 = slice[i + 1];
                        let mut b2 = slice[i + 2];
                        let mut b3 = slice[i + 3];

                        if (b0 & 0x7FFF_FFFF) > 0x7F80_0000 { b0 = 0x7FC0_0000; }
                        if (b1 & 0x7FFF_FFFF) > 0x7F80_0000 { b1 = 0x7FC0_0000; }
                        if (b2 & 0x7FFF_FFFF) > 0x7F80_0000 { b2 = 0x7FC0_0000; }
                        if (b3 & 0x7FFF_FFFF) > 0x7F80_0000 { b3 = 0x7FC0_0000; }

                        b0 ^= if (b0 & 0x8000_0000) != 0 { 0xFFFF_FFFF } else { 0x8000_0000 };
                        b1 ^= if (b1 & 0x8000_0000) != 0 { 0xFFFF_FFFF } else { 0x8000_0000 };
                        b2 ^= if (b2 & 0x8000_0000) != 0 { 0xFFFF_FFFF } else { 0x8000_0000 };
                        b3 ^= if (b3 & 0x8000_0000) != 0 { 0xFFFF_FFFF } else { 0x8000_0000 };

                        slice[i] = b0;
                        slice[i + 1] = b1;
                        slice[i + 2] = b2;
                        slice[i + 3] = b3;

                        hist[(b0 & 0xFFFF) as usize] += 1;
                        hist[(b1 & 0xFFFF) as usize] += 1;
                        hist[(b2 & 0xFFFF) as usize] += 1;
                        hist[(b3 & 0xFFFF) as usize] += 1;
                        i += 4;
                    }
                    while i < slice.len() {
                        let mut b = slice[i];
                        if (b & 0x7FFF_FFFF) > 0x7F80_0000 { b = 0x7FC0_0000; }
                        b ^= if (b & 0x8000_0000) != 0 { 0xFFFF_FFFF } else { 0x8000_0000 };
                        slice[i] = b;
                        hist[(b & 0xFFFF) as usize] += 1;
                        i += 1;
                    }
                } else if type_mode == 1 {
                    while i < unroll_end {
                        let b0 = slice[i] ^ 0x8000_0000;
                        let b1 = slice[i + 1] ^ 0x8000_0000;
                        let b2 = slice[i + 2] ^ 0x8000_0000;
                        let b3 = slice[i + 3] ^ 0x8000_0000;
                        slice[i] = b0;
                        slice[i + 1] = b1;
                        slice[i + 2] = b2;
                        slice[i + 3] = b3;
                        hist[(b0 & 0xFFFF) as usize] += 1;
                        hist[(b1 & 0xFFFF) as usize] += 1;
                        hist[(b2 & 0xFFFF) as usize] += 1;
                        hist[(b3 & 0xFFFF) as usize] += 1;
                        i += 4;
                    }
                    while i < slice.len() {
                        let b = slice[i] ^ 0x8000_0000;
                        slice[i] = b;
                        hist[(b & 0xFFFF) as usize] += 1;
                        i += 1;
                    }
                } else {
                    while i < unroll_end {
                        hist[(slice[i] & 0xFFFF) as usize] += 1;
                        hist[(slice[i + 1] & 0xFFFF) as usize] += 1;
                        hist[(slice[i + 2] & 0xFFFF) as usize] += 1;
                        hist[(slice[i + 3] & 0xFFFF) as usize] += 1;
                        i += 4;
                    }
                    while i < slice.len() {
                        hist[(slice[i] & 0xFFFF) as usize] += 1;
                        i += 1;
                    }
                }
            });
        }
    });

    let skip0 = prefix_sums(&mut hists, num_workers, n, (first & 0xFFFF) as usize);
    let mut in_work = false;

    if !skip0 {
        thread::scope(|s| {
            for (id, hist) in hists.chunks_mut(65536).enumerate() {
                let start = (id * per_worker).min(n);
                let end = (start + per_worker).min(n);
                s.spawn(move || {
                    let sp = raw_ptr;
                    let dp = work_ptr;
                    let src = unsafe { std::slice::from_raw_parts(sp.0, n) };
                    let dst = unsafe { std::slice::from_raw_parts_mut(dp.0, n) };
                    for &b in &src[start..end] {
                        let idx = (b & 0xFFFF) as usize;
                        dst[hist[idx] as usize] = b;
                        hist[idx] += 1;
                    }
                });
            }
        });
        in_work = true;
    }

    thread::scope(|s| {
        let cur_ptr = if in_work { work_ptr } else { raw_ptr };
        for (id, hist) in hists.chunks_mut(65536).enumerate() {
            let start = (id * per_worker).min(n);
            let end = (start + per_worker).min(n);
            s.spawn(move || {
                let cp = cur_ptr;
                hist.fill(0);
                let slice = unsafe { std::slice::from_raw_parts(cp.0.add(start), end - start) };
                let unroll_end = slice.len() & !3;
                let mut i = 0;
                while i < unroll_end {
                    hist[(slice[i] >> 16) as usize] += 1;
                    hist[(slice[i + 1] >> 16) as usize] += 1;
                    hist[(slice[i + 2] >> 16) as usize] += 1;
                    hist[(slice[i + 3] >> 16) as usize] += 1;
                    i += 4;
                }
                while i < slice.len() {
                    hist[(slice[i] >> 16) as usize] += 1;
                    i += 1;
                }
            });
        }
    });

    let skip1 = prefix_sums(&mut hists, num_workers, n, (first >> 16) as usize);

    if !skip1 {
        let src_ptr = if in_work { work_ptr } else { raw_ptr };
        let dst_ptr = if in_work { raw_ptr } else { work_ptr };
        thread::scope(|s| {
            for (id, hist) in hists.chunks_mut(65536).enumerate() {
                let start = (id * per_worker).min(n);
                let end = (start + per_worker).min(n);
                s.spawn(move || {
                    let sp = src_ptr;
                    let dp = dst_ptr;
                    let src = unsafe { std::slice::from_raw_parts(sp.0, n) };
                    let dst = unsafe { std::slice::from_raw_parts_mut(dp.0, n) };
                    if type_mode == 2 {
                        for &b in &src[start..end] {
                            let idx = (b >> 16) as usize;
                            dst[hist[idx] as usize] = b;
                            hist[idx] += 1;
                        }
                    } else if type_mode == 1 {
                        for &b in &src[start..end] {
                            let idx = (b >> 16) as usize;
                            dst[hist[idx] as usize] = b ^ 0x8000_0000;
                            hist[idx] += 1;
                        }
                    } else {
                        for &b in &src[start..end] {
                            let idx = (b >> 16) as usize;
                            let unflip = if (b & 0x8000_0000) != 0 { 0x8000_0000 } else { 0xFFFF_FFFF };
                            dst[hist[idx] as usize] = b ^ unflip;
                            hist[idx] += 1;
                        }
                    }
                });
            }
        });
        in_work = !in_work;
    } else if type_mode != 2 {
        let cur_ptr = if in_work { work_ptr } else { raw_ptr };
        thread::scope(|s| {
            for id in 0..num_workers {
                let start = (id * per_worker).min(n);
                let end = (start + per_worker).min(n);
                s.spawn(move || {
                    let cp = cur_ptr;
                    let slice = unsafe { std::slice::from_raw_parts_mut(cp.0.add(start), end - start) };
                    if type_mode == 0 {
                        for b in slice.iter_mut() {
                            let unflip = if (*b & 0x8000_0000) != 0 { 0x8000_0000 } else { 0xFFFF_FFFF };
                            *b ^= unflip;
                        }
                    } else {
                        for b in slice.iter_mut() {
                            *b ^= 0x8000_0000;
                        }
                    }
                });
            }
        });
    }

    if in_work {
        raw.copy_from_slice(&work);
    }
}

fn prefix_sums(hists: &mut [i32], num_workers: usize, n: usize, sample_bucket: usize) -> bool {
    let mut running = 0i32;
    let mut sample_total = 0i32;
    for bucket in 0..65536 {
        let mut b_sum = 0i32;
        for w in 0..num_workers {
            let idx = w * 65536 + bucket;
            let c = hists[idx];
            hists[idx] = running;
            running += c;
            b_sum += c;
        }
        if bucket == sample_bucket {
            sample_total = b_sum;
        }
    }
    (sample_total as usize) == n
}

fn sort_single(raw: &mut [u32], type_mode: u8) {
    let n = raw.len();
    let mut hist_low = vec![0i32; 65536];
    let mut hist_high = vec![0i32; 65536];
    let mut work = vec![0u32; n];

    if type_mode == 0 {
        for b in raw.iter_mut() {
            let mut v = *b;
            if (v & 0x7FFF_FFFF) > 0x7F80_0000 { v = 0x7FC0_0000; }
            v ^= if (v & 0x8000_0000) != 0 { 0xFFFF_FFFF } else { 0x8000_0000 };
            *b = v;
            hist_low[(v & 0xFFFF) as usize] += 1;
            hist_high[(v >> 16) as usize] += 1;
        }
    } else if type_mode == 1 {
        for b in raw.iter_mut() {
            let v = *b ^ 0x8000_0000;
            *b = v;
            hist_low[(v & 0xFFFF) as usize] += 1;
            hist_high[(v >> 16) as usize] += 1;
        }
    } else {
        for &v in raw.iter() {
            hist_low[(v & 0xFFFF) as usize] += 1;
            hist_high[(v >> 16) as usize] += 1;
        }
    }

    let first = raw[0];
    let skip_low = (hist_low[(first & 0xFFFF) as usize] as usize) == n;
    let skip_high = (hist_high[(first >> 16) as usize] as usize) == n;

    let mut sum_low = 0i32;
    let mut sum_high = 0i32;
    for b in 0..65536 {
        let cl = hist_low[b]; hist_low[b] = sum_low; sum_low += cl;
        let ch = hist_high[b]; hist_high[b] = sum_high; sum_high += ch;
    }

    let mut in_work = false;

    if !skip_low {
        for &b in raw.iter() {
            let idx = (b & 0xFFFF) as usize;
            work[hist_low[idx] as usize] = b;
            hist_low[idx] += 1;
        }
        in_work = true;
    }

    if !skip_high {
        if in_work {
            if type_mode == 0 {
                for &b in work.iter() {
                    let idx = (b >> 16) as usize;
                    let unflip = if (b & 0x8000_0000) != 0 { 0x8000_0000 } else { 0xFFFF_FFFF };
                    raw[hist_high[idx] as usize] = b ^ unflip;
                    hist_high[idx] += 1;
                }
            } else if type_mode == 1 {
                for &b in work.iter() {
                    let idx = (b >> 16) as usize;
                    raw[hist_high[idx] as usize] = b ^ 0x8000_0000;
                    hist_high[idx] += 1;
                }
            } else {
                for &b in work.iter() {
                    let idx = (b >> 16) as usize;
                    raw[hist_high[idx] as usize] = b;
                    hist_high[idx] += 1;
                }
            }
            in_work = false;
        } else {
            if type_mode == 0 {
                for &b in raw.iter() {
                    let idx = (b >> 16) as usize;
                    let unflip = if (b & 0x8000_0000) != 0 { 0x8000_0000 } else { 0xFFFF_FFFF };
                    work[hist_high[idx] as usize] = b ^ unflip;
                    hist_high[idx] += 1;
                }
            } else if type_mode == 1 {
                for &b in raw.iter() {
                    let idx = (b >> 16) as usize;
                    work[hist_high[idx] as usize] = b ^ 0x8000_0000;
                    hist_high[idx] += 1;
                }
            } else {
                for &b in raw.iter() {
                    let idx = (b >> 16) as usize;
                    work[hist_high[idx] as usize] = b;
                    hist_high[idx] += 1;
                }
            }
            in_work = true;
        }
    } else if type_mode != 2 {
        let target = if in_work { &mut work[..] } else { &mut *raw };
        if type_mode == 0 {
            for b in target.iter_mut() {
                let unflip = if (*b & 0x8000_0000) != 0 { 0x8000_0000 } else { 0xFFFF_FFFF };
                *b ^= unflip;
            }
        } else {
            for b in target.iter_mut() {
                *b ^= 0x8000_0000;
            }
        }
    }

    if in_work {
        raw.copy_from_slice(&work);
    }
}

pub fn stopwatch_sort(input: &mut [f32]) {
    sort(input);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_parallel_and_edge_cases() {
        let mut data: Vec<f32> = (0..300_000)
            .map(|i| ((i * 7919) % 100_000) as f32 - 50_000.0)
            .collect();
        data[0] = f32::NAN;
        data[1] = -0.0;
        data[2] = 0.0;
        data[3] = f32::NEG_INFINITY;
        data[4] = f32::INFINITY;

        sort(&mut data);

        for i in 1..data.len() {
            assert!(data[i - 1].total_cmp(&data[i]).is_le());
        }
    }
}

