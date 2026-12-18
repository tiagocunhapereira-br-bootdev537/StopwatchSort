const { StopwatchSort } = require("./stopwatchSort");

// 1. Mixed Primitive Types & .valueOf() Objects
const mixedPrimitives = [
  "zebra",
  42,
  true,
  100n,
  "apple",
  -5,
  false,
  -999999999999999999n,
  new Date(1700000000000),
  { label: "CustomLow", valueOf: () => -100 },
  { label: "CustomHigh", valueOf: () => 5000 },
  0,
];

console.log("=== Test 1: Mixed Primitives & Custom .valueOf() ===");
const sortedMixed = StopwatchSort.sort(mixedPrimitives);
console.log(sortedMixed);

// 2. Close-to-Zero & Subnormal IEEE-754 Floats (Single-Core & Multi-Core)
function buildCloseToZeroArray(size) {
  const arr = new Float32Array(size);
  const edgeValues = [
    +0.0,
    -0.0,
    1.4e-45,   // Smallest positive subnormal Float32
    -1.4e-45,  // Largest negative subnormal Float32
    1.175e-38, // Smallest positive normal Float32
    -1.175e-38,
    1e-7,
    -1e-7,
    1e-3,
    -1e-3,
  ];

  for (let i = 0; i < size; i++) {
    arr[i] = edgeValues[i % edgeValues.length];
  }
  return arr;
}

function verifyFloatOrdering(arr) {
  for (let i = 1; i < arr.length; i++) {
    const prev = arr[i - 1];
    const curr = arr[i];
    if (prev > curr) return false;
    // Ensure +0.0 never precedes -0.0
    if (Object.is(prev, +0.0) && Object.is(curr, -0.0)) return false;
  }
  return true;
}

StopwatchSort.warmupParallel(1_000_000);

setTimeout(() => {
  console.log("\n=== Test 2: Close-to-Zero & Subnormal Floats ===");

  // Test Single-Core L1/L2 Path (100,000 items)
  const smallClose = buildCloseToZeroArray(100_000);
  const sortedSmall = StopwatchSort.sort(smallClose);
  console.log("100k Single-Core Verified:", verifyFloatOrdering(sortedSmall));

  // Test Multi-Core Parallel Path (1,000,000 items)
  const bigClose = buildCloseToZeroArray(1_000_000);
  const sortedBig = StopwatchSort.sort(bigClose);
  console.log("1M Multi-Core Verified:   ", verifyFloatOrdering(sortedBig));

  // Inspect boundary around -0.0 and +0.0
  const zeroIndex = sortedBig.findIndex((x) => x === 0);
  console.log("Boundary slice around 0:", [
    sortedBig[zeroIndex - 1],
    Object.is(sortedBig[zeroIndex], -0.0) ? "-0.0" : "+0.0",
    Object.is(sortedBig[zeroIndex + 100_000], -0.0) ? "-0.0" : "+0.0",
    sortedBig[zeroIndex + 200_000],
  ]);
}, 200);
