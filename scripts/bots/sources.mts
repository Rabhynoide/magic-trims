// Sources de decks du benchmark de bots (benchmark.mts) : préconstruits, decks importés dans l'appli, decks partagés du groupe.
// Aucun secret en argument de commande (npm / cmd.exe abîment les caractères spéciaux) :
//  - decks importés et connexion au groupe : fichier `miroir-benchmark.json` que l'appli écrit dans son dossier de données ;
//  - ou variables d'environnement MAGIC_TRIMS_CENTRAL_URL / MAGIC_TRIMS_CENTRAL_TOKEN pour la connexion.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { CentralClient, type ResolvedDeck, type SimDeck } from "../../packages/core/src/index.ts";

/** Nom du fichier miroir écrit par l'appli ; l'ancien nom (avant le renommage « campagne » → « benchmark ») reste lu. */
const NOMS_MIROIR = ["miroir-benchmark.json", "miroir-campagne.json"];

const SOURCES = ["precons", "importes", "communaute"] as const;
export type Source = (typeof SOURCES)[number];
export const LIBELLE_SOURCE: Record<Source, string> = { precons: "préconstruit", importes: "importé", communaute: "communauté" };

/** Décode `--sources precons,importes,communaute` (accents et casse tolérés) ; absent : toutes les sources. */
export function lireSources(valeur: string | undefined): Source[] {
  if (!valeur) return [...SOURCES];
  const alias: Record<string, Source> = { precons: "precons", precon: "precons", preconstruits: "precons", importes: "importes", importe: "importes", communaute: "communaute", communautes: "communaute" };
  return valeur.split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    const k = alias[s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()];
    if (!k) throw new Error(`--sources : « ${s} » inconnu (precons, importes, communaute).`);
    return k;
  });
}

export interface MiroirAppli {
  decks: { id: string; name: string; deck: ResolvedDeck; preconId?: string }[];
  central: { url: string; token: string; groupe?: string } | null;
}

/** Dossiers de données possibles de l'appli (installée : « Magic Trims » ; lancée par npm : nom du paquet). */
function candidatsMiroir(): string[] {
  const bases = [process.env.APPDATA, join(homedir(), "AppData", "Roaming"), join(homedir(), "Library", "Application Support"), join(homedir(), ".config")].filter((b): b is string => !!b && existsSync(b));
  const out: string[] = [];
  for (const b of bases) {
    for (const d of ["Magic Trims", "magic-trims", "@magic-trims/app", "app"]) for (const nom of NOMS_MIROIR) out.push(join(b, d, nom));
    try { for (const d of readdirSync(b)) if (/magic.?trims/i.test(d)) for (const nom of NOMS_MIROIR) out.push(join(b, d, nom)); } catch { /* dossier illisible */ }
  }
  return [...new Set(out)];
}

function trouverMiroir(explicite?: string): string | undefined {
  if (explicite) return explicite;
  return candidatsMiroir().find((f) => existsSync(f));
}

function lireMiroir(fichier: string): MiroirAppli {
  const m = JSON.parse(readFileSync(fichier, "utf8")) as Partial<MiroirAppli>;
  return { decks: Array.isArray(m.decks) ? m.decks : [], central: m.central ?? null };
}

/** Un deck complet (commandant + 99 cartes) ; les autres (brouillons) ne se jouent pas. */
const jouable = (d: ResolvedDeck): boolean => d.commanders.length >= 1 && d.cards.reduce((n, c) => n + c.quantity, 0) + d.commanders.length >= 100;

export const signature = (d: ResolvedDeck): string => [...d.commanders.map((c) => c.name), "|", ...d.cards.flatMap((c) => Array<string>(c.quantity).fill(c.card.name))].sort().join("/");

export interface Charge { decks: (SimDeck & { source: Source })[]; ecartes: { name: string; raison: string }[]; notes: string[] }

/**
 * Decks importés et communautaires (déjà résolus par l'appli : pas besoin du bulk Oracle). Un serveur injoignable ou
 * un fichier absent n'arrête rien : la note le dit et le benchmark continue avec le reste.
 */
export async function chargerSources(sources: Source[], opts: { miroir?: string; precons?: Set<string>; dejaRetenus?: ResolvedDeck[] }): Promise<Charge> {
  const r: Charge = { decks: [], ecartes: [], notes: [] };
  const veutImportes = sources.includes("importes"), veutComm = sources.includes("communaute");
  if (!veutImportes && !veutComm) return r;
  const fichier = trouverMiroir(opts.miroir);
  let miroir: MiroirAppli | undefined;
  if (fichier && existsSync(fichier)) {
    try { miroir = lireMiroir(fichier); } catch (e) { r.notes.push(`Fichier ${fichier} illisible (${e instanceof Error ? e.message : e}).`); }
  }
  if (veutImportes) {
    if (!miroir) r.notes.push("Decks importés : fichier miroir-benchmark.json introuvable. Lance une fois la dernière version de l'appli (il s'écrit dans son dossier de données), ou donne --miroir CHEMIN.");
    else {
      for (const d of miroir.decks) {
        if (d.preconId) continue; // préconstruit ajouté à « Mes decks » : déjà dans la source precons
        if (!jouable(d.deck)) { r.ecartes.push({ name: d.name, raison: "deck importé incomplet (moins de 100 cartes)" }); continue; }
        r.decks.push({ name: d.name, deck: d.deck, source: "importes" });
      }
      r.notes.push(`Decks importés : ${miroir.decks.filter((d) => !d.preconId).length} lus dans ${fichier}.`);
    }
  }
  if (veutComm) {
    const url = process.env.MAGIC_TRIMS_CENTRAL_URL ?? miroir?.central?.url;
    const token = process.env.MAGIC_TRIMS_CENTRAL_TOKEN ?? miroir?.central?.token;
    if (!url || !token) r.notes.push("Decks de la communauté : pas de connexion au groupe (connecte-toi dans l'appli, ou définis MAGIC_TRIMS_CENTRAL_URL et MAGIC_TRIMS_CENTRAL_TOKEN). Source ignorée.");
    else {
      try {
        const partages = await new CentralClient({ url, token, timeoutMs: 30_000 }).listDecks();
        for (const d of partages) {
          const name = `${d.name} (${d.owner.name})`;
          if (!jouable(d.deck)) { r.ecartes.push({ name, raison: "deck partagé incomplet (moins de 100 cartes)" }); continue; }
          r.decks.push({ name, deck: d.deck, source: "communaute" });
        }
        r.notes.push(`Decks de la communauté : ${partages.length} téléchargés depuis le serveur central.`);
      } catch (e) {
        r.notes.push(`Decks de la communauté : serveur central injoignable ou refusé (${e instanceof Error ? e.message : e}). Benchmark poursuivi sans eux.`);
      }
    }
  }
  // Doublons : même liste de cartes qu'un deck déjà retenu (importé puis partagé, copie d'un préconstruit…).
  const vus = new Set<string>((opts.dejaRetenus ?? []).map(signature));
  r.decks = r.decks.filter((d) => {
    const s = signature(d.deck);
    if (vus.has(s)) { r.ecartes.push({ name: d.name, raison: "doublon d'un autre deck de la sélection" }); return false; }
    vus.add(s);
    return true;
  });
  // Noms uniques (les rapports et la reprise s'appuient sur le nom).
  const pris = new Set(opts.precons ?? []);
  for (const d of r.decks) {
    let n = d.name, i = 2;
    while (pris.has(n)) n = `${d.name} [${LIBELLE_SOURCE[d.source]}${i > 2 ? ` ${i}` : ""}]`, i++;
    d.name = n; pris.add(n);
  }
  return r;
}
