"use strict";

// Canonical package content hash. MUST byte-match the server's
// PackageServiceV2.ComputeZipContentHashAsync (and PackageZipHelper's copy):
//   sha256( for each file, sorted by path (ordinal): "{path}:{sha256hex(content)}\n" )
// Paths use forward slashes; directory entries are excluded; duplicate names last-win.
// The sort is a plain code-unit comparison, which equals C#'s StringComparer.Ordinal
// (both compare UTF-16 code units). NEVER use localeCompare here.

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const EXCLUDED_NAMES = new Set([".git", ".DS_Store", "Thumbs.db"]);

function sha256hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function ordinalCompare(a, b) {
  // Code-unit comparison == C# StringComparer.Ordinal.
  return a < b ? -1 : a > b ? 1 : 0;
}

// Walk the package folder into [{ name: posix-relative-path, data: Buffer }].
function collectFiles(rootDir) {
  const out = [];
  function walk(dir, rel) {
    for (const entryName of fs.readdirSync(dir)) {
      if (EXCLUDED_NAMES.has(entryName) || entryName.startsWith("._")) continue;
      const abs = path.join(dir, entryName);
      const relPath = rel ? `${rel}/${entryName}` : entryName;
      const st = fs.statSync(abs);
      if (st.isDirectory()) walk(abs, relPath);
      else if (st.isFile()) out.push({ name: relPath, data: fs.readFileSync(abs) });
    }
  }
  walk(rootDir, "");
  return out;
}

// entries: [{ name, data }]
function computeContentHash(entries) {
  const fileHashes = new Map(); // last-wins on duplicate names
  for (const e of entries) {
    fileHashes.set(e.name.replace(/\\/g, "/"), sha256hex(e.data));
  }
  const keys = [...fileHashes.keys()].sort(ordinalCompare);
  let sb = "";
  for (const k of keys) sb += `${k}:${fileHashes.get(k)}\n`;
  return sha256hex(Buffer.from(sb, "utf8"));
}

module.exports = { collectFiles, computeContentHash, sha256hex };
