import { describe, expect, it } from "vitest";
import { RATE_BURST, RATE_MAX_DROPPED, RateLimiter } from "../src/rate-limit.js";

describe("limite de débit", () => {
  it("laisse passer un rythme normal", () => {
    let t = 0;
    const limiter = new RateLimiter(() => t);
    for (let i = 0; i < 1000; i++) {
      t += 100; // 10 messages par seconde
      expect(limiter.take()).toBe("ok");
    }
  });

  it("autorise une rafale puis ignore, puis coupe l'inondation", () => {
    const limiter = new RateLimiter(() => 0);
    for (let i = 0; i < RATE_BURST; i++) expect(limiter.take()).toBe("ok");
    for (let i = 0; i < RATE_MAX_DROPPED; i++) expect(limiter.take()).toBe("drop");
    expect(limiter.take()).toBe("kick");
  });

  it("se reconstitue avec le temps", () => {
    let t = 0;
    const limiter = new RateLimiter(() => t);
    for (let i = 0; i < RATE_BURST + 5; i++) limiter.take();
    t += 2000;
    expect(limiter.take()).toBe("ok");
  });
});
