import { WORKS } from '../data/improvements';
import { TECHS, TECH_IDS } from '../data/techs';
import type { TechId } from '../data/techs';
import { LENGTHS } from '../data/lengths';
import type { GameEvent } from './events';
import type { GameState, Player } from './state';

export function canResearch(state: GameState, player: number, tech: TechId): boolean {
  const { techs } = state.players[player]!;
  return TECHS[tech].era < LENGTHS[state.length].eras && !techs.includes(tech) && TECHS[tech].needs.every((t) => techs.includes(t));
}

/** Kosten für dieses Volk. Griechenland zahlt für die erste Technologie eines neuen Zeitalters ein Drittel weniger. */
export function techCost(player: Player, tech: TechId): number {
  const { era, cost } = TECHS[tech];
  const first = era > 0 && !player.techs.some((t) => TECHS[t].era === era);
  return player.civ === 'greece' && first ? Math.round((cost * 2) / 3) : cost;
}

export const researchOptions = (state: GameState, player: number): TechId[] => TECH_IDS.filter((t) => canResearch(state, player, t));

/** Runden bis zum Abschluss, `null` ohne Forschung. */
export function turnsToResearch(player: Player, tech: TechId, science: number): number | null {
  const missing = techCost(player, tech) - player.science;
  if (missing <= 0) return 1;
  return science > 0 ? Math.ceil(missing / science) : null;
}

/** Das Volk beherrscht die Technologie ab jetzt, ob erforscht oder gestohlen. */
export function learnTech(state: GameState, player: number, tech: TechId, events: GameEvent[]): void {
  const p = state.players[player]!;
  p.techs.push(tech);
  if (p.research === tech) p.research = null;
  // Aus der Umlaufbahn bleibt nichts verborgen.
  if (tech === 'satelliten') p.explored.fill(1);
  // Mit Eisenbahn und Autobahn gibt es für ruhende Pioniere wieder etwas zu tun.
  if (tech === WORKS.rail.tech || tech === WORKS.motorway.tech) {
    for (const u of state.units) if (u.owner === player && u.type === 'pioneer') u.resting = false;
  }
  // Handel ist nur ein Lückenfüller: Nach neuem Wissen fragt die Stadt wieder nach einem Auftrag.
  for (const c of state.cities) if (c.owner === player && c.build === 'trade') c.build = null;
  events.push({ type: 'techDone', player, tech });
}
