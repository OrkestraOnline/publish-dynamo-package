"use strict";

const fs = require("fs");
const path = require("path");
const gh = require("./ghcore");
const { collectFiles, computeContentHash } = require("./hash");
const { buildZip } = require("./zip");
const api = require("./api");

function parseTargets(raw) {
  return raw
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function defaultChangeNote() {
  const server = process.env.GITHUB_SERVER_URL || "https://github.com";
  const repo = process.env.GITHUB_REPOSITORY || "";
  const runId = process.env.GITHUB_RUN_ID || "";
  const sha = (process.env.GITHUB_SHA || "").slice(0, 7);
  const runUrl = repo && runId ? `${server}/${repo}/actions/runs/${runId}` : "CI";
  return `Published from GitHub Actions ${runUrl}${sha ? " @ " + sha : ""}`;
}

async function run() {
  const apiKey = gh.getInput("api-key");
  gh.setSecret(apiKey);

  const packagePath = gh.getInput("package-path");
  const targets = parseTargets(gh.getInput("targets"));
  const versionOverride = gh.getInput("version");
  const writeVersion = gh.getBool("write-version");
  const allowOverride = gh.getBool("allow-workspace-override");
  const force = gh.getBool("force-republish");
  const dryRun = gh.getBool("dry-run");
  const failOnPartial = gh.getInput("fail-on-partial").toLowerCase() !== "false";
  const apiUrl = gh.getInput("api-url") || "https://api.orkestra.online/prod";
  const changeNote = gh.getInput("change-note") || defaultChangeNote();

  if (!apiKey) return gh.setFailed("api-key is required.");
  if (!packagePath) return gh.setFailed("package-path is required.");
  if (targets.length === 0) return gh.setFailed("At least one target is required.");

  // 1. Preflight: pkg.json must exist at the package root.
  const pkgJsonPath = path.join(packagePath, "pkg.json");
  if (!fs.existsSync(pkgJsonPath)) {
    return gh.setFailed(`pkg.json not found at ${pkgJsonPath}. package-path must point at the package folder.`);
  }
  let pkgJson;
  try {
    pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
  } catch (e) {
    return gh.setFailed(`Could not parse pkg.json: ${e}`);
  }

  const name = pkgJson.name;
  let version = pkgJson.version;
  if (!name || !version) {
    return gh.setFailed("pkg.json must contain 'name' and 'version'.");
  }

  // 2. Version override.
  if (versionOverride) {
    if (writeVersion && versionOverride !== version) {
      pkgJson.version = versionOverride;
      fs.writeFileSync(pkgJsonPath, JSON.stringify(pkgJson, null, 2));
      version = versionOverride;
      gh.info(`Rewrote pkg.json version to ${version} (write-version=true).`);
    } else if (versionOverride !== version) {
      gh.warning(`version input (${versionOverride}) differs from pkg.json (${version}); using pkg.json. Set write-version:true to override.`);
    }
  }

  // 3. Collect files AFTER any pkg.json rewrite, then build zip + hash from the SAME entries.
  const entries = collectFiles(packagePath);
  if (entries.length === 0) return gh.setFailed("Package folder is empty.");
  const hash = computeContentHash(entries);
  gh.info(`Package: ${name}@${version}  hash=${hash.slice(0, 8)}...  files=${entries.length}`);

  // 4. begin-upload (resolves + authorizes targets, returns a presigned PUT or alreadyExists).
  const begin = await api.apiPostWithRetry(apiUrl, apiKey, "/public/v1/packages/begin-upload", { hash, targets });
  if (begin.status < 200 || begin.status >= 300) {
    return gh.setFailed(`begin-upload failed (HTTP ${begin.status}): ${api.message(begin.json) || begin.text}`);
  }
  const beginContent = api.content(begin.json) || {};
  const alreadyExists = !!beginContent.alreadyExists;

  if (dryRun) {
    gh.info("[dry-run] Resolved targets:");
    for (const t of beginContent.targets || []) {
      gh.info(`  - ${t.input} -> ${t.ok ? t.targetId + " (" + t.resolvedName + ")" : "REJECTED (" + (t.error || "?") + ")"}`);
    }
    gh.info(`[dry-run] alreadyExists=${alreadyExists}. Stopping before upload/publish.`);
    setOutputs({ hash, name, version, deduplicated: alreadyExists, sizeBytes: 0, fileCount: entries.length, results: [] });
    return;
  }

  // 5. Upload the zip if the hash is new.
  if (!alreadyExists) {
    if (!beginContent.uploadUrl) {
      return gh.setFailed("begin-upload did not return an upload URL.");
    }
    const zip = buildZip(entries);
    let put = await api.putZip(beginContent.uploadUrl, zip);
    if (!put.ok && put.status === 403) {
      // URL may have expired - re-mint once and retry the PUT.
      const rebegin = await api.apiPostWithRetry(apiUrl, apiKey, "/public/v1/packages/begin-upload", { hash, targets });
      const rc = api.content(rebegin.json) || {};
      if (rc.uploadUrl) put = await api.putZip(rc.uploadUrl, zip);
    }
    if (!put.ok) {
      return gh.setFailed(`Upload PUT failed (HTTP ${put.status}).`);
    }
    gh.info(`Uploaded ${zip.length} bytes.`);
  } else {
    gh.info("Package already registered - skipping upload (dedup).");
  }

  // 6. publish.
  const publishBody = { hash, name, version, targets, allowOverride, force, changeNote };
  const publish = await api.apiPostWithRetry(apiUrl, apiKey, "/public/v1/packages/publish", publishBody);
  const pubContent = api.content(publish.json) || {};
  const results = pubContent.results || [];

  const ok2xx = publish.status >= 200 && publish.status < 300;
  if (!ok2xx && results.length === 0) {
    return gh.setFailed(`publish failed (HTTP ${publish.status}): ${api.message(publish.json) || publish.text}`);
  }

  // 7. Report.
  renderSummary(name, version, hash, pubContent, results);
  setOutputs({
    hash,
    name,
    version,
    deduplicated: !!pubContent.deduplicated,
    sizeBytes: pubContent.sizeInBytes || 0,
    fileCount: pubContent.fileCount || entries.length,
    results,
  });

  const failed = results.filter((r) => !r.ok);
  if (failed.length > 0 && (failOnPartial || failed.length === results.length)) {
    return gh.setFailed(`${failed.length}/${results.length} target(s) failed to publish.`);
  }
  gh.info(`Published ${name}@${version} to ${results.length - failed.length}/${results.length} target(s).`);
}

function renderSummary(name, version, hash, pubContent, results) {
  let md = `### 📦 Published \`${name}@${version}\`\n\n`;
  md += `- hash: \`${hash.slice(0, 8)}...\`  |  dedup: **${!!pubContent.deduplicated}**  |  size: ${pubContent.sizeInBytes || 0} bytes\n\n`;
  md += `| Target | Result |\n|---|---|\n`;
  for (const r of results) {
    const icon = r.ok ? (r.wasInheriting ? "⚠️ ok (detached)" : "✅ ok") : `❌ ${r.errorCode || "failed"}`;
    md += `| ${r.resolvedName || r.targetId} | ${icon} |\n`;
  }
  gh.summary(md);
}

function setOutputs(o) {
  gh.setOutput("hash", o.hash);
  gh.setOutput("name", o.name);
  gh.setOutput("version", o.version);
  gh.setOutput("deduplicated", o.deduplicated);
  gh.setOutput("size-bytes", o.sizeBytes);
  gh.setOutput("file-count", o.fileCount);
  gh.setOutput("results", JSON.stringify(o.results));
}

run().catch((e) => gh.setFailed(String(e && e.stack ? e.stack : e)));
