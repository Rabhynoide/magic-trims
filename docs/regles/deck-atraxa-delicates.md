# Deck Atraxa, Praetors' Voice (cartes délicates)

Statut : **R** respectée · **P** partielle · **A** absente. Voir l'index `docs/regles.md`. Fil Opus ; les cartes simples sont traitées dans un autre fil.

| Règle | St. | Où | Écart | Issue |
|---|---|---|---|---|
| 608.2e Addendum « If you cast this spell during your main phase, that creature gets +4/+4 until end of turn instead » : la phrase d'avant n'a lieu que hors de sa phase principale (Might of Old Krosa) | R | `lecteurs/conditions.ts` (`ifNotMainPhase` sur la phrase remplacée), `reducer-effets.ts` (étape de la résolution = étape du lancement, la pile ne change pas d'étape) | une copie non lancée d'un sort à Addendum est jugée comme le sort (approximation déjà présente pour `ifMainPhase`) | #72 |
| 701.6a / 608.2b Corrupted « Counter that spell instead if its controller has three or more poison counters » : plus de paiement proposé, le sort est contrecarré (Bring the Ending) | R | `counter.noPayIf` (`lecteurs/contresorts-dernier-recours.ts`), choix sauté dans `reducer-choix-permanents.ts`, vérifié à la résolution (`spell-exec/jetons-marqueurs.ts`) | | #72 |
| 104.3d / 406.3 / 610.3 Corrupted « each opponent who has three or more poison counters exiles the top card of their library face down. You may look at and play those cards for as long as they remain exiled, and you may spend mana as though it were mana of any color » (Ixhel, Scion of Atraxa) | R | sujet joueur `Who.opponentsWith` (`effects-subject.ts`, compté à la résolution par `whoOf`, `spell-exec/context.ts`) ; verbe « exiles the top card of their library [face down] » → `exileTop` ; permission `playExiledFree` (`anyColor`) | | #72 |
