/**
 * ShaadiSync HTTP API client matching /contract/CONTRACT.md.
 * Falls back cleanly when VITE_API_URL is not configured.
 */

const RAW_BASE_URL =
  (typeof import.meta !== "undefined" && import.meta.env?.VITE_API_URL) || "";

export const API_BASE_URL = RAW_BASE_URL.replace(/\/+$/, "");

export function isApiConfigured() {
  return Boolean(API_BASE_URL);
}

async function request(path, options = {}) {
  if (!API_BASE_URL) {
    throw new Error("VITE_API_URL is not configured");
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 35000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method: options.method || "GET",
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
    }

    if (!res.ok) {
      const msg =
        data?.error ||
        data?.message ||
        `API request failed (${res.status} ${res.statusText})`;
      throw new Error(msg);
    }

    return data;
  } finally {
    clearTimeout(timer);
  }
}

export function getDemoWedding() {
  return request("/demo-wedding", { method: "GET" });
}

export function solveWedding(wedding, locked) {
  const payload = locked && Object.keys(locked).length > 0 ? { wedding, locked } : { wedding };
  return request("/solve", { method: "POST", body: payload });
}

export function applyChaos(wedding, plan, event) {
  return request("/chaos", { method: "POST", body: { wedding, plan, event } });
}

export function getPlans(weddingId) {
  return request(`/plans/${encodeURIComponent(weddingId)}`, { method: "GET" });
}

export function plannerAction(action, payload = {}) {
  return request("/studio", { method: "POST", body: { ...payload, action } });
}

export async function runPlanner(payload, onProgress) {
  const { jobId } = await plannerAction("start", payload);
  const deadline = Date.now() + 75000;
  while (Date.now() < deadline) {
    const state = await plannerAction("status", { jobId });
    onProgress({ status: state.status, trace: state.trace });
    if (state.status === "done") return state.result;
    if (state.status === "failed") throw new Error(state.error);
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  throw new Error("The planner run did not finish in time.");
}
