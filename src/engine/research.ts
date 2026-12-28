import { WORKS } from '../data/improvements';
import { TECHS, TECH_IDS } from '../data/techs';
import type { TechId } from '../data/techs';
import { LENGTHS } from '../data/lengths';
import { playerIncome } from './city';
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

/** Gold je fehlendem Forschungspunkt. Bewusst teurer als Bauaufträge, Wissen soll vor allem aus den Städten kommen. */
const GOLD_PER_SCIENCE = 4;

export const researchOptions = (state: GameState, player: number): TechId[] => TECH_IDS.filter((t) => canResearch(state, player, t));

/** Runden bis zum Abschluss, `null` ohne Forschung. */
export function turnsToResearch(player: Player, tech: TechId, science: number): number | null {
  const missing = techCost(player, tech) - player.science;
  if (missing <= 0) return 1;
  return science > 0 ? Math.ceil(missing / science) : null;
}

/** Gold, um die laufende Forschung am Rundenende abzuschließen, `null`, wenn nichts zu kaufen ist oder sie dann ohnehin fertig wird. */
export function researchPrice(state: GameState, player: number): number | null {
  const p = state.players[player]!;
  if (!p.research || turnsToResearch(p, p.research, playerIncome(state, player).science) === 1) return null;
  return (techCost(p, p.research) - p.science) * GOLD_PER_SCIENCE;
}

/** Das Volk beherrscht die Technologie ab jetzt, ob erforscht oder gestohlen. */
export function learnTech(state: GameState, player: number, tech: TechId, events: GameEvent[]): void {
  const p = state.players[player]!;
  p.techs.push(tech);
  if (p.research === tech) p.research = null;
  // Aus der Umlaufbahn bleibt nichts verborgen.
  if (tech === 'satelliten') p.explored.fill(1);
  // Mit Tunnel, Eisenbahn und Autobahn gibt es für ruhende Pioniere wieder etwas zu tun.
  if (tech === WORKS.tunnel.tech || tech === WORKS.rail.tech || tech === WORKS.motorway.tech) {
    for (const u of state.units) if (u.owner === player && u.type === 'pioneer') u.resting = false;
  }
  // Handel ist nur ein Lückenfüller: Nach neuem Wissen fragt die Stadt wieder nach einem Auftrag.
  for (const c of state.cities) if (c.owner === player && c.build === 'trade') c.build = null;
  events.push({ type: 'techDone', player, tech });
}
