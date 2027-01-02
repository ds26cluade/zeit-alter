import { suggestBuild } from '../ai/advisor';
import { WONDER_IDS, isBuilding, isGoal, isWonder } from '../data/buildings';
import type { BuildId } from '../data/buildings';
import { buildObstacle } from './city';
import type { City, GameState } from './state';

/** So viele Aufträge passen auf die Bauliste, der laufende zählt nicht mit. */
export const QUEUE_MAX = 5;
/** Entscheidungen, die auch einer selbst bauenden Stadt nicht überlassen bleiben. */
const OWN_CHOICE: BuildId[] = ['settler', 'pioneer', 'spy', 'observatory', 'exhibition', 'moonlanding', ...WONDER_IDS];

/** Grund, warum ein Auftrag nicht neu auf die Liste kann, oder `null`. */
export function queueObstacle(state: GameState, city: City, id: BuildId): string | null {
  if (isGoal(id) || id === 'trade') return 'nur als laufender Auftrag';
  if (isBuilding(id) && (city.build === id || city.queue?.includes(id))) return 'schon eingeplant';
  if (isWonder(id) && state.cities.some((c) => c.owner === city.owner && c.queue?.includes(id))) return 'in einer anderen Stadt geplant';
  // Bis der Siedler an der Reihe ist, kann die Stadt noch wachsen.
  return id === 'settler' ? null : buildObstacle(state, city, id);
}

/** Ersetzt die Bauliste. Was schon darauf stand, darf bleiben, auch wenn es gerade nicht gebaut werden kann. */
export function setQueue(state: GameState, city: City, items: BuildId[]): string | null {
  if (items.length > QUEUE_MAX) return `Auf die Bauliste passen ${QUEUE_MAX} Aufträge.`;
  const known = [...(city.queue ?? [])];
  for (const [k, id] of items.entries()) {
    const at = known.indexOf(id);
    if (at >= 0) known.splice(at, 1);
    const obstacle = at >= 0 ? null : isBuilding(id) && items.indexOf(id) !== k ? 'schon eingeplant' : queueObstacle(state, city, id);
    if (obstacle) return `Nicht möglich: ${obstacle}.`;
  }
  if (items.length) city.queue = [...items];
  else delete city.queue;
  continueBuild(state, city);
  return null;
}

/** Nimmt ein Gebäude von der Liste, das nun direkt gebaut wird. */
export function dropQueued(city: City, id: BuildId): void {
  if (!isBuilding(id) || !city.queue?.includes(id)) return;
  city.queue = city.queue.filter((x) => x !== id);
  if (!city.queue.length) delete city.queue;
}

/** Eine Stadt ohne Auftrag nimmt den nächsten möglichen von der Liste. Ist keiner da, entscheidet sie auf Wunsch selbst. */
export function continueBuild(state: GameState, city: City): void {
  if (city.build && city.build !== 'trade') return;
  if (city.queue) {
    const open = city.queue.filter((id) => !(isBuilding(id) && city.buildings.includes(id)));
    const next = open.findIndex((id) => !buildObstacle(state, city, id));
    if (next >= 0) city.build = open.splice(next, 1)[0]!;
    if (open.length) city.queue = open;
    else delete city.queue;
    if (next >= 0) return;
  }
  if (city.auto) city.build = suggestBuild(state, city, 0, OWN_CHOICE);
}
