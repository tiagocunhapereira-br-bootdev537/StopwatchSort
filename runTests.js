/*
 * Stopwatch Sort - Cross-Language Test Runner
 * Copyright (c) 2026 Tiago
 * Licensed under the MIT License.
 */
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const rootDir = __dirname;
const miscDir = path.join(rootDir, "misc-languages");
const errorLogPath = path.join(rootDir, "errors.txt");
const errors = [];

function hasCmd(cmd) {
  try {
    execSync(`where ${cmd}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const targets = [
  {
    name: "JavaScript",
    checkPath: path.join(rootDir, "benchmarkStopwatchSort.js"),
    hasToolchain: () => hasCmd("node"),
    run: () =>
      execSync(`node "${path.join(rootDir, "benchmarkStopwatchSort.js")}"`, {
        cwd: rootDir,
        stdio: "pipe",
        encoding: "utf8",
      }),
  },
  {
    name: "Python",
    checkPath: path.join(miscDir, "py", "stopwatch_sort.py"),
    hasToolchain: () => hasCmd("python"),
    run: () => {
      const pyDir = path.join(miscDir, "py");
      execSync(`python -c "import stopwatch_sort; print('OK')"`, {
        cwd: pyDir,
        stdio: "pipe",
        encoding: "utf8",
      });
    },
  },
  {
    name: "Rust",
    checkPath: path.join(miscDir, "rust", "Cargo.toml"),
    hasToolchain: () => hasCmd("cargo"),
    run: () => {
      const rustDir = path.join(miscDir, "rust");
      execSync(`cargo test --release`, {
        cwd: rustDir,
        stdio: "pipe",
        encoding: "utf8",
      });
    },
  },
  {
    name: "C#",
    checkPath: path.join(miscDir, "cs", "StopwatchSort.csproj"),
    hasToolchain: () => hasCmd("dotnet"),
    run: () => {
      const csDir = path.join(miscDir, "cs");
      execSync(`dotnet build -c Release "${path.join(csDir, "StopwatchSort.csproj")}"`, {
        cwd: csDir,
        stdio: "pipe",
        encoding: "utf8",
      });
    },
  },
  {
    name: "C++",
    checkPath: path.join(miscDir, "cpp", "stopwatch_sort.hpp"),
    hasToolchain: () => hasCmd("g++") || hasCmd("clang++") || hasCmd("cl"),
    run: () => {
      const cppDir = path.join(miscDir, "cpp");
      const tmpMain = path.join(cppDir, "_smoke_test.cpp");
      const tmpExe = path.join(cppDir, "_smoke_test.exe");
      fs.writeFileSync(tmpMain, `#include "stopwatch_sort.hpp"\nint main() { return 0; }\n`, "utf8");
      try {
        if (hasCmd("g++")) {
          execSync(`g++ -O3 -std=c++20 -pthread "${tmpMain}" -o "${tmpExe}" && "${tmpExe}"`, { cwd: cppDir, stdio: "pipe", encoding: "utf8" });
        } else if (hasCmd("clang++")) {
          execSync(`clang++ -O3 -std=c++20 "${tmpMain}" -o "${tmpExe}" && "${tmpExe}"`, { cwd: cppDir, stdio: "pipe", encoding: "utf8" });
        } else {
          execSync(`cl /O2 /std:c++20 /EHsc "${tmpMain}" /Fe:"${tmpExe}" && "${tmpExe}"`, { cwd: cppDir, stdio: "pipe", encoding: "utf8" });
        }
      } finally {
        if (fs.existsSync(tmpMain)) fs.unlinkSync(tmpMain);
        if (fs.existsSync(tmpExe)) fs.unlinkSync(tmpExe);
        const obj = path.join(cppDir, "_smoke_test.obj");
        if (fs.existsSync(obj)) fs.unlinkSync(obj);
      }
    },
  },
  {
    name: "Go",
    checkPath: path.join(miscDir, "go", "stopwatchsort.go"),
    hasToolchain: () => hasCmd("go"),
    run: () => {
      const goDir = path.join(miscDir, "go");
      execSync(`go build ./...`, { cwd: goDir, stdio: "pipe", encoding: "utf8" });
    },
  },
];

const summary = [];

for (const t of targets) {
  if (!fs.existsSync(t.checkPath)) {
    summary.push({ Language: t.name, Status: "SKIPPED (file missing)" });
    continue;
  }
  if (!t.hasToolchain()) {
    summary.push({ Language: t.name, Status: "SKIPPED (no compiler)" });
    continue;
  }

  try {
    t.run();
    summary.push({ Language: t.name, Status: "PASS" });
  } catch (err) {
    summary.push({ Language: t.name, Status: "FAIL" });
    const output = [err.stdout, err.stderr, err.message].filter(Boolean).join("\n");
    errors.push(`=== [${t.name}] ===\n${output.trim()}\n`);
  }
}

console.table(summary);

if (errors.length > 0) {
  fs.writeFileSync(errorLogPath, errors.join("\n" + "=".repeat(50) + "\n\n"), "utf8");
  console.error(`Wrote ${errors.length} error report(s) to errors.txt`);
  process.exitCode = 1;
} else {
  if (fs.existsSync(errorLogPath)) fs.unlinkSync(errorLogPath);
  console.log("All available language toolchains compiled and passed with zero errors.");
}
