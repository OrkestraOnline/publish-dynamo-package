"use strict";

// Golden cross-language test. The SAME fixture + expected hash appears in the server test
// (OrkestraAPI.Tests/Services/PackageHashCrossLanguageTests.cs). Both MUST agree, or the
// Action will build zips the server rejects with "hash mismatch".
const assert = require("assert");
const { computeContentHash } = require("../src/hash");
const { buildZip } = require("../src/zip");

// Keep byte-for-byte identical to the C# fixture.
const FIXTURE = [
  { name: "pkg.json", data: Buffer.from('{"name":"TestPkg","version":"1.0.0"}', "utf8") },
  { name: "bin/Lib.dll", data: Buffer.from("BINARY-CONTENT-1", "utf8") },
  { name: "dyf/Node.dyf", data: Buffer.from("<dyf/>", "utf8") },
];
const GOLDEN = "43a55e9fdb0270d7be8c2163c90070e488fca84f989a218e77f55f6fef2ebdae";

let failures = 0;
function check(label, fn) {
  try {
    fn();
    console.log(`  ok  ${label}`);
  } catch (e) {
    failures++;
    console.log(`FAIL  ${label}: ${e.message}`);
  }
}

check("matches the shared golden hash", () => {
  assert.strictEqual(computeContentHash(FIXTURE), GOLDEN);
});

check("is order-independent (entries sorted before hashing)", () => {
  const shuffled = [FIXTURE[2], FIXTURE[0], FIXTURE[1]];
  assert.strictEqual(computeContentHash(shuffled), GOLDEN);
});

check("is deterministic", () => {
  assert.strictEqual(computeContentHash(FIXTURE), computeContentHash(FIXTURE));
});

check("buildZip produces a non-empty archive with a valid EOCD signature", () => {
  const zip = buildZip(FIXTURE);
  assert.ok(zip.length > 0);
  // EOCD signature 0x06054b50 in the last 22 bytes.
  assert.strictEqual(zip.readUInt32LE(zip.length - 22), 0x06054b50);
});

if (failures > 0) {
  console.log(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log("\nAll hash checks passed.");
