/**
 * Effets de remplacement et de prévention (règles 614, 615, 616).
 *
 * Cadre général : chaque effet qui peut modifier un événement est un `Replacement`. `resolveReplacements`
 * applique les règles 616.1 :
 *  - un effet ne s'applique qu'une fois à un même événement (614.5) ;
 *  - quand plusieurs effets s'appliquent, les remplacements « de soi-même » (614.15) passent d'abord (616.1a), puis ceux qui
 *    changent le contrôleur d'un objet qui arrive (616.1b), puis ceux qui le font arriver en copie (616.1c), puis ceux qui le font
 *    arriver face arrière visible (616.1d), puis n'importe lequel (616.1e) ;
 *  - on recommence avec les effets devenus applicables, jusqu'à ce qu'il n'en reste plus (616.1f, 616.2) ;
 *  - un événement entièrement remplacé n'a pas lieu (614.6) : un effet qui n'a plus rien à remplacer ne fait rien (614.7).
 *
 * C'est le joueur concerné qui choisit l'ordre (616.1). Quand l'ordre change le résultat, `resolveReplacements` lui pose la question :
 * il lève `ReplacementChoiceNeeded`, l'action en cours est abandonnée et mémorisée dans `GameState.replacementChoice`, puis elle est
 * rejouée avec la réponse (le moteur est déterministe : même état, mêmes choix, même résultat). Hors d'une action du moteur
 * (tests, simulation) ou sans joueur désigné, on prend l'ordre le plus favorable au joueur concerné d'après `score`.
 */
import type { ReplacementOption } from "./types.js";

/** Une question à poser au joueur concerné : quel effet appliquer en premier (616.1). */
export class ReplacementChoiceNeeded extends Error {
  constructor(
    public readonly playerId: string,
    /** Ce qui arrive (« Blessures infligées à Ours »). */
    public readonly what: string,
    public readonly options: ReplacementOption[],
    /** L'option la plus favorable au joueur : choix des bots et du chrono. */
    public readonly recommended: string,
    /** `order` : quel effet passe en premier (616.1) ; `choice` : une décision pendant le remplacement (Mox Diamond : défausser un terrain ?). */
    public readonly kind: "order" | "choice" = "order",
    /** Options privées (cartes regardées) : les autres joueurs ne voient ni la question ni les options. */
    public readonly secret = false,
  ) {
    super("Choix de l'ordre des effets de remplacement");
  }
}

let session: { answers: string[]; cursor: number } | null = null;

/** Exécute `fn` en donnant les réponses déjà connues du joueur ; les questions sans réponse lèvent `ReplacementChoiceNeeded`. */
export function runWithReplacementAnswers<T>(answers: string[], fn: () => T): T {
  const previous = session;
  session = { answers, cursor: 0 };
  try {
    return fn();
  } finally {
    session = previous;
  }
}

/** Exécute `fn` (un essai sur une copie de la partie) sans poser de question ni consommer de réponse : l'option recommandée est prise. */
export function sansQuestions<T>(fn: () => T): T {
  const previous = session;
  session = null;
  try {
    return fn();
  } finally {
    session = previous;
  }
}

/**
 * Une décision du joueur pendant un remplacement (« you may discard a land card instead », « sacrifice a Swamp instead ») :
 * la réponse déjà connue, sinon la question est posée (l'action est rejouée avec la réponse, comme pour l'ordre de 616.1).
 * Hors d'une action du moteur, on prend l'option recommandée.
 */
export function askReplacementChoice(playerId: string, what: string, options: ReplacementOption[], recommended: string, secret = false): string {
  if (!session) return recommended;
  const answer = session.answers[session.cursor++];
  const found = options.find((o) => o.id === answer);
  if (!found) throw new ReplacementChoiceNeeded(playerId, what, options, recommended, "choice", secret);
  return found.id;
}

interface ResolveOptions<E> {
  /** Plus il est petit, plus l'événement est favorable au joueur concerné. */
  score?: (e: E) => number;
  /** Ordre voulu (identifiants), s'il est déjà connu. */
  order?: string[];
  /** Le joueur concerné, qui choisit l'ordre ; avec `what`, le texte de la question. */
  chooser?: { playerId: string; what: string };
}

export interface Replacement<E> {
  /** Identifiant stable (permanent source et sorte d'effet), pour le journal et pour le choix du joueur. */
  id: string;
  /** Texte montré au joueur qui choisit l'ordre. */
  label: string;
  /** Remplacement de soi-même (614.15, règle 616.1a) : passe avant les autres. */
  self?: boolean;
  /** Arrivée sur le champ de bataille : change le contrôleur (616.1b), fait arriver en copie (616.1c) ou face arrière visible (616.1d). */
  tier?: "control" | "copy" | "backFace";
  /** L'événement (déjà modifié par d'autres effets) est-il concerné ? */
  applies(event: E): boolean;
  /** L'événement modifié. Sans effet de bord : la simulation des ordres appelle cette fonction. */
  apply(event: E): E;
  /** Effet de bord, appelé une seule fois si l'effet est vraiment appliqué (marqueur posé, bouclier retiré…). Reçoit l'événement avant lui. */
  commit?(before: E): void;
  /** L'effet de bord ne fait que compter (total prévenu) : deux chemins qui ne diffèrent que par lui sont équivalents (#505 : deux The Wanderer). */
  neutralCommit?: boolean;
}

interface ReplacementOutcome<E> {
  event: E;
  /** Les effets appliqués, dans l'ordre. */
  applied: string[];
  /** Plusieurs ordres étaient possibles et donnaient des événements différents : c'est au joueur concerné de choisir (616.1). */
  ambiguous: boolean;
}

const TIER_RANK = { control: 1, copy: 2, backFace: 3 } as const;
/** Rang d'un effet dans les étapes 616.1a à 616.1d (4 : 616.1e, n'importe lequel). */
const rank = (r: Replacement<unknown>): number => (r.self ? 0 : r.tier ? TIER_RANK[r.tier] : 4);

/** Les effets que la règle 616.1a à 616.1e permet de choisir maintenant : ceux de la première étape qui en a. */
export function choosable<E>(candidates: Replacement<E>[]): Replacement<E>[] {
  if (candidates.length === 0) return candidates;
  const first = Math.min(...candidates.map((c) => rank(c as Replacement<unknown>)));
  return candidates.filter((c) => rank(c as Replacement<unknown>) === first);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Tous les événements finals possibles, selon l'ordre choisi (petit nombre d'effets : on énumère). */
function reachable<E>(event: E, all: Replacement<E>[], used: Set<string>): { event: E; used: string[] }[] {
  const options = choosable(all.filter((r) => !used.has(r.id) && r.applies(event)));
  // Seuls les effets qui ont un effet de bord distinguent deux chemins qui donnent le même événement.
  if (options.length === 0) return [{ event, used: all.filter((r) => used.has(r.id) && r.commit && !r.neutralCommit).map((r) => r.id).sort() }];
  return options.flatMap((r) => reachable(r.apply(event), all, new Set([...used, r.id])));
}

/**
 * Applique les effets selon 616.1. `score` : plus il est petit, plus l'événement final est favorable au joueur
 * concerné (par exemple le nombre de blessures qu'il reçoit) ; il sert à choisir l'ordre tant qu'il n'est pas demandé au joueur.
 * `order` : ordre voulu par le joueur (identifiants), quand il a choisi.
 */
export function resolveReplacements<E>(event: E, all: Replacement<E>[], opts: ResolveOptions<E> = {}): ReplacementOutcome<E> {
  const score = opts.score ?? (() => 0);
  const order = opts.order ?? [];
  const used = new Set<string>();
  const applied: string[] = [];
  let ambiguous = false;
  let current = event;
  const commits: (() => void)[] = [];
  for (;;) {
    const options = choosable(all.filter((r) => !used.has(r.id) && r.applies(current)));
    if (options.length === 0) break;
    let pick = options[0]!;
    if (options.length > 1) {
      const finals = options.map((r) => reachable(r.apply(current), all, new Set([...used, r.id])));
      // Même événement final, mais pas les mêmes effets consommés (bouclier ou régénération) : c'est aussi un vrai choix.
      const flat = finals.flat();
      const stepAmbiguous = !flat.every((f) => same(f, flat[0]));
      if (stepAmbiguous) ambiguous = true;
      // L'option la plus favorable au joueur concerné.
      let best = Infinity;
      options.forEach((r, i) => {
        const s = Math.min(...finals[i]!.map((f) => score(f.event)));
        if (s < best) {
          best = s;
          pick = r;
        }
      });
      const wanted = options.find((r) => order.includes(r.id));
      if (wanted) pick = wanted;
      else if (stepAmbiguous && opts.chooser && session) {
        // 616.1 : c'est au joueur concerné de choisir ; sans réponse connue, on lui pose la question.
        const answer = session.answers[session.cursor++];
        const chosen = options.find((r) => r.id === answer);
        if (!chosen) throw new ReplacementChoiceNeeded(opts.chooser.playerId, opts.chooser.what, options.map((r) => ({ id: r.id, label: r.label })), pick.id);
        pick = chosen;
      }
    }
    const before = current;
    current = pick.apply(current);
    used.add(pick.id);
    applied.push(pick.id);
    if (pick.commit) commits.push(() => pick.commit!(before));
  }
  for (const c of commits) c();
  return { event: current, applied, ambiguous };
}
