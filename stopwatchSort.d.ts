export interface StopwatchSortEngine {
  /**
   * Element count threshold below which sortSync delegates to V8 native sorting.
   */
  readonly SMALL_THRESHOLD: number;

  /**
   * Element count threshold at or above which sort dispatches across multi-core worker_threads.
   */
  readonly PARALLEL_THRESHOLD: number;

  /**
   * Automatically routes input through the optimal tier:
   * - Generic Array: .valueOf() Schwartzian transform
   * - Float32Array (< 40k): Small-array fast path
   * - Float32Array (40k - 250k): Single-core L1-cache 8-bit 4-pass scatter
   * - Float32Array (>= 250k): Multi-core L2-cache 16-bit 2-pass parallel scatter
   */
  sort(input: Float32Array, inPlace?: boolean): Float32Array;
  sort<T>(input: T[], inPlace?: boolean): T[];

  /**
   * Forces synchronous single-threaded execution regardless of array size.
   */
  sortSync(input: Float32Array, inPlace?: boolean): Float32Array;
  sortSync<T>(input: T[], inPlace?: boolean): T[];

  /**
   * Pre-allocates SharedArrayBuffer memory and boots the persistent worker pool
   * ahead of time so the first parallel sort incurs zero thread-spawn latency.
   */
  warmupParallel(maxSize: number): void;
}

export const StopwatchSort: StopwatchSortEngine;
