# Tests d'interface (Playwright + Electron)

Les menus et badges de l'appli sont vérifiés **sous Linux, par assertions DOM** (jamais par lecture d'image). Tout est dans `packages/app/e2e/`.

## Lancer

```
npm run build -w @magic-trims/app
xvfb-run -a npm run e2e -w @magic-trims/app        # tous les tests
xvfb-run -a npx playwright test -c e2e/playwright.config.ts -g "cadeau"   # un seul (depuis packages/app)
```

La CI (`.github/workflows/tests-interface.yml`) fait la même chose sur les PR qui touchent `app`, `core` ou `host`, et garde les captures (`e2e-captures/`) en artefact `captures-interface`.

## Comment ça marche

- **Mode scénario** : `e2e/scenarios.ts` construit une partie dans l'état voulu avec les outils de test du moteur (`core/test/helpers.ts`), l'écrit en sauvegarde dans un dossier de données temporaire (`--user-data-dir`), et l'appli la **reprend** comme « Reprendre la partie sauvegardée ». Aucun code de test dans l'appli.
- **Repères** : `data-testid` en français : `carte` (avec `data-instance-id`, `data-card-name`), `menu-contextuel`, `menu-entree`, `badge-effet`, `marqueur`, `table`, `cartes-connues`, `nom-joueur`, `reprendre-partie`, `nouvelle-partie`.
- **Nouveau test** : ajouter une fonction de scénario (texte Oracle exact), un `test(...)` dans `e2e/menus.spec.ts`, avec `menuDeCarte(page, id)` pour lire les entrées d'un menu.

## Scénarios utiles

- `jetDe()` : artefact « {T}: Roll a d20 » ; Bruno a `setAutoPass: endStep`, donc la capacité se résout dès qu'Alice passe la priorité (un seul joueur est piloté). Test du dé visuel (`data-testid="de-visuel"`, `data-etat` roule / arrete, `data-resultats`).
- `cibleAuto()` : enchantement « At the beginning of combat on your turn, target opponent loses 1 life. » : une seule cible légale, choisie d'office. Test de la visée automatique (`data-testid="cible-auto"`, `data-source`, `data-cibles`, attribut `data-auto-vise` = `source` / `cible` sur le plateau).

- `jetPiece()` (artefact « {T}: Flip a coin… », `data-testid="piece-visuelle"`) et `dePlanaire()` (Planechase activé, bouton « Dé planaire », `data-testid="de-planaire"`, `data-face`).

- `jetons()` : un Soldat, un Trésor et un jeton sans équivalent officiel ; test des vrais visuels (`img[src]` Scryfall pour les deux premiers, `.card-back` pour le troisième).

- `journalReplay()` : journal d'une partie contre des bots (état de départ + 3 actions), posé dans `logs-parties-bots/` par `lancerAccueil(stockage, fichiers)` ; test de « Revoir une partie » (onglet Historique, `data-testid` `replay-*`).
- `badges()` sert aussi au signalement (clic molette sur une carte `data-instance-id` ou sur `.player-header[data-player-id]` : attribut `data-signale` = nom de qui montre, classe `signaled`, 3 s). `finDePartie()` : Bruno a abandonné ; écran de fin, `data-testid="revanche"` (`data-demandee` oui / non). Revanche : message `rematch`, `LobbyState.rematch` (demandeurs), partie relancée par `GameHost` quand tous les humains l'ont demandée (nouvel identifiant de partie).
- **Piège** : un `@keyframes` mal fermé dans `styles.css` fait taire silencieusement tout le CSS qui suit (vu en PR 823 : ~150 lignes perdues). Si un style « ne s'applique pas », vérifier avec `toHaveCSS` / `getComputedStyle`.
- Table « deck aléatoire pour tous » (`menus.spec.ts`) : hors ligne, le test lit les préconstruits possibles (`data-candidats` de `decks-possibles`) et range pour chacun une petite copie dans « Mes decks » (`preconId`) avant de tirer, pour ne pas passer par Scryfall.

- Éditeur de deck : `editeur-deck.spec.ts`. Scryfall est remplacé côté processus principal (`app.evaluate` retire puis repose les canaux `cards:*`), avec les requêtes reçues ; repères `resultat`, `carte-deck` (`data-zone`, `data-quantity`), `groupe-<id>`.

## Économie de tokens

Vérifier par script (texte des entrées, badges). Ne regarder une capture que pour une nouvelle entrée de menu ou un bug signalé (une ou deux par PR au plus) ; `page.screenshot({ path: "e2e-captures/x.png" })`.

## Limites

Rendu Chromium sous Linux, pas Windows ; images de cartes absentes (hors ligne, cartes fictives) ; un seul joueur piloté (l'hôte, Alice).
