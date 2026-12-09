/**
 * Limite de débit d'une connexion : seau à jetons (rafale de 200 messages, puis 60 par
 * seconde). Au-delà, les messages sont ignorés ; si la connexion continue d'inonder
 * l'hôte (plus de 100 messages ignorés d'affilée), elle est coupée.
 * Le jeu normal reste très en dessous (quelques messages par seconde au plus).
 */
export const RATE_BURST = 200;
export const RATE_PER_SECOND = 60;
export const RATE_MAX_DROPPED = 100;

export type RateVerdict = "ok" | "drop" | "kick";

export class RateLimiter {
  private tokens = RATE_BURST;
  private last: number;
  private dropped = 0;

  constructor(private readonly now: () => number = Date.now) {
    this.last = now();
  }

  take(): RateVerdict {
    const t = this.now();
    this.tokens = Math.min(RATE_BURST, this.tokens + ((t - this.last) / 1000) * RATE_PER_SECOND);
    this.last = t;
    if (this.tokens >= 1) {
      this.tokens -= 1;
      this.dropped = 0;
      return "ok";
    }
    this.dropped += 1;
    return this.dropped > RATE_MAX_DROPPED ? "kick" : "drop";
  }
}
