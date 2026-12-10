import { describe, expect, it } from "vitest";
import { mergeLog, type LogEntry } from "../src/index.js";

const e = (seq: number, message = `m${seq}`): LogEntry => ({ seq, actorId: null, message });
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => e(a + i));

describe("journal complet côté client", () => {
  it("garde les entrées anciennes quand l'hôte n'envoie que la fin", () => {
    const avant = range(1, 150);
    const apres = range(2, 151);
    expect(mergeLog(avant, apres).map((x) => x.seq)).toEqual(range(1, 151).map((x) => x.seq));
  });

  it("recolle sans recouvrement si les numéros se suivent", () => {
    expect(mergeLog(range(1, 10), range(11, 12)).map((x) => x.seq)).toEqual(range(1, 12).map((x) => x.seq));
  });

  it("nouvelle partie : repart du journal reçu", () => {
    expect(mergeLog(range(1, 300), range(1, 5)).map((x) => x.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(mergeLog(range(1, 300), [e(200, "autre partie")]).map((x) => x.message)).toEqual(["autre partie"]);
  });

  it("trou dans les numéros : pas de recollage", () => {
    expect(mergeLog(range(1, 10), range(50, 52)).map((x) => x.seq)).toEqual([50, 51, 52]);
  });
});
