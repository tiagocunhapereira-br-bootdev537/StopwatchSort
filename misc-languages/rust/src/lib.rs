pub fn stopwatch_sort(input: &mut [f32]) {
    let n = input.len();
    if n <= 1 {
        return;
    }
    if n < 2048 {
        input.sort_by(|a, b| a.total_cmp(b));
        return;
    }

    let mut hist_low = vec![0usize; 65536];
    let mut hist_high = vec![0usize; 65536];
    let mut bits = Vec::with_capacity(n);

    for &val in input.iter() {
        let mut b = val.to_bits();
        if (b & 0x7FFF_FFFF) > 0x7F80_0000 {
            b = 0x7FC0_0000;
        }
        b ^= if (b & 0x8000_0000) != 0 { 0xFFFF_FFFF } else { 0x8000_0000 };
        bits.push(b);
        hist_low[(b & 0xFFFF) as usize] += 1;
        hist_high[(b >> 16) as usize] += 1;
    }

    let first = bits[0];
    let skip_low = hist_low[(first & 0xFFFF) as usize] == n;
    let skip_high = hist_high[(first >> 16) as usize] == n;

    let (mut sum_low, mut sum_high) = (0, 0);
    for bucket in 0..65536 {
        let cl = hist_low[bucket];
        hist_low[bucket] = sum_low;
        sum_low += cl;

        let ch = hist_high[bucket];
        hist_high[bucket] = sum_high;
        sum_high += ch;
    }

    let mut work = vec![0u32; n];
    let cur_src: &[u32] = if !skip_low {
        for &b in bits.iter() {
            let idx = (b & 0xFFFF) as usize;
            work[hist_low[idx]] = b;
            hist_low[idx] += 1;
        }
        &work
    } else {
        &bits
    };

    if !skip_high {
        for &b in cur_src.iter() {
            let idx = (b >> 16) as usize;
            let unflip = if (b & 0x8000_0000) != 0 { 0x8000_0000 } else { 0xFFFF_FFFF };
            input[hist_high[idx]] = f32::from_bits(b ^ unflip);
            hist_high[idx] += 1;
        }
    } else {
        for (i, &b) in cur_src.iter().enumerate() {
            let unflip = if (b & 0x8000_0000) != 0 { 0x8000_0000 } else { 0xFFFF_FFFF };
            input[i] = f32::from_bits(b ^ unflip);
        }
    }
}
