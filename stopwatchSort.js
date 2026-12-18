/*
 * Stopwatch Sort - Hybrid Multi-Core Radix-Rank Sorting Engine
 * Copyright (c) 2026 Tiago
 * Licensed under the MIT License.
 */
const { Worker, isMainThread, workerData } = require("worker_threads");
const os = require("os");

// Mode 0: Float32Array, Mode 1: Int32Array, Mode 2: Uint32Array
if (!isMainThread) {
  const { controlSab, dataSab, workerId, numWorkers, sharedCapacity } = workerData;
  const control = new Int32Array(controlSab);
  const localHist = new Int32Array(dataSab, sharedCapacity * 8 + workerId * 262144, 65536);
  let lastSignal = 0;

  while (true) {
    Atomics.wait(control, 0, lastSignal);
    lastSignal = Atomics.load(control, 0);

    const taskType = control[1];
    const length = control[2];
    const restoreSign = control[4];
    const direction = control[6];
    const typeMode = control[7];

    const chunkSize = Math.ceil(length / numWorkers);
    const start = Math.min(workerId * chunkSize, length);
    const end = Math.min(start + chunkSize, length);

    const bufA = new Uint32Array(dataSab, 0, length);
    const bufB = new Uint32Array(dataSab, length * 4, length);
    const srcBits = direction === 0 ? bufA : bufB;
    const dstBits = direction === 0 ? bufB : bufA;

    if (taskType === 1) {
      localHist.fill(0);
      if (typeMode === 0) {
        for (let i = start; i < end; i++) {
          let b = srcBits[i];
          if ((b & 0x7fffffff) > 0x7f800000) b = 0x7fc00000;
          b ^= (b & 0x80000000) ? 0xffffffff : 0x80000000;
          srcBits[i] = b;
          localHist[b & 0xffff]++;
        }
      } else if (typeMode === 1) {
        for (let i = start; i < end; i++) {
          const b = srcBits[i] ^ 0x80000000;
          srcBits[i] = b;
          localHist[b & 0xffff]++;
        }
      } else {
        for (let i = start; i < end; i++) {
          localHist[srcBits[i] & 0xffff]++;
        }
      }
    } else if (taskType === 2) {
      localHist.fill(0);
      for (let i = start; i < end; i++) {
        localHist[srcBits[i] >>> 16]++;
      }
    } else if (taskType === 3) {
      if (restoreSign === 0 || typeMode === 2) {
        for (let i = start; i < end; i++) {
          const b = srcBits[i];
          dstBits[localHist[b >>> (restoreSign ? 16 : 0) & 0xffff]++] = b;
        }
      } else if (typeMode === 1) {
        for (let i = start; i < end; i++) {
          const b = srcBits[i];
          dstBits[localHist[b >>> 16]++] = b ^ 0x80000000;
        }
      } else {
        for (let i = start; i < end; i++) {
          const b = srcBits[i];
          dstBits[localHist[b >>> 16]++] =
            b ^ ((b & 0x80000000) ? 0x80000000 : 0xffffffff);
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
        workers = [];
      }
      if (sharedCapacity < length) {
        sharedCapacity = length;
        dataSab = new SharedArrayBuffer(length * 8 + NUM_WORKERS * 262144);

        for (const w of workers) w.terminate();
        workers = [];
        workerHistViews = new Array(NUM_WORKERS);

        Atomics.store(control, 0, 0);

        for (let id = 0; id < NUM_WORKERS; id++) {
          workerHistViews[id] = new Int32Array(dataSab, sharedCapacity * 8 + id * 262144, 65536);
          const worker = new Worker(__filename, {
            workerData: { controlSab, dataSab, workerId: id, numWorkers: NUM_WORKERS, sharedCapacity },
          });
          worker.unref();
          workers.push(worker);
        }
      }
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

      while (Atomics.load(control, 5) < NUM_WORKERS) {
        Atomics.wait(control, 5, Atomics.load(control, 5));
      }
    }

    function computeGlobalPrefixSums16(length, sampleBucket) {
      let runningOffset = 0;
      let sampleTotal = 0;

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

      const sourceTyped = inPlace ? input : new TypedConstructor(input);
      const sourceBits = new Uint32Array(sourceTyped.buffer, sourceTyped.byteOffset, length);
      const destBits = singleOutBuffer;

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
      if (!skipLow) {
        for (let i = 0; i < length; i++) {
          const b = curSrc[i];
          singleWorkBuffer[histLow[b & 0xffff]++] = b;
        }
        curSrc = singleWorkBuffer;
      }

      if (!skipHigh) {
        if (typeMode === 0) {
          for (let i = 0; i < length; i++) {
            const b = curSrc[i];
            destBits[histHigh[b >>> 16]++] = b ^ ((b & 0x80000000) ? 0x80000000 : 0xffffffff);
          }
        } else if (typeMode === 1) {
          for (let i = 0; i < length; i++) {
            const b = curSrc[i];
            destBits[histHigh[b >>> 16]++] = b ^ 0x80000000;
          }
        } else {
          for (let i = 0; i < length; i++) {
            const b = curSrc[i];
            destBits[histHigh[b >>> 16]++] = b;
          }
        }
      } else {
        if (typeMode === 0) {
          for (let i = 0; i < length; i++) {
            const b = curSrc[i];
            destBits[i] = b ^ ((b & 0x80000000) ? 0x80000000 : 0xffffffff);
          }
        } else if (typeMode === 1) {
          for (let i = 0; i < length; i++) {
            destBits[i] = curSrc[i] ^ 0x80000000;
          }
        } else {
          destBits.set(curSrc.subarray(0, length));
        }
      }

      const resultView = new TypedConstructor(destBits.buffer, 0, length);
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
      new TypedConstructor(dataSab, 0, length).set(input);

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

      const resultView = new TypedConstructor(dataSab, activeDirection === 0 ? 0 : length * 4, length);
      if (inPlace) {
        input.set(resultView);
        return input;
      }
      return new TypedConstructor(resultView);
    }

    function warmupParallel(maxSize) {
      ensureParallelPool(maxSize);
    }

    return { sort, sortSync, warmupParallel, SMALL_THRESHOLD, PARALLEL_THRESHOLD };
  })();

  module.exports = { StopwatchSort };
}
