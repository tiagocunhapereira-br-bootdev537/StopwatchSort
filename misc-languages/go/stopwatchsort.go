/*
 * Stopwatch Sort
 * Copyright (c) 2026 Tiago
 * Licensed under the MIT License.
 */
package stopwatchsort

import (
	"runtime"
	"slices"
	"sync"
	"unsafe"
)

const (
	SmallThreshold    = 2048
	ParallelThreshold = 250000
)

func Sort(input []float32) {
	n := len(input)
	if n <= 1 {
		return
	}
	if n < SmallThreshold {
		slices.Sort(input)
		return
	}
	raw := unsafe.Slice((*uint32)(unsafe.Pointer(&input[0])), n)
	sortImpl(raw, 0)
}

func SortInt32(input []int32) {
	n := len(input)
	if n <= 1 {
		return
	}
	if n < SmallThreshold {
		slices.Sort(input)
		return
	}
	raw := unsafe.Slice((*uint32)(unsafe.Pointer(&input[0])), n)
	sortImpl(raw, 1)
}

func SortUint32(input []uint32) {
	n := len(input)
	if n <= 1 {
		return
	}
	if n < SmallThreshold {
		slices.Sort(input)
		return
	}
	sortImpl(input, 2)
}

func sortImpl(raw []uint32, typeMode int) {
	n := len(raw)
	if n < ParallelThreshold {
		sortSingle(raw, typeMode)
		return
	}

	numWorkers := runtime.NumCPU() / 2
	if numWorkers < 1 {
		numWorkers = 1
	} else if numWorkers > 8 {
		numWorkers = 8
	}

	work := make([]uint32, n)
	hists := make([][65536]int32, numWorkers)
	perWorker := (n + numWorkers - 1) / numWorkers

	first := raw[0]
	if typeMode == 0 {
		if (first & 0x7fffffff) > 0x7f800000 {
			first = 0x7fc00000
		}
		if (first & 0x80000000) != 0 {
			first ^= 0xffffffff
		} else {
			first ^= 0x80000000
		}
	} else if typeMode == 1 {
		first ^= 0x80000000
	}

	var wg sync.WaitGroup
	wg.Add(numWorkers)
	for w := 0; w < numWorkers; w++ {
		go func(id int) {
			defer wg.Done()
			start := id * perWorker
			if start > n {
				start = n
			}
			end := start + perWorker
			if end > n {
				end = n
			}
			unrollEnd := start + ((end - start) &^ 3)
			h := &hists[id]
			i := start

			if typeMode == 0 {
				for ; i < unrollEnd; i += 4 {
					b0, b1, b2, b3 := raw[i], raw[i+1], raw[i+2], raw[i+3]
					if (b0 & 0x7fffffff) > 0x7f800000 {
						b0 = 0x7fc00000
					}
					if (b1 & 0x7fffffff) > 0x7f800000 {
						b1 = 0x7fc00000
					}
					if (b2 & 0x7fffffff) > 0x7f800000 {
						b2 = 0x7fc00000
					}
					if (b3 & 0x7fffffff) > 0x7f800000 {
						b3 = 0x7fc00000
					}
					if (b0 & 0x80000000) != 0 {
						b0 ^= 0xffffffff
					} else {
						b0 ^= 0x80000000
					}
					if (b1 & 0x80000000) != 0 {
						b1 ^= 0xffffffff
					} else {
						b1 ^= 0x80000000
					}
					if (b2 & 0x80000000) != 0 {
						b2 ^= 0xffffffff
					} else {
						b2 ^= 0x80000000
					}
					if (b3 & 0x80000000) != 0 {
						b3 ^= 0xffffffff
					} else {
						b3 ^= 0x80000000
					}
					raw[i], raw[i+1], raw[i+2], raw[i+3] = b0, b1, b2, b3
					h[b0&0xffff]++
					h[b1&0xffff]++
					h[b2&0xffff]++
					h[b3&0xffff]++
				}
				for ; i < end; i++ {
					b := raw[i]
					if (b & 0x7fffffff) > 0x7f800000 {
						b = 0x7fc00000
					}
					if (b & 0x80000000) != 0 {
						b ^= 0xffffffff
					} else {
						b ^= 0x80000000
					}
					raw[i] = b
					h[b&0xffff]++
				}
			} else if typeMode == 1 {
				for ; i < unrollEnd; i += 4 {
					b0 := raw[i] ^ 0x80000000
					b1 := raw[i+1] ^ 0x80000000
					b2 := raw[i+2] ^ 0x80000000
					b3 := raw[i+3] ^ 0x80000000
					raw[i], raw[i+1], raw[i+2], raw[i+3] = b0, b1, b2, b3
					h[b0&0xffff]++
					h[b1&0xffff]++
					h[b2&0xffff]++
					h[b3&0xffff]++
				}
				for ; i < end; i++ {
					b := raw[i] ^ 0x80000000
					raw[i] = b
					h[b&0xffff]++
				}
			} else {
				for ; i < unrollEnd; i += 4 {
					h[raw[i]&0xffff]++
					h[raw[i+1]&0xffff]++
					h[raw[i+2]&0xffff]++
					h[raw[i+3]&0xffff]++
				}
				for ; i < end; i++ {
					h[raw[i]&0xffff]++
				}
			}
		}(w)
	}
	wg.Wait()

	skip0 := prefixSums(hists, numWorkers, n, int(first&0xffff))
	curSrc, curDst := raw, work

	if !skip0 {
		wg.Add(numWorkers)
		for w := 0; w < numWorkers; w++ {
			go func(id int) {
				defer wg.Done()
				start := id * perWorker
				if start > n {
					start = n
				}
				end := start + perWorker
				if end > n {
					end = n
				}
				h := &hists[id]
				for i := start; i < end; i++ {
					b := curSrc[i]
					idx := b & 0xffff
					curDst[h[idx]] = b
					h[idx]++
				}
			}(w)
		}
		wg.Wait()
		curSrc, curDst = curDst, curSrc
	}

	wg.Add(numWorkers)
	for w := 0; w < numWorkers; w++ {
		go func(id int) {
			defer wg.Done()
			start := id * perWorker
			if start > n {
				start = n
			}
			end := start + perWorker
			if end > n {
				end = n
			}
			unrollEnd := start + ((end - start) &^ 3)
			h := &hists[id]
			clear(h[:])
			i := start
			for ; i < unrollEnd; i += 4 {
				h[curSrc[i]>>16]++
				h[curSrc[i+1]>>16]++
				h[curSrc[i+2]>>16]++
				h[curSrc[i+3]>>16]++
			}
			for ; i < end; i++ {
				h[curSrc[i]>>16]++
			}
		}(w)
	}
	wg.Wait()

	skip1 := prefixSums(hists, numWorkers, n, int(first>>16))

	if !skip1 {
		wg.Add(numWorkers)
		for w := 0; w < numWorkers; w++ {
			go func(id int) {
				defer wg.Done()
				start := id * perWorker
				if start > n {
					start = n
				}
				end := start + perWorker
				if end > n {
					end = n
				}
				h := &hists[id]
				if typeMode == 2 {
					for i := start; i < end; i++ {
						b := curSrc[i]
						idx := b >> 16
						curDst[h[idx]] = b
						h[idx]++
					}
				} else if typeMode == 1 {
					for i := start; i < end; i++ {
						b := curSrc[i]
						idx := b >> 16
						curDst[h[idx]] = b ^ 0x80000000
						h[idx]++
					}
				} else {
					for i := start; i < end; i++ {
						b := curSrc[i]
						idx := b >> 16
						var unflip uint32 = 0xffffffff
						if (b & 0x80000000) != 0 {
							unflip = 0x80000000
						}
						curDst[h[idx]] = b ^ unflip
						h[idx]++
					}
				}
			}(w)
		}
		wg.Wait()
		curSrc = curDst
	} else if typeMode != 2 {
		wg.Add(numWorkers)
		for w := 0; w < numWorkers; w++ {
			go func(id int) {
				defer wg.Done()
				start := id * perWorker
				if start > n {
					start = n
				}
				end := start + perWorker
				if end > n {
					end = n
				}
				if typeMode == 0 {
					for i := start; i < end; i++ {
						b := curSrc[i]
						var unflip uint32 = 0xffffffff
						if (b & 0x80000000) != 0 {
							unflip = 0x80000000
						}
						curSrc[i] = b ^ unflip
					}
				} else {
					for i := start; i < end; i++ {
						curSrc[i] ^= 0x80000000
					}
				}
			}(w)
		}
		wg.Wait()
	}

	if &curSrc[0] != &raw[0] {
		copy(raw, curSrc)
	}
}

func prefixSums(hists [][65536]int32, numWorkers, n, sampleBucket int) bool {
	var running, sampleTotal int32
	for bucket := 0; bucket < 65536; bucket++ {
		var bSum int32
		for w := 0; w < numWorkers; w++ {
			c := hists[w][bucket]
			hists[w][bucket] = running
			running += c
			bSum += c
		}
		if bucket == sampleBucket {
			sampleTotal = bSum
		}
	}
	return int(sampleTotal) == n
}

func sortSingle(raw []uint32, typeMode int) {
	n := len(raw)
	var histLow, histHigh [65536]int32
	work := make([]uint32, n)

	if typeMode == 0 {
		for i := 0; i < n; i++ {
			b := raw[i]
			if (b & 0x7fffffff) > 0x7f800000 {
				b = 0x7fc00000
			}
			if (b & 0x80000000) != 0 {
				b ^= 0xffffffff
			} else {
				b ^= 0x80000000
			}
			raw[i] = b
			histLow[b&0xffff]++
			histHigh[b>>16]++
		}
	} else if typeMode == 1 {
		for i := 0; i < n; i++ {
			b := raw[i] ^ 0x80000000
			raw[i] = b
			histLow[b&0xffff]++
			histHigh[b>>16]++
		}
	} else {
		for i := 0; i < n; i++ {
			b := raw[i]
			histLow[b&0xffff]++
			histHigh[b>>16]++
		}
	}

	first := raw[0]
	skipLow := int(histLow[first&0xffff]) == n
	skipHigh := int(histHigh[first>>16]) == n

	var sumLow, sumHigh int32
	for b := 0; b < 65536; b++ {
		cl := histLow[b]
		histLow[b] = sumLow
		sumLow += cl
		ch := histHigh[b]
		histHigh[b] = sumHigh
		sumHigh += ch
	}

	curSrc, curDst := raw, work
	if !skipLow {
		for i := 0; i < n; i++ {
			b := curSrc[i]
			idx := b & 0xffff
			curDst[histLow[idx]] = b
			histLow[idx]++
		}
		curSrc, curDst = curDst, curSrc
	}

	if !skipHigh {
		if typeMode == 0 {
			for i := 0; i < n; i++ {
				b := curSrc[i]
				idx := b >> 16
				var unflip uint32 = 0xffffffff
				if (b & 0x80000000) != 0 {
					unflip = 0x80000000
				}
				curDst[histHigh[idx]] = b ^ unflip
				histHigh[idx]++
			}
		} else if typeMode == 1 {
			for i := 0; i < n; i++ {
				b := curSrc[i]
				idx := b >> 16
				curDst[histHigh[idx]] = b ^ 0x80000000
				histHigh[idx]++
			}
		} else {
			for i := 0; i < n; i++ {
				b := curSrc[i]
				idx := b >> 16
				curDst[histHigh[idx]] = b
				histHigh[idx]++
			}
		}
		curSrc = curDst
	} else if typeMode != 2 {
		if typeMode == 0 {
			for i := 0; i < n; i++ {
				b := curSrc[i]
				var unflip uint32 = 0xffffffff
				if (b & 0x80000000) != 0 {
					unflip = 0x80000000
				}
				curSrc[i] = b ^ unflip
			}
		} else {
			for i := 0; i < n; i++ {
				curSrc[i] ^= 0x80000000
			}
		}
	}

	if &curSrc[0] != &raw[0] {
		copy(raw, curSrc)
	}
}
