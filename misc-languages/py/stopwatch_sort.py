"""
Stopwatch Sort
Copyright (c) 2026 Tiago
Licensed under the MIT License.
"""
import ctypes
import hashlib
import os
import shutil
import subprocess
import tempfile
import numpy as np

SMALL_THRESHOLD = 2048
PARALLEL_THRESHOLD = 250_000

_C_SOURCE = r"""
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
#define EXPORT __declspec(dllexport)
#else
#include <pthread.h>
#include <unistd.h>
#define EXPORT __attribute__((visibility("default")))
#endif

static int get_num_workers(void) {
#ifdef _WIN32
    SYSTEM_INFO sysinfo;
    GetSystemInfo(&sysinfo);
    int nw = (int)(sysinfo.dwNumberOfProcessors / 2);
#else
    long procs = sysconf(_SC_NPROCESSORS_ONLN);
    int nw = (int)(procs / 2);
#endif
    if (nw < 1) nw = 1;
    if (nw > 8) nw = 8;
    return nw;
}

typedef struct {
    uint32_t* src;
    uint32_t* dst;
    int32_t* hist;
    size_t start;
    size_t end;
    int task;
    int restore;
    int mode;
} WorkerArgs;

static void run_task(WorkerArgs* a) {
    uint32_t* src = a->src;
    uint32_t* dst = a->dst;
    int32_t* hist = a->hist;
    size_t start = a->start;
    size_t end = a->end;
    size_t unroll_end = start + ((end - start) & ~(size_t)3);
    int mode = a->mode;

    if (a->task == 1) {
        memset(hist, 0, 65536 * sizeof(int32_t));
        size_t i = start;
        if (mode == 0) {
            for (; i < unroll_end; i += 4) {
                uint32_t b0 = src[i], b1 = src[i+1], b2 = src[i+2], b3 = src[i+3];
                if ((b0 & 0x7FFFFFFFu) > 0x7F800000u) b0 = 0x7FC00000u;
                if ((b1 & 0x7FFFFFFFu) > 0x7F800000u) b1 = 0x7FC00000u;
                if ((b2 & 0x7FFFFFFFu) > 0x7F800000u) b2 = 0x7FC00000u;
                if ((b3 & 0x7FFFFFFFu) > 0x7F800000u) b3 = 0x7FC00000u;
                b0 ^= (b0 & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                b1 ^= (b1 & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                b2 ^= (b2 & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                b3 ^= (b3 & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                src[i] = b0; src[i+1] = b1; src[i+2] = b2; src[i+3] = b3;
                hist[b0 & 0xFFFFu]++;
                hist[b1 & 0xFFFFu]++;
                hist[b2 & 0xFFFFu]++;
                hist[b3 & 0xFFFFu]++;
            }
            for (; i < end; ++i) {
                uint32_t b = src[i];
                if ((b & 0x7FFFFFFFu) > 0x7F800000u) b = 0x7FC00000u;
                b ^= (b & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
                src[i] = b;
                hist[b & 0xFFFFu]++;
            }
        } else if (mode == 1) {
            for (; i < unroll_end; i += 4) {
                uint32_t b0 = src[i] ^ 0x80000000u;
                uint32_t b1 = src[i+1] ^ 0x80000000u;
                uint32_t b2 = src[i+2] ^ 0x80000000u;
                uint32_t b3 = src[i+3] ^ 0x80000000u;
                src[i] = b0; src[i+1] = b1; src[i+2] = b2; src[i+3] = b3;
                hist[b0 & 0xFFFFu]++;
                hist[b1 & 0xFFFFu]++;
                hist[b2 & 0xFFFFu]++;
                hist[b3 & 0xFFFFu]++;
            }
            for (; i < end; ++i) {
                uint32_t b = src[i] ^ 0x80000000u;
                src[i] = b;
                hist[b & 0xFFFFu]++;
            }
        } else {
            for (; i < unroll_end; i += 4) {
                hist[src[i] & 0xFFFFu]++;
                hist[src[i+1] & 0xFFFFu]++;
                hist[src[i+2] & 0xFFFFu]++;
                hist[src[i+3] & 0xFFFFu]++;
            }
            for (; i < end; ++i) hist[src[i] & 0xFFFFu]++;
        }
    } else if (a->task == 2) {
        memset(hist, 0, 65536 * sizeof(int32_t));
        size_t i = start;
        for (; i < unroll_end; i += 4) {
            hist[src[i] >> 16]++;
            hist[src[i+1] >> 16]++;
            hist[src[i+2] >> 16]++;
            hist[src[i+3] >> 16]++;
        }
        for (; i < end; ++i) hist[src[i] >> 16]++;
    } else if (a->task == 3) {
        if (a->restore == 0 || mode == 2) {
            int shift = a->restore ? 16 : 0;
            for (size_t i = start; i < end; ++i) {
                uint32_t b = src[i];
                dst[hist[(b >> shift) & 0xFFFFu]++] = b;
            }
        } else if (mode == 1) {
            for (size_t i = start; i < end; ++i) {
                uint32_t b = src[i];
                dst[hist[b >> 16]++] = b ^ 0x80000000u;
            }
        } else {
            for (size_t i = start; i < end; ++i) {
                uint32_t b = src[i];
                dst[hist[b >> 16]++] = b ^ ((b & 0x80000000u) ? 0x80000000u : 0xFFFFFFFFu);
            }
        }
    } else if (a->task == 4) {
        if (mode == 0) {
            for (size_t i = start; i < end; ++i) {
                uint32_t b = src[i];
                src[i] = b ^ ((b & 0x80000000u) ? 0x80000000u : 0xFFFFFFFFu);
            }
        } else if (mode == 1) {
            for (size_t i = start; i < end; ++i) src[i] ^= 0x80000000u;
        }
    }
}
"""
_C_SOURCE_PART2 = r"""
#ifdef _WIN32
static DWORD WINAPI thread_entry(LPVOID p) { run_task((WorkerArgs*)p); return 0; }
#else
static void* thread_entry(void* p) { run_task((WorkerArgs*)p); return NULL; }
#endif

static void dispatch(int nw, WorkerArgs* args) {
    if (nw <= 1) {
        run_task(&args[0]);
        return;
    }
#ifdef _WIN32
    HANDLE handles[8];
    for (int w = 0; w < nw; ++w) {
        handles[w] = CreateThread(NULL, 0, thread_entry, &args[w], 0, NULL);
    }
    WaitForMultipleObjects(nw, handles, TRUE, INFINITE);
    for (int w = 0; w < nw; ++w) CloseHandle(handles[w]);
#else
    pthread_t threads[8];
    for (int w = 0; w < nw; ++w) {
        pthread_create(&threads[w], NULL, thread_entry, &args[w]);
    }
    for (int w = 0; w < nw; ++w) pthread_join(threads[w], NULL);
#endif
}

static int prefix_sums(int32_t* all_hists, int nw, size_t n, uint32_t sample_bucket) {
    int32_t running = 0, sample_total = 0;
    for (uint32_t b = 0; b < 65536; ++b) {
        int32_t b_sum = 0;
        for (int w = 0; w < nw; ++w) {
            int32_t* h = all_hists + w * 65536;
            int32_t c = h[b];
            h[b] = running;
            running += c;
            b_sum += c;
        }
        if (b == sample_bucket) sample_total = b_sum;
    }
    return (size_t)sample_total == n;
}

EXPORT void stopwatch_sort_u32(uint32_t* raw, size_t n, int mode) {
    if (n <= 1) return;
    int nw = (n < 250000) ? 1 : get_num_workers();
    uint32_t* work = (uint32_t*)malloc(n * sizeof(uint32_t));
    int32_t* all_hists = (int32_t*)malloc((size_t)nw * 65536 * sizeof(int32_t));
    if (!work || !all_hists) { free(work); free(all_hists); return; }

    uint32_t first = raw[0];
    if (mode == 0) {
        if ((first & 0x7FFFFFFFu) > 0x7F800000u) first = 0x7FC00000u;
        first ^= (first & 0x80000000u) ? 0xFFFFFFFFu : 0x80000000u;
    } else if (mode == 1) {
        first ^= 0x80000000u;
    }

    WorkerArgs args[8];
    size_t per = (n + (size_t)nw - 1) / (size_t)nw;
    for (int w = 0; w < nw; ++w) {
        size_t s = (size_t)w * per;
        if (s > n) s = n;
        size_t e = s + per;
        if (e > n) e = n;
        args[w] = (WorkerArgs){ raw, work, all_hists + w * 65536, s, e, 1, 0, mode };
    }

    dispatch(nw, args);
    int skip0 = prefix_sums(all_hists, nw, n, first & 0xFFFFu);
    uint32_t* cur_src = raw;
    uint32_t* cur_dst = work;

    if (!skip0) {
        for (int w = 0; w < nw; ++w) { args[w].src = cur_src; args[w].dst = cur_dst; args[w].task = 3; args[w].restore = 0; }
        dispatch(nw, args);
        uint32_t* tmp = cur_src; cur_src = cur_dst; cur_dst = tmp;
    }

    for (int w = 0; w < nw; ++w) { args[w].src = cur_src; args[w].dst = cur_dst; args[w].task = 2; }
    dispatch(nw, args);
    int skip1 = prefix_sums(all_hists, nw, n, first >> 16);

    if (!skip1) {
        for (int w = 0; w < nw; ++w) { args[w].src = cur_src; args[w].dst = cur_dst; args[w].task = 3; args[w].restore = 1; }
        dispatch(nw, args);
        uint32_t* tmp = cur_src; cur_src = cur_dst; cur_dst = tmp;
    } else if (mode != 2) {
        for (int w = 0; w < nw; ++w) { args[w].src = cur_src; args[w].task = 4; }
        dispatch(nw, args);
    }

    if (cur_src != raw) memcpy(raw, cur_src, n * sizeof(uint32_t));
    free(work);
    free(all_hists);
}
"""


def _load_native_kernel():
  full_src = _C_SOURCE + "\n" + _C_SOURCE_PART2
  digest = hashlib.sha256(full_src.encode("utf-8")).hexdigest()[:16]
  ext = ".dll" if os.name == "nt" else ".so"
  cache_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "__pycache__")
  os.makedirs(cache_dir, exist_ok=True)
  lib_path = os.path.join(cache_dir, f"stopwatch_sort_native_{digest}{ext}")

  if not os.path.exists(lib_path):
    compiler = shutil.which("gcc") or shutil.which("clang")
    if not compiler:
      return None
    fd, c_path = tempfile.mkstemp(suffix=".c", dir=cache_dir)
    try:
      with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(full_src)
      cmd = [compiler, "-O3", "-shared", "-fPIC", c_path, "-o", lib_path]
      if os.name != "nt":
        cmd.append("-pthread")
      subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except Exception:
      return None
    finally:
      if os.path.exists(c_path):
        os.remove(c_path)

  try:
    lib = ctypes.CDLL(lib_path)
    lib.stopwatch_sort_u32.argtypes = [ctypes.POINTER(ctypes.c_uint32), ctypes.c_size_t, ctypes.c_int]
    lib.stopwatch_sort_u32.restype = None
    return lib.stopwatch_sort_u32
  except Exception:
    return None


_NATIVE_SORT = _load_native_kernel()


def stopwatch_sort(arr: np.ndarray, in_place: bool = False) -> np.ndarray:
  if not isinstance(arr, np.ndarray) or arr.ndim != 1:
    raise TypeError("Expected a 1D NumPy array.")

  if arr.dtype == np.float32:
    mode = 0
  elif arr.dtype == np.int32:
    mode = 1
  elif arr.dtype == np.uint32:
    mode = 2
  else:
    raise TypeError("Expected dtype float32, int32, or uint32.")

  target = arr if (in_place and arr.flags["C_CONTIGUOUS"]) else np.ascontiguousarray(arr.copy())
  n = target.shape[0]
  if n <= 1:
    if in_place and target is not arr:
      arr[:] = target
      return arr
    return target

  if n < SMALL_THRESHOLD or _NATIVE_SORT is None:
    target.sort(kind="quicksort")
  else:
    ptr = target.ctypes.data_as(ctypes.POINTER(ctypes.c_uint32))
    _NATIVE_SORT(ptr, n, mode)

  if in_place:
    if target is not arr:
      arr[:] = target
    return arr
  return target
