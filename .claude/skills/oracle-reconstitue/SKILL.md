---
name: oracle-reconstitue
description: Monter le fichier Oracle de test d'un deck (`packages/core/test/<deck>-oracle.json`) quand le bulk Scryfall est inaccessible et que des cartes du Prompt moteur manquent dans les préconstruits - préconstruits plus Oracle recopié du prompt, par script.
---

# Fichier Oracle de test sans Scryfall

Cas normal : **ajout-deck**, étape 2 (`scripts/deck-oracle.mts`, bulk en cache). Cette compétence ne sert que si ce bulk est inaccessible (fil sans réseau, 403 sur `api.scryfall.com`) **et** que des cartes du prompt ne sont pas dans `precon-oracle.json`.

## Déroulé

1. **Noms** : un nom par ligne dans `/tmp/<deck>/noms.txt`, les cartes du prompt dans l'ordre (commandant d'abord).
2. **Compléments** : `/tmp/<deck>/complements.json`, tableau `[{ name, typeLine, oracleText, manaCost?, power?, toughness?, loyalty? }]` pour les cartes absentes des préconstruits. Lancer d'abord le script sans compléments (fichier absent) : il liste les cartes à recopier.
   - `oracleText` : recopié **du prompt collé**, ligne par ligne (`\n` entre les capacités, rappels entre parenthèses compris), jamais de mémoire ni du web.
   - Coût, force et endurance : seulement s'ils figurent dans le prompt ; sinon les omettre.
3. **Génération** : `npx tsx scripts/deck-oracle-hors-ligne.mts /tmp/<deck>/noms.txt /tmp/<deck>/complements.json packages/core/test/<deck>-oracle.json`. Le script s'arrête sur une carte introuvable ou un complément incomplet. Copie dans `/mnt/project-files/decks/` si le dossier est monté.
4. **Test** : dans `real()` du test du deck, passer coût / force / endurance par `extra` quand le comportement testé en dépend (les cartes des préconstruits n'en ont pas), puis la boucle `cardSupport(...)` de **ajout-deck**.

## À dire dans la PR

- « Oracle reconstitué depuis le prompt pour N cartes » dans les approximations connues (le compte est affiché par le script).
- La mesure sur le bulk se fait alors dans la CI (`mesure`) : relever son résultat (Commander full avant → après, baisses, lectures changées) dans la description et les docs avant la fusion.
