import {
  parseDeckList,
  resolveDeck,
  ScryfallClient,
  type CardData,
  type LocalizedCard,
  type SharedTranslations,
} from "@magic-trims/core";
import type { CatalogCard, CentralStore } from "@magic-trims/central";
import type { Journal } from "./journal.js";
import type { ListePrecons } from "./precons.js";

/**
 * Tâche de fond des traductions (`docs/serveur-maison.md`) : tant que le serveur tourne,
 * même sans partie, elle
 *  1. ajoute au catalogue les cartes des decks partagés et importés (décks modifiés depuis son dernier passage) ;
 *  2. résout chez Scryfall les cartes des préconstruits livrés avec l'image, un deck à la fois ;
 *  3. cherche chez Scryfall les traductions manquantes (15 cartes par lot) pour chaque langue suivie.
 * Elle respecte les quotas de Scryfall (voir `scryfallDeFond`), et reprend où elle s'était arrêtée après un
 * redémarrage (tout est dans la base). Une panne de Scryfall l'espace (attente croissante), sans rien perdre.
 */

/** Ce que la tâche demande à Scryfall (remplaçable dans les tests). */
export interface SourceCartes {
  /** Lignes de deck (« 1 Sol Ring (c21) 263 ») → cartes trouvées. */
  resoudre(lignes: string[]): Promise<CardData[]>;
  localiser(cartes: CatalogCard[], langue: string): Promise<Map<string, LocalizedCard | null>>;
}

/**
 * Client Scryfall de la tâche de fond : une requête à la fois, au moins 600 ms entre deux (≈ 1,7 requête
 * par seconde, sous les 2 par seconde de `/cards/search`, plus strict que les 10 par seconde des autres
 * routes), `User-Agent` et `Accept` envoyés, attente du `Retry-After` après un 429.
 */
export function scryfallDeFond(version: string, fetchFn?: typeof fetch): SourceCartes {
  const client = new ScryfallClient({
    userAgent: `MagicTrimsServeur/${version}`,
    delayMs: 600,
    ...(fetchFn ? { fetch: fetchFn } : {}),
  });
  return {
    async resoudre(lignes) {
      const entries = lignes.map((l) => parseDeckList(l).mainboard[0]).filter((e) => e !== undefined);
      const { deck } = await resolveDeck({ commanders: entries, mainboard: [], other: [], errors: [] }, client);
      return deck.commanders;
    },
    localiser: (cartes, langue) => client.localize(cartes, langue),
  };
}

export interface TraductionsOptions {
  store: CentralStore;
  source: SourceCartes;
  log: Journal;
  /** Langues suivies d'office (les langues demandées par les applis s'y ajoutent). */
  langues: string[];
  precons?: ListePrecons;
  /** Cartes par recherche (15 : la requête reste courte). */
  lot?: number;
  /** Attente quand il n'y a rien à faire (10 min par défaut). */
  reposMs?: number;
  /** Une carte « sans traduction » est cherchée à nouveau après ce délai (30 jours par défaut). */
  reverifierApresMs?: number;
  /** Horloge (tests). */
  maintenant?: () => number;
}

/** Refus définitif de Scryfall (400, 404, 422… sauf 429 « trop de requêtes ») : réessayer ne servirait à rien. */
function refusDefinitif(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 429;
}

/**
 * Cherche un lot. Si Scryfall refuse la requête pour de bon (une carte à l'identifiant ou au numéro
 * inhabituel suffit à faire refuser tout le lot), on cherche les cartes une par une : celle qui est refusée
 * est notée « sans traduction » (revérifiée après le délai) au lieu de bloquer la tâche à jamais sur le même lot.
 * Les autres erreurs (réseau, 5xx, 429) remontent : la tâche attend puis réessaie.
 */
async function localiserSansBloquer(
  source: SourceCartes,
  cartes: CatalogCard[],
  langue: string,
  log: Journal,
): Promise<Map<string, LocalizedCard | null>> {
  try {
    return await source.localiser(cartes, langue);
  } catch (err) {
    if (!refusDefinitif(err)) throw err;
    log("attention", "Traductions : lot refusé par Scryfall, recherche carte par carte", { erreur: (err as Error).message, cartes: cartes.length });
  }
  const resultat = new Map<string, LocalizedCard | null>();
  for (const carte of cartes) {
    try {
      for (const [id, valeur] of await source.localiser([carte], langue)) resultat.set(id, valeur);
    } catch (err) {
      if (!refusDefinitif(err)) throw err;
      log("attention", "Traductions : carte refusée par Scryfall, ignorée", { carte: carte.id, edition: carte.set, numero: carte.collectorNumber, erreur: (err as Error).message });
      resultat.set(carte.id, null);
    }
  }
  return resultat;
}

export interface EtatTraductions {
  /** La tâche de fond tourne. */
  actif: boolean;
  /** Plus rien à chercher pour l'instant (elle se réveille toutes les quelques minutes). */
  enRepos: boolean;
  /** Préconstruits ajoutés au catalogue (null : liste non fournie). */
  precons: { faits: number; total: number } | null;
  langues: { langue: string; catalog: number; translated: number; none: number; pending: number }[];
  lots: number;
  dernierLotLe: number | null;
  prochainEssaiLe: number | null;
  echecsDeSuite: number;
  derniereErreur: { message: string; le: number } | null;
}

export type Etape = "travail" | "repos";

// « v2 » : repasse une fois sur les decks déjà vus pour renseigner le nom anglais des cartes du catalogue
// ajoutées avant la colonne `name` (affichées « (nom inconnu) » dans la liste des impressions manquantes).
const META_DECKS = "traductions_decks_vus_v2";
const META_PRECONS = "traductions_precons";
/** Ajouté à la signature des préconstruits : même raison que `META_DECKS` (noms anglais à compléter). */
const VERSION_NOMS = "#noms2";
const JOUR_MS = 86_400_000;

export class TraductionsDeFond {
  private readonly lot: number;
  private readonly reposMs: number;
  private readonly reverifierApresMs: number;
  private readonly maintenant: () => number;
  private arret = false;
  private reveil: (() => void) | null = null;
  private boucle: Promise<void> | null = null;
  private echecs = 0;
  private lots = 0;
  private derniereErreur: { message: string; le: number } | null = null;
  private dernierLotLe: number | null = null;
  private prochainEssaiLe: number | null = null;
  private enAttente = false;

  constructor(private readonly o: TraductionsOptions) {
    this.lot = o.lot ?? 15;
    this.reposMs = o.reposMs ?? 10 * 60_000;
    this.reverifierApresMs = o.reverifierApresMs ?? 30 * JOUR_MS;
    this.maintenant = o.maintenant ?? Date.now;
  }

  /** Langues suivies : celles du réglage, plus celles demandées par les applis. */
  langues(): string[] {
    return [...new Set([...this.o.langues, ...this.o.store.requestedCardLangs()])].filter((l) => l !== "en");
  }

  /** Démarre la boucle (une seule). */
  demarrer(): void {
    if (this.boucle) return;
    this.o.log("info", "Tâche de fond des traductions démarrée", { langues: this.langues().join(",") || "aucune" });
    this.boucle = this.boucler();
  }

  async arreter(): Promise<void> {
    this.arret = true;
    this.reveil?.();
    await this.boucle;
  }

  private async boucler(): Promise<void> {
    while (!this.arret) {
      let attente = 0;
      try {
        const etape = await this.etape();
        this.echecs = 0;
        this.derniereErreur = null;
        this.enAttente = etape === "repos";
        if (etape === "repos") attente = this.reposMs;
      } catch (err) {
        this.echecs++;
        this.derniereErreur = { message: (err as Error)?.message ?? String(err), le: this.maintenant() };
        // 30 s, 1 min, 2 min… jusqu'à 15 min : Scryfall ou le réseau est en panne, on ne l'insiste pas.
        attente = Math.min(15 * 60_000, 30_000 * 2 ** Math.min(this.echecs - 1, 5));
        this.o.log("attention", "Traductions : Scryfall n'a pas répondu, nouvel essai plus tard", {
          erreur: (err as Error)?.message ?? String(err),
          attenteS: Math.round(attente / 1000),
        });
      }
      if (attente > 0 && !this.arret) {
        this.prochainEssaiLe = this.maintenant() + attente;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, attente);
          timer.unref();
          this.reveil = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        this.reveil = null;
        this.prochainEssaiLe = null;
      }
    }
  }

  /** Avancement pour la page d'administration : par langue suivie, préconstruits, dernière erreur. */
  etat(): EtatTraductions {
    const { store } = this.o;
    const precons = this.o.precons;
    let preconsEtat: EtatTraductions["precons"] = null;
    if (precons) {
      const [signature, indexBrut] = (store.getMeta(META_PRECONS) ?? "").split("|");
      preconsEtat = { faits: signature === precons.signature + VERSION_NOMS ? Math.min(Number(indexBrut ?? 0), precons.decks.length) : 0, total: precons.decks.length };
    }
    return {
      actif: this.boucle !== null && !this.arret,
      enRepos: this.enAttente,
      precons: preconsEtat,
      langues: this.langues().map((langue) => ({ langue, ...store.translations.stats(langue) })),
      lots: this.lots,
      dernierLotLe: this.dernierLotLe,
      prochainEssaiLe: this.prochainEssaiLe,
      echecsDeSuite: this.echecs,
      derniereErreur: this.derniereErreur,
    };
  }

  /** Une unité de travail (testable seule) : `travail` s'il y en a probablement encore, `repos` sinon. */
  async etape(): Promise<Etape> {
    const { store, source, log } = this.o;
    const t = store.translations;
    const now = this.maintenant();

    // 1. Decks partagés et importés modifiés depuis le dernier passage.
    const depuis = Number(store.getMeta(META_DECKS) ?? 0);
    const scan = t.scanDecks(depuis, now);
    if (scan.scanned > 0) store.setMeta(META_DECKS, String(now));
    if (scan.added > 0) log("info", "Traductions : cartes de decks ajoutées au catalogue", { cartes: scan.added, decks: scan.scanned });

    // 2. Préconstruits : un deck par étape, la position est gardée pour reprendre après un redémarrage.
    const precons = this.o.precons;
    if (precons) {
      const [signature, indexBrut] = (store.getMeta(META_PRECONS) ?? "").split("|");
      const index = signature === precons.signature + VERSION_NOMS ? Number(indexBrut ?? 0) : 0;
      if (index < precons.decks.length) {
        const deck = precons.decks[index]!;
        const cartes = await source.resoudre(deck.lines);
        const ajoutees = t.addToCatalog(
          cartes.map((c) => ({ id: c.id, oracleId: c.oracleId, set: c.set, collectorNumber: c.collectorNumber, name: c.name })),
          "precon",
          now,
        );
        store.setMeta(META_PRECONS, `${precons.signature}${VERSION_NOMS}|${index + 1}`);
        if (index + 1 === precons.decks.length) log("info", "Traductions : préconstruits ajoutés au catalogue", { decks: precons.decks.length });
        else if (ajoutees > 0 && (index + 1) % 20 === 0) log("info", "Traductions : préconstruits en cours", { decks: `${index + 1}/${precons.decks.length}` });
        return "travail";
      }
    }

    // 3. Traductions manquantes, une langue après l'autre.
    for (const langue of this.langues()) {
      const aChercher = t.toFetch(langue, now - this.reverifierApresMs, this.lot);
      if (aChercher.length === 0) continue;
      const trouvees = await localiserSansBloquer(source, aChercher, langue, this.o.log);
      const lot: SharedTranslations = {};
      // Une carte que Scryfall ne renvoie pas du tout reste à chercher (elle n'est pas enregistrée).
      for (const c of aChercher) {
        const v = trouvees.get(c.id);
        if (v !== undefined) lot[c.id] = v;
      }
      t.save(langue, lot, "scryfall", now);
      this.lots++;
      this.dernierLotLe = now;
      if (this.lots % 20 === 0) {
        const s = t.stats(langue);
        log("info", "Traductions en cours", { langue, traduites: s.translated, sansVersion: s.none, restantes: s.pending });
      }
      return "travail";
    }
    return "repos";
  }
}
