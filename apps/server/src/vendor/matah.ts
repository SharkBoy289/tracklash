// Copied from matah v0.3.0 (https://github.com/IACBI/matah), MIT License, Copyright (c) 2026 A.C.B.
// Full notice: THIRD_PARTY_NOTICES.md
import { performance } from "node:perf_hooks";

/**
 * Monotonic milliseconds. Wall-clock time can step backwards (NTP correction,
 * VM resume), which would make elapsed time negative and permanently *drain*
 * a bucket instead of refilling it, locking clients out until the step is
 * caught up. Injectable so tests can drive it.
 */
export type Clock = () => number;

const monotonicNow: Clock = () => performance.now();

/**
 * Tiny per-socket token bucket. Prevents a single connection from flooding
 * the server with events. Refills continuously up to `capacity`.
 */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    private capacity: number,
    private refillPerSec: number,
    private now: Clock = monotonicNow,
  ) {
    this.tokens = capacity;
    this.last = this.now();
  }

  /** Returns true if an action is allowed (and consumes a token). */
  take(cost = 1): boolean {
    const now = this.now();
    // Clamp elapsed time: a negative delta must never drain the bucket.
    const elapsedMs = Math.max(0, now - this.last);
    this.tokens = Math.min(
      this.capacity,
      this.tokens + (elapsedMs / 1000) * this.refillPerSec
    );
    this.last = now;
    if (this.tokens >= cost) {
      this.tokens -= cost;
      return true;
    }
    return false;
  }
}

/**
 * A bounded collection of token buckets for IP-, room-, or account-scoped
 * limits. Old entries expire and the oldest entry is evicted at capacity.
 */
export class BoundedRateLimiter {
  private entries = new Map<string, { bucket: TokenBucket; lastSeen: number }>();

  constructor(
    private capacity: number,
    private refillPerSec: number,
    private maxEntries: number,
    private ttlMs: number,
    private now: Clock = monotonicNow
  ) {}

  take(key: string, cost = 1): boolean {
    const now = this.now();
    let entry = this.entries.get(key);
    if (!entry) {
      this.prune(now);
      if (this.entries.size >= this.maxEntries) {
        const oldest = this.entries.keys().next().value as string | undefined;
        if (oldest !== undefined) this.entries.delete(oldest);
      }
      entry = {
        bucket: new TokenBucket(this.capacity, this.refillPerSec, this.now),
        lastSeen: now,
      };
      this.entries.set(key, entry);
    } else {
      // Refresh insertion order so bounded eviction approximates LRU.
      this.entries.delete(key);
      entry.lastSeen = now;
      this.entries.set(key, entry);
    }
    return entry.bucket.take(cost);
  }

  private prune(now: number): void {
    for (const [key, entry] of this.entries) {
      if (now - entry.lastSeen <= this.ttlMs) break;
      this.entries.delete(key);
    }
  }
}

const JOINABLE = String.raw`[\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier}]`;

/**
 * Every control and format character (bidi overrides, zero-width spaces, tag
 * characters) except a joiner sitting between two characters it can join.
 * ZWJ holds an emoji sequence (a family, a rainbow flag) together and ZWNJ is
 * part of how Persian and some Indic words are spelled, so dropping them
 * rewrites what people typed. A joiner with nothing to join would only make an
 * invisible name.
 */
const INVISIBLE = new RegExp(
  String.raw`((?<=${JOINABLE})[\u200C\u200D](?=${JOINABLE}))|[\p{Cc}\p{Cf}]`,
  "gu"
);

/** Normalizes one-line user text and limits Unicode code points, not UTF-16 units. */
export function sanitizeUserText(raw: unknown, maxCodePoints: number): string {
  if (typeof raw !== "string") return "";
  const normalized = raw
    .normalize("NFC")
    .replace(INVISIBLE, (_match, joiner?: string) => joiner ?? "")
    .replace(/\s+/gu, " ")
    .trim();
  // Cutting a sequence short can strand a joiner that used to have a neighbour.
  return Array.from(normalized)
    .slice(0, maxCodePoints)
    .join("")
    .replace(/[\u200C\u200D]+$/u, "");
}
