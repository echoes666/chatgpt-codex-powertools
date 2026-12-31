// Selected pure usage functions. See LICENSE.upstream.txt and THIRD-PARTY.md.
import {createHash} from "node:crypto";
const MIN_SPEED_SAMPLE_MS = 1000;
function localDateKey(now) {
  const date = now instanceof Date ? now : new Date(now);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function readTokenField(value, camelCase, snakeCase = camelCase) {
  const field = value?.[camelCase] ?? value?.[snakeCase];
  if (typeof field !== "number" && !(typeof field === "string" && field.trim())) return null;
  const number = Number(field);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}
function normalizeLocalId(value) {
  return typeof value === "string" && value.trim() ? value.trim().toLowerCase() : null;
}

export function parseLocalTokenUsageEvent(line, expectedDate = null, observeCredits = null) {
  const text = String(line ?? "");
  if (!text.includes('"token_count"')) return null;
  let item;
  try { item = JSON.parse(text); } catch { return null; }
  const payload = item?.payload;
  if (payload?.type !== "token_count") return null;
  const timestamp = Date.parse(String(item?.timestamp ?? ""));
  if (!Number.isFinite(timestamp)) return null;
  const date = localDateKey(timestamp);
  if (expectedDate && date !== expectedDate) return null;
  const last = payload?.info?.last_token_usage ?? payload?.tokenUsage?.last ?? null;
  const tokens = readTokenField(last, "totalTokens", "total_tokens");
  const total = payload?.info?.total_token_usage ?? payload?.tokenUsage?.total ?? null;
  const totalTokens = readTokenField(total, "totalTokens", "total_tokens");
  // A balance-only token_count can supply the opening sample before any usage.
  observeCredits?.(timestamp, payload.rate_limits ?? payload.rateLimits, tokens, totalTokens);
  if (tokens === null) return null;
  const totalInputTokens = readTokenField(total, "inputTokens", "input_tokens");
  const totalCachedInputTokens = readTokenField(total, "cachedInputTokens", "cached_input_tokens");
  const inputTokens = readTokenField(last, "inputTokens", "input_tokens");
  const cachedInputTokens = readTokenField(last, "cachedInputTokens", "cached_input_tokens");
  return {
    date,
    timestamp,
    tokens,
    totalTokens,
    totalInputTokens,
    totalCachedInputTokens,
    inputTokens,
    cachedInputTokens,
    outputTokens: readTokenField(last, "outputTokens", "output_tokens"),
    reasoningOutputTokens: readTokenField(last, "reasoningOutputTokens", "reasoning_output_tokens"),
    identity: createHash("sha256").update(text).digest("hex").slice(0, 32),
  };
}

// Per-response records and legacy token_count usually describe the same calls.
// First pair matching totals, then keep only unpaired legacy calls.
export function mergeTokenRecords(records, fallback, field = "total") {
  if (!records.length) return fallback;
  if (records.length >= fallback.length) return records;
  const outstanding = new Map();
  for (const record of records) outstanding.set(record[field], (outstanding.get(record[field]) || 0) + 1);
  const rest = fallback.filter(record => {
    const n = outstanding.get(record[field]);
    if (!n) return true;
    outstanding.set(record[field], n - 1);
    return false;
  });
  return [...records, ...rest.slice(records.length - fallback.length)];
}
function parseResponseUsage(line, parsed) {
  let item = parsed;
  if (!item) try { item = JSON.parse(line); } catch { return null; }
  if (item?.type !== "token_usage_record") return null;
  const p = item.payload;
  const timestamp = Date.parse(item.timestamp);
  const total = p?.usage?.total_tokens ?? p?.usage?.totalTokens;
  if (!Number.isFinite(timestamp) || !Number.isSafeInteger(total) || total < 0) return null;
  const turnId = normalizeLocalId(p.turn_id ?? p.turnId);
  return { timestamp, turnId, threadId: normalizeLocalId(p.thread_id ?? p.threadId), total,
    outputTokens: readTokenField(p.usage, "outputTokens", "output_tokens"),
    reasoningOutputTokens: readTokenField(p.usage, "reasoningOutputTokens", "reasoning_output_tokens"),
    key: String(p.response_id || p.responseId || `${turnId}:${timestamp}:${total}`) };
}
function cacheRate(usage) {
  return usage?.inputTokens > 0 ? 100 * usage.cachedInputTokens / usage.inputTokens : null;
}
// Only overlapping intervals belonging to the same Agent share a clock.
function generationTime(ranges) {
  let duration = 0, end = -Infinity;
  for (const [a, b] of ranges.sort((x, y) => x[0] - y[0])) {
    if (b > end) duration += b - Math.max(a, end);
    end = Math.max(end, b);
  }
  return duration;
}

export function outputRate(samples) {
  let tokens = 0;
  const ranges = [];
  for (const sample of samples) {
    tokens += sample.tokens;
    for (const range of sample.ranges) ranges.push(range);
  }
  const duration = generationTime(ranges);
  if (!duration || !Number.isSafeInteger(tokens)) return { tokens: null, durationMs: null, rate: null };
  return { tokens, durationMs: duration, rate: tokens * 1000 / duration };
}
// Adapted from Zaltana86's turn ledger (PR #26). Only numeric usage,
// attribution IDs and timings are retained, never user messages or tool text.
const categories = ["input", "cached", "output", "reasoning"];

// Borrow categories only when the total identifies one compatible pair.
// Do not combine two equal-sized responses or guess a missing classification.
function fillCategories(records, snapshots) {
  if (!snapshots.length || !records.some(row => categories.some(key => row[key] == null))) return records;
  const unique = rows => {
    const index = new Map();
    for (const row of rows) index.set(row.total, index.has(row.total) ? null : row);
    return index;
  };
  const requests = unique(records), fallback = unique(snapshots);
  return records.map(row => {
    const match = fallback.get(row.total);
    if (!match || !requests.get(row.total) || (row.model !== match.model
      && row.model !== "未记录模型" && match.model !== "未记录模型")) return row;
    if (categories.some(key => row[key] != null && match[key] != null && row[key] !== match[key])) return row;
    const merged = { ...row };
    for (const key of categories) merged[key] ??= match[key];
    return merged;
  });
}

// Use exactly the same event selection for the overview and the drill-down.
// De-duplicate first across resumed files, then reconcile per-response records
// with snapshots, and only then apply the dashboard's selected calendar range.
export function reconcile(files, cutoff, now, visit, details = false) {
  const turns = new Map(), seen = new Set();
  const events = (files.length === 1 ? files[0].events : files.flatMap(file => file.events)).sort((a, b) => a.at - b.at);
  let previous = null, until = Infinity;
  for (const e of events) {
    if (e.at > now) { until = e.at; break; }
    if (e.kind === "timing" || e.kind === "context" || e.kind === "end") {
      if (details) visit(e);
      continue;
    }
    if (e.at < cutoff) {
      if (details && (e.kind === "turn" || e.rootTurnId || e.parentTurnId)) visit(e);
      continue;
    }
    const key = e.kind + ":" + e.key;
    if (seen.has(key)) continue;
    seen.add(key);
    if (e.kind === "turn" || e.kind === "call") {
      visit(e);
      continue;
    }
    if (details && (e.rootTurnId || e.parentTurnId)) visit(e);
    if (e.kind === "snapshot" && e.cumulative !== null) {
      if (previous === e.cumulative) continue;
      previous = e.cumulative;
    }
    if (!turns.has(e.turn)) turns.set(e.turn, { records: [], fallback: [] });
    const group = turns.get(e.turn);
    (e.kind === "record" ? group.records : group.fallback).push(e);
  }
  for (const [id, { records, fallback }] of turns) {
    const batch = mergeTokenRecords(fillCategories(records, fallback), fallback);
    // Unpaired snapshots are appended after records by mergeTokenRecords.
    if (records.length && batch.length > records.length) batch.sort((a, b) => a.at - b.at);
    turns.set(id, batch);
  }
  return { turns, until };
}
export { cacheRate, parseResponseUsage, localDateKey, MIN_SPEED_SAMPLE_MS };
