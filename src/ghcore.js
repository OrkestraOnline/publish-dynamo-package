"use strict";

// Minimal GitHub Actions toolkit helpers implemented against the runner's environment
// contract, so the action stays dependency-free (no @actions/core / node_modules).

const fs = require("fs");

function getInput(name) {
  const key = "INPUT_" + name.toUpperCase().replace(/ /g, "_");
  const v = process.env[key];
  return v === undefined ? "" : v.trim();
}

function getBool(name) {
  return getInput(name).toLowerCase() === "true";
}

function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  const v = String(value);
  if (file) {
    fs.appendFileSync(file, `${name}<<__GHEOF__\n${v}\n__GHEOF__\n`);
  } else {
    console.log(`::set-output name=${name}::${v}`);
  }
}

function setSecret(value) {
  if (value) console.log(`::add-mask::${value}`);
}

function info(msg) {
  console.log(msg);
}

function warning(msg) {
  console.log(`::warning::${msg}`);
}

function setFailed(msg) {
  console.log(`::error::${msg}`);
  process.exitCode = 1;
}

function summary(markdown) {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) fs.appendFileSync(file, markdown + "\n");
}

module.exports = { getInput, getBool, setOutput, setSecret, info, warning, setFailed, summary };
