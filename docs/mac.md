# Magic Trims sur Mac

Chaque version publiée (`0.1.<n>`) contient, à côté de l'installateur Windows, un fichier **`MagicTrims-0.1.<n>-mac.dmg`** (Mac Intel et Apple Silicon : un seul fichier). Il est construit par la CI (job `installateur-mac`, `.github/workflows/build.yml`), quelques minutes après l'installateur Windows ; si ce job échoue (le plus souvent faute de machine Mac disponible chez GitHub), `installateur-mac-secours` réessaie sur une autre machine, ce qui ajoute jusqu'à 20 minutes environ. Si la dernière version reste sans `.dmg`, le workflow `rattrapage-mac.yml` la reconstruit à intervalle d'environ une heure (les tâches programmées de GitHub peuvent prendre du retard), pendant 2 jours au plus ; il se lance aussi à la main (onglet Actions) pour une version précise ; en local sur un Mac : `npm run dist:mac -w @magic-trims/app` (résultat dans `packages/app/release/`).

## Installer et ouvrir l'appli (première fois)

L'appli n'est **pas signée** (pas de compte développeur Apple, 99 $/an) : macOS la bloque au premier lancement.

1. Télécharger le `.dmg` depuis la [dernière release](https://github.com/Rabhynoide/magic-trims/releases/latest), l'ouvrir et glisser **Magic Trims** dans *Applications*.
2. Dans *Applications*, **clic droit sur Magic Trims > Ouvrir**, puis **Ouvrir** dans la fenêtre d'avertissement.
3. Si macOS refuse sans proposer « Ouvrir » (macOS récent) : tenter d'ouvrir l'appli une fois, puis **Réglages Système > Confidentialité et sécurité**, tout en bas : **Ouvrir quand même** à côté de « Magic Trims ».
4. En dernier recours, dans le Terminal : `xattr -dr com.apple.quarantine /Applications/Magic\ Trims.app`.

Ensuite l'appli s'ouvre normalement. Il faut le refaire après chaque nouvelle version (nouveau fichier téléchargé).

## Mises à jour

Sur Mac, la mise à jour automatique ne fonctionne qu'avec une appli signée : elle est donc **désactivée**. À la place, l'appli vérifie les releases GitHub (au lancement, puis toutes les deux heures) et affiche le bandeau « Nouvelle version disponible » avec un bouton qui ouvre la page de la release : télécharger le nouveau `.dmg` et le réinstaller. Même chose si le serveur du groupe tourne dans une autre version (il faut la même version que lui pour jouer en ligne).

## Ce qu'un ami Mac doit vérifier (aucun test possible sans Mac)

- Le `.dmg` s'ouvre, l'appli se lance via clic droit > Ouvrir (Intel et/ou Apple Silicon).
- Le menu des decks, l'import (Moxfield…) et la connexion Discord du serveur du groupe fonctionnent (le lien Discord s'ouvre dans le navigateur).
- Une partie solo contre des bots, puis une partie en ligne sur le serveur du groupe.
- Le bandeau « nouvelle version » apparaît quand une release plus récente existe, et son bouton ouvre la page GitHub.
- Les raccourcis clavier (Cmd à la place de Ctrl) et le plein écran.
