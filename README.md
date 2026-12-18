# Stopwatch Sort

<img width="1115" height="628" alt="image" src="https://github.com/user-attachments/assets/624fe733-c030-4844-b621-389e11d3e308" />

**Stopwatch Sort** is a deterministic, $O(n)$ rank-placement sorting engine for JavaScript and Node.js. Originally designed around direct finish-line rank assignment without element swaps, its production architecture combines IEEE-754 bit manipulation, L1/L2 cache-aligned histograms, and lock-free `SharedArrayBuffer` worker pools.

## Architecture Tiers

| Dataset Type & Size | Execution Tier | Mechanism | Complexity |
| :--- | :--- | :--- | :--- |
| **`Float32Array` (`< 40,000`)** | Small-Array Fast Path | Zero-overhead native dispatch | $O(n \log n)$ |
| **`Float32Array` (`40,000 – 249,999`)** | Single-Core L1 Engine | 4-pass 8-bit histograms (1 KB, L1-resident) + ping-pong scatter | $O(n)$ |
| **`Float32Array` (`≥ 250,000`)** | Multi-Core L2 Engine | 2-pass 16-bit histograms (256 KB, L2-resident) across `worker_threads` via `Atomics` | $O\left(\frac{n}{p} + B\right)$ |
| **Generic `Array<T>`** | Universal `.valueOf()` Router | Single-pass key extraction with strict type-bucketing | $O(n \log n)$ |

## Key Engineering Features
* **Monotonic IEEE-754 Bit Mapping:** Reinterprets `Float32Array` memory as `Uint32Array` and flips sign/exponent bits (`0x80000000` / `0xffffffff`) so floating-point numbers (including negative values and `-0.0 < +0.0`) sort as unsigned integers without floating-point branch comparisons.
* **Lock-Free Parallel Scatter:** Each worker thread receives pre-computed exclusive prefix-sum offsets across `SharedArrayBuffer`, writing directly to non-overlapping destination slots without mutexes.
* **Zero-Copy Ping-Pong Buffers:** Alternates reads and writes between two pre-allocated buffers across passes, eliminating intermediate heap allocations and garbage collection pauses.

## Usage

```javascript
const { StopwatchSort } = require("./stopwatchSort");

// Optional: Pre-boot worker pool for instant first-call parallel performance
StopwatchSort.warmupParallel(1_000_000);

// 1. Float32Array Fast Path
const floats = new Float32Array([42.5, -10.2, 0, 99.1, -0.0]);
const sortedFloats = StopwatchSort.sort(floats);

// 2. Generic Array Path (.valueOf() extraction)
const items = [
  { name: "big", valueOf: () => 1000000 },
  { name: "medium", valueOf: () => 100000 },
  { name: "small", valueOf: () => 10000 },
];
const sortedItems = StopwatchSort.sort(items);
```
## License

This project is licensed under the **MIT License** — see the [LICENSE](./LICENSE) file for details.
