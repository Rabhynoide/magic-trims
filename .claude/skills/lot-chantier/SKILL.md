---
name: lot-chantier
description: Enchaîner un lot d'un chantier du moteur Magic Trims (remplacements, prévention, goad, file « proposée » de etat-chantiers.md) - choisir, implémenter, mesurer, mettre à jour la reprise, PR brouillon. À utiliser au début d'un fil neuf « lot N ».
---

# Un lot de chantier, de bout en bout

Une compétence-chef d'orchestre : elle ne répète pas les autres, elle les enchaîne. Un fil = un lot (économie de tokens).

1. **Choisir** : `docs/connaissances/etat-chantiers.md`, section « Reprise » puis « File de travail suivante » et le paragraphe du chantier. Prendre le **prochain lot annoncé** ; sinon le plus rentable de la file. Vérifier l'issue `effet` correspondante (`gh api -X GET search/issues -f q='repo:Rabhynoide/magic-trims is:issue is:open label:effet <mot>'`), l'assigner ou commenter « je prends ». Une issue `proposal` : pas sans accord du user. Choix du modèle : voir `preferences-et-workflow.md` (proposer, ne pas décider seul).
2. **Cadrer** : liste des cartes visées (restes du lot précédent, chiffrés), ligne du fichier de section de `docs/regles/` (index : `docs/regles.md`), règles dans `docs/cr/<n°>.md` (sans web), étude `docs/etudes/moteurs-ouverts.md` si remplacements / couches.
3. **Implémenter** : **moteur-motif**, phrase par phrase, briques réutilisables, tests sur l'Oracle exact.
4. **Mesurer** : **moteur-mesure** (`node scripts/photo-moteur/mesure.mjs`), 0 baisse, gain chiffré. Si le bulk a changé depuis la dernière mesure (nouvelle extension), le rafraîchir d'abord (section « Rafraîchir le bulk » de moteur-mesure) et le dire.
5. **Docs en continu** (pas seulement à la fin) : `etat-chantiers.md` (en-tête : date, PR, **total « Commander full »** ; section « Reprise » (une seule : déplacer l'ancienne dans `docs/connaissances/archives/reprises-anterieures.md`) : lot fait, **prochain lot**, restes chiffrés du lot), `docs/regles/<section>.md`, #231 si approximation, note `changelog.d/<N>.md` (jamais `CHANGELOG.md`). Commiter avec le code.
6. **PR** : **preparer-pr**, en brouillon, puis **steward**. Fusion seulement si le user le demande dans le fil.
7. **Clore** : la section « Reprise » doit permettre à un autre Claude de repartir sans relire le fil ; une procédure refaite à la main plus d'une fois → la proposer au user en une ligne (voir `CLAUDE.md`).
