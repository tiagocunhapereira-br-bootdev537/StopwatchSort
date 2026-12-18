using System;

namespace StopwatchSortLib
{
    public static class StopwatchSort
    {
        public static void Sort(Span<float> input)
        {
            int n = input.Length;
            if (n <= 1) return;

            if (n < 2048)
            {
                input.Sort();
                return;
            }

            int[] histLow = new int[65536];
            int[] histHigh = new int[65536];
            uint[] bits = new uint[n];

            for (int i = 0; i < n; i++)
            {
                uint b = BitConverter.SingleToUInt32Bits(input[i]);
                if ((b & 0x7FFFFFFFu) > 0x7F800000u) b = 0x7FC00000u;
                b ^= (b & 0x80000000u) != 0 ? 0xFFFFFFFFu : 0x80000000u;
                bits[i] = b;

                histLow[b & 0xFFFFu]++;
                histHigh[b >> 16]++;
            }

            uint first = bits[0];
            bool skipLow = histLow[first & 0xFFFFu] == n;
            bool skipHigh = histHigh[first >> 16] == n;

            int sumLow = 0, sumHigh = 0;
            for (int bucket = 0; bucket < 65536; bucket++)
            {
                int cl = histLow[bucket];
                histLow[bucket] = sumLow;
                sumLow += cl;

                int ch = histHigh[bucket];
                histHigh[bucket] = sumHigh;
                sumHigh += ch;
            }

            uint[] curSrc = bits;
            if (!skipLow)
            {
                uint[] work = new uint[n];
                for (int i = 0; i < n; i++)
                {
                    uint b = curSrc[i];
                    work[histLow[b & 0xFFFFu]++] = b;
                }
                curSrc = work;
            }

            if (!skipHigh)
            {
                for (int i = 0; i < n; i++)
                {
                    uint b = curSrc[i];
                    uint unflip = (b & 0x80000000u) != 0 ? 0x80000000u : 0xFFFFFFFFu;
                    input[histHigh[b >> 16]++] = BitConverter.UInt32BitsToSingle(b ^ unflip);
                }
            }
            else
            {
                for (int i = 0; i < n; i++)
                {
                    uint b = curSrc[i];
                    uint unflip = (b & 0x80000000u) != 0 ? 0x80000000u : 0xFFFFFFFFu;
                    input[i] = BitConverter.UInt32BitsToSingle(b ^ unflip);
                }
            }
        }
    }
}
