import { describe, expect, it } from "vitest";
import { bugContextOf, bugDecksOf, bugLogJson, bugPostContent, bugThreadName, cleanBugReport, type BugReportInput } from "../src/bug-report.js";
import type { GameLogFile } from "../src/history.js";
import { viewFor } from "../src/view.js";
import { newTestGame } from "./helpers.js";

const base: BugReportInput = {
  titre: "Sol Ring ne donne qu'un mana",
  observe: "Un seul mana",
  attendu: "Deux manas",
  mode: "solo",
  versions: { appli: "0.1.600", commit: "abcdef1234", moteur: 24, protocole: 3 },
  contexte: { ecran: "partie", tour: 4, etape: "Phase principale 1", joueurActif: "Alice", priorite: "Bruno", attente: ["paiement de mana"], pile: ["Counterspell"], carte: "Sol Ring" },
  decks: [{ joueur: "Alice", commandants: ["Atraxa, Praetors' Voice"] }],
};

describe("rapport de bug", () => {
  it("relit un rapport champ par champ et refuse un rapport incomplet", () => {
    expect(cleanBugReport(base)).toEqual(base);
    expect(cleanBugReport(null)).toBe("Rapport illisible.");
    expect(cleanBugReport({ ...base, titre: "  " })).toBe("Donne un titre au rapport.");
    expect(cleanBugReport({ ...base, observe: "" })).toBe("Décris ce qui s'est passé.");
    const sale = cleanBugReport({
      ...base,
      titre: "x".repeat(500),
      mode: "piratage",
      tableId: "../../etc",
      versions: { appli: "0.1.1", commit: "<script>", moteur: -3, protocole: "3" },
      contexte: { ecran: "admin", tour: 2.5, pile: Array(50).fill("Opt"), inconnu: 1 },
      decks: [{ joueur: "", commandants: [] }, { joueur: "Bruno", commandants: "Korvold" }],
      enTrop: "ignoré",
    }) as BugReportInput;
    expect(sale.titre).toHaveLength(90);
    expect(sale.mode).toBe("hors-partie");
    expect(sale.tableId).toBeUndefined();
    expect(sale.versions).toEqual({ appli: "0.1.1", moteur: 0, protocole: 0 });
    expect(sale.contexte).toEqual({ ecran: "accueil", pile: Array(10).fill("Opt") });
    expect(sale.decks).toEqual([{ joueur: "Bruno", commandants: [] }]);
    expect("enTrop" in sale).toBe(false);
    expect((cleanBugReport({ ...base, mode: "en-ligne", tableId: "0123456789abcdef" }) as BugReportInput).tableId).toBe("0123456789abcdef");
  });

  it("écrit le post du forum au format du relais, sans mention, en 2 000 caractères au plus", () => {
    const texte = bugPostContent({ ...base, observe: "@everyone ```casse```" }, "Rémi", ["capture.png", "rapport-bug.json"]);
    expect(texte).toContain("**Ce qui s'est passé**");
    expect(texte).toContain("**Ce que j'attendais**");
    expect(texte).toContain("tour 4, Phase principale 1, joueur actif Alice, priorité à Bruno");
    expect(texte).toContain("**En attente** : paiement de mana");
    expect(texte).toContain("**Carte concernée** : Sol Ring");
    expect(texte).toContain("Alice (Atraxa, Praetors' Voice)");
    expect(texte).toContain("appli 0.1.600 (abcdef1), moteur 24, protocole 3");
    expect(texte).toContain("capture.png, rapport-bug.json");
    expect(texte).not.toContain("@everyone");
    expect(texte).not.toContain("```");
    const long = bugPostContent({ ...base, observe: "a".repeat(700), attendu: "b".repeat(700), contexte: { ...base.contexte, pile: Array(10).fill("c".repeat(120)) } }, "Rémi", []);
    expect(long.length).toBeLessThanOrEqual(2000);
    expect(bugThreadName({ ...base, titre: "t".repeat(200) }).length).toBeLessThanOrEqual(100);
  });

  it("tire le contexte et les commandants de la vue du joueur", () => {
    const g = newTestGame();
    const view = viewFor(g, "p1");
    const c = bugContextOf(view, "partie", "Sol Ring");
    expect(c.ecran).toBe("partie");
    expect(c.tour).toBe(g.turn.number);
    expect(c.joueurActif).toBe(g.players[g.turn.activePlayerId]!.name);
    expect(c.carte).toBe("Sol Ring");
    expect(bugContextOf(view, "accueil")).toEqual({ ecran: "accueil" });
    expect(bugDecksOf(view)!.map((d) => d.joueur)).toEqual(view.turnOrder.map((id) => view.players[id]!.name));
  });

  it("allège un journal trop gros : instantanés, puis état final, puis anciennes actions", () => {
    const log = {
      format: 1,
      gameId: "g",
      players: [],
      summary: {},
      config: {},
      seed: 1,
      actions: Array.from({ length: 4000 }, (_, i) => ({ at: i, action: { type: "pass" } })),
      log: [],
      finalState: { gros: "x".repeat(50_000) },
      timeline: [{ gros: "y".repeat(50_000) }],
    } as unknown as GameLogFile;
    expect(JSON.parse(bugLogJson(log)).timeline).toBeDefined();
    const sansTimeline = JSON.parse(bugLogJson(log, 200_000));
    expect(sansTimeline.timeline).toBeUndefined();
    expect(sansTimeline.finalState).toBeDefined();
    const minimal = JSON.parse(bugLogJson(log, 60_000));
    expect(minimal.finalState).toBeUndefined();
    expect(minimal.actions.length).toBeLessThan(4000);
    expect(minimal.actions.at(-1).at).toBe(3999);
    expect(minimal.truncated.join(" ")).toContain("état final");
  });
});
