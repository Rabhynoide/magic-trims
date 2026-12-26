import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CentralClient, cleNomCarte, indexerBoosters, type DonneesBoosters, type PreconPourRecherche, type ResolvedDeck } from "@magic-trims/core";
import { startCentralServer, type CentralServer } from "../src/server.js";
import { ProgressionStore, calculerGain, estTerrainDeBase, type DonneesProgression } from "../src/progression.js";
import { CentralStore } from "../src/store.js";
import { nodeSql } from "../src/server.js";
import { PRECONS_DE_DEPART, PRIX, DOUBLON } from "../src/progression-reglages.js";

const lire = (chemin: string) => JSON.parse(readFileSync(new URL(chemin, import.meta.url), "utf8"));
const donnees: DonneesProgression = {
  index: indexerBoosters(lire("../../core/src/progression/donnees/editions.json") as DonneesBoosters),
  precons: (lire("../../app/src/renderer/src/data/precons.json").decks as PreconPourRecherche[]).map((d) => ({
    id: d.id, name: d.name, set: d.set, commanders: d.commanders, cards: d.cards,
  })),
};

function nouveau() {
  const store = new CentralStore(nodeSql(":memory:"));
  return { store, prog: store.enableProgression(donnees) };
}
const DEPART = PRECONS_DE_DEPART[0]!;
let n = 0;
const op = () => `op-${++n}`;

describe("réglages de départ", () => {
  it("tous les préconstruits de départ existent dans le dépôt", () => {
    const ids = new Set(donnees.precons.map((p) => p.id));
    for (const id of PRECONS_DE_DEPART) expect(ids.has(id), id).toBe(true);
  });
  it("reconnaît les terrains de base", () => {
    expect(["Plains", "Snow-Covered Island", "Wastes"].every(estTerrainDeBase)).toBe(true);
    expect(estTerrainDeBase("Plains of Tarkir")).toBe(false);
  });
});

describe("remise à zéro de la Campagne seule", () => {
  it("efface collection, pièces, Elo et decks de Campagne, pas les groupes ni les decks de la Partie libre", () => {
    const { store, prog } = nouveau();
    const groupe = store.createGroup("Amis", { guildId: "G1" });
    prog.choisirDepart("d1", op(), DEPART);
    prog.verserGains({ id: "g1", joueurs: [{ discordId: "d1", issue: "victoire" }], bots: ["facile"] });
    expect(prog.etat("d1")).toMatchObject({ commence: true });
    expect(prog.etat("d1").pieces).toBeGreaterThan(0);
    store.resetCampagne();
    expect(prog.etat("d1")).toMatchObject({ commence: false, pieces: 0, cartesEnCollection: 0 });
    expect(prog.etat("d1").elo.parties).toBe(0);
    expect(store.listGroups().map((g) => g.id)).toEqual([groupe.id]);
    // Repartir de zéro : le même compte peut rechoisir un départ, et une ancienne partie peut être payée de nouveau.
    prog.choisirDepart("d1", op(), DEPART);
    expect(prog.verserGains({ id: "g1", joueurs: [{ discordId: "d1", issue: "victoire" }], bots: ["facile"] })[0]).toMatchObject({ deja: false });
  });
});

describe("compte Campagne", () => {
  it("refuse tout achat avant le départ", () => {
    const { prog } = nouveau();
    expect(() => prog.acheterBooster("d1", op())).toThrow(/départ/);
    expect(prog.etat("d1").commence).toBe(false);
    expect(prog.etat("d1").departs.length).toBe(PRECONS_DE_DEPART.length);
  });

  it("le départ met les cartes du préconstruit en collection, une seule fois", () => {
    const { prog } = nouveau();
    const r = prog.choisirDepart("d1", op(), DEPART);
    expect(r.cartes.length).toBeGreaterThan(50);
    expect(r.cartes.every((c) => c.nouvelle)).toBe(true);
    expect(prog.collection("d1").length).toBe(r.cartes.length);
    expect(prog.collection("d1").some((c) => estTerrainDeBase(c.nom))).toBe(false);
    expect(prog.etat("d1")).toMatchObject({ commence: true, pieces: 0, departId: DEPART });
    expect(() => prog.choisirDepart("d1", op(), DEPART)).toThrow(/déjà/);
    expect(() => nouveau().prog.choisirDepart("d2", op(), "inconnu")).toThrow(/proposé/);
  });

  it("refuse un achat sans assez de pièces, sans rien changer", () => {
    const { prog } = nouveau();
    prog.choisirDepart("d1", op(), DEPART);
    const avant = prog.collection("d1").length;
    expect(() => prog.acheterBooster("d1", op())).toThrow(/manque/);
    expect(prog.collection("d1").length).toBe(avant);
    expect(prog.etat("d1").pieces).toBe(0);
  });

  it("achète un booster : débit, cartes en collection, doublons en pièces ; un renvoi ne débite pas deux fois", () => {
    const { store, prog } = nouveau();
    prog.choisirDepart("d1", op(), DEPART);
    prog.verserGains({ id: "g0", joueurs: [{ discordId: "d1", issue: "victoire", ecartElo: 0 }, { discordId: "d2", issue: "defaite" }] });
    expect(prog.etat("d1").pieces).toBe(300);
    const id = op();
    const r = prog.acheterBooster("d1", id, "mkm");
    expect(r.prix).toBe(PRIX.boosterChoisi);
    expect(r.cartes.length).toBeGreaterThanOrEqual(14);
    const nouvelles = r.cartes.filter((c) => c.nouvelle).length;
    const apres = prog.etat("d1");
    expect(apres.pieces).toBe(300 - PRIX.boosterChoisi + r.piecesDoublons);
    expect(r.pieces).toBe(apres.pieces);
    for (const c of r.cartes.filter((c) => !c.nouvelle && c.rarete !== "b")) expect(c.pieces).toBe(DOUBLON[c.rarete === "s" ? "r" : (c.rarete as "c")]);
    const rejoue = prog.acheterBooster("d1", id, "mkm");
    expect(rejoue.rejoue).toBe(true);
    expect({ ...rejoue, rejoue: false }).toEqual(r);
    expect(prog.etat("d1").pieces).toBe(apres.pieces);
    // même identifiant, autre demande : refusé
    expect(() => prog.acheterBooster("d1", id, "mh3")).toThrow(/déjà servi/);
    expect(prog.etat("d1").cartesEnCollection).toBe(apres.cartesEnCollection);
    expect(nouvelles).toBeGreaterThan(0);
    expect(store.progression).toBe(prog);
  });

  it("booster au hasard : prix réduit, édition choisie par le serveur", () => {
    const { prog } = nouveau();
    prog.choisirDepart("d1", op(), DEPART);
    prog.verserGains({ id: "g1", joueurs: [{ discordId: "d1", issue: "victoire" }, { discordId: "d2", issue: "defaite" }] });
    const r = prog.acheterBooster("d1", op());
    expect(r.prix).toBe(PRIX.boosterAuHasard);
    expect(donnees.index.edition(r.source)).toBeTruthy();
    expect(() => prog.acheterBooster("d1", op(), "zzzz")).toThrow(/inconnue/);
  });

  it("achète une carte précise à sa rareté la plus basse, une seule fois", () => {
    const { prog } = nouveau();
    prog.choisirDepart("d1", op(), DEPART);
    for (let i = 0; i < 4; i++) prog.verserGains({ id: `g${i}`, joueurs: [{ discordId: "d1", issue: "victoire", ecartElo: 500 }, { discordId: "d2", issue: "defaite" }] });
    expect(prog.etat("d1").pieces).toBe(2000);
    const possedees = new Set(prog.collection("d1").map((c) => c.nom));
    const cible = donnees.precons.find((p) => p.id === PRECONS_DE_DEPART[1])!.cards.map((l) => l.replace(/^\d+\s+/, "").replace(/\s+\(\w+\)\s+\S+$/, "")).find((nom) => !possedees.has(nom) && !estTerrainDeBase(nom))!;
    const { edition, numero, rarete } = prog.editionsDe(cible)[0]!;
    expect(prog.rareteDe(cible, edition, numero)).toBe(rarete);
    const r = prog.acheterCarte("d1", op(), cible.toLowerCase(), edition, numero);
    expect(r).toMatchObject({ prix: PRIX.carte[rarete], pieces: 2000 - PRIX.carte[rarete] });
    expect(r.cartes[0]).toMatchObject({ nom: cible, nouvelle: true, edition, numero });
    expect(() => prog.acheterCarte("d1", op(), cible, edition, numero)).toThrow(/déjà/);
    expect(() => prog.acheterCarte("d1", op(), cible, "zzz", numero)).toThrow(/pas en vente/);
    expect(() => prog.acheterCarte("d1", op(), cible, edition, "99999")).toThrow(/pas en vente/);
    expect(() => prog.acheterCarte("d1", op(), "Plains", "mkm", "1")).toThrow(/gratuits/);
    expect(() => prog.acheterCarte("d1", op(), "Carte qui n'existe pas", "mkm", "1")).toThrow(/pas en vente/);
  });

  it("collection par carte : autre édition ou autre illustration = autre entrée, même numéro = doublon", () => {
    const { prog } = nouveau();
    prog.choisirDepart("d1", op(), DEPART);
    for (let i = 0; i < 6; i++) prog.verserGains({ id: `g${i}`, joueurs: [{ discordId: "d1", issue: "victoire", ecartElo: 500 }, { discordId: "d2", issue: "defaite" }] });
    const possedee = prog.collection("d1");
    const exemple = possedee.find((c) => prog.editionsDe(c.nom).some((e) => e.edition !== c.edition))!;
    const autre = prog.editionsDe(exemple.nom).find((e) => e.edition !== exemple.edition)!;
    const r = prog.acheterCarte("d1", op(), exemple.nom, autre.edition, autre.numero);
    expect(r.cartes[0]).toMatchObject({ nouvelle: true, pieces: 0 });
    expect(prog.collection("d1").filter((c) => c.nom === exemple.nom).length).toBe(2);
    // pour un deck, n'importe quelle édition suffit
    expect(prog.cartesManquantes("d1", [exemple.nom])).toEqual([]);
    expect(() => prog.acheterCarte("d1", op(), exemple.nom, exemple.edition, exemple.numero)).toThrow(/déjà/);
    // une illustration alternative de la même édition (autre numéro) est une carte distincte
    const variante = ["inr", "dmr", "cmm"].flatMap((ed) => {
      const noms = donnees.index.edition(ed)!;
      return noms.n.map((idNom, i) => ({ nom: donnees.index.donnees.noms[idNom]!, ed, numero: noms.c[i]! }));
    }).find((x, _i, l) => l.some((y) => y.nom === x.nom && y.ed === x.ed && y.numero !== x.numero))!;
    const deux = prog.editionsDe(variante.nom).filter((e) => e.edition === variante.ed);
    expect(deux.length).toBeGreaterThanOrEqual(2);
    const p1 = prog.acheterCarte("d1", op(), variante.nom, deux[0]!.edition, deux[0]!.numero);
    const p2 = prog.acheterCarte("d1", op(), variante.nom, deux[1]!.edition, deux[1]!.numero);
    expect([p1.cartes[0]!.nouvelle, p2.cartes[0]!.nouvelle]).toEqual([true, true]);
  });

  it("achète un préconstruit : doublons convertis, refus s'il est déjà complet", () => {
    const { prog } = nouveau();
    prog.choisirDepart("d1", op(), DEPART);
    for (let i = 0; i < 4; i++) prog.verserGains({ id: `g${i}`, joueurs: [{ discordId: "d1", issue: "victoire", ecartElo: 500 }, { discordId: "d2", issue: "defaite" }] });
    expect(() => prog.acheterPrecon("d1", op(), DEPART)).toThrow(/déjà toutes/);
    const autre = PRECONS_DE_DEPART[1]!;
    const avant = prog.etat("d1");
    const r = prog.acheterPrecon("d1", op(), autre);
    expect(r.prix).toBe(PRIX.preconstruit);
    expect(r.pieces).toBe(avant.pieces - PRIX.preconstruit + r.piecesDoublons);
    expect(prog.etat("d1").cartesEnCollection).toBe(avant.cartesEnCollection + r.cartes.filter((c) => c.nouvelle).length);
    expect(() => prog.acheterPrecon("d1", op(), "inconnu")).toThrow(/inconnu/);
  });

  it("n'annule rien à moitié : un achat refusé laisse tout intact", () => {
    const { prog } = nouveau();
    prog.choisirDepart("d1", op(), DEPART);
    const avant = prog.etat("d1");
    expect(() => prog.acheterPrecon("d1", op(), PRECONS_DE_DEPART[1]!)).toThrow(/manque/);
    expect(prog.etat("d1")).toEqual(avant);
    expect(prog.mouvements("d1")).toEqual([]);
  });
});

describe("gains de partie", () => {
  it("barème : entre joueurs, contre bot, abandon", () => {
    expect(calculerGain({ discordId: "a", issue: "victoire", ecartElo: 0 }, 2)).toBe(300);
    expect(calculerGain({ discordId: "a", issue: "victoire", ecartElo: 99 }, 2)).toBe(300);
    expect(calculerGain({ discordId: "a", issue: "victoire", ecartElo: 100 }, 3)).toBe(400);
    expect(calculerGain({ discordId: "a", issue: "victoire", ecartElo: 200 }, 3)).toBe(400);
    expect(calculerGain({ discordId: "a", issue: "victoire", ecartElo: 201 }, 4)).toBe(500);
    expect(calculerGain({ discordId: "a", issue: "defaite" }, 2)).toBe(100);
    expect(calculerGain({ discordId: "a", issue: "abandon" }, 2)).toBe(0);
    expect(calculerGain({ discordId: "a", issue: "victoire" }, 1, ["facile"])).toBe(100);
    expect(calculerGain({ discordId: "a", issue: "victoire" }, 1, ["facile", "expert"])).toBe(250);
    expect(calculerGain({ discordId: "a", issue: "defaite" }, 1, ["expert"])).toBe(50);
  });

  it("ne paie jamais deux fois la même partie", () => {
    const { prog } = nouveau();
    prog.choisirDepart("d1", op(), DEPART);
    const partie = { id: "partie-1", joueurs: [{ discordId: "d1", issue: "victoire" as const }, { discordId: "d2", issue: "defaite" as const }] };
    const gains = prog.verserGains(partie);
    expect(gains[0]).toMatchObject({ discordId: "d1", pieces: 300, deja: false, sansCompte: false });
    expect(gains[1]).toEqual({ discordId: "d2", pieces: 0, deja: false, sansCompte: true });
    expect(prog.verserGains(partie)[0]).toMatchObject({ pieces: 0, deja: true });
    expect(prog.etat("d1").pieces).toBe(300);
    expect(prog.mouvements("d1").length).toBe(1);
  });

  it("victoire contre bot et abandon", () => {
    const { prog } = nouveau();
    prog.choisirDepart("d1", op(), DEPART);
    prog.verserGains({ id: "b1", joueurs: [{ discordId: "d1", issue: "victoire" }], bots: ["moyen"] });
    prog.verserGains({ id: "b2", joueurs: [{ discordId: "d1", issue: "abandon" }, { discordId: "d1x", issue: "victoire" }] });
    expect(prog.etat("d1").pieces).toBe(150);
  });
});

describe("migration et HTTP", () => {
  it("une base existante garde ses données et gagne les tables de la Campagne", () => {
    const sql = nodeSql(":memory:");
    const a = new CentralStore(sql);
    const g = a.createGroup("Amis", { guildId: "G1" });
    a.syncAccountDeck("d1", { id: "x", updatedAt: 5, deck: { name: "Mon deck", text: "t", deck: { commanders: [], cards: [] } } });
    // Réouverture de la même base (redémarrage du serveur) : rien n'est perdu.
    const b = new CentralStore(sql);
    expect(b.listGroups().map((x) => x.id)).toEqual([g.id]);
    expect(b.listAccountDecks("d1").length).toBe(1);
    expect(b.listAccountDecks("d1", "campagne_decks")).toEqual([]);
    b.enableProgression(donnees).choisirDepart("d1", "o", DEPART);
    expect(new CentralStore(sql).enableProgression(donnees).etat("d1").commence).toBe(true);
  });
});

const servers: CentralServer[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.close();
});

const fakeDiscord = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (u.endsWith("/oauth2/token")) {
    const code = new URLSearchParams(String(init?.body)).get("code") ?? "";
    return new Response(JSON.stringify({ access_token: `at-${code.slice(5)}` }));
  }
  const id = /Bearer at-(.+)/.exec(String((init?.headers as Record<string, string>).Authorization))![1]!;
  if (u.includes("/guilds/")) return new Response(JSON.stringify({ nick: null, roles: [] }));
  return new Response(JSON.stringify({ id, username: `user${id}`, global_name: null }));
}) as typeof fetch;

async function connecte(progression?: DonneesProgression) {
  const server = await startCentralServer({ port: 0, hostname: "127.0.0.1", dbPath: ":memory:", discord: { clientId: "cid", clientSecret: "s", fetch: fakeDiscord }, ...(progression ? { progression } : {}) });
  servers.push(server);
  const group = server.store.createGroup("Amis", { guildId: "G1" });
  const url = `http://127.0.0.1:${server.port}`;
  const c = new CentralClient({ url });
  const started = await c.authStart();
  await fetch(`${url}/api/auth/callback?state=${new URL(started.url).searchParams.get("state")}&code=code-1`);
  const joined = await c.join(group.id, "Rémi", { auth: { state: started.state, secret: started.secret } });
  const appel = async (methode: string, chemin: string, corps?: unknown) => {
    const r = await fetch(url + chemin, { method: methode, headers: { Authorization: `Bearer ${joined.token}`, "Content-Type": "application/json" }, ...(corps ? { body: JSON.stringify(corps) } : {}) });
    return { status: r.status, body: (await r.json()) as any };
  };
  return { appel, server };
}

describe("API /api/campagne", () => {
  it("répond 503 sans données de boosters", async () => {
    const { appel } = await connecte();
    expect((await appel("GET", "/api/campagne")).status).toBe(503);
  });

  it("départ, boutique, renvoi idempotent et decks limités à la collection", async () => {
    const { appel, server } = await connecte(donnees);
    const etat = await appel("GET", "/api/campagne");
    expect(etat.body).toMatchObject({ commence: false, pieces: 0 });
    expect((await appel("POST", "/api/campagne/boutique/booster", { opId: "x1" })).status).toBe(409);
    const dep = await appel("POST", "/api/campagne/depart", { opId: "d1", preconId: DEPART });
    expect(dep.status).toBe(200);
    expect((await appel("POST", "/api/campagne/depart", { opId: "d1", preconId: DEPART })).body.rejoue).toBe(true);
    expect((await appel("GET", "/api/campagne/collection")).body.cartes.length).toBe(dep.body.cartes.length);
    expect((await appel("GET", "/api/campagne/boutique")).body.editions.length).toBe(172);
    expect((await appel("POST", "/api/campagne/boutique/booster", { opId: "x2" })).status).toBe(402);

    const pris = dep.body.cartes[0].nom as string;
    const carte = (nom: string, id: string) => ({ id, oracleId: id, name: nom, typeLine: "Creature" });
    const deckDe = (...noms: string[]) => ({ commanders: [carte(noms[0]!, "c")], cards: noms.slice(1).map((n, i) => ({ card: carte(n, `k${i}`), quantity: 1 })) }) as unknown as ResolvedDeck;
    const ok = await appel("PUT", "/api/campagne/decks/a", { name: "Mon deck", text: "t", updatedAt: 10, deck: deckDe(pris, "Forest") });
    expect(ok.status).toBe(200);
    // Deck incomplet (liste importée) : enregistré avec toutes ses cartes ; c'est la table qui refuse de le jouer.
    const incomplet = await appel("PUT", "/api/campagne/decks/b", { name: "À compléter", text: "t", updatedAt: 10, deck: deckDe(pris, "Black Lotus") });
    expect(incomplet.status).toBe(200);
    expect((await appel("GET", "/api/campagne/decks/b")).body.deck.cards.map((c: any) => c.card.name)).toEqual(["Black Lotus"]);
    expect((await appel("GET", "/api/campagne/decks")).body.decks.map((d: any) => d.id).sort()).toEqual(["a", "b"]);
    // les decks importés ne sont pas touchés
    expect((await appel("GET", "/api/my-decks")).body.decks).toEqual([]);
    expect(cleNomCarte("Fire // Ice")).toBe("fire");
    expect(server.store.progression).not.toBeNull();
  });
});
