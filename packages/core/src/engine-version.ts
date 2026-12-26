/**
 * Version du moteur de règles : un entier, à part du numéro de l'appli (`0.1.<n>`, qui augmente à chaque
 * fusion sur `main`). Elle sert à savoir si deux parties, deux joueurs ou deux benchmarks de tests
 * ont le même comportement des règles.
 *
 * **À augmenter de 1, à la main, dans la PR, seulement quand le comportement des règles change** :
 * une carte ou une phrase Oracle jouée autrement, un correctif de règle, une nouvelle famille d'effets,
 * un changement de la façon dont le bot joue ou de l'ordre des tirages aléatoires (un replay ne se rejouerait
 * plus à l'identique). **Ne pas l'augmenter** pour une retouche d'interface, de texte, de documentation,
 * de test ou d'outillage. Voir `CLAUDE.md` (« Version du moteur »).
 */
export const ENGINE_VERSION = 254;
