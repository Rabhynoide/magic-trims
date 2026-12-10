# Index des études

Rapports complets dans `docs/etudes/` (à lire par section : `grep -n "^#"`). Idées seulement, jamais de code copié.

| Rapport | Sujet |
|---|---|
| `moteurs-ouverts.md` | Forge, XMage, argentum (2026-11-30) : remplacements 616 / prévention 615, retardés 603.7, kicker, face cachée, couches 613.8, effets manquants, idées d'architecture |
| `inventaire-effets.md` | Motifs manquants classés par famille et par nombre de cartes Commander (relance du 2026-12-01 ; une famille = une issue `effet`) |
| `argentum-ecarts.md` | Effets d'argentum absents chez nous, en 9 lots (tous faits) |
| `argentum-affichage-effets.md` | Interfaces de choix d'argentum comparées aux nôtres (faites en PR 270) |
| `../serveur-maison.md`, `../discord-forum.md` | Jeu en ligne et signalement des bugs (2026-12-10) : décisions du user, code, API, installation, pièges, restes (l'étude des lots `parties-en-ligne.md` y a été fondue) |
| `bots.md` | Avenir des bots (2026-12-08) : objectifs du user (entraînement seul, test des decks, niveau « piquant », hors ligne, quelques secondes), approches comparées, feuille de route en 4 étapes (bot contre bot, évaluation, MCTS, apprentissage optionnel) |
| `../audit/2026-12-audit.md` | Audit du code (2026-12-08) : gros fichiers à découper (`parseSpellEffects` 4 735 lignes, `reducer.ts` 11 665), profil CPU du moteur, code mort du jeu manuel, poids des consignes, sécurité, typecheck 4 min 24, lots proposés par modèle (issues `proposal`) |
| `../ml-oracle.md` | Modèle local affiné (Unsloth) en filet de secours derrière les motifs : format, jeu de données (`scripts/ml-oracle/`), évaluation, intégration llama.cpp / Ollama (outillage seulement, non entraîné) |

Les données brutes (`argentum-ecarts-donnees.json`, `inventaire-effets-familles.json`) et le script `inventaire-effets.ts` restent dans le dossier partagé du projet (`/mnt/project-files/etudes/`) ; relancer le script avec `npx tsx` depuis la racine pour rafraîchir l'inventaire.

## À retenir des études
- **Remplacements / prévention** (écarts #231, 616.1, 615) : Forge range chaque remplacement dans une couche (impossible, contrôle, copie, retournement, autre) et le joueur concerné choisit s'il reste plusieurs candidats ; XMage met remplacement et prévention dans la même liste ; argentum traite les dégâts en lot simultané. **Chez nous** : champ `layer` sur `Replacement` (`replacement.ts`) pour brancher les remplacements d'entrée dans `resolveReplacements`, drapeau `prevention` dans la même liste, lot de dégâts simultanés. `ReplacementChoiceNeeded` (rejouer l'action avec la réponse) est déjà la bonne voie.
- **Retardés 603.7** : remplacer `delayedTriggers.step` par `{condition: TriggerCondition, effets, durée, unique|répété, propriétaire}` testé avec les déclencheurs normaux ; couvre 603.7, 603.12 (« When you do »), 800.4.
- **Kicker** : remplacer `kicked: boolean` par un compteur par coût (multikicker), en réutilisant `parseActivationCost`.
- **Couches 613.8** : `layer-engine.ts` est du même type que Forge/XMage/argentum ; ajouter le repli sur l'horodatage si dépendance circulaire et la boucle de stabilité de la couche 2.
- **Face cachée** : 708.5, une carte face cachée en exil reste cachée même à son propriétaire.
- **Effets absents** (recherche de mots au 2026-11-30, partiellement faits depuis) : investigate, connive, discover, learn, vote, venture, time travel, balance, changer la cible, échange de vie, cloak. Vérifier par `grep` avant de supposer qu'un effet manque encore.
- **Idées d'architecture** : (1) test aller-retour (argentum « Assay ») : régénérer l'anglais depuis nos `Effect` et comparer à la phrase d'origine, repère les motifs trop larges ; (2) suspension sérialisable unique pour toute question au joueur ; (3) état de base + état projeté en cache pour les couches 3 à 6 ; (4) visibilité centralisée dans `view.ts`, aussi pour bots et tests ; (5) pile gelée pendant l'annonce (601.2), déclencheurs simultanés groupés en APNAP, garde-fous de boucle (731) ; (6) IA Forge : évaluateur de créature, profils de difficulté en données, simulation sur copie de l'état ; (7) persistance : état chaud séparé des données durables, code ami non devinable pour le serveur central ; (8) registres par famille plutôt qu'un `switch` géant ; (9) tests de scénario déclaratifs.
- **Ne pas reprendre** : le passage de priorité automatique d'argentum (selon les actions légales) contredit notre règle de ne jamais révéler la main.
- **Chantiers déjà faits** : lots argentum 1 à 9 (PR 263, 264, 265, 273 ; mutation, station, craft, meld, contrôle du tour, etc.), normalisation du sujet (PR 266-268), propositions (PR 288), sept familles (PR 272 : prévention, réduction de coût, coûts supplémentaires, énergie, blessures ciblées, copie à l'arrivée, heroic).

- **Sécurité de l'hôte (audit lot E, #467)** : `core/src/deck/verify.ts` (`createCardVerifier`, texte des cartes des autres joueurs comparé à Scryfall par édition + numéro, légalités remises à celles de l'hôte), option `cardVerifier` de `GameHost` (jamais pour l'hôte ni ses bots), `host/src/rate-limit.ts` (200 en rafale, 60/s, coupure après 100 ignorés). Restes de #467 : jeton du serveur central chiffré par `safeStorage` (encore en clair dans `localStorage`). Limite connue : un joueur dont le cache Scryfall est plus ancien que celui de l'hôte peut voir un deck refusé si un texte Oracle a changé entre-temps (il doit réimporter).
- **Audit lot I (#471, interface)** : `Table.tsx` → `screens/table/*.tsx` (`utils`, `combat`, `choix-cartes`, `bannieres`, `panneaux`, `joueur`, `barre`, `centre`), `menus.ts` → `menus/` (`commun`, `carte`, `capacites`, `jouer`) avec `menus.ts` en réexportation. Restes de #471, volontairement non faits ici : exports morts et motifs en double (touchent `packages/core`, fil performance du moteur en parallèle), patchs de dépendances (Electron, ws, vite ; `package-lock.json`), tests unitaires de `menus` / `localization` (l'appli n'a pas de vitest, seulement Playwright).
