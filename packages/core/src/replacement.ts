/**
 * Effets de remplacement et de prévention (règles 614, 615, 616).
 *
 * Cadre général : chaque effet qui peut modifier un événement est un `Replacement`. `resolveReplacements`
 * applique les règles 616.1 :
 *  - un effet ne s'applique qu'une fois à un même événement (614.5) ;
 *  - quand plusieurs effets s'appliquent, les remplacements « de soi-même » (614.15) passent d'abord (616.1a), puis
 *    n'importe lequel (616.1e) ;
 *  - on recommence avec les effets devenus applicables, jusqu'à ce qu'il n'en reste plus (616.1f, 616.2) ;
 *  - un événement entièrement remplacé n'a pas lieu (614.6) : un effet qui n'a plus rien à remplacer ne fait rien (614.7).
 *
 * C'est le joueur concerné qui choisit l'ordre (616.1). Tant que le choix n'est pas posé au joueur, `resolveReplacements`
 * signale l'ambiguïté (`ambiguous`) et choisit l'ordre le plus favorable au joueur concerné d'après `score`.
 */

export interface Replacement<E> {
  /** Identifiant stable (permanent source et sorte d'effet), pour le journal et pour le choix du joueur. */
  id: string;
  /** Texte montré au joueur qui choisit l'ordre. */
  label: string;
  /** Remplacement de soi-même (614.15, règle 616.1a) : passe avant les autres. */
  self?: boolean;
  /** L'événement (déjà modifié par d'autres effets) est-il concerné ? */
  applies(event: E): boolean;
  /** L'événement modifié. Sans effet de bord : la simulation des ordres appelle cette fonction. */
  apply(event: E): E;
  /** Effet de bord, appelé une seule fois si l'effet est vraiment appliqué (marqueur posé, bouclier retiré…). Reçoit l'événement avant lui. */
  commit?(before: E): void;
}

export interface ReplacementOutcome<E> {
  event: E;
  /** Les effets appliqués, dans l'ordre. */
  applied: string[];
  /** Plusieurs ordres étaient possibles et donnaient des événements différents : c'est au joueur concerné de choisir (616.1). */
  ambiguous: boolean;
}

/** Les effets que la règle 616.1a à 616.1e permet de choisir maintenant. */
export function choosable<E>(candidates: Replacement<E>[]): Replacement<E>[] {
  const self = candidates.filter((c) => c.self);
  return self.length > 0 ? self : candidates;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Tous les événements finals possibles, selon l'ordre choisi (petit nombre d'effets : on énumère). */
function reachable<E>(event: E, all: Replacement<E>[], used: Set<string>): { event: E; used: string[] }[] {
  const options = choosable(all.filter((r) => !used.has(r.id) && r.applies(event)));
  if (options.length === 0) return [{ event, used: [...used].sort() }];
  return options.flatMap((r) => reachable(r.apply(event), all, new Set([...used, r.id])));
}

/**
 * Applique les effets selon 616.1. `score` : plus il est petit, plus l'événement final est favorable au joueur
 * concerné (par exemple le nombre de blessures qu'il reçoit) ; il sert à choisir l'ordre tant qu'il n'est pas demandé au joueur.
 * `order` : ordre voulu par le joueur (identifiants), quand il a choisi.
 */
export function resolveReplacements<E>(event: E, all: Replacement<E>[], score: (e: E) => number = () => 0, order: string[] = []): ReplacementOutcome<E> {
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
      const wanted = options.find((r) => order.includes(r.id));
      const finals = options.map((r) => reachable(r.apply(current), all, new Set([...used, r.id])));
      // Même événement final, mais pas les mêmes effets consommés (bouclier ou régénération) : c'est aussi un vrai choix.
      const all0 = finals.flat();
      if (!all0.every((f) => same(f, all0[0]))) ambiguous = true;
      if (wanted) pick = wanted;
      else {
        let best = Infinity;
        options.forEach((r, i) => {
          const s = Math.min(...finals[i]!.map((f) => score(f.event)));
          if (s < best) {
            best = s;
            pick = r;
          }
        });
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
