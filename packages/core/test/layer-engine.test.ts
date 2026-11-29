import { describe, expect, it } from "vitest";
import { evaluateLayers, layerOrder, type LayerEffect, type World } from "../src/layer-engine.js";

/** Un objet de test : des types, des sous-types et des capacités (une ligne = une capacité). */
interface Obj {
  types: string[];
  subtypes: string[];
  abilities: string[];
  power: number;
}
const obj = (types: string[], subtypes: string[] = [], abilities: string[] = [], power = 0): Obj => ({ types, subtypes, abilities, power });
const world = (o: Record<string, Obj>): World<Obj> => new Map(Object.entries(o));
const isLand = (o: Obj) => o.types.includes("Land");

/** Blood Moon : les terrains non basiques sont des Montagnes (305.7 : ils perdent leurs capacités). Couche 4. */
const bloodMoon = (timestamp: number): LayerEffect<Obj> => ({
  id: "blood-moon",
  layer: 4,
  timestamp,
  affects: (w) => [...w].filter(([, o]) => isLand(o) && !o.types.includes("Basic")).map(([id]) => id),
  apply: (o) => ({ ...o, subtypes: ["Mountain"], abilities: [] }),
});
/** Urborg : chaque terrain est un Marais en plus de ses autres types. Existe tant que le terrain d'Urborg a sa capacité. */
const urborg = (timestamp: number): LayerEffect<Obj> => ({
  id: "urborg",
  layer: 4,
  timestamp,
  exists: (w) => w.get("urborg")?.abilities.includes("urborg") ?? false,
  affects: (w) => [...w].filter(([, o]) => isLand(o)).map(([id]) => id),
  apply: (o) => ({ ...o, subtypes: [...new Set([...o.subtypes, "Swamp"])] }),
});
const lands = () =>
  world({
    urborg: obj(["Land", "Legendary"], [], ["urborg"]),
    forest: obj(["Land", "Basic"], ["Forest"]),
    bear: obj(["Creature"], ["Bear"]),
  });

describe("Moteur de couches générique (613)", () => {
  it("613.8 : Blood Moon l'emporte sur Urborg quel que soit l'ordre des horodatages (dépendance)", () => {
    for (const [bm, ur] of [[1, 2], [2, 1]] as const) {
      const out = evaluateLayers(lands(), [bloodMoon(bm), urborg(ur)]);
      expect(out.get("urborg")!.subtypes).toEqual(["Mountain"]);
      expect(out.get("urborg")!.abilities).toEqual([]);
      // Urborg a perdu sa capacité : la Forêt n'est pas un Marais.
      expect(out.get("forest")!.subtypes).toEqual(["Forest"]);
    }
  });

  it("sans Blood Moon, Urborg ajoute Marais à chaque terrain (et seulement aux terrains)", () => {
    const out = evaluateLayers(lands(), [urborg(1)]);
    expect(out.get("forest")!.subtypes).toEqual(["Forest", "Swamp"]);
    expect(out.get("urborg")!.subtypes).toEqual(["Swamp"]);
    expect(out.get("bear")!.subtypes).toEqual(["Bear"]);
  });

  it("l'ordre des couches : une couche 6 s'applique après une couche 4 même plus ancienne", () => {
    const grant: LayerEffect<Obj> = { id: "grant", layer: 6, timestamp: 1, affects: () => ["bear"], apply: (o) => ({ ...o, abilities: [...o.abilities, "flying"] }) };
    const retype: LayerEffect<Obj> = { id: "retype", layer: 4, timestamp: 9, affects: () => ["bear"], apply: (o) => ({ ...o, types: [...o.types, "Artifact"] }) };
    expect(layerOrder(lands(), [grant, retype])).toEqual(["retype", "grant"]);
  });

  it("613.7 : à couche égale, le plus ancien d'abord ; le dernier mot revient au plus récent", () => {
    const set = (id: string, timestamp: number, power: number): LayerEffect<Obj> => ({ id, layer: "7b", timestamp, affects: () => ["bear"], apply: (o) => ({ ...o, power }) });
    expect(evaluateLayers(lands(), [set("b", 5, 4), set("a", 3, 1)]).get("bear")!.power).toBe(4);
    expect(evaluateLayers(lands(), [set("b", 5, 4), set("a", 7, 1)]).get("bear")!.power).toBe(1);
  });

  it("613.3 : une capacité qui définit une caractéristique passe avant les autres de sa couche", () => {
    const cda: LayerEffect<Obj> = { id: "cda", layer: "7a", timestamp: 9, cda: true, affects: () => ["bear"], apply: (o) => ({ ...o, power: 3 }) };
    const other: LayerEffect<Obj> = { id: "other", layer: "7a", timestamp: 1, affects: () => ["bear"], apply: (o) => ({ ...o, power: 1 }) };
    expect(layerOrder(lands(), [other, cda])).toEqual(["cda", "other"]);
  });

  it("613.8b : une boucle de dépendances retombe sur l'horodatage", () => {
    // A : « les créatures prennent le type Artefact » ne dépend que de ce qui change ce qu'il touche ; B : « les artefacts perdent… ».
    const a: LayerEffect<Obj> = {
      id: "a",
      layer: 4,
      timestamp: 1,
      affects: (w) => [...w].filter(([, o]) => o.types.includes("Creature")).map(([id]) => id),
      apply: (o) => ({ ...o, types: [...o.types.filter((t) => t !== "Creature"), "Artifact"] }),
    };
    const b: LayerEffect<Obj> = {
      id: "b",
      layer: 4,
      timestamp: 2,
      affects: (w) => [...w].filter(([, o]) => o.types.includes("Artifact")).map(([id]) => id),
      apply: (o) => ({ ...o, types: [...o.types.filter((t) => t !== "Artifact"), "Creature"] }),
    };
    // a change ce que b touche (le nouvel artefact), b change ce que a touche : boucle, donc a (plus ancien) puis b.
    expect(layerOrder(world({ x: obj(["Creature"]) }), [b, a])).toEqual(["a", "b"]);
  });

  it("613.6 : l'ensemble d'objets d'un effet à deux couches est fixé à la première, même si sa source perd la capacité", () => {
    // « Les terrains deviennent des créatures 3/3 » (couche 4) ; une aura impose ensuite « n'a plus de capacités » (couche 6).
    const creatures: LayerEffect<Obj>[] = [
      { id: "animate-types", group: "animate", layer: 4, timestamp: 1, exists: (w) => w.get("src")!.abilities.includes("animate"), affects: (w) => [...w].filter(([, o]) => isLand(o)).map(([id]) => id), apply: (o) => ({ ...o, types: [...o.types, "Creature"] }) },
      { id: "animate-flying", group: "animate", layer: 6, timestamp: 1, exists: (w) => w.get("src")!.abilities.includes("animate"), affects: (w) => [...w].filter(([, o]) => isLand(o)).map(([id]) => id), apply: (o) => ({ ...o, abilities: [...o.abilities, "flying"] }) },
    ];
    const strip: LayerEffect<Obj> = { id: "strip", layer: 5, timestamp: 2, affects: () => ["src"], apply: (o) => ({ ...o, abilities: [] }) };
    const w = world({ src: obj(["Land"], [], ["animate"]), l: obj(["Land"]) });
    const out = evaluateLayers(w, [...creatures, strip]);
    // La source (un terrain) perd sa capacité en couche 5, après avoir fixé son ensemble : tout reste appliqué.
    expect(out.get("l")!.abilities).toEqual(["flying"]);
    expect(out.get("l")!.types).toContain("Creature");
  });

  it("« ce qu'il fait » : un effet dépend de celui qui change ce qu'il fait", () => {
    // A : « chaque objet gagne autant de force que son nombre de sous-types » ; B : ajoute un sous-type.
    const a: LayerEffect<Obj> = {
      id: "a",
      layer: "7c",
      timestamp: 1,
      affects: () => ["bear"],
      apply: (o) => ({ ...o, power: o.power + o.subtypes.length }),
      what: (o) => o.subtypes.length,
    };
    const b: LayerEffect<Obj> = { id: "b", layer: "7c", timestamp: 2, affects: () => ["bear"], apply: (o) => ({ ...o, subtypes: [...o.subtypes, "Warrior"] }) };
    expect(layerOrder(lands(), [a, b])).toEqual(["b", "a"]);
    expect(evaluateLayers(lands(), [a, b]).get("bear")!.power).toBe(2);
  });
});
