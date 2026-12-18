import numpy as np


def stopwatch_sort(arr: np.ndarray, in_place: bool = False) -> np.ndarray:
  if arr.dtype != np.float32:
    raise TypeError("Expected a 1D NumPy float32 array.")

  n = arr.shape[0]
  if n <= 1:
    return arr if in_place else arr.copy()

  if n < 2048:
    target = arr if in_place else arr.copy()
    target.sort()
    return target

  work_float = arr if in_place else arr.copy()
  src_bits = work_float.view(np.uint32)
  scratch_bits = np.empty(n, dtype=np.uint32)
  out_float = np.empty(n, dtype=np.float32)
  dst_bits = out_float.view(np.uint32)

  # Canonicalize NaNs & flip IEEE-754 sign bits
  nan_mask = (src_bits & np.uint32(0x7FFFFFFF)) > np.uint32(0x7F800000)
  src_bits[nan_mask] = np.uint32(0x7FC00000)
  flip_mask = np.where(
      (src_bits & np.uint32(0x80000000)) != 0,
      np.uint32(0xFFFFFFFF),
      np.uint32(0x80000000),
  )
  src_bits ^= flip_mask

  # Build 16-bit histograms & prefix sums
  low_bits = src_bits & np.uint32(0xFFFF)
  high_bits = src_bits >> np.uint32(16)

  hist_low = np.bincount(low_bits, minlength=65536)
  hist_high = np.bincount(high_bits, minlength=65536)

  skip_low = hist_low[low_bits[0]] == n
  skip_high = hist_high[high_bits[0]] == n

  offsets_low = np.zeros(65536, dtype=np.int64)
  offsets_low[1:] = np.cumsum(hist_low[:-1])

  offsets_high = np.zeros(65536, dtype=np.int64)
  offsets_high[1:] = np.cumsum(hist_high[:-1])

  cur_src = src_bits
  if not skip_low:
    for i in range(n):
      b = cur_src[i]
      idx = b & 0xFFFF
      scratch_bits[offsets_low[idx]] = b
      offsets_low[idx] += 1
    cur_src = scratch_bits

  if not skip_high:
    for i in range(n):
      b = cur_src[i]
      idx = b >> 16
      unflip = 0x80000000 if (b & 0x80000000) else 0xFFFFFFFF
      dst_bits[offsets_high[idx]] = b ^ unflip
      offsets_high[idx] += 1
  else:
    unflip_mask = np.where(
        (cur_src & np.uint32(0x80000000)) != 0,
        np.uint32(0x80000000),
        np.uint32(0xFFFFFFFF),
    )
    dst_bits[:] = cur_src ^ unflip_mask

  if in_place:
    arr[:] = out_float
    return arr
  return out_float
