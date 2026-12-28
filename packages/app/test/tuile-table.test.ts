import { describe, expect, it, vi } from "vitest";

vi.mock("../src/renderer/src/session", () => ({ session: {} }));
const { tuileTable } = await import("../src/renderer/src/accueil/tuile-table");

type Props = Parameters<typeof tuileTable>[0];
const community = { settings: { url: "u" }, status: "ok" } as unknown as Props["community"];
const tables = (t: Partial<Props["tables"]>) => ({ data: null, error: null, unavailable: false, load: () => undefined, ...t }) as Props["tables"];
const table = { id: "t1", creatorName: "Bruno", players: [{ name: "Bruno" }], maxPlayers: 4, started: false, finished: false, seated: false, mine: false };
const liste = { tables: [table], max: 5 } as unknown as Props["tables"]["data"];
const tuile = (t: Partial<Props["tables"]>, c = community) => tuileTable({ community: c, tables: tables(t), campagne: false, creer: () => undefined, reglages: () => undefined });

describe("tuile « Table en ligne » de l'accueil", () => {
  it("propose de rejoindre la table d'un ami, ou d'en créer une", () => {
    expect(tuile({ data: liste })).toMatchObject({ titre: "Table de Bruno", texte: "3 places libres", action: "Rejoindre" });
    expect(tuile({ data: { tables: [], max: 5 } as unknown as Props["tables"]["data"] })).toMatchObject({ texte: "Aucune table ouverte", action: "Créer" });
  });

  it("élide devant une voyelle : « Table d'Alice », « Table d'Émile »", () => {
    for (const nom of ["Alice", "Émile", "œuf"])
      expect(tuile({ data: { tables: [{ ...table, creatorName: nom }], max: 5 } as unknown as Props["tables"]["data"] })).toMatchObject({ titre: `Table d'${nom}` });
  });

  it("serveur tombé en cours de route : la dernière liste reçue n'est plus proposée", () => {
    expect(tuile({ data: liste, error: "Serveur du groupe injoignable." })).toMatchObject({ titre: "Serveur injoignable", action: "Voir" });
  });
});
