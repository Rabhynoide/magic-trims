import type { Journal } from "./journal.js";
import type { TableInfo } from "./tables.js";

/**
 * Mises à jour du serveur après les parties (lot 6 des parties en ligne, docs/serveur-maison.md).
 *
 * 1. Le serveur demande régulièrement au registre d'images (GHCR) la plus haute version `0.1.<n>` publiée.
 * 2. Plus récente que la sienne (et mode automatique) : « mise à jour en attente ». Plus de nouvelle table
 *    (`creationBloquee`), mais les parties en cours continuent.
 * 3. Plus aucune partie en cours : il demande à Watchtower (conteneur voisin, API HTTP à jeton, jamais
 *    exposée sur internet) de tirer la nouvelle image et de recréer son conteneur. Watchtower l'arrête
 *    par `docker stop` (SIGTERM) : les tables sont sauvegardées et la base fermée proprement.
 *
 * La page d'administration (`admin.ts`) appelle les mêmes fonctions : rechercher, attendre la fin des parties,
 * mettre à jour tout de suite, annuler l'attente.
 */

/** Plus haute version publiée de l'image, ou `null` si le registre n'en a aucune au format `0.1.<n>`. */
export interface SourceVersions {
  derniere(): Promise<string | null>;
}

/** Fait tirer la nouvelle image et redémarrer le conteneur du serveur (Watchtower). */
export interface Declencheur {
  lancer(): Promise<void>;
}

const VERSION = /^\d+\.\d+\.\d+$/;

/** Compare deux versions `a.b.c` (négatif si `a` est plus ancienne). Une version mal formée (« dev ») vaut moins que tout. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (VERSION.test(v) ? v.split(".").map(Number) : [-1, -1, -1]);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return 0;
}

/**
 * Versions publiées sur le registre GHCR (API Docker Registry v2). Jeton GitHub (`read:packages`) nécessaire
 * tant que le paquet est privé ; sans jeton, accès anonyme (paquet public).
 */
export function registreGhcr(options: { image: string; jeton?: string; utilisateur?: string; fetch?: typeof fetch }): SourceVersions {
  const f = options.fetch ?? fetch;
  const match = /^([^/]+)\/(.+)$/.exec(options.image.replace(/:[^/]*$/, ""));
  if (!match) throw new Error(`Nom d'image invalide : ${options.image}`);
  const [, hote, depot] = match as unknown as [string, string, string];
  return {
    async derniere() {
      const auth: Record<string, string> = options.jeton ? { Authorization: `Basic ${Buffer.from(`${options.utilisateur ?? "magic-trims"}:${options.jeton}`).toString("base64")}` } : {};
      const reponseJeton = await f(`https://${hote}/token?service=${hote}&scope=${encodeURIComponent(`repository:${depot}:pull`)}`, {
        headers: auth,
        signal: AbortSignal.timeout(15_000),
      });
      if (!reponseJeton.ok) {
        throw new Error(
          reponseJeton.status === 401 || reponseJeton.status === 403
            ? "registre : accès refusé (jeton GitHub absent, faux ou sans le droit read:packages)"
            : `registre : réponse ${reponseJeton.status} à la demande de jeton`,
        );
      }
      const { token } = (await reponseJeton.json()) as { token?: string };
      if (!token) throw new Error("registre : pas de jeton dans la réponse");
      let url: string | null = `https://${hote}/v2/${depot}/tags/list?n=1000`;
      let meilleure: string | null = null;
      for (let page = 0; url && page < 20; page++) {
        const r: Response = await f(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 || r.status === 404 ? `registre : image ${options.image} introuvable ou accès refusé (${r.status})` : `registre : réponse ${r.status}`);
        const { tags } = (await r.json()) as { tags?: string[] | null };
        for (const t of tags ?? []) if (VERSION.test(t) && (meilleure === null || compareVersions(t, meilleure) > 0)) meilleure = t;
        const suivante = /<([^>]+)>;\s*rel="next"/.exec(r.headers.get("link") ?? "")?.[1];
        url = suivante ? new URL(suivante, `https://${hote}`).toString() : null;
      }
      return meilleure;
    },
  };
}

/**
 * Watchtower en mode API HTTP (`--http-api-update`) : `POST /v1/update?image=…&async=true` avec le jeton.
 * Le fork `nickfedor/watchtower` n'accepte que `POST` (un `GET` répond 405) ; `async=true` le fait répondre
 * 202 tout de suite au lieu de garder la requête ouverte pendant le téléchargement de l'image. Il arrête
 * ensuite ce conteneur pour le recréer (l'ancien `containrrr/watchtower` accepte aussi `POST` et ignore `async`).
 */
export function watchtower(options: { url: string; jeton: string; image: string; fetch?: typeof fetch; timeoutMs?: number }): Declencheur {
  const f = options.fetch ?? fetch;
  return {
    async lancer() {
      const url = `${options.url.replace(/\/+$/, "")}/v1/update?image=${encodeURIComponent(options.image.replace(/:[^/]*$/, ""))}&async=true`;
      const r = await f(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${options.jeton}` },
        signal: AbortSignal.timeout(options.timeoutMs ?? 15 * 60_000),
      }).catch((err: unknown) => {
        throw new Error(`Watchtower injoignable à ${options.url} (${(err as Error)?.message ?? err}) : conteneur arrêté, ou pas dans le même réseau Docker ?`);
      });
      if (r.status === 401 || r.status === 403) throw new Error("Watchtower refuse le jeton (MAGIC_TRIMS_WATCHTOWER_JETON ≠ WATCHTOWER_HTTP_API_TOKEN)");
      if (r.status === 429) throw new Error("Watchtower fait déjà une mise à jour (429) : réessaie dans quelques minutes");
      if (!r.ok) throw new Error(`Watchtower : réponse ${r.status}`);
      await r.text().catch(() => "");
    },
  };
}

export interface EtatMiseAJour {
  versionActuelle: string;
  /** Plus haute version publiée lors de la dernière recherche réussie. */
  versionDisponible: string | null;
  /** Vrai si `versionDisponible` est plus récente que la version en ligne. */
  nouvelle: boolean;
  verifieeLe: number | null;
  erreurVerification: string | null;
  /** Mise à jour en attente de la fin des parties (plus de nouvelle table). */
  attente: { depuis: number; origine: "auto" | "admin" } | null;
  /** Mise à jour demandée à Watchtower (le conteneur va redémarrer). */
  lancee: { le: number; force: boolean } | null;
  derniereErreur: string | null;
  /** Parties qui retiennent la mise à jour. */
  partiesEnCours: number;
  auto: boolean;
  intervalleMin: number;
  /** Watchtower configuré : sans lui, le serveur ne peut que signaler les nouvelles versions. */
  declencheur: boolean;
  /** Registre configuré. */
  source: boolean;
}

export interface MiseAJourOptions {
  version: string;
  source?: SourceVersions | undefined;
  declencheur?: Declencheur | undefined;
  /** Tables du serveur (`TableManager.list`). */
  tables: () => TableInfo[];
  log: Journal;
  /** Mise à jour lancée seule après les parties dès qu'une nouvelle version est vue (vrai par défaut). */
  auto?: boolean;
  /** Entre deux recherches (1 h par défaut ; 0 = jamais seul, seulement depuis la page d'administration). */
  intervalleMs?: number;
  /** Première recherche après le démarrage (2 min par défaut : laisser le serveur s'installer). */
  premierDelaiMs?: number;
  /** Fréquence à laquelle les tables sont regardées pendant l'attente (15 s par défaut). */
  examenMs?: number;
  /** Watchtower a répondu mais le serveur tourne encore après ce délai : la mise à jour n'a pas eu lieu (5 min). */
  delaiRedemarrageMs?: number;
  now?: () => number;
}

/** Une table retient la mise à jour si une partie y est commencée et non finie, ou si des joueurs attendent au salon. */
export function partieEnCours(t: TableInfo): boolean {
  return !t.finished && (t.started || t.connected > 0);
}

export class MiseAJour {
  private versionDisponible: string | null = null;
  private verifieeLe: number | null = null;
  private erreurVerification: string | null = null;
  private attente: EtatMiseAJour["attente"] = null;
  private lancee: EtatMiseAJour["lancee"] = null;
  private derniereErreur: string | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private examen: ReturnType<typeof setInterval> | null = null;
  private verification: Promise<void> | null = null;
  private arrete = false;
  private readonly now: () => number;

  constructor(private readonly options: MiseAJourOptions) {
    this.now = options.now ?? Date.now;
  }

  private get auto(): boolean {
    return this.options.auto ?? true;
  }

  private get intervalleMs(): number {
    return this.options.intervalleMs ?? 3_600_000;
  }

  /** Recherches périodiques (si un registre est configuré). */
  demarrer(): void {
    if (!this.options.source || this.intervalleMs <= 0) return;
    const premier = setTimeout(() => {
      void this.verifier();
      const periodique = setInterval(() => void this.verifier(), this.intervalleMs);
      periodique.unref?.();
      this.timers.push(periodique);
    }, this.options.premierDelaiMs ?? 120_000);
    premier.unref?.();
    this.timers.push(premier);
  }

  arreter(): void {
    this.arrete = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.stopExamen();
  }

  /** Message à rendre à qui veut ouvrir une table, ou `null` si c'est permis. */
  get creationBloquee(): string | null {
    if (this.lancee) return "Le serveur redémarre pour une mise à jour : réessaie dans une minute.";
    if (this.attente) return "Le serveur se met à jour après les parties en cours : pas de nouvelle table pour l'instant. Réessaie dans un moment.";
    return null;
  }

  /** Vrai une fois la mise à jour lancée : plus personne n'entre à une table (le conteneur va s'arrêter). */
  get entreeBloquee(): boolean {
    return this.lancee !== null;
  }

  etat(): EtatMiseAJour {
    return {
      versionActuelle: this.options.version,
      versionDisponible: this.versionDisponible,
      nouvelle: this.estNouvelle(),
      verifieeLe: this.verifieeLe,
      erreurVerification: this.erreurVerification,
      attente: this.attente,
      lancee: this.lancee,
      derniereErreur: this.derniereErreur,
      partiesEnCours: this.options.tables().filter(partieEnCours).length,
      auto: this.auto,
      intervalleMin: Math.round(this.intervalleMs / 60_000),
      declencheur: !!this.options.declencheur,
      source: !!this.options.source,
    };
  }

  /** Demande la dernière version au registre. En mode automatique, une version plus récente met la mise à jour en attente. */
  verifier(): Promise<void> {
    const source = this.options.source;
    if (!source) {
      this.erreurVerification = "Registre non configuré.";
      return Promise.resolve();
    }
    this.verification ??= (async () => {
      try {
        this.versionDisponible = await source.derniere();
        this.verifieeLe = this.now();
        this.erreurVerification = null;
        if (this.estNouvelle()) {
          this.options.log("info", "Nouvelle version du serveur disponible", { actuelle: this.options.version, disponible: this.versionDisponible });
          if (this.auto && this.options.declencheur && !this.attente && !this.lancee) this.attendreFinParties("auto");
        }
      } catch (err) {
        this.erreurVerification = (err as Error).message;
        this.verifieeLe = this.now();
        this.options.log("attention", "Recherche de mise à jour impossible", { erreur: this.erreurVerification });
      } finally {
        this.verification = null;
      }
    })();
    return this.verification;
  }

  /** Plus de nouvelle table ; la mise à jour part dès qu'il n'y a plus de partie en cours. */
  attendreFinParties(origine: "auto" | "admin"): void {
    if (!this.options.declencheur) throw new Error("Watchtower n'est pas configuré (MAGIC_TRIMS_WATCHTOWER_URL et MAGIC_TRIMS_WATCHTOWER_JETON).");
    if (this.lancee) return;
    if (!this.attente) {
      this.attente = { depuis: this.now(), origine };
      this.derniereErreur = null;
      this.options.log("info", "Mise à jour en attente de la fin des parties", { origine, parties: this.etat().partiesEnCours });
    }
    this.examiner();
    if (this.attente && !this.examen) {
      this.examen = setInterval(() => this.examiner(), this.options.examenMs ?? 15_000);
      this.examen.unref?.();
    }
  }

  /** Lève l'attente : les tables peuvent de nouveau être ouvertes. Sans effet une fois la mise à jour lancée. */
  annuler(): void {
    if (this.lancee || !this.attente) return;
    this.attente = null;
    this.stopExamen();
    this.options.log("info", "Mise à jour en attente annulée");
  }

  /** Mise à jour tout de suite, même avec des parties en cours (elles sont sauvegardées ; perdues si le moteur change). */
  maintenant(): void {
    if (!this.options.declencheur) throw new Error("Watchtower n'est pas configuré (MAGIC_TRIMS_WATCHTOWER_URL et MAGIC_TRIMS_WATCHTOWER_JETON).");
    if (this.lancee) return;
    this.lancer(true);
  }

  /** Regarde les tables pendant l'attente : plus de partie en cours, on lance. */
  examiner(): void {
    if (!this.attente || this.lancee || this.arrete) return;
    if (this.options.tables().some(partieEnCours)) return;
    this.lancer(false);
  }

  // -------------------------------------------------------------------------

  private estNouvelle(): boolean {
    return this.versionDisponible !== null && VERSION.test(this.options.version) && compareVersions(this.versionDisponible, this.options.version) > 0;
  }

  private stopExamen(): void {
    if (this.examen) clearInterval(this.examen);
    this.examen = null;
  }

  private lancer(force: boolean): void {
    const declencheur = this.options.declencheur!;
    this.stopExamen();
    this.lancee = { le: this.now(), force };
    this.derniereErreur = null;
    const parties = this.options.tables().filter(partieEnCours).length;
    this.options.log(force && parties ? "attention" : "info", "Mise à jour lancée : Watchtower va tirer l'image et redémarrer le serveur", {
      force,
      parties,
      disponible: this.versionDisponible,
    });
    const echec = (message: string) => {
      if (this.arrete) return;
      this.lancee = null;
      this.attente = null;
      this.derniereErreur = message;
      this.options.log("erreur", "Mise à jour non faite", { erreur: message });
    };
    declencheur.lancer().then(
      () => {
        // Watchtower a répondu et le serveur tourne encore : il est peut-être en train de nous arrêter, ou il
        // n'a rien trouvé de plus récent. Passé le délai, la mise à jour est considérée comme non faite.
        const t = setTimeout(
          () => echec("Watchtower a répondu mais le serveur n'a pas redémarré (image déjà à jour, ou conteneur sans l'étiquette com.centurylinklabs.watchtower.enable=true ?)."),
          this.options.delaiRedemarrageMs ?? 300_000,
        );
        t.unref?.();
        this.timers.push(t);
      },
      (err: unknown) => echec((err as Error)?.message ?? String(err)),
    );
  }
}
