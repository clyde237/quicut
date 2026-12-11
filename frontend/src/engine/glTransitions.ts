import type { Transition } from "gl-transitions";

export type GlTransitionMeta = Transition;

/**
 * La collection gl-transitions est volumineuse (~2 Mo de GLSL) : elle n'est
 * chargée qu'à la demande (ouverture de l'onglet Transitions / première
 * transition rendue), puis mise en cache pour le reste de la session.
 */
let cache: GlTransitionMeta[] | null = null;
let index: Map<string, GlTransitionMeta> | null = null;
let pending: Promise<GlTransitionMeta[]> | null = null;

export function loadGlTransitions(): Promise<GlTransitionMeta[]> {
  if (cache) return Promise.resolve(cache);
  if (!pending) {
    pending = import("gl-transitions")
      .then((mod) => {
        const list = ((mod as { default?: unknown }).default ?? mod) as GlTransitionMeta[];
        const transitions = Array.isArray(list) ? list : [];
        index = new Map();
        for (const item of transitions) {
          index.set(item.name, item);
          index.set(item.name.toLowerCase(), item);
        }
        cache = transitions;
        return transitions;
      })
      .catch((err) => {
        pending = null;
        throw err;
      });
  }
  return pending;
}

/** Version synchrone : renvoie null tant que la collection n'est pas chargée. */
export function getLoadedGlTransitions(): GlTransitionMeta[] | null {
  return cache;
}

/** Retrouve une transition par son nom (insensible à la casse). */
export function findGlTransition(kind: string): GlTransitionMeta | undefined {
  if (!index) return undefined;
  return index.get(kind) ?? index.get(kind.toLowerCase());
}

export function prettifyTransitionName(name: string): string {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
