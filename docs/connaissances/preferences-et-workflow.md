# Préférences du user et façon de travailler

## Préférences
- **Langue : français** partout (interface, journal, PR, commits, commentaires).
- **Une PR par lot cohérent**, plusieurs PR ouvertes d'un coup possibles ; pour un deck restant (prompt moteur), viser **une seule PR** plutôt que des lots successifs (Lathril : « traite toutes les cartes en une fois », fusionné quelques minutes après la CI verte).
- **Deck demandé = deck terminé à 100 %** (2026-12-04) : toutes les cartes du Prompt moteur, effets uniques compris ; ne jamais en laisser de côté pour économiser des tokens.
- **Économiser les tokens** : clore les fils finis, ouvrir un fil neuf par lot ou sujet plutôt que prolonger un long fil. Conseiller Sonnet ou Opus avant de lancer un fil et attendre le choix du user, sauf pour la file Sonnet ci-dessous.
- **Pas d'amélioration du bot pour l'instant** (coût jugé trop élevé) : le bot sert à générer des logs en jouant les decks.
- **Marqueurs** : clés internes en anglais (`loyalty`, `lore`, `age`…), affichage en français (PR 269).
- **Interface** (goûts du user, pas une demande ferme) : contour lumineux sur les cartes jouables, et étape du tour (« YOUR TURN », pastilles de phases) au centre de l'écran entre les deux champs de bataille, comme dans argentum-engine. Les actions légales viennent du moteur, sans révéler la main des adversaires. Voir `docs/etudes/argentum-affichage-effets.md` pour les priorités d'interface. **Effets temporaires** (demande du user) : badges sur la carte + liste au survol à fond différent, source et durée ; calcul dans `core/src/card-effects.ts` (`cardEffects`), exposé par `VisibleCardView.effects`, rendu dans `Card.tsx` et `AbilityPanel.tsx`. Reste : source des mots-clés conférés par un statique (non nommée), effets de joueur.

- **Tests réels** : l'appli n'est lancée que par le user, sous Windows ; les Claude ne la voient pas. Ne pas affirmer qu'un rendu fonctionne sans l'avoir demandé au user (indiquer « non vérifié à l'écran »).
- **Mesure** : zéro régression sur tout le bulk Oracle avant chaque fusion, gain chiffré dans la PR.

## Conseils déjà donnés au user (ne pas redonner)
- Avertissements `npm install` normaux ; pour esbuild : `npm approve-scripts esbuild` ; ne pas lancer `npm audit fix --force`.
- Rester sur Electron (pas de réécriture en Godot).
- Une IA locale (Ollama / LM Studio + Aider / Continue) est possible pour de petites tâches si les tokens manquent.

## File de travail (accord du 2026-12-02)
« Traiter tous les Sonnet un par un pour ne pas générer de conflit, merger les PR au fur et à mesure. » Un seul fil à la fois, en Sonnet, sans redemander le modèle ; chaque fil fusionne ses PR lui-même (CI verte, zéro régression).
État : **file terminée** le 2026-12-02 (PR 316 à 329). Suite proposée dans `etat-chantiers.md` (« File de travail suivante »). Ordre suivi : bonus temporaires → capacités conférées → retour du cimetière → défausse/main → blessures → variantes de jetons → marqueurs spéciaux → restrictions de combat → sacrifice imposé → flash → petits restes (« unless you pay », goad, monarque).
**Hors file** (Opus, avec le user) : remplacement/prévention, animer/couches, quantités « pour chaque » / « égal à » mixtes, portes/Rooms.
Gains estimés des chantiers Opus (inventaire `docs/etudes/inventaire-effets.md`, plafonds : cartes où la phrase de la famille est la seule non lue) : remplacement / prévention (#65) ~933 touchées, **~660 gagnables** (dont ~90 pour le lot simple « prevent the next N damage / all damage / all combat damage ») ; animer / couches (#69) ~638 touchées, **~450 gagnables** ; portes / Rooms 28, **28 gagnables** (aucune gérée). Risque de régression plus élevé (règles 613-616) : mesure obligatoire.
**Règle de choix du modèle** : avant de lancer un fil, **proposer à Rémi le modèle le plus approprié** (Sonnet pour les lots mécaniques de la file, Opus pour la conception : remplacement, couches) **avec un effort moyen**, et attendre son choix. Exception : les fils de la file Sonnet ci-dessus.

## Fusion des PR
- Le second Claude (decks) n'a plus de tokens (2026-12-02) : le user a demandé aux fils de gérer eux-mêmes la fusion (rebase sur `main`, mesure, CI verte avant fusion). Contributeurs externes : jamais de fusion de leur part (voir `CLAUDE.md`).
- GitHub refuse de demander la relecture à l'auteur de la PR (le propriétaire du dépôt) : ne pas insister.
- Un fil ne pousse que sur sa branche `claude/project-thread-*`. Pour plusieurs lots : commits locaux, un lot publié à la fois, puis à chaque fusion repartir de `origin/main`, cherry-pick du lot suivant, suite complète, push, PR.
- Gros chantier moteur : photo `cardSupport` avant/après sur tout le bulk Oracle, **0 carte en baisse** (compétence `moteur-mesure` : `node scripts/photo-moteur/mesure.mjs`).

## Outils et accès
- **GitHub CLI (`gh`) installé localement** (2026-12-07, machine du user) : binaire dans `tools/gh.exe` (hors git, `.gitignore`) ; le terminal isolé des fils n'a pas le PATH ni l'environnement du user, donc appeler `set GH_CONFIG_DIR=tools\gh&& tools\gh.exe ...` (le jeton est dans `tools/gh/hosts.yml`, jamais affiché). Ne pas réinstaller ni committer `tools/`. Push et création/fusion de PR fonctionnent ainsi.
- Cartes Oracle en cache dans `/mnt/project-files/donnees/oracle-cards-*.jsonl` (hors dépôt, dossier partagé du projet) ; à rafraîchir après chaque extension (`ORACLE_REFRESH=1`).
- Accès web limité : pour lire les dépôts Forge/XMage/argentum, `git clone --depth 1 --filter=blob:none --sparse <url>` puis `git sparse-checkout set <dossiers>` fonctionne (via le proxy). Forks du user : `Rabhynoide/forge`, `Rabhynoide/mage` (non utilisés).
- Licence : Forge et XMage sont en GPL, **jamais de code copié** ; argentum-engine est en MIT (© Vincent Bons), à créditer si une implémentation s'en inspire.

- **Prompt moteur → issue** (PR 332) : bouton 🐙 à côté de 📋 ; ouvre `issues/new?title=&body=` via `shell.openExternal` (IPC `issue:open`, adresse vérifiée par `isIssueUrl`), sans jeton GitHub. Au-delà de ~8 000 caractères d'adresse, le prompt est copié dans le presse-papiers et le corps ne contient qu'une invite à coller. Logique testée dans `core/test/issue-link.test.ts` ; l'appli n'a pas été vérifiée à l'écran. Reste possible : création directe par l'API (demanderait un jeton, déconseillé).

- **Compétences Claude Code** (suite à un audit, 2026-12-04, PR 340 puis lot 2) : les procédures récurrentes sont dans `.claude/skills/` (`moteur-motif` + `reference.md`, `moteur-mesure`, `prompt-moteur`, `analyse-partie`, `interface`, `preparer-pr`, `steward`, `relire-pr`), chargées seulement quand la tâche les demande ; `CLAUDE.md` ne garde que les règles fermes et les repères (18,4 → 11,3 ko). Une nouvelle procédure répétée = une compétence, pas un paragraphe de plus dans `CLAUDE.md`. **Décision du user** : Claude propose en une ligne, en fin de fil, une compétence nouvelle ou corrigée quand une procédure a été refaite à la main ou qu'une fiche a égaré le fil ; création seulement avec son accord. Pistes restantes : `ecart-regle`, `nouvelle-extension`, `lot-synonymes`, `clore-fil`.
- **Fusion par un fil** (décision du user, 2026-12-04 : « tu peux fusionner automatiquement tes PR lorsqu'elles sont vertes ») : le fil fusionne sa propre PR dès que la CI est verte, mesure du moteur sans baisse comprise ; si la plateforme refuse faute de demande dans le fil, dire que la PR est prête et attendre (compétence `steward`).
- **Import d'un deck = toujours via l'appli** (décision du user, 2026-12-04) : Prompt moteur collé, ou issue créée par le bouton 🐙. Compétences `ajout-deck` (+ `scripts/deck-oracle.mts`) et `lot-chantier` ajoutées ; le rafraîchissement du bulk Oracle est dans `moteur-mesure` (pas de compétence `maj-oracle` : recoupement total).
- **Compétence `choix-resolution`** (accord du user, 2026-12-06) : faire choisir le joueur pendant la résolution avec `askReplacementChoice` (rejeu de l'action, option `secret`), procédure refaite dans les PR 385 à 395.
- **CI renforcée** (audit validé par le user, 2026-12-04) : `.github/workflows/mesure-moteur.yml` (mesure `mesure.mjs` base vs PR sur les PR touchant `packages/core/src/**`, bulk en cache clé = date du bulk, résumé « A → B »), `tsconfig.scripts.json` + `npm run typecheck:scripts` (inclus dans `npm run typecheck`), `concurrency` + `timeout-minutes` sur les jobs de tests (main jamais annulé). Non fait, non demandé : build de l'appli sur PR.
- **Seuls les decks 100 % auto se jouent** (2026-12-08) : en partie entre joueurs, en solo contre bots et en campagne de tests ; aucune option manuelle en partie. Appliqué par l'hôte (`assertPlayable`, `autoOnly` toujours vrai) et par l'interface (decks grisés, 📋/🐙 seulement sur les decks incomplets).

- **Decks 100 % auto seulement (user, 2026-12-08)** : pour tester les decks (campagne de bugs, `scripts/bots/campagne.mts`) comme pour jouer, on n'autorise que les decks entièrement gérés (`deckSupport`) ; le jeu manuel de l'appli a été retiré (PR « Retirer le jeu manuel », issue #468 : interface, `enforceRules`, 8 actions manuelles). Reste : 10 actions de préparation dans `MANUAL_ACTIONS`, utilisées par ~600 appels de tests ; les retirer demande d'abord un `act` de test commun (162 copies locales aujourd'hui) qui monte l'état sans passer par le réducteur.

- **Tranche Commander et note mesurée** (2026-12-09) : `core/src/deck/bracket.ts` (estimation 2 à 4, jamais 1 ni 5 ; combos non détectés) ; données à tenir à jour à la main dans `game-changers.ts` (liste Game Changers du 2026-02-09, MLD) et `mesure-campagne.ts` (taux de victoire par deck, tiré de `decks.csv` après une campagne ; 4 joueurs donc 25 % = égalité). Reste possible : détecter les combos si une liste fiable existe (Commander Spellbook), régénérer la mesure par script, trier par tranche.
