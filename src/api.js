"use strict";

// Orkestra public API client (uses Node 20's global fetch - no dependency).

function base(apiUrl) {
  return apiUrl.replace(/\/+$/, "");
}

async function apiPost(apiUrl, apiKey, routePath, body) {
  const res = await fetch(base(apiUrl) + routePath, {
    method: "POST",
    headers: {
      "X-Api-Key": apiKey,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body */
  }
  return { status: res.status, json, text };
}

// Retry begin-upload/publish only on 5xx/429.
async function apiPostWithRetry(apiUrl, apiKey, routePath, body, attempts = 3) {
  let last;
  for (let i = 0; i < attempts; i++) {
    last = await apiPost(apiUrl, apiKey, routePath, body);
    if (last.status < 500 && last.status !== 429) return last;
    await sleep(500 * Math.pow(2, i));
  }
  return last;
}

async function putZip(url, buffer, attempts = 3) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/zip" },
        body: buffer,
      });
      if (res.ok) return { ok: true, status: res.status };
      last = { ok: false, status: res.status };
      if (res.status < 500) return last; // 4xx won't fix itself (except handled by caller re-mint)
    } catch (e) {
      last = { ok: false, status: 0, error: String(e) };
    }
    await sleep(500 * Math.pow(2, i));
  }
  return last;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Unwrap the ApiResponse<T> envelope ({ statusCode, message, content }).
function content(json) {
  return json && Object.prototype.hasOwnProperty.call(json, "content") ? json.content : json;
}

function message(json) {
  return json && json.message ? json.message : null;
}

module.exports = { apiPost, apiPostWithRetry, putZip, content, message };
