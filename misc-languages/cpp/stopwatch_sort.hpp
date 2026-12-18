#pragma once
#include <algorithm>
#include <array>
#include <bit>
#include <cstdint>
#include <span>
#include <vector>

namespace stopwatch_sort {

inline void sort(std::span<float> input) {
    const size_t n = input.size();
    if (n <= 1) return;

    if (n < 2048) {
        std::sort(input.begin(), input.end());
        return;
    }

    std::array<size_t, 65536> hist_low{};
    std::array<size_t, 65536> hist_high{};
    std::vector<uint32_t> bits(n);

    for (size_t i = 0; i < n; ++i) {
        uint32_t b = std::bit_cast<uint32_t>(input[i]);
        if ((b & 0x7FFFFFFFu) > 0x7F800000u) b = 0x7FC00000u;
        b ^= (b & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
        bits[i] = b;

        hist_low[b & 0xFFFFu]++;
        hist_high[b >> 16]++;
    }

    const uint32_t first = bits[0];
    const bool skip_low = hist_low[first & 0xFFFFu] == n;
    const bool skip_high = hist_high[first >> 16] == n;

    size_t sum_low = 0, sum_high = 0;
    for (size_t bucket = 0; bucket < 65536; ++bucket) {
        size_t cl = hist_low[bucket];
        hist_low[bucket] = sum_low;
        sum_low += cl;

        size_t ch = hist_high[bucket];
        hist_high[bucket] = sum_high;
        sum_high += ch;
    }

    std::vector<uint32_t> work;
    const uint32_t* cur_src = bits.data();

    if (!skip_low) {
        work.resize(n);
        for (size_t i = 0; i < n; ++i) {
            uint32_t b = cur_src[i];
            work[hist_low[b & 0xFFFFu]++] = b;
        }
        cur_src = work.data();
    }

    if (!skip_high) {
        for (size_t i = 0; i < n; ++i) {
            uint32_t b = cur_src[i];
            uint32_t unflip = (b & 0x80000000u) ? 0x80000000u : 0xFFFFFFFFu;
            input[hist_high[b >> 16]++] = std::bit_cast<float>(b ^ unflip);
        }
    } else {
        for (size_t i = 0; i < n; ++i) {
            uint32_t b = cur_src[i];
            uint32_t unflip = (b & 0x80000000u) ? 0x80000000u : 0xFFFFFFFFu;
            input[i] = std::bit_cast<float>(b ^ unflip);
        }
    }
}

} // namespace stopwatch_sort
