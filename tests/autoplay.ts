import { suggestBuild, suggestResearch, suggestScouting, suggestSite } from '../src/ai/advisor';
import { applyCommand } from '../src/engine/commands';
import type { Command, GameEvent } from '../src/engine/commands';
import { buyPrice } from '../src/engine/city';
import { needsOrders } from '../src/engine/state';
import type { GameState } from '../src/engine/state';

export function must(state: GameState, cmd: Command, log?: GameEvent[]): GameState {
  const r = applyCommand(state, 0, cmd);
  if (!r.ok) throw new Error(`${JSON.stringify(cmd)}: ${r.reason}`);
  log?.push(...r.events);
  return r.state;
}

/** Spielt eine Runde nach den Vorschlägen des Spiels, wie es ein Anfänger täte. */
export function autoTurn(start: GameState, log?: GameEvent[]): GameState {
  let s = start;
  for (const { id } of start.units) {
    const unit = s.units.find((u) => u.id === id)!;
    if (!needsOrders(unit)) continue;
    let cmd: Command = { type: 'restUnit', unitId: id };
    if (unit.type === 'settler') {
      const site = suggestSite(s, 0, unit.pos, unit);
      if (site === unit.pos) cmd = { type: 'foundCity', unitId: id };
      else if (site !== null) cmd = { type: 'moveUnit', unitId: id, target: site };
    } else if (unit.type === 'worker') {
      cmd = { type: 'automate', unitId: id };
    } else if (unit.type === 'scout' || s.turn < 40) {
      const target = suggestScouting(s, unit);
      if (target !== null) cmd = { type: 'moveUnit', unitId: id, target };
    }
    s = must(s, cmd, log);
    // Angekommene Siedler gründen noch in derselben Runde.
    const now = s.units.find((u) => u.id === id);
    if (now?.type === 'settler' && now.moves > 0 && now.goto === null && suggestSite(s, 0, now.pos, now) === now.pos) {
      s = must(s, { type: 'foundCity', unitId: id }, log);
    }
  }
  for (const { id, build } of s.cities) {
    const city = s.cities.find((c) => c.id === id)!;
    if (!build || build === 'trade') s = must(s, { type: 'setBuild', cityId: id, item: suggestBuild(s, city) }, log);
  }
  for (const { id } of s.cities) {
    const city = s.cities.find((c) => c.id === id)!;
    const price = buyPrice(s, city);
    if (price !== null && price >= 30 && price <= s.players[0]!.gold - 10) s = must(s, { type: 'buy', cityId: id }, log);
  }
  const tech = s.players[0]!.research ? null : suggestResearch(s, 0);
  if (tech) s = must(s, { type: 'setResearch', tech }, log);
  return must(s, { type: 'endTurn' }, log);
}
