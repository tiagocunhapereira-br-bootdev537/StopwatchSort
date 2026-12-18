/*
 * Stopwatch Sort
 * Copyright (c) 2026 Tiago
 * Licensed under the MIT License.
 */
#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <bit>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <span>
#include <thread>
#include <vector>

namespace stopwatch_sort {

namespace detail {

constexpr size_t SMALL_THRESHOLD = 2048;
constexpr size_t PARALLEL_THRESHOLD = 250000;

class ThreadPool {
public:
    static ThreadPool& instance() {
        static ThreadPool pool;
        return pool;
    }

    size_t worker_count() const noexcept { return num_workers_; }

    std::vector<uint32_t>& scratch_buffer(size_t n) {
        if (scratch_.size() < n) scratch_.resize(n);
        return scratch_;
    }

    int32_t* worker_hist(size_t id) noexcept {
        return histograms_.data() + id * 65536;
    }

    void dispatch(int task, uint32_t* buf_a, uint32_t* buf_b, size_t n, int restore_sign, int type_mode) {
        task_ = task;
        buf_a_ = buf_a;
        buf_b_ = buf_b;
        length_ = n;
        restore_sign_ = restore_sign;
        type_mode_ = type_mode;
        done_count_.store(0, std::memory_order_relaxed);

        generation_.fetch_add(1, std::memory_order_release);
        generation_.notify_all();

        while (done_count_.load(std::memory_order_acquire) < num_workers_) {
#if defined(__x86_64__) || defined(_M_X64)
            __builtin_ia32_pause();
#endif
        }
    }

private:
    ThreadPool() {
        unsigned hw = std::thread::hardware_concurrency();
        num_workers_ = std::max<size_t>(1, std::min<size_t>(hw / 2, 8));
        histograms_.resize(num_workers_ * 65536, 0);
        workers_.reserve(num_workers_);
        for (size_t id = 0; id < num_workers_; ++id) {
            workers_.emplace_back([this, id](std::stop_token st) { worker_loop(id, st); });
        }
    }

    ~ThreadPool() {
        for (auto& w : workers_) w.request_stop();
        generation_.fetch_add(1, std::memory_order_release);
        generation_.notify_all();
    }

    void worker_loop(size_t id, std::stop_token st) {
        uint64_t last_gen = 0;
        int32_t* local_hist = worker_hist(id);

        while (!st.stop_requested()) {
            uint64_t gen = generation_.load(std::memory_order_acquire);
            if (gen == last_gen) {
                for (int s = 0; s < 4096; ++s) {
                    gen = generation_.load(std::memory_order_acquire);
                    if (gen != last_gen) break;
#if defined(__x86_64__) || defined(_M_X64)
                    __builtin_ia32_pause();
#endif
                }
                if (gen == last_gen) {
                    generation_.wait(last_gen, std::memory_order_acquire);
                    gen = generation_.load(std::memory_order_acquire);
                }
            }
            last_gen = gen;
            if (st.stop_requested()) break;

            const int task = task_;
            const size_t n = length_;
            const int restore = restore_sign_;
            const int mode = type_mode_;
            uint32_t* src = buf_a_;
            uint32_t* dst = buf_b_;

            const size_t per_worker = (n + num_workers_ - 1) / num_workers_;
            const size_t start = std::min(id * per_worker, n);
            const size_t end = std::min(start + per_worker, n);
            const size_t unroll_end = start + ((end - start) & ~size_t{3});

            if (task == 1) {
                std::memset(local_hist, 0, 65536 * sizeof(int32_t));
                size_t i = start;
                if (mode == 0) {
                    for (; i < unroll_end; i += 4) {
                        uint32_t b0 = src[i], b1 = src[i + 1], b2 = src[i + 2], b3 = src[i + 3];
                        if ((b0 & 0x7FFFFFFFu) > 0x7F800000u) b0 = 0x7FC00000u;
                        if ((b1 & 0x7FFFFFFFu) > 0x7F800000u) b1 = 0x7FC00000u;
                        if ((b2 & 0x7FFFFFFFu) > 0x7F800000u) b2 = 0x7FC00000u;
                        if ((b3 & 0x7FFFFFFFu) > 0x7F800000u) b3 = 0x7FC00000u;
                        b0 ^= (b0 & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                        b1 ^= (b1 & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                        b2 ^= (b2 & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                        b3 ^= (b3 & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                        src[i] = b0; src[i + 1] = b1; src[i + 2] = b2; src[i + 3] = b3;
                        local_hist[b0 & 0xFFFFu]++;
                        local_hist[b1 & 0xFFFFu]++;
                        local_hist[b2 & 0xFFFFu]++;
                        local_hist[b3 & 0xFFFFu]++;
                    }
                    for (; i < end; ++i) {
                        uint32_t b = src[i];
                        if ((b & 0x7FFFFFFFu) > 0x7F800000u) b = 0x7FC00000u;
                        b ^= (b & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                        src[i] = b;
                        local_hist[b & 0xFFFFu]++;
                    }
                } else if (mode == 1) {
                    for (; i < unroll_end; i += 4) {
                        uint32_t b0 = src[i] ^ 0x80000000u;
                        uint32_t b1 = src[i + 1] ^ 0x80000000u;
                        uint32_t b2 = src[i + 2] ^ 0x80000000u;
                        uint32_t b3 = src[i + 3] ^ 0x80000000u;
                        src[i] = b0; src[i + 1] = b1; src[i + 2] = b2; src[i + 3] = b3;
                        local_hist[b0 & 0xFFFFu]++;
                        local_hist[b1 & 0xFFFFu]++;
                        local_hist[b2 & 0xFFFFu]++;
                        local_hist[b3 & 0xFFFFu]++;
                    }
                    for (; i < end; ++i) {
                        uint32_t b = src[i] ^ 0x80000000u;
                        src[i] = b;
                        local_hist[b & 0xFFFFu]++;
                    }
                } else {
                    for (; i < unroll_end; i += 4) {
                        local_hist[src[i] & 0xFFFFu]++;
                        local_hist[src[i + 1] & 0xFFFFu]++;
                        local_hist[src[i + 2] & 0xFFFFu]++;
                        local_hist[src[i + 3] & 0xFFFFu]++;
                    }
                    for (; i < end; ++i) local_hist[src[i] & 0xFFFFu]++;
                }
            } else if (task == 2) {
                std::memset(local_hist, 0, 65536 * sizeof(int32_t));
                size_t i = start;
                for (; i < unroll_end; i += 4) {
                    local_hist[src[i] >> 16]++;
                    local_hist[src[i + 1] >> 16]++;
                    local_hist[src[i + 2] >> 16]++;
                    local_hist[src[i + 3] >> 16]++;
                }
                for (; i < end; ++i) local_hist[src[i] >> 16]++;
            } else if (task == 3) {
                if (restore == 0 || mode == 2) {
                    const int shift = restore ? 16 : 0;
                    for (size_t i = start; i < end; ++i) {
                        uint32_t b = src[i];
                        dst[local_hist[(b >> shift) & 0xFFFFu]++] = b;
                    }
                } else if (mode == 1) {
                    for (size_t i = start; i < end; ++i) {
                        uint32_t b = src[i];
                        dst[local_hist[b >> 16]++] = b ^ 0x80000000u;
                    }
                } else {
                    for (size_t i = start; i < end; ++i) {
                        uint32_t b = src[i];
                        dst[local_hist[b >> 16]++] = b ^ ((b & 0x80000000u) ? 0x80000000u : 0xFFFFFFFFu);
                    }
                }
            } else if (task == 4) {
                if (mode == 0) {
                    for (size_t i = start; i < end; ++i) {
                        uint32_t b = src[i];
                        src[i] = b ^ ((b & 0x80000000u) ? 0x80000000u : 0xFFFFFFFFu);
                    }
                } else if (mode == 1) {
                    for (size_t i = start; i < end; ++i) src[i] ^= 0x80000000u;
                }
            }

            done_count_.fetch_add(1, std::memory_order_release);
        }
    }

    size_t num_workers_ = 1;
    std::vector<std::jthread> workers_;
    std::vector<int32_t> histograms_;
    std::vector<uint32_t> scratch_;
    std::atomic<uint64_t> generation_{0};
    std::atomic<size_t> done_count_{0};

    int task_ = 0;
    uint32_t* buf_a_ = nullptr;
    uint32_t* buf_b_ = nullptr;
    size_t length_ = 0;
    int restore_sign_ = 0;
    int type_mode_ = 0;
};

template <typename T>
inline void sort_impl(std::span<T> input, int type_mode) {
    const size_t n = input.size();
    if (n <= 1) return;
    if (n < SMALL_THRESHOLD) {
        std::sort(input.begin(), input.end());
        return;
    }

    uint32_t* raw = reinterpret_cast<uint32_t*>(input.data());

    if (n < PARALLEL_THRESHOLD) {
        alignas(64) std::array<int32_t, 65536> hist_low{};
        alignas(64) std::array<int32_t, 65536> hist_high{};
        auto& work = ThreadPool::instance().scratch_buffer(n);

        if (type_mode == 0) {
            for (size_t i = 0; i < n; ++i) {
                uint32_t b = raw[i];
                if ((b & 0x7FFFFFFFu) > 0x7F800000u) b = 0x7FC00000u;
                b ^= (b & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                raw[i] = b;
                hist_low[b & 0xFFFFu]++;
                hist_high[b >> 16]++;
            }
        } else if (type_mode == 1) {
            for (size_t i = 0; i < n; ++i) {
                uint32_t b = raw[i] ^ 0x80000000u;
                raw[i] = b;
                hist_low[b & 0xFFFFu]++;
                hist_high[b >> 16]++;
            }
        } else {
            for (size_t i = 0; i < n; ++i) {
                uint32_t b = raw[i];
                hist_low[b & 0xFFFFu]++;
                hist_high[b >> 16]++;
            }
        }

        const uint32_t first = raw[0];
        const bool skip_low = static_cast<size_t>(hist_low[first & 0xFFFFu]) == n;
        const bool skip_high = static_cast<size_t>(hist_high[first >> 16]) == n;

        int32_t sum_low = 0, sum_high = 0;
        for (size_t b = 0; b < 65536; ++b) {
            int32_t cl = hist_low[b]; hist_low[b] = sum_low; sum_low += cl;
            int32_t ch = hist_high[b]; hist_high[b] = sum_high; sum_high += ch;
        }

        uint32_t* cur_src = raw;
        uint32_t* cur_dst = work.data();
        if (!skip_low) {
            for (size_t i = 0; i < n; ++i) cur_dst[hist_low[cur_src[i] & 0xFFFFu]++] = cur_src[i];
            std::swap(cur_src, cur_dst);
        }

        if (!skip_high) {
            if (type_mode == 0) {
                for (size_t i = 0; i < n; ++i) {
                    uint32_t b = cur_src[i];
                    cur_dst[hist_high[b >> 16]++] = b ^ ((b & 0x80000000u) ? 0x80000000u : 0xFFFFFFFFu);
                }
            } else if (type_mode == 1) {
                for (size_t i = 0; i < n; ++i) {
                    uint32_t b = cur_src[i];
                    cur_dst[hist_high[b >> 16]++] = b ^ 0x80000000u;
                }
            } else {
                for (size_t i = 0; i < n; ++i) {
                    uint32_t b = cur_src[i];
                    cur_dst[hist_high[b >> 16]++] = b;
                }
            }
            cur_src = cur_dst;
        } else if (type_mode != 2) {
            if (type_mode == 0) {
                for (size_t i = 0; i < n; ++i) {
                    uint32_t b = cur_src[i];
                    cur_src[i] = b ^ ((b & 0x80000000u) ? 0x80000000u : 0xFFFFFFFFu);
                }
            } else {
                for (size_t i = 0; i < n; ++i) cur_src[i] ^= 0x80000000u;
            }
        }

        if (cur_src != raw) std::memcpy(raw, cur_src, n * sizeof(uint32_t));
        return;
    }

    auto& pool = ThreadPool::instance();
    const size_t nw = pool.worker_count();
    auto& scratch = pool.scratch_buffer(n);
    uint32_t* buf_a = raw;
    uint32_t* buf_b = scratch.data();

    uint32_t first = raw[0];
    if (type_mode == 0) {
        if ((first & 0x7FFFFFFFu) > 0x7F800000u) first = 0x7FC00000u;
        first ^= (first & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
    } else if (type_mode == 1) {
        first ^= 0x80000000u;
    }

    auto prefix_sums = [&](uint32_t sample_bucket) -> bool {
        int32_t running = 0;
        int32_t sample_total = 0;
        for (uint32_t bucket = 0; bucket < 65536; ++bucket) {
            int32_t b_sum = 0;
            for (size_t w = 0; w < nw; ++w) {
                int32_t* h = pool.worker_hist(w);
                int32_t c = h[bucket];
                h[bucket] = running;
                running += c;
                b_sum += c;
            }
            if (bucket == sample_bucket) sample_total = b_sum;
        }
        return static_cast<size_t>(sample_total) == n;
    };

    pool.dispatch(1, buf_a, buf_b, n, 0, type_mode);
    bool skip0 = prefix_sums(first & 0xFFFFu);
    uint32_t* cur_src = buf_a;
    uint32_t* cur_dst = buf_b;

    if (!skip0) {
        pool.dispatch(3, cur_src, cur_dst, n, 0, type_mode);
        std::swap(cur_src, cur_dst);
    }

    pool.dispatch(2, cur_src, cur_dst, n, 0, type_mode);
    bool skip1 = prefix_sums(first >> 16);

    if (!skip1) {
        pool.dispatch(3, cur_src, cur_dst, n, 1, type_mode);
        std::swap(cur_src, cur_dst);
    } else if (type_mode != 2) {
        pool.dispatch(4, cur_src, cur_dst, n, 1, type_mode);
    }

    if (cur_src != raw) std::memcpy(raw, cur_src, n * sizeof(uint32_t));
}

} // namespace detail

inline void sort(std::span<float> input) { detail::sort_impl(input, 0); }
inline void sort(std::span<int32_t> input) { detail::sort_impl(input, 1); }
inline void sort(std::span<uint32_t> input) { detail::sort_impl(input, 2); }

} // namespace stopwatch_sort
