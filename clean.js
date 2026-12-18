/*
 * Stopwatch Sort - Gitignore Cleaner
 * Copyright (c) 2026 Tiago
 * Licensed under the MIT License.
 */
const fs = require("fs");
const path = require("path");

const rootDir = __dirname;
const gitignorePath = path.join(rootDir, ".gitignore");

const dirNames = new Set(["__pycache__", "target", "bin", "obj", "build", ".vs", ".venv", "venv", "env"]);
const fileExts = new Set([".exe", ".obj", ".o", ".a", ".so", ".dylib", ".dll", ".pyc", ".pyo", ".pyd", ".bk"]);
const exactFiles = new Set(["errors.txt", "Thumbs.db", "desktop.ini", ".DS_Store"]);

if (fs.existsSync(gitignorePath)) {
  const lines = fs.readFileSync(gitignorePath, "utf8").split(/\r?\n/);
  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith("#") || line.startsWith("!")) continue;
    line = line.replace(/^\*\*\//, "");
    if (line.endsWith("/")) {
      dirNames.add(line.slice(0, -1));
    } else if (line.startsWith("*.")) {
      fileExts.add(line.slice(1));
    } else if (!line.includes("*")) {
      exactFiles.add(line);
    }
  }
}

let removedCount = 0;

function sweep(currentDir) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.name === ".git" || entry.name === "node_modules") continue;

    if (entry.isDirectory()) {
      if (dirNames.has(entry.name) || entry.name.startsWith("build_")) {
        fs.rmSync(fullPath, { recursive: true, force: true });
        console.log(`Removed dir:  ${path.relative(rootDir, fullPath)}`);
        removedCount++;
      } else {
        sweep(fullPath);
      }
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (exactFiles.has(entry.name) || fileExts.has(ext)) {
        fs.rmSync(fullPath, { force: true });
        console.log(`Removed file: ${path.relative(rootDir, fullPath)}`);
        removedCount++;
      }
    }
  }
}

sweep(rootDir);
console.log(removedCount === 0 ? "Workspace is already clean." : `\nCleaned ${removedCount} ignored item(s).`);
