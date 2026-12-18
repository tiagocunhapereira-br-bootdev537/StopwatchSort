package stopwatchsort

import (
	"math"
	"slices"
)

func Sort(input []float32) {
	n := len(input)
	if n <= 1 {
		return
	}
	if n < 2048 {
		slices.Sort(input)
		return
	}

	var histLow [65536]int
	var histHigh [65536]int
	bits := make([]uint32, n)

	for i, val := range input {
		b := math.Float32bits(val)
		if (b & 0x7fffffff) > 0x7f800000 {
			b = 0x7fc00000
		}
		if (b & 0x80000000) != 0 {
			b ^= 0xffffffff
		} else {
			b ^= 0x80000000
		}
		bits[i] = b
		histLow[b&0xffff]++
		histHigh[b>>16]++
	}

	first := bits[0]
	skipLow := histLow[first&0xffff] == n
	skipHigh := histHigh[first>>16] == n

	sumLow, sumHigh := 0, 0
	for bucket := 0; bucket < 65536; bucket++ {
		cl := histLow[bucket]
		histLow[bucket] = sumLow
		sumLow += cl

		ch := histHigh[bucket]
		histHigh[bucket] = sumHigh
		sumHigh += ch
	}

	curSrc := bits
	if !skipLow {
		work := make([]uint32, n)
		for _, b := range bits {
			idx := b & 0xffff
			work[histLow[idx]] = b
			histLow[idx]++
		}
		curSrc = work
	}

	if !skipHigh {
		for _, b := range curSrc {
			idx := b >> 16
			var unflip uint32 = 0xffffffff
			if (b & 0x80000000) != 0 {
				unflip = 0x80000000
			}
			input[histHigh[idx]] = math.Float32frombits(b ^ unflip)
			histHigh[idx]++
		}
	} else {
		for i, b := range curSrc {
			var unflip uint32 = 0xffffffff
			if (b & 0x80000000) != 0 {
				unflip = 0x80000000
			}
			input[i] = math.Float32frombits(b ^ unflip)
		}
	}
}
