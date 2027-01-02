import { suggestBuild, suggestResearch, suggestEscort, suggestMission, suggestRoute, suggestSite } from '../src/ai/advisor';
import { suggestScouting } from '../src/engine/orders';
import { nextRoad } from '../src/engine/roads';
import { applyCommand } from '../src/engine/commands';
import type { Command, GameEvent } from '../src/engine/commands';
import { buyPrice } from '../src/engine/city';
import { attackOptions, openPromotions } from '../src/engine/combat';
import { isShip } from '../src/engine/sea';
import { needsOrders } from '../src/engine/state';
import { spiesOf } from '../src/engine/spies';
import { ROUTE_COST } from '../src/engine/trade';
import { upgradeAllOption, upgradeObstacle, upgradeOption } from '../src/engine/upgrade';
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
  // Friedensangebote annimmt ein Anfänger immer, Beförderungen in der Reihenfolge der Knöpfe.
  for (const { by, deal } of start.offers) if (!deal) s = must(s, { type: 'makePeace', with: by }, log);
  for (const { id, owner } of start.units) {
    if (owner !== 0) continue;
    for (const promotion of ['attack', 'defense', 'healing'] as const) {
      const u = s.units.find((x) => x.id === id);
      if (u && openPromotions(u) > 0 && !u.promotions.includes(promotion)) s = must(s, { type: 'promote', unitId: id, promotion }, log);
    }
    // Greift an, wenn die Vorschau deutlich für ihn spricht.
    const fighter = s.units.find((u) => u.id === id);
    const best = fighter && [...attackOptions(s, fighter)].filter(([, f]) => f.capture || (f.dealt > 1.3 * f.taken && f.taken < fighter.hp))
      .sort(([, a], [, b]) => b.dealt - a.dealt)[0];
    if (best) {
      s = must(s, { type: 'attack', unitId: id, target: best[0] }, log);
      if (s.outcome) return s;
    }
    const unit = s.units.find((u) => u.id === id);
    if (!unit || !needsOrders(unit)) continue;
    let cmd: Command = { type: 'restUnit', unitId: id };
    if (unit.type === 'settler') {
      const site = suggestSite(s, 0, unit.pos, unit);
      if (site === unit.pos) cmd = { type: 'foundCity', unitId: id };
      else if (site !== null) cmd = { type: 'moveUnit', unitId: id, target: site };
    } else if (unit.type === 'worker') {
      cmd = { type: 'automate', unitId: id };
    } else if (unit.type === 'pioneer') {
      if (nextRoad(s, 0)) cmd = { type: 'automate', unitId: id };
      else if (suggestScouting(s, unit) !== null) cmd = { type: 'explore', unitId: id };
    } else if (isShip(unit.type) && suggestEscort(s, unit) !== null) {
      const post = suggestEscort(s, unit)!;
      if (post !== unit.pos) cmd = { type: 'moveUnit', unitId: id, target: post };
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
  for (const { id, build, owner } of s.cities) {
    if (owner !== 0) continue;
    const city = s.cities.find((c) => c.id === id)!;
    if (!build || build === 'trade') s = must(s, { type: 'setBuild', cityId: id, item: suggestBuild(s, city) }, log);
  }
  for (const { id, owner } of s.cities) {
    if (owner !== 0) continue;
    const city = s.cities.find((c) => c.id === id)!;
    const price = buyPrice(s, city);
    if (price !== null && price >= 30 && price <= s.players[0]!.gold - 10) s = must(s, { type: 'buy', cityId: id }, log);
  }
  for (const { id, owner } of s.cities) {
    const best = owner === 0 && s.players[0]!.gold >= ROUTE_COST ? suggestRoute(s, s.cities.find((c) => c.id === id)!) : null;
    if (best) s = must(s, { type: 'openRoute', cityId: id, to: best.to.id }, log);
  }
  if ((upgradeAllOption(s, 0)?.price ?? Infinity) + 20 <= s.players[0]!.gold) s = must(s, { type: 'upgradeAll' }, log);
  for (const u of s.units.filter((x) => x.owner === 0)) {
    if (!upgradeObstacle(s, u) && upgradeOption(s, u)!.price + 20 <= s.players[0]!.gold) s = must(s, { type: 'upgrade', unitId: u.id }, log);
  }
  for (const spy of spiesOf(s, 0)) {
    const plan = spy.city === null || (spy.arrived && spy.mission === 'watch') ? suggestMission(s, spy) : null;
    if (plan) s = must(s, { type: 'sendSpy', spyId: spy.id, cityId: plan.city.id, mission: plan.mission }, log);
  }
  const tech = s.players[0]!.research ? null : suggestResearch(s, 0);
  if (tech) s = must(s, { type: 'setResearch', tech }, log);
  return must(s, { type: 'endTurn' }, log);
}
