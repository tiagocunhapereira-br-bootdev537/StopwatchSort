/*
 * Stopwatch Sort
 * Copyright (c) 2026 Tiago
 * Licensed under the MIT License.
 */
using System;
using System.Buffers;
using System.Runtime.InteropServices;
using System.Threading.Tasks;

namespace StopwatchSortLib
{
    public static class StopwatchSort
    {
        public const int SmallThreshold = 2048;
        public const int ParallelThreshold = 250_000;

        public static void Sort(Span<float> input) => SortImpl(MemoryMarshal.Cast<float, uint>(input), 0, input);
        public static void Sort(Span<int> input) => SortImpl(MemoryMarshal.Cast<int, uint>(input), 1, default);
        public static void Sort(Span<uint> input) => SortImpl(input, 2, default);

        private static void SortImpl(Span<uint> raw, int typeMode, Span<float> floatFallback)
        {
            int n = raw.Length;
            if (n <= 1) return;

            if (n < SmallThreshold)
            {
                if (typeMode == 0) floatFallback.Sort();
                else if (typeMode == 1) MemoryMarshal.Cast<uint, int>(raw).Sort();
                else raw.Sort();
                return;
            }

            if (n < ParallelThreshold)
            {
                SortSingle(raw, typeMode);
                return;
            }

            int numWorkers = Math.Clamp(Environment.ProcessorCount / 2, 1, 8);
            uint[] bufA = ArrayPool<uint>.Shared.Rent(n);
            uint[] bufB = ArrayPool<uint>.Shared.Rent(n);
            int[] allHists = ArrayPool<int>.Shared.Rent(numWorkers * 65536);

            try
            {
                raw.CopyTo(bufA.AsSpan(0, n));

                uint first = bufA[0];
                if (typeMode == 0)
                {
                    if ((first & 0x7FFFFFFFu) > 0x7F800000u) first = 0x7FC00000u;
                    first ^= (first & 0x80000000u) != 0 ? 0xFFFFFFFFu : 0x80000000u;
                }
                else if (typeMode == 1)
                {
                    first ^= 0x80000000u;
                }

                int perWorker = (n + numWorkers - 1) / numWorkers;

                Parallel.For(0, numWorkers, w =>
                {
                    int start = Math.Min(w * perWorker, n);
                    int end = Math.Min(start + perWorker, n);
                    int unrollEnd = start + ((end - start) & ~3);
                    Span<int> hist = allHists.AsSpan(w * 65536, 65536);
                    hist.Clear();

                    int i = start;
                    if (typeMode == 0)
                    {
                        for (; i < unrollEnd; i += 4)
                        {
                            uint b0 = bufA[i], b1 = bufA[i + 1], b2 = bufA[i + 2], b3 = bufA[i + 3];
                            if ((b0 & 0x7FFFFFFFu) > 0x7F800000u) b0 = 0x7FC00000u;
                            if ((b1 & 0x7FFFFFFFu) > 0x7F800000u) b1 = 0x7FC00000u;
                            if ((b2 & 0x7FFFFFFFu) > 0x7F800000u) b2 = 0x7FC00000u;
                            if ((b3 & 0x7FFFFFFFu) > 0x7F800000u) b3 = 0x7FC00000u;
                            b0 ^= (b0 & 0x80000000u) != 0 ? 0xFFFFFFFFu : 0x80000000u;
                            b1 ^= (b1 & 0x80000000u) != 0 ? 0xFFFFFFFFu : 0x80000000u;
                            b2 ^= (b2 & 0x80000000u) != 0 ? 0xFFFFFFFFu : 0x80000000u;
                            b3 ^= (b3 & 0x80000000u) != 0 ? 0xFFFFFFFFu : 0x80000000u;
                            bufA[i] = b0; bufA[i + 1] = b1; bufA[i + 2] = b2; bufA[i + 3] = b3;
                            hist[(int)(b0 & 0xFFFFu)]++;
                            hist[(int)(b1 & 0xFFFFu)]++;
                            hist[(int)(b2 & 0xFFFFu)]++;
                            hist[(int)(b3 & 0xFFFFu)]++;
                        }
                        for (; i < end; i++)
                        {
                            uint b = bufA[i];
                            if ((b & 0x7FFFFFFFu) > 0x7F800000u) b = 0x7FC00000u;
                            b ^= (b & 0x80000000u) != 0 ? 0xFFFFFFFFu : 0x80000000u;
                            bufA[i] = b;
                            hist[(int)(b & 0xFFFFu)]++;
                        }
                    }
                    else if (typeMode == 1)
                    {
                        for (; i < unrollEnd; i += 4)
                        {
                            uint b0 = bufA[i] ^ 0x80000000u;
                            uint b1 = bufA[i + 1] ^ 0x80000000u;
                            uint b2 = bufA[i + 2] ^ 0x80000000u;
                            uint b3 = bufA[i + 3] ^ 0x80000000u;
                            bufA[i] = b0; bufA[i + 1] = b1; bufA[i + 2] = b2; bufA[i + 3] = b3;
                            hist[(int)(b0 & 0xFFFFu)]++;
                            hist[(int)(b1 & 0xFFFFu)]++;
                            hist[(int)(b2 & 0xFFFFu)]++;
                            hist[(int)(b3 & 0xFFFFu)]++;
                        }
                        for (; i < end; i++)
                        {
                            uint b = bufA[i] ^ 0x80000000u;
                            bufA[i] = b;
                            hist[(int)(b & 0xFFFFu)]++;
                        }
                    }
                    else
                    {
                        for (; i < unrollEnd; i += 4)
                        {
                            hist[(int)(bufA[i] & 0xFFFFu)]++;
                            hist[(int)(bufA[i + 1] & 0xFFFFu)]++;
                            hist[(int)(bufA[i + 2] & 0xFFFFu)]++;
                            hist[(int)(bufA[i + 3] & 0xFFFFu)]++;
                        }
                        for (; i < end; i++) hist[(int)(bufA[i] & 0xFFFFu)]++;
                    }
                });

                bool skip0 = PrefixSums(allHists, numWorkers, n, (int)(first & 0xFFFFu));
                uint[] curSrc = bufA, curDst = bufB;

                if (!skip0)
                {
                    Parallel.For(0, numWorkers, w =>
                    {
                        int start = Math.Min(w * perWorker, n);
                        int end = Math.Min(start + perWorker, n);
                        Span<int> hist = allHists.AsSpan(w * 65536, 65536);
                        for (int i = start; i < end; i++)
                        {
                            uint b = curSrc[i];
                            curDst[hist[(int)(b & 0xFFFFu)]++] = b;
                        }
                    });
                    (curSrc, curDst) = (curDst, curSrc);
                }

                Parallel.For(0, numWorkers, w =>
                {
                    int start = Math.Min(w * perWorker, n);
                    int end = Math.Min(start + perWorker, n);
                    int unrollEnd = start + ((end - start) & ~3);
                    Span<int> hist = allHists.AsSpan(w * 65536, 65536);
                    hist.Clear();
                    int i = start;
                    for (; i < unrollEnd; i += 4)
                    {
                        hist[(int)(curSrc[i] >> 16)]++;
                        hist[(int)(curSrc[i + 1] >> 16)]++;
                        hist[(int)(curSrc[i + 2] >> 16)]++;
                        hist[(int)(curSrc[i + 3] >> 16)]++;
                    }
                    for (; i < end; i++) hist[(int)(curSrc[i] >> 16)]++;
                });

                bool skip1 = PrefixSums(allHists, numWorkers, n, (int)(first >> 16));

                if (!skip1)
                {
                    Parallel.For(0, numWorkers, w =>
                    {
                        int start = Math.Min(w * perWorker, n);
                        int end = Math.Min(start + perWorker, n);
                        Span<int> hist = allHists.AsSpan(w * 65536, 65536);
                        if (typeMode == 2)
                        {
                            for (int i = start; i < end; i++)
                            {
                                uint b = curSrc[i];
                                curDst[hist[(int)(b >> 16)]++] = b;
                            }
                        }
                        else if (typeMode == 1)
                        {
                            for (int i = start; i < end; i++)
                            {
                                uint b = curSrc[i];
                                curDst[hist[(int)(b >> 16)]++] = b ^ 0x80000000u;
                            }
                        }
                        else
                        {
                            for (int i = start; i < end; i++)
                            {
                                uint b = curSrc[i];
                                curDst[hist[(int)(b >> 16)]++] = b ^ ((b & 0x80000000u) != 0 ? 0x80000000u : 0xFFFFFFFFu);
                            }
                        }
                    });
                    curSrc = curDst;
                }
                else if (typeMode != 2)
                {
                    Parallel.For(0, numWorkers, w =>
                    {
                        int start = Math.Min(w * perWorker, n);
                        int end = Math.Min(start + perWorker, n);
                        if (typeMode == 0)
                        {
                            for (int i = start; i < end; i++)
                            {
                                uint b = curSrc[i];
                                curSrc[i] = b ^ ((b & 0x80000000u) != 0 ? 0x80000000u : 0xFFFFFFFFu);
                            }
                        }
                        else
                        {
                            for (int i = start; i < end; i++) curSrc[i] ^= 0x80000000u;
                        }
                    });
                }

                curSrc.AsSpan(0, n).CopyTo(raw);
            }
            finally
            {
                ArrayPool<uint>.Shared.Return(bufA);
                ArrayPool<uint>.Shared.Return(bufB);
                ArrayPool<int>.Shared.Return(allHists);
            }
        }

        private static bool PrefixSums(int[] allHists, int numWorkers, int n, int sampleBucket)
        {
            int running = 0, sampleTotal = 0;
            for (int bucket = 0; bucket < 65536; bucket++)
            {
                int bSum = 0;
                for (int w = 0; w < numWorkers; w++)
                {
                    int idx = w * 65536 + bucket;
                    int c = allHists[idx];
                    allHists[idx] = running;
                    running += c;
                    bSum += c;
                }
                if (bucket == sampleBucket) sampleTotal = bSum;
            }
            return sampleTotal == n;
        }

        private static void SortSingle(Span<uint> raw, int typeMode)
        {
            int n = raw.Length;
            int[] histLow = ArrayPool<int>.Shared.Rent(65536);
            int[] histHigh = ArrayPool<int>.Shared.Rent(65536);
            uint[] work = ArrayPool<uint>.Shared.Rent(n);
            try
            {
                Array.Clear(histLow, 0, 65536);
                Array.Clear(histHigh, 0, 65536);

                if (typeMode == 0)
                {
                    for (int i = 0; i < n; i++)
                    {
                        uint b = raw[i];
                        if ((b & 0x7FFFFFFFu) > 0x7F800000u) b = 0x7FC00000u;
                        b ^= (b & 0x80000000u) != 0 ? 0xFFFFFFFFu : 0x80000000u;
                        raw[i] = b;
                        histLow[b & 0xFFFFu]++;
                        histHigh[b >> 16]++;
                    }
                }
                else if (typeMode == 1)
                {
                    for (int i = 0; i < n; i++)
                    {
                        uint b = raw[i] ^ 0x80000000u;
                        raw[i] = b;
                        histLow[b & 0xFFFFu]++;
                        histHigh[b >> 16]++;
                    }
                }
                else
                {
                    for (int i = 0; i < n; i++)
                    {
                        uint b = raw[i];
                        histLow[b & 0xFFFFu]++;
                        histHigh[b >> 16]++;
                    }
                }

                uint first = raw[0];
                bool skipLow = histLow[first & 0xFFFFu] == n;
                bool skipHigh = histHigh[first >> 16] == n;

                int sumLow = 0, sumHigh = 0;
                for (int b = 0; b < 65536; b++)
                {
                    int cl = histLow[b]; histLow[b] = sumLow; sumLow += cl;
                    int ch = histHigh[b]; histHigh[b] = sumHigh; sumHigh += ch;
                }

                if (!skipLow)
                {
                    for (int i = 0; i < n; i++) work[histLow[raw[i] & 0xFFFFu]++] = raw[i];
                    if (!skipHigh)
                    {
                        if (typeMode == 0)
                        {
                            for (int i = 0; i < n; i++)
                            {
                                uint b = work[i];
                                raw[histHigh[b >> 16]++] = b ^ ((b & 0x80000000u) != 0 ? 0x80000000u : 0xFFFFFFFFu);
                            }
                        }
                        else if (typeMode == 1)
                        {
                            for (int i = 0; i < n; i++) raw[histHigh[work[i] >> 16]++] = work[i] ^ 0x80000000u;
                        }
                        else
                        {
                            for (int i = 0; i < n; i++) raw[histHigh[work[i] >> 16]++] = work[i];
                        }
                    }
                    else
                    {
                        if (typeMode == 0)
                        {
                            for (int i = 0; i < n; i++)
                            {
                                uint b = work[i];
                                raw[i] = b ^ ((b & 0x80000000u) != 0 ? 0x80000000u : 0xFFFFFFFFu);
                            }
                        }
                        else if (typeMode == 1)
                        {
                            for (int i = 0; i < n; i++) raw[i] = work[i] ^ 0x80000000u;
                        }
                        else
                        {
                            work.AsSpan(0, n).CopyTo(raw);
                        }
                    }
                }
                else if (!skipHigh)
                {
                    raw.CopyTo(work.AsSpan(0, n));
                    if (typeMode == 0)
                    {
                        for (int i = 0; i < n; i++)
                        {
                            uint b = work[i];
                            raw[histHigh[b >> 16]++] = b ^ ((b & 0x80000000u) != 0 ? 0x80000000u : 0xFFFFFFFFu);
                        }
                    }
                    else if (typeMode == 1)
                    {
                        for (int i = 0; i < n; i++) raw[histHigh[work[i] >> 16]++] = work[i] ^ 0x80000000u;
                    }
                    else
                    {
                        for (int i = 0; i < n; i++) raw[histHigh[work[i] >> 16]++] = work[i];
                    }
                }
                else if (typeMode != 2)
                {
                    if (typeMode == 0)
                    {
                        for (int i = 0; i < n; i++)
                        {
                            uint b = raw[i];
                            raw[i] = b ^ ((b & 0x80000000u) != 0 ? 0x80000000u : 0xFFFFFFFFu);
                        }
                    }
                    else
                    {
                        for (int i = 0; i < n; i++) raw[i] ^= 0x80000000u;
                    }
                }
            }
            finally
            {
                ArrayPool<int>.Shared.Return(histLow);
                ArrayPool<int>.Shared.Return(histHigh);
                ArrayPool<uint>.Shared.Return(work);
            }
        }
    }
}
