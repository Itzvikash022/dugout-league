import { describe, it, expect, vi } from "vitest";
import { runKeepAliveTick } from "../server/keepAlive";

describe("Keep-alive gating", () => {
  it("pings /healthz when KEEPALIVE_URL is public and an auction/lobby league is active", async () => {
    const fetchFn = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    const pinged = await runKeepAliveTick({
      keepAliveUrl: "https://dugout-league.onrender.com/",
      hasActiveLeague: async () => true,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(pinged).toBe(true);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith("https://dugout-league.onrender.com/healthz", { method: "GET" });
  });

  it("does not ping when no league is active", async () => {
    const fetchFn = vi.fn();
    const pinged = await runKeepAliveTick({
      keepAliveUrl: "https://dugout-league.onrender.com",
      hasActiveLeague: async () => false,
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    expect(pinged).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("does not ping when KEEPALIVE_URL is empty or localhost", async () => {
    const fetchFn = vi.fn();
    expect(await runKeepAliveTick({ keepAliveUrl: "", hasActiveLeague: async () => true, fetchFn: fetchFn as unknown as typeof fetch })).toBe(false);
    expect(await runKeepAliveTick({ keepAliveUrl: "http://localhost:3000", hasActiveLeague: async () => true, fetchFn: fetchFn as unknown as typeof fetch })).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
