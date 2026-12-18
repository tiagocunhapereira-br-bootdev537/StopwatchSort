/*
 * Stopwatch Sort
 * Copyright (c) 2026 Tiago
 * Licensed under the MIT License.
 */
const { Worker, isMainThread, workerData, parentPort } = require("worker_threads");
const os = require("os");

if (!isMainThread) {
  const { controlSab, dataSab: initSab, workerId, numWorkers, sharedCapacity: initCap } = workerData;
  const control = new Int32Array(controlSab);

  let dataSab = initSab;
  let sharedCapacity = initCap;
  let localHist = new Int32Array(dataSab, sharedCapacity * 8 + workerId * 262144, 65536);
  let fullBufA = new Uint32Array(dataSab, 0, sharedCapacity);
  let fullBufB = new Uint32Array(dataSab, sharedCapacity * 4, sharedCapacity);

  const SPIN_LIMIT = 4096;
  let lastSignal = 0;

  parentPort.on("message", (msg) => {
    dataSab = msg.dataSab;
    sharedCapacity = msg.sharedCapacity;
    localHist = new Int32Array(dataSab, sharedCapacity * 8 + workerId * 262144, 65536);
    fullBufA = new Uint32Array(dataSab, 0, sharedCapacity);
    fullBufB = new Uint32Array(dataSab, sharedCapacity * 4, sharedCapacity);
    Atomics.add(control, 5, 1);
    setImmediate(runLoop);
  });

  function runLoop() {
    while (true) {
      let signal = Atomics.load(control, 0);
      if (signal === lastSignal) {
        let spins = 0;
        while (spins < SPIN_LIMIT) {
          signal = Atomics.load(control, 0);
          if (signal !== lastSignal) break;
          spins++;
        }
        if (signal === lastSignal) {
          Atomics.wait(control, 0, lastSignal);
          signal = Atomics.load(control, 0);
        }
      }
      lastSignal = signal;

      const taskType = control[1];
      if (taskType === -1) {
        return;
      }

      const length = control[2];
      const restoreSign = control[4];
      const direction = control[6];
      const typeMode = control[7];

      const perWorker = Math.ceil(length / numWorkers);
      const start = Math.min(workerId * perWorker, length);
      const end = Math.min(start + perWorker, length);
      const unrollEnd = start + ((end - start) & ~3);

      const srcBits = direction === 0 ? fullBufA : fullBufB;
      const dstBits = direction === 0 ? fullBufB : fullBufA;

      if (taskType === 1) {
        localHist.fill(0);
        let i = start;

        if (typeMode === 0) {
          for (; i < unrollEnd; i += 4) {
            let b0 = srcBits[i];
            let b1 = srcBits[i + 1];
            let b2 = srcBits[i + 2];
            let b3 = srcBits[i + 3];

            if ((b0 & 0x7fffffff) > 0x7f800000) b0 = 0x7fc00000;
            if ((b1 & 0x7fffffff) > 0x7f800000) b1 = 0x7fc00000;
            if ((b2 & 0x7fffffff) > 0x7f800000) b2 = 0x7fc00000;
            if ((b3 & 0x7fffffff) > 0x7f800000) b3 = 0x7fc00000;

            b0 ^= (b0 & 0x80000000) ? 0xffffffff : 0x80000000;
            b1 ^= (b1 & 0x80000000) ? 0xffffffff : 0x80000000;
            b2 ^= (b2 & 0x80000000) ? 0xffffffff : 0x80000000;
            b3 ^= (b3 & 0x80000000) ? 0xffffffff : 0x80000000;

            srcBits[i] = b0;
            srcBits[i + 1] = b1;
            srcBits[i + 2] = b2;
            srcBits[i + 3] = b3;

            localHist[b0 & 0xffff]++;
            localHist[b1 & 0xffff]++;
            localHist[b2 & 0xffff]++;
            localHist[b3 & 0xffff]++;
          }
          for (; i < end; i++) {
            let b = srcBits[i];
            if ((b & 0x7fffffff) > 0x7f800000) b = 0x7fc00000;
            b ^= (b & 0x80000000) ? 0xffffffff : 0x80000000;
            srcBits[i] = b;
            localHist[b & 0xffff]++;
          }
        } else if (typeMode === 1) {
          for (; i < unrollEnd; i += 4) {
            const b0 = srcBits[i] ^ 0x80000000;
            const b1 = srcBits[i + 1] ^ 0x80000000;
            const b2 = srcBits[i + 2] ^ 0x80000000;
            const b3 = srcBits[i + 3] ^ 0x80000000;

            srcBits[i] = b0;
            srcBits[i + 1] = b1;
            srcBits[i + 2] = b2;
            srcBits[i + 3] = b3;

            localHist[b0 & 0xffff]++;
            localHist[b1 & 0xffff]++;
            localHist[b2 & 0xffff]++;
            localHist[b3 & 0xffff]++;
          }
          for (; i < end; i++) {
            const b = srcBits[i] ^ 0x80000000;
            srcBits[i] = b;
            localHist[b & 0xffff]++;
          }
        } else {
          for (; i < unrollEnd; i += 4) {
            localHist[srcBits[i] & 0xffff]++;
            localHist[srcBits[i + 1] & 0xffff]++;
            localHist[srcBits[i + 2] & 0xffff]++;
            localHist[srcBits[i + 3] & 0xffff]++;
          }
          for (; i < end; i++) {
            localHist[srcBits[i] & 0xffff]++;
          }
        }
      } else if (taskType === 2) {
        localHist.fill(0);
        let i = start;
        for (; i < unrollEnd; i += 4) {
          localHist[srcBits[i] >>> 16]++;
          localHist[srcBits[i + 1] >>> 16]++;
          localHist[srcBits[i + 2] >>> 16]++;
          localHist[srcBits[i + 3] >>> 16]++;
        }
        for (; i < end; i++) {
          localHist[srcBits[i] >>> 16]++;
        }
      } else if (taskType === 3) {
        if (restoreSign === 0 || typeMode === 2) {
          const shift = restoreSign ? 16 : 0;
          for (let i = start; i < end; i++) {
            const b = srcBits[i];
            dstBits[localHist[(b >>> shift) & 0xffff]++] = b;
          }
        } else if (typeMode === 1) {
          for (let i = start; i < end; i++) {
            const b = srcBits[i];
            dstBits[localHist[b >>> 16]++] = b ^ 0x80000000;
          }
        } else {
          for (let i = start; i < end; i++) {
            const b = srcBits[i];
            dstBits[localHist[b >>> 16]++] = b ^ ((b & 0x80000000) ? 0x80000000 : 0xffffffff);
          }
        }
      } else if (taskType === 4) {
        if (typeMode === 0) {
          for (let i = start; i < end; i++) {
            const b = srcBits[i];
            srcBits[i] = b ^ ((b & 0x80000000) ? 0x80000000 : 0xffffffff);
          }
        } else if (typeMode === 1) {
          for (let i = start; i < end; i++) {
            srcBits[i] ^= 0x80000000;
          }
        }
      }

      if (Atomics.add(control, 5, 1) + 1 === numWorkers) {
        Atomics.notify(control, 5);
      }
    }
  }

  runLoop();
} else {
  const StopwatchSort = (() => {
    const SMALL_THRESHOLD = 2_048;
    const PARALLEL_THRESHOLD = 250_000;
    const NUM_WORKERS = Math.max(1, Math.min(Math.floor(os.cpus().length / 2), 8));

    const histLow = new Int32Array(65536);
    const histHigh = new Int32Array(65536);
    let singleWorkBuffer = new Uint32Array(0);
    let singleOutBuffer = new Uint32Array(0);

    let workers = null;
    let controlSab = null;
    let control = null;
    let dataSab = null;
    let sharedCapacity = 0;
    let workerHistViews = null;

    function getTypeMode(input) {
      if (input instanceof Float32Array) return 0;
      if (input instanceof Int32Array) return 1;
      if (input instanceof Uint32Array) return 2;
      return -1;
    }

    function ensureSingleCapacity(length) {
      if (singleWorkBuffer.length < length) {
        singleWorkBuffer = new Uint32Array(length);
        singleOutBuffer = new Uint32Array(length);
      }
    }

    function ensureParallelPool(length) {
      if (!workers) {
        controlSab = new SharedArrayBuffer(32);
        control = new Int32Array(controlSab);
        sharedCapacity = length;
        dataSab = new SharedArrayBuffer(length * 8 + NUM_WORKERS * 262144);
        workers = new Array(NUM_WORKERS);
        workerHistViews = new Array(NUM_WORKERS);

        for (let id = 0; id < NUM_WORKERS; id++) {
          workerHistViews[id] = new Int32Array(dataSab, sharedCapacity * 8 + id * 262144, 65536);
          const worker = new Worker(__filename, {
            workerData: { controlSab, dataSab, workerId: id, numWorkers: NUM_WORKERS, sharedCapacity },
          });
          worker.unref();
          workers[id] = worker;
        }
        return;
      }

      if (sharedCapacity < length) {
        sharedCapacity = length;
        dataSab = new SharedArrayBuffer(length * 8 + NUM_WORKERS * 262144);
        workerHistViews = new Array(NUM_WORKERS);

        Atomics.store(control, 1, -1);
        Atomics.store(control, 5, 0);
        Atomics.add(control, 0, 1);
        Atomics.notify(control, 0);

        for (let id = 0; id < NUM_WORKERS; id++) {
          workerHistViews[id] = new Int32Array(dataSab, sharedCapacity * 8 + id * 262144, 65536);
          workers[id].postMessage({ dataSab, sharedCapacity });
        }
        while (Atomics.load(control, 5) < NUM_WORKERS) {}
      }
    }
    function allocShared(TypedConstructor, length) {
      ensureParallelPool(length);
      return new TypedConstructor(dataSab, 0, length);
    }

    function dispatchWorkers(taskType, length, passShift = 0, restoreSign = 0, direction = 0, typeMode = 0) {
      Atomics.store(control, 1, taskType);
      Atomics.store(control, 2, length);
      Atomics.store(control, 3, passShift);
      Atomics.store(control, 4, restoreSign);
      Atomics.store(control, 5, 0);
      Atomics.store(control, 6, direction);
      Atomics.store(control, 7, typeMode);

      Atomics.add(control, 0, 1);
      Atomics.notify(control, 0);

      while (Atomics.load(control, 5) < NUM_WORKERS) {}
    }

    function computeGlobalPrefixSums16(length, sampleBucket) {
      let runningOffset = 0;
      let sampleTotal = 0;

      if (NUM_WORKERS === 6) {
        const h0 = workerHistViews[0];
        const h1 = workerHistViews[1];
        const h2 = workerHistViews[2];
        const h3 = workerHistViews[3];
        const h4 = workerHistViews[4];
        const h5 = workerHistViews[5];

        for (let b = 0; b < 65536; b++) {
          const c0 = h0[b]; h0[b] = runningOffset; runningOffset += c0;
          const c1 = h1[b]; h1[b] = runningOffset; runningOffset += c1;
          const c2 = h2[b]; h2[b] = runningOffset; runningOffset += c2;
          const c3 = h3[b]; h3[b] = runningOffset; runningOffset += c3;
          const c4 = h4[b]; h4[b] = runningOffset; runningOffset += c4;
          const c5 = h5[b]; h5[b] = runningOffset; runningOffset += c5;
          if (b === sampleBucket) sampleTotal = c0 + c1 + c2 + c3 + c4 + c5;
        }
        return sampleTotal === length;
      }

      for (let bucket = 0; bucket < 65536; bucket++) {
        let bucketSum = 0;
        for (let w = 0; w < NUM_WORKERS; w++) {
          const hist = workerHistViews[w];
          const count = hist[bucket];
          hist[bucket] = runningOffset;
          runningOffset += count;
          bucketSum += count;
        }
        if (bucket === sampleBucket) sampleTotal = bucketSum;
      }

      return sampleTotal === length;
    }

    function extractComparable(item) {
      if (item === null || item === undefined) {
        throw new TypeError("StopwatchSort cannot sort null or undefined values.");
      }
      const primitive = typeof item.valueOf === "function" ? item.valueOf() : item;
      const type = typeof primitive;
      if (type === "number" || type === "bigint" || type === "string" || type === "boolean") {
        return primitive;
      }
      return String(primitive);
    }

    function sortGenericArray(arr, inPlace = false) {
      const length = arr.length;
      if (length <= 1) return inPlace ? arr : arr.slice();

      const keyed = new Array(length);
      for (let i = 0; i < length; i++) {
        keyed[i] = { key: extractComparable(arr[i]), item: arr[i] };
      }

      keyed.sort((a, b) => {
        const typeA = typeof a.key;
        const typeB = typeof b.key;
        if (typeA !== typeB) return typeA < typeB ? -1 : 1;
        return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
      });

      const altList = inPlace ? arr : new Array(length);
      for (let i = 0; i < length; i++) altList[i] = keyed[i].item;
      return altList;
    }

    function sortSync(input, inPlace = false) {
      if (Array.isArray(input)) return sortGenericArray(input, inPlace);

      const typeMode = getTypeMode(input);
      if (typeMode === -1) {
        throw new TypeError("Expected Float32Array, Int32Array, Uint32Array, or Array.");
      }

      const TypedConstructor = input.constructor;
      const length = input.length;
      if (length <= 1) return inPlace ? input : new TypedConstructor(input);

      if (length < SMALL_THRESHOLD) {
        const target = inPlace ? input : new TypedConstructor(input);
        target.sort();
        return target;
      }

      ensureSingleCapacity(length);

      const sourceBits = singleWorkBuffer.subarray(0, length);
      sourceBits.set(new Uint32Array(input.buffer, input.byteOffset, length));
      const destBits = singleOutBuffer.subarray(0, length);

      histLow.fill(0);
      histHigh.fill(0);

      if (typeMode === 0) {
        for (let i = 0; i < length; i++) {
          let b = sourceBits[i];
          if ((b & 0x7fffffff) > 0x7f800000) b = 0x7fc00000;
          b ^= (b & 0x80000000) ? 0xffffffff : 0x80000000;
          sourceBits[i] = b;
          histLow[b & 0xffff]++;
          histHigh[b >>> 16]++;
        }
      } else if (typeMode === 1) {
        for (let i = 0; i < length; i++) {
          const b = sourceBits[i] ^ 0x80000000;
          sourceBits[i] = b;
          histLow[b & 0xffff]++;
          histHigh[b >>> 16]++;
        }
      } else {
        for (let i = 0; i < length; i++) {
          const b = sourceBits[i];
          histLow[b & 0xffff]++;
          histHigh[b >>> 16]++;
        }
      }

      const first = sourceBits[0];
      const skipLow = histLow[first & 0xffff] === length;
      const skipHigh = histHigh[first >>> 16] === length;

      let sumLow = 0;
      let sumHigh = 0;
      for (let bucket = 0; bucket < 65536; bucket++) {
        const cL = histLow[bucket];
        histLow[bucket] = sumLow;
        sumLow += cL;

        const cH = histHigh[bucket];
        histHigh[bucket] = sumHigh;
        sumHigh += cH;
      }

      let curSrc = sourceBits;
      let curDst = destBits;

      if (!skipLow) {
        for (let i = 0; i < length; i++) {
          const b = curSrc[i];
          curDst[histLow[b & 0xffff]++] = b;
        }
        curSrc = destBits;
        curDst = sourceBits;
      }

      if (!skipHigh) {
        if (typeMode === 0) {
          for (let i = 0; i < length; i++) {
            const b = curSrc[i];
            curDst[histHigh[b >>> 16]++] = b ^ ((b & 0x80000000) ? 0x80000000 : 0xffffffff);
          }
        } else if (typeMode === 1) {
          for (let i = 0; i < length; i++) {
            const b = curSrc[i];
            curDst[histHigh[b >>> 16]++] = b ^ 0x80000000;
          }
        } else {
          for (let i = 0; i < length; i++) {
            const b = curSrc[i];
            curDst[histHigh[b >>> 16]++] = b;
          }
        }
        curSrc = curDst;
      } else if (typeMode !== 2) {
        if (typeMode === 0) {
          for (let i = 0; i < length; i++) {
            const b = curSrc[i];
            curSrc[i] = b ^ ((b & 0x80000000) ? 0x80000000 : 0xffffffff);
          }
        } else {
          for (let i = 0; i < length; i++) {
            curSrc[i] ^= 0x80000000;
          }
        }
      }

      const resultView = new TypedConstructor(curSrc.buffer, curSrc.byteOffset, length);
      if (inPlace) {
        input.set(resultView);
        return input;
      }
      return new TypedConstructor(resultView);
    }

    function sort(input, inPlace = false) {
      if (Array.isArray(input)) return sortGenericArray(input, inPlace);

      const typeMode = getTypeMode(input);
      if (typeMode === -1) {
        throw new TypeError("Expected Float32Array, Int32Array, Uint32Array, or Array.");
      }

      const length = input.length;
      if (length < PARALLEL_THRESHOLD) return sortSync(input, inPlace);

      ensureParallelPool(length);

      const TypedConstructor = input.constructor;
      const isZeroCopy = input.buffer === dataSab && input.byteOffset === 0;
      if (!isZeroCopy) {
        new TypedConstructor(dataSab, 0, length).set(input);
      }

      const firstRaw = new Uint32Array(dataSab, 0, 1)[0];
      let firstFlipped = firstRaw;
      if (typeMode === 0) {
        const clean = (firstRaw & 0x7fffffff) > 0x7f800000 ? 0x7fc00000 : firstRaw;
        firstFlipped = clean ^ ((clean & 0x80000000) ? 0xffffffff : 0x80000000);
      } else if (typeMode === 1) {
        firstFlipped = firstRaw ^ 0x80000000;
      }

      dispatchWorkers(1, length, 0, 0, 0, typeMode);
      const skipPass0 = computeGlobalPrefixSums16(length, firstFlipped & 0xffff);
      let activeDirection = 0;

      if (!skipPass0) {
        dispatchWorkers(3, length, 0, 0, 0, typeMode);
        activeDirection = 1;
      }

      dispatchWorkers(2, length, 16, 0, activeDirection, typeMode);
      const skipPass1 = computeGlobalPrefixSums16(length, firstFlipped >>> 16);

      if (!skipPass1) {
        dispatchWorkers(3, length, 16, 1, activeDirection, typeMode);
        activeDirection ^= 1;
      } else if (typeMode !== 2) {
        dispatchWorkers(4, length, 0, 1, activeDirection, typeMode);
      }

      const resultOffset = activeDirection === 0 ? 0 : sharedCapacity * 4;
      const resultView = new TypedConstructor(dataSab, resultOffset, length);

      if (inPlace) {
        if (!isZeroCopy || activeDirection === 1) {
          input.set(resultView);
        }
        return input;
      }
      return new TypedConstructor(resultView);
    }

    function warmupParallel(maxSize) {
      ensureParallelPool(maxSize);
    }

    return { sort, sortSync, allocShared, warmupParallel, SMALL_THRESHOLD, PARALLEL_THRESHOLD };
  })();

  module.exports = { StopwatchSort };
}
