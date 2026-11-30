import { beforeEach, describe, expect, it, vi } from "vitest";
import { serverCache } from "../src/lib/server-cache";

describe("API Performance & Server Cache Optimizations", () => {
  beforeEach(() => {
    serverCache.clear();
  });

  it("deduplicates concurrent in-flight calls with serverCache.getOrSet", async () => {
    const loader = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return { ok: true, count: 42 };
    });

    const results = await Promise.all(
      Array.from({ length: 10 }, () => serverCache.getOrSet("perf:dedup", 30, loader)),
    );

    expect(loader).toHaveBeenCalledTimes(1);
    for (const res of results) {
      expect(res).toEqual({ ok: true, count: 42 });
    }
  });

  it("caches negative null lookups cleanly and supports targeted prefix invalidation", async () => {
    const nullLoader = vi.fn(async () => null);

    const first = await serverCache.getOrSet("business:owner:user-null", 60, nullLoader);
    const second = await serverCache.getOrSet("business:owner:user-null", 60, nullLoader);

    expect(first).toBeNull();
    expect(second).toBeNull();
    expect(serverCache.has("business:owner:user-null")).toBe(true);
    expect(nullLoader).toHaveBeenCalledTimes(1);

    serverCache.set("opportunities:active:a", [1], 60);
    serverCache.set("opportunities:active:b", [2], 60);
    serverCache.set("unrelated:key", "keep", 60);

    serverCache.deleteByPrefix("opportunities:active:");
    expect(serverCache.has("opportunities:active:a")).toBe(false);
    expect(serverCache.has("opportunities:active:b")).toBe(false);
    expect(serverCache.get("unrelated:key")).toBe("keep");
  });
});
