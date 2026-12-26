import {
  cleNomCarte,
  nomDansLigneDeDeck,
  tirerBooster,
  type BotLevel,
  type CarteCollection,
  type CarteObtenue,
  type CatalogueBoutique,
  type EloJoueur,
  type EtatCampagne,
  type IndexBoosters,
  type LigneClassement,
  type VariationElo,
  type PreconPourRecherche,
  type PreconPropose,
  type Rarete,
  type ResultatAchat,
  type TarifsCampagne,
} from "@magic-trims/core";
import { calculerElo, ecartElo, estProvisoire, eloDuBot, type ParticipantElo } from "./elo.js";
import {
  DOUBLON,
  ELO,
  GAINS,
  PIECES_DE_DEPART,
  PRECONS_DE_DEPART,
  PRIX,
  RARETE_SANS_EDITION,
  RARETE_SPECIALE_COMME,
  type RaretePayante,
} from "./progression-reglages.js";
import type { Sql } from "./store.js";

/**
 * Compte du mode Campagne : pièces, collection, boutique et gains de partie. Le compte est un compte Discord
 * (comme les decks privés), pas un membre d'un groupe.
 *
 * Toute opération qui change le solde ou la collection se fait dans une transaction SQLite : tout ou rien, jamais un
 * solde négatif (contrôle explicite + contrainte `CHECK` de la table). Les achats portent un identifiant de demande
 * choisi par l'appli : renvoyé à l'identique, il redonne le résultat déjà enregistré sans rien débiter une seconde
 * fois. Un gain de partie n'est jamais versé deux fois pour le même identifiant de partie et le même joueur.
 */

/** Tables du mode Campagne (créées par `store.ts`). */
export const PROGRESSION_SCHEMA = `
CREATE TABLE IF NOT EXISTS prog_joueurs (
  discord_id TEXT PRIMARY KEY,
  pieces INTEGER NOT NULL CHECK (pieces >= 0),
  depart_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS prog_collection (
  discord_id TEXT NOT NULL,
  cle TEXT NOT NULL,
  edition TEXT NOT NULL,
  numero TEXT NOT NULL,
  nom TEXT NOT NULL,
  depuis INTEGER NOT NULL,
  PRIMARY KEY (discord_id, cle, edition, numero)
);
-- Journal des mouvements de pièces (audit) : un mouvement par opération.
CREATE TABLE IF NOT EXISTS prog_mouvements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id TEXT NOT NULL,
  delta INTEGER NOT NULL,
  solde INTEGER NOT NULL,
  motif TEXT NOT NULL,
  ref TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS prog_mouvements_par_joueur ON prog_mouvements (discord_id, id DESC);
-- Demandes déjà traitées (achats, départ) : un nouvel envoi redonne le même résultat.
CREATE TABLE IF NOT EXISTS prog_operations (
  discord_id TEXT NOT NULL,
  op_id TEXT NOT NULL,
  requete TEXT NOT NULL,
  resultat_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, op_id)
);
-- Gains de parties déjà versés : jamais deux fois pour une même partie.
CREATE TABLE IF NOT EXISTS prog_paiements (
  partie_id TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  pieces INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (partie_id, discord_id)
);
-- Elo des parties Campagne (docs/progression-elo.md) : un score par compte, et une ligne par (partie, joueur) déjà comptée.
CREATE TABLE IF NOT EXISTS prog_elo (
  discord_id TEXT PRIMARY KEY,
  elo INTEGER NOT NULL,
  parties INTEGER NOT NULL,
  victoires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS prog_elo_parties (
  partie_id TEXT NOT NULL,
  discord_id TEXT NOT NULL,
  avant INTEGER NOT NULL,
  apres INTEGER NOT NULL,
  provisoire INTEGER NOT NULL,
  PRIMARY KEY (partie_id, discord_id)
);
`;

export const PROGRESSION_TABLES = ["prog_elo_parties", "prog_elo", "prog_paiements", "prog_operations", "prog_mouvements", "prog_collection", "prog_joueurs"];

/** Données du mode Campagne chargées par le serveur (jamais importées par `core`). */
export interface DonneesProgression {
  index: IndexBoosters;
  precons: PreconPourRecherche[];
  /** Préconstruits proposés au départ (par défaut : `PRECONS_DE_DEPART`). */
  departs?: string[];
}

/** Erreur à renvoyer au client avec son code HTTP. */
export class ErreurProgression extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** « s » (spéciale) se paie comme une rare ; « b » n'est jamais payante. */
function payante(r: Rarete | string): RaretePayante | null {
  if (r === "b") return null;
  if (r === "c" || r === "u" || r === "r" || r === "m") return r;
  return RARETE_SPECIALE_COMME;
}

const TERRAINS_DE_BASE = /^(snow-covered )?(plains|island|swamp|mountain|forest)$|^wastes$/i;

/** Un terrain de base est gratuit : jamais en collection, jamais un doublon. */
export function estTerrainDeBase(nom: string): boolean {
  return TERRAINS_DE_BASE.test((nom.split(" // ")[0] ?? nom).trim());
}

function alea32(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

export type EntreeGain = {
  discordId: string;
  issue: "victoire" | "defaite" | "abandon";
  /** Moyenne des Elo des adversaires humains moins l'Elo du joueur (partie entre joueurs seulement). */
  ecartElo?: number;
};

export interface PartieTerminee {
  /** Identifiant de la partie : un gain n'est jamais versé deux fois pour (partie, joueur). */
  id: string;
  /** Les joueurs humains de la partie. */
  joueurs: EntreeGain[];
  /** Niveaux des bots de la partie (utile seulement avec un seul joueur humain). */
  bots?: BotLevel[];
  /** Niveaux des bots qui ont gagné (sous-ensemble de `bots`) : un bot battu ou vainqueur compte comme adversaire de l'Elo. */
  botsVainqueurs?: BotLevel[];
}

export interface GainVerse {
  discordId: string;
  pieces: number;
  /** Vrai si ce joueur avait déjà été payé pour cette partie (rien versé). */
  deja: boolean;
  /** Vrai si ce joueur n'a pas de compte Campagne (rien versé). */
  sansCompte: boolean;
  /** Variation d'Elo de la partie (absente : pas de compte). */
  elo?: VariationElo;
}

/** Gain d'un joueur pour une partie, d'après les barèmes de `progression-reglages.ts`. */
export function calculerGain(entree: EntreeGain, nbHumains: number, bots: BotLevel[] = []): number {
  if (entree.issue === "abandon") return GAINS.abandon;
  if (nbHumains >= 2) {
    if (entree.issue === "defaite") return GAINS.entreJoueurs.defaite;
    const ecart = entree.ecartElo ?? 0;
    return GAINS.entreJoueurs.victoireEcartElo.find((p) => (p.strict ? ecart > p.ecartMin : ecart >= p.ecartMin))?.pieces ?? GAINS.entreJoueurs.victoire;
  }
  if (entree.issue === "defaite") return GAINS.contreBot.defaite;
  const niveaux = Object.keys(GAINS.contreBot.victoire) as BotLevel[];
  const plusFort = bots.reduce<BotLevel | null>((m, b) => (m === null || niveaux.indexOf(b) > niveaux.indexOf(m) ? b : m), null);
  return GAINS.contreBot.victoire[plusFort ?? "facile"];
}

export class ProgressionStore {
  private readonly departs: string[];
  private noms: Map<string, string> | null = null;
  private entreesCarte: Map<string, Map<string, { edition: string; numero: string; rarete: RaretePayante; connue: boolean }>> | null = null;
  private preconParId = new Map<string, PreconPourRecherche>();
  private cartesDePrecon = new Map<string, { nom: string; edition: string; numero: string }[]>();
  private enTransaction = false;

  constructor(
    private readonly sql: Sql,
    private readonly data: DonneesProgression,
  ) {
    for (const p of data.precons) this.preconParId.set(p.id, p);
    this.departs = (data.departs ?? PRECONS_DE_DEPART).filter((id) => this.preconParId.has(id));
  }

  // ───────────── catalogue ─────────────

  private construireCatalogue(): void {
    if (this.noms) return;
    const noms = new Map<string, string>();
    const parCarte = new Map<string, Map<string, { edition: string; numero: string; rarete: RaretePayante; connue: boolean }>>();
    const noter = (nom: string, edition: string, numero: string, r: Rarete | string | null) => {
      const p = r === null ? RARETE_SANS_EDITION : payante(r);
      if (!p || !nom) return;
      const cle = cleNomCarte(nom);
      noms.set(cle, noms.get(cle) ?? nom);
      let m = parCarte.get(cle);
      if (!m) parCarte.set(cle, (m = new Map()));
      const ed = edition.toLowerCase();
      const id = `${ed}|${numero}`;
      const avant = m.get(id);
      // Une rareté lue dans les données l'emporte sur la rareté par défaut d'une carte de préconstruit.
      if (!avant || (r !== null && !avant.connue)) m.set(id, { edition: ed, numero, rarete: p, connue: r !== null });
    };
    const d = this.data.index.donnees;
    for (const e of d.editions) {
      e.n.forEach((idNom, i) => noter(d.noms[idNom] ?? "", e.code, e.c[i] ?? "", e.r[i] ?? "s"));
    }
    for (const liste of Object.values(d.exclusives)) for (const [n, r, precon, numero] of liste) noter(d.noms[n] ?? "", precon, numero, r);
    for (const p of this.data.precons) for (const c of this.cartesDuPrecon(p)) noter(c.nom, c.edition, c.numero, null);
    this.noms = noms;
    this.entreesCarte = parCarte;
  }

  /**
   * Cartes (une fois chacune, terrains de base exclus) d'un préconstruit, avec leur identité : l'édition et le numéro de
   * collection de la ligne (« 1 Sol Ring (c21) 263 »), à défaut l'édition du préconstruit.
   */
  private cartesDuPrecon(p: PreconPourRecherche): { nom: string; edition: string; numero: string }[] {
    let l = this.cartesDePrecon.get(p.id);
    if (!l) {
      const vus = new Set<string>();
      l = [];
      for (const ligne of [...p.commanders, ...p.cards]) {
        const nom = nomDansLigneDeDeck(ligne);
        const cle = cleNomCarte(nom);
        if (!nom || estTerrainDeBase(nom) || vus.has(cle)) continue;
        vus.add(cle);
        const m = /\(([A-Za-z0-9]+)\)\s+(\S+)\s*$/.exec(ligne);
        l.push({ nom, edition: (m?.[1] ?? p.set).toLowerCase(), numero: (m?.[2] ?? "").replace(/★$/, "") });
      }
      this.cartesDePrecon.set(p.id, l);
    }
    return l;
  }

  /** Rareté payante d'une carte précise (édition + numéro), ou `null` si cette carte n'existe pas. */
  rareteDe(nom: string, edition: string, numero: string): RaretePayante | null {
    this.construireCatalogue();
    return this.entreesCarte!.get(cleNomCarte(nom))?.get(`${edition.toLowerCase()}|${numero}`)?.rarete ?? null;
  }

  /** Cartes en vente de ce nom : une par (édition, numéro), une illustration alternative est une autre carte. */
  editionsDe(nom: string): { edition: string; numero: string; rarete: RaretePayante }[] {
    this.construireCatalogue();
    return [...(this.entreesCarte!.get(cleNomCarte(nom))?.values() ?? [])].map(({ edition, numero, rarete }) => ({ edition, numero, rarete }));
  }

  private nomCanonique(nom: string): string | null {
    this.construireCatalogue();
    return this.noms!.get(cleNomCarte(nom)) ?? null;
  }

  private propose(p: PreconPourRecherche): PreconPropose {
    return {
      id: p.id,
      nom: p.name,
      edition: p.set,
      commandants: p.commanders.map(nomDansLigneDeDeck),
      cartes: this.cartesDuPrecon(p).length,
    };
  }

  tarifs(): TarifsCampagne {
    return {
      boosterAuHasard: PRIX.boosterAuHasard,
      boosterChoisi: PRIX.boosterChoisi,
      preconstruit: PRIX.preconstruit,
      carte: { ...PRIX.carte },
      doublon: { ...DOUBLON },
    };
  }

  catalogue(): CatalogueBoutique {
    return {
      editions: this.data.index.donnees.editions.map((e) => ({ code: e.code, nom: e.nom, date: e.date })),
      preconstruits: this.data.precons.map((p) => ({ ...this.propose(p), prix: PRIX.preconstruit })),
      tarifs: this.tarifs(),
    };
  }

  // ───────────── compte ─────────────

  private joueur(discordId: string): { pieces: number; depart_id: string } | undefined {
    return this.sql.all<{ pieces: number; depart_id: string }>("SELECT pieces, depart_id FROM prog_joueurs WHERE discord_id = ?", discordId)[0];
  }

  etat(discordId: string): EtatCampagne {
    const j = this.joueur(discordId);
    const n = j ? this.sql.all<{ n: number }>("SELECT COUNT(*) AS n FROM prog_collection WHERE discord_id = ?", discordId)[0]!.n : 0;
    return {
      commence: !!j,
      pieces: j?.pieces ?? 0,
      departId: j?.depart_id ?? null,
      cartesEnCollection: n,
      departs: this.departs.map((id) => this.propose(this.preconParId.get(id)!)),
      tarifs: this.tarifs(),
      elo: this.eloDe(discordId),
      niveauxBot: { ...ELO.niveauxBot },
      gainsContreBot: { ...GAINS.contreBot.victoire },
    };
  }

  // ───────────── Elo ─────────────

  private eloDe(discordId: string): EloJoueur {
    const r = this.sql.all<{ elo: number; parties: number; victoires: number }>("SELECT elo, parties, victoires FROM prog_elo WHERE discord_id = ?", discordId)[0];
    const parties = r?.parties ?? 0;
    return { elo: r?.elo ?? ELO.depart, parties, victoires: r?.victoires ?? 0, provisoire: estProvisoire(parties) };
  }

  /**
   * Classement d'un groupe : les comptes donnés (`nom` = nom du membre) qui ont commencé la Campagne et joué au moins une partie
   * (le joueur qui demande figure toujours), du plus fort au plus faible ; à Elo égal, plus de victoires puis ordre alphabétique.
   */
  classement(membres: { discordId: string; nom: string }[], moi: string): LigneClassement[] {
    const vus = new Set<string>();
    const lignes: LigneClassement[] = [];
    for (const m of membres) {
      if (vus.has(m.discordId) || !this.joueur(m.discordId)) continue;
      vus.add(m.discordId);
      const e = this.eloDe(m.discordId);
      if (e.parties === 0 && m.discordId !== moi) continue;
      lignes.push({ ...e, nom: m.nom, moi: m.discordId === moi });
    }
    return lignes.sort((a, b) => b.elo - a.elo || b.victoires - a.victoires || a.nom.localeCompare(b.nom));
  }

  collection(discordId: string): CarteCollection[] {
    return this.sql
      .all<{ nom: string; edition: string; numero: string; depuis: number }>("SELECT nom, edition, numero, depuis FROM prog_collection WHERE discord_id = ? ORDER BY nom, edition, numero", discordId)
      .map((r) => ({ nom: r.nom, edition: r.edition, numero: r.numero, depuis: r.depuis }));
  }

  /** Cartes d'un deck absentes de la collection (terrains de base gratuits exclus). */
  cartesManquantes(discordId: string, noms: string[]): string[] {
    const possedees = new Set(
      this.sql.all<{ cle: string }>("SELECT DISTINCT cle FROM prog_collection WHERE discord_id = ?", discordId).map((r) => r.cle),
    );
    const manque = new Map<string, string>();
    for (const nom of noms) {
      if (estTerrainDeBase(nom)) continue;
      const cle = cleNomCarte(nom);
      if (!possedees.has(cle)) manque.set(cle, nom);
    }
    return [...manque.values()];
  }

  mouvements(discordId: string, limite = 50): { delta: number; solde: number; motif: string; ref: string; date: number }[] {
    return this.sql
      .all<{ delta: number; solde: number; motif: string; ref: string; created_at: number }>(
        "SELECT delta, solde, motif, ref, created_at FROM prog_mouvements WHERE discord_id = ? ORDER BY id DESC LIMIT ?",
        discordId,
        limite,
      )
      .map((r) => ({ delta: r.delta, solde: r.solde, motif: r.motif, ref: r.ref, date: r.created_at }));
  }

  // ───────────── transactions ─────────────

  private tx<T>(fn: () => T): T {
    if (this.enTransaction) return fn();
    this.sql.script("BEGIN IMMEDIATE");
    this.enTransaction = true;
    try {
      const r = fn();
      this.sql.script("COMMIT");
      return r;
    } catch (err) {
      this.sql.script("ROLLBACK");
      throw err;
    } finally {
      this.enTransaction = false;
    }
  }

  private mouvement(discordId: string, delta: number, motif: string, ref: string): number {
    const j = this.joueur(discordId);
    if (!j) throw new ErreurProgression(409, "Choisis d'abord ton préconstruit de départ.");
    const solde = j.pieces + delta;
    if (solde < 0) throw new ErreurProgression(402, `Il te manque ${-solde} pièces.`);
    this.sql.run("UPDATE prog_joueurs SET pieces = ? WHERE discord_id = ? AND pieces = ?", solde, discordId, j.pieces);
    this.sql.run(
      "INSERT INTO prog_mouvements (discord_id, delta, solde, motif, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      discordId,
      delta,
      solde,
      motif,
      ref,
      Date.now(),
    );
    return solde;
  }

  /** Une carte = (édition, numéro de collection) : la même carte d'une autre édition ou une autre illustration n'est pas un doublon. */
  private possede(discordId: string, nom: string, edition: string, numero: string): boolean {
    return (
      this.sql.all<{ n: number }>(
        "SELECT 1 AS n FROM prog_collection WHERE discord_id = ? AND cle = ? AND edition = ? AND numero = ?",
        discordId,
        cleNomCarte(nom),
        edition.toLowerCase(),
        numero,
      ).length > 0
    );
  }

  private ajouter(discordId: string, nom: string, edition: string, numero: string): void {
    this.sql.run("INSERT INTO prog_collection (discord_id, cle, edition, numero, nom, depuis) VALUES (?, ?, ?, ?, ?, ?)", discordId, cleNomCarte(nom), edition.toLowerCase(), numero, nom, Date.now());
  }

  /** Verse une carte obtenue : nouvelle (entre en collection) ou doublon, même carte de la même édition (convertie en pièces). */
  private recevoir(discordId: string, nom: string, rarete: Rarete | string, edition: string, numero: string, exclusive?: true): CarteObtenue {
    edition = edition.toLowerCase();
    const base = { nom, rarete: rarete as Rarete, edition, numero, ...(exclusive ? { exclusivePrecon: true as const } : {}) };
    const p = payante(rarete);
    if (!p || estTerrainDeBase(nom)) return { ...base, nouvelle: false, pieces: 0 };
    if (this.possede(discordId, nom, edition, numero)) return { ...base, nouvelle: false, pieces: DOUBLON[p] };
    this.ajouter(discordId, nom, edition, numero);
    return { ...base, nouvelle: true, pieces: 0 };
  }

  /** Exécute une demande identifiée une seule fois ; un renvoi de la même demande rend le résultat déjà calculé. */
  private operer(discordId: string, opId: string, requete: unknown, fn: () => ResultatAchat): ResultatAchat {
    const req = JSON.stringify(requete);
    return this.tx(() => {
      const prev = this.sql.all<{ requete: string; resultat_json: string }>(
        "SELECT requete, resultat_json FROM prog_operations WHERE discord_id = ? AND op_id = ?",
        discordId,
        opId,
      )[0];
      if (prev) {
        if (prev.requete !== req) throw new ErreurProgression(409, "Cet identifiant de demande a déjà servi pour une autre demande.");
        return { ...(JSON.parse(prev.resultat_json) as ResultatAchat), rejoue: true };
      }
      const res = fn();
      this.sql.run(
        "INSERT INTO prog_operations (discord_id, op_id, requete, resultat_json, created_at) VALUES (?, ?, ?, ?, ?)",
        discordId,
        opId,
        req,
        JSON.stringify(res),
        Date.now(),
      );
      return res;
    });
  }

  private conclure(discordId: string, type: ResultatAchat["type"], prix: number, source: string, cartes: CarteObtenue[]): ResultatAchat {
    const doublons = cartes.reduce((s, c) => s + c.pieces, 0);
    const pieces = this.mouvement(discordId, doublons - prix, type, source);
    return { rejoue: false, type, prix, source, cartes, piecesDoublons: doublons, pieces };
  }

  // ───────────── départ et boutique ─────────────

  /** Choix du préconstruit de départ : une seule fois par compte. */
  choisirDepart(discordId: string, opId: string, preconId: string): ResultatAchat {
    return this.operer(discordId, opId, { t: "depart", preconId }, () => {
      if (this.joueur(discordId)) throw new ErreurProgression(409, "Tu as déjà choisi ton préconstruit de départ.");
      if (!this.departs.includes(preconId)) throw new ErreurProgression(400, "Ce préconstruit n'est pas proposé au départ.");
      const precon = this.preconParId.get(preconId)!;
      this.sql.run("INSERT INTO prog_joueurs (discord_id, pieces, depart_id, created_at) VALUES (?, ?, ?, ?)", discordId, PIECES_DE_DEPART, preconId, Date.now());
      if (PIECES_DE_DEPART > 0) {
        this.sql.run("INSERT INTO prog_mouvements (discord_id, delta, solde, motif, ref, created_at) VALUES (?, ?, ?, 'depart', ?, ?)", discordId, PIECES_DE_DEPART, PIECES_DE_DEPART, preconId, Date.now());
      }
      const cartes = this.recevoirPrecon(discordId, precon);
      return { rejoue: false, type: "depart", prix: 0, source: preconId, cartes, piecesDoublons: 0, pieces: PIECES_DE_DEPART };
    });
  }

  /** Booster au hasard (`edition` absente : l'édition est tirée par le serveur) ou d'une édition choisie. */
  acheterBooster(discordId: string, opId: string, edition?: string): ResultatAchat {
    return this.operer(discordId, opId, { t: "booster", edition: edition ?? null }, () => {
      this.exigerCompte(discordId);
      const editions = this.data.index.donnees.editions;
      let code: string;
      if (edition) {
        const e = this.data.index.edition(edition);
        if (!e) throw new ErreurProgression(400, "Édition inconnue.");
        code = e.code;
      } else {
        code = editions[alea32() % editions.length]!.code;
      }
      const prix = edition ? PRIX.boosterChoisi : PRIX.boosterAuHasard;
      // Le serveur choisit la graine : jamais le client.
      const tire = tirerBooster(this.data.index, code, alea32());
      const cartes = tire.cartes.map((c) => this.recevoir(discordId, c.nom, c.rarete, c.edition, c.numero, c.exclusivePrecon));
      return this.conclure(discordId, "booster", prix, code, cartes);
    });
  }

  /** Carte précise (édition + numéro de collection), au prix de sa rareté. */
  acheterCarte(discordId: string, opId: string, nom: string, edition: string, numero: string): ResultatAchat {
    return this.operer(discordId, opId, { t: "carte", cle: cleNomCarte(nom), edition: edition.toLowerCase(), numero }, () => {
      this.exigerCompte(discordId);
      if (estTerrainDeBase(nom)) throw new ErreurProgression(400, "Les terrains de base sont gratuits : rien à acheter.");
      const canon = this.nomCanonique(nom);
      const rarete = canon ? this.rareteDe(canon, edition, numero) : null;
      if (!canon || !rarete) throw new ErreurProgression(404, "Cette carte n'est pas en vente (édition ou numéro inconnus).");
      if (this.possede(discordId, canon, edition, numero)) throw new ErreurProgression(409, "Tu possèdes déjà cette carte.");
      const carte = this.recevoir(discordId, canon, rarete, edition, numero);
      return this.conclure(discordId, "carte", PRIX.carte[rarete], `${canon} (${edition.toLowerCase()} ${numero})`, [carte]);
    });
  }

  /** Préconstruit complet ; ses cartes déjà possédées sont converties en pièces. */
  acheterPrecon(discordId: string, opId: string, preconId: string): ResultatAchat {
    return this.operer(discordId, opId, { t: "precon", preconId }, () => {
      this.exigerCompte(discordId);
      const precon = this.preconParId.get(preconId);
      if (!precon) throw new ErreurProgression(404, "Préconstruit inconnu.");
      const cartes = this.recevoirPrecon(discordId, precon);
      if (!cartes.some((c) => c.nouvelle)) throw new ErreurProgression(409, "Tu possèdes déjà toutes les cartes de ce préconstruit.");
      return this.conclure(discordId, "preconstruit", PRIX.preconstruit, preconId, cartes);
    });
  }

  private recevoirPrecon(discordId: string, precon: PreconPourRecherche): CarteObtenue[] {
    return this.cartesDuPrecon(precon).map((c) => this.recevoir(discordId, c.nom, this.rareteDe(c.nom, c.edition, c.numero) ?? RARETE_SANS_EDITION, c.edition, c.numero));
  }

  private exigerCompte(discordId: string): void {
    if (!this.joueur(discordId)) throw new ErreurProgression(409, "Choisis d'abord ton préconstruit de départ.");
  }

  // ───────────── gains de partie ─────────────

  /**
   * Verse les gains d'une partie terminée, au plus une fois par (partie, joueur), et met l'Elo à jour dans la même
   * transaction. Appelé par le serveur, jamais par l'appli.
   */
  verserGains(partie: PartieTerminee): GainVerse[] {
    return this.tx(() => {
      const dejaPaye = (id: string) => this.sql.all<{ n: number }>("SELECT 1 AS n FROM prog_paiements WHERE partie_id = ? AND discord_id = ?", partie.id, id).length > 0;
      const nouveaux = partie.joueurs.filter((e) => !dejaPaye(e.discordId) && this.joueur(e.discordId));
      // Elo d'avant la partie de tous les participants classés : humains à payer et bots (Elo fixe).
      const participants: ParticipantElo[] = nouveaux.map((e) => {
        const x = this.eloDe(e.discordId);
        return { id: e.discordId, elo: x.elo, parties: x.parties, gagnant: e.issue === "victoire", bot: false };
      });
      const gagnants = [...(partie.botsVainqueurs ?? [])];
      (partie.bots ?? []).forEach((niveau, i) => {
        const k = gagnants.indexOf(niveau);
        if (k >= 0) gagnants.splice(k, 1);
        participants.push({ id: `bot:${niveau}:${i}`, elo: eloDuBot(niveau), parties: 0, gagnant: k >= 0, bot: true });
      });
      const apres = calculerElo(participants);
      return partie.joueurs.map((entree): GainVerse => {
        if (dejaPaye(entree.discordId)) {
          const v = this.sql.all<{ avant: number; apres: number; provisoire: number }>("SELECT avant, apres, provisoire FROM prog_elo_parties WHERE partie_id = ? AND discord_id = ?", partie.id, entree.discordId)[0];
          return { discordId: entree.discordId, pieces: 0, deja: true, sansCompte: false, ...(v ? { elo: { avant: v.avant, apres: v.apres, provisoire: v.provisoire === 1 } } : {}) };
        }
        if (!this.joueur(entree.discordId)) return { discordId: entree.discordId, pieces: 0, deja: false, sansCompte: true };
        const moi = participants.find((p) => p.id === entree.discordId)!;
        const ecart = entree.ecartElo ?? (moi.gagnant ? ecartElo(moi, participants) : 0);
        const pieces = calculerGain({ ...entree, ecartElo: ecart }, partie.joueurs.length, partie.bots);
        this.sql.run("INSERT INTO prog_paiements (partie_id, discord_id, pieces, created_at) VALUES (?, ?, ?, ?)", partie.id, entree.discordId, pieces, Date.now());
        if (pieces > 0) this.mouvement(entree.discordId, pieces, `partie-${entree.issue}`, partie.id);
        const nouvelElo = apres.get(entree.discordId) ?? moi.elo;
        const parties = moi.parties + 1;
        this.sql.run(
          "INSERT INTO prog_elo (discord_id, elo, parties, victoires) VALUES (?, ?, ?, ?) ON CONFLICT(discord_id) DO UPDATE SET elo = excluded.elo, parties = excluded.parties, victoires = prog_elo.victoires + ?",
          entree.discordId, nouvelElo, parties, moi.gagnant ? 1 : 0, moi.gagnant ? 1 : 0,
        );
        const provisoire = estProvisoire(parties);
        this.sql.run("INSERT INTO prog_elo_parties (partie_id, discord_id, avant, apres, provisoire) VALUES (?, ?, ?, ?, ?)", partie.id, entree.discordId, moi.elo, nouvelElo, provisoire ? 1 : 0);
        return { discordId: entree.discordId, pieces, deja: false, sansCompte: false, elo: { avant: moi.elo, apres: nouvelElo, provisoire } };
      });
    });
  }
}
