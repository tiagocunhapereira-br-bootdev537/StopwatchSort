const { performance } = require("perf_hooks");
const { StopwatchSort } = require("./stopwatchSort");

function isSorted(arr) {
  for (let i = 1; i < arr.length; i++) {
    if (arr[i - 1] > arr[i]) return false;
  }
  return true;
}

function benchmarkScale(n, iterations) {
  const baseData = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    baseData[i] = (Math.random() - 0.5) * 10_000_000;
  }

  // Warm up V8 TurboFan JIT & CPU caches across both engines (3 passes)
  for (let w = 0; w < 3; w++) {
    StopwatchSort.sort(new Float32Array(baseData), true);
    new Float32Array(baseData).sort();
  }

  let stopwatchTotal = 0;
  let nativeTotal = 0;
  let verified = true;

  for (let run = 0; run < iterations; run++) {
    const copyA = new Float32Array(baseData);
    const t0 = performance.now();
    const sortedA = StopwatchSort.sort(copyA, true);
    const t1 = performance.now();
    stopwatchTotal += t1 - t0;

    if (!isSorted(sortedA)) verified = false;

    const copyB = new Float32Array(baseData);
    const t2 = performance.now();
    copyB.sort();
    const t3 = performance.now();
    nativeTotal += t3 - t2;
  }

  const avgStopwatch = stopwatchTotal / iterations;
  const avgNative = nativeTotal / iterations;

  return {
    Elements: n.toLocaleString(),
    "StopwatchSort (ms)": Number(avgStopwatch.toFixed(3)),
    "TypedArray.sort (ms)": Number(avgNative.toFixed(3)),
    Speedup: (avgNative / avgStopwatch).toFixed(2) + "x",
    Verified: verified,
  };
}

// Pre-allocate SharedArrayBuffer and boot worker threads up to 10M items
StopwatchSort.warmupParallel(10_000_000);

setTimeout(() => {
  console.log("=== StopwatchSort vs. V8 TypedArray.sort ===\n");

  const testCases = [
    { size: 20_000, runs: 5 },
    { size: 100_000, runs: 5 },
    { size: 500_000, runs: 5 },
    { size: 1_000_000, runs: 5 },
    { size: 10_000_000, runs: 3 },
  ];

  const results = testCases.map(({ size, runs }) => benchmarkScale(size, runs));
  console.table(results);
}, 300);
