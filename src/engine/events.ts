import type { BuildId, WonderId } from '../data/buildings';
import type { WayId, WorkId } from '../data/improvements';
import type { MissionId } from '../data/missions';
import type { TechId } from '../data/techs';
import type { UnitTypeId } from '../data/units';
import type { Deal } from './state';

/** Was ein Befehl bewirkt hat. Dient der Anzeige, der Spielstand enthält alles Nötige bereits. */
export type GameEvent =
  /** Ein Schritt auf ein Nachbarfeld samt den dabei entdeckten Feldern. Schiffe nehmen ihre Ladung mit. */
  | { type: 'step'; unitId: number; owner: number; from: number; to: number; revealed: number[]; cargo?: number[] }
  | { type: 'arrived'; unitId: number }
  | { type: 'orderBlocked'; unitId: number; owner: number; reason: 'terrain' | 'enemy' }
  | { type: 'turnStarted'; turn: number }
  | { type: 'cityFounded'; cityId: number }
  | { type: 'cityGrew'; cityId: number }
  | { type: 'cityStarved'; cityId: number; /** Statt eines Einwohners hört dieser Siedler auf mitzuhelfen. */ unitId?: number }
  | { type: 'unrest'; cityId: number }
  | { type: 'calm'; cityId: number }
  | { type: 'built'; cityId: number; item: BuildId }
  /** Ein anderes Volk war in der Stadt `to` schneller. */
  | { type: 'wonderLost'; cityId: number; item: WonderId; to: number }
  | { type: 'techDone'; player: number; tech: TechId }
  | { type: 'workDone'; unitId: number; kind: WorkId; tile: number }
  /** Eine in Auftrag gegebene Straße ist vollständig. */
  | { type: 'roadDone'; unitId: number; owner: number; tile: number; way: WayId }
  /** Der automatische Pionier findet keine Stadt mehr, die er anschließen könnte. */
  | { type: 'roadsDone'; unitId: number; owner: number }
  /** Ein Schiff hat seine Ladung wie befohlen an Land gebracht. */
  | { type: 'landed'; unitId: number; owner: number; tile: number; count: number }
  /** Es gibt nichts Erreichbares mehr zu entdecken. */
  | { type: 'explored'; unitId: number; owner: number }
  /** Ein Schiff dieses Volkes hat als erstes die Welt umrundet. */
  | { type: 'worldCircled'; owner: number; unitId: number }
  | { type: 'goalStarted'; player: number; cityId: number }
  /** Angriff einer Einheit oder Stadt. Die Lebenspunkte gelten nach dem Kampf. */
  | {
      type: 'combat';
      attacker: { unit?: number; city?: number; owner: number; hp: number };
      defender: { unit?: number; city?: number; owner: number; hp: number };
      from: number; to: number; dealt: number; taken: number;
      /** Luftkampf: Ein Jäger (defender) hat das angreifende Flugzeug vor dem Ziel gestellt. */
      intercepted?: true;
    }
  | { type: 'unitLost'; unitId: number; unit: UnitTypeId; owner: number; by: number }
  | { type: 'unitCaptured'; unitId: number; unit: UnitTypeId; from: number; by: number }
  | { type: 'cityCaptured'; cityId: number; from: number; by: number }
  | { type: 'eliminated'; player: number }
  | { type: 'met'; a: number; b: number }
  /** `ally` ist das angegriffene Volk, dem `by` als Verbündeter beisteht. */
  | { type: 'warDeclared'; by: number; on: number; ally?: number }
  | { type: 'dealMade'; by: number; to: number; deal: Deal; price: number }
  /** `by` hat gekündigt, `null` heißt abgelaufen. */
  | { type: 'pactEnded'; a: number; b: number; by: number | null; kind: 'ally' | 'pass' }
  | { type: 'peaceMade'; a: number; b: number }
  | { type: 'routeOpened'; cityId: number; to: number }
  | { type: 'routeClosed'; owner: number; cityId: number; to: number; reason: 'war' | 'captured' }
  /** Beginn einer Plünderung, sie dauert an, solange die feindliche Einheit auf dem Weg steht. */
  | { type: 'routeRaided'; owner: number; by: number; cityId: number; to: number }
  | { type: 'upgraded'; unitId: number; owner: number; from: UnitTypeId; to: UnitTypeId }
  | { type: 'spyArrived'; owner: number; cityId: number }
  /** Der Auftrag ist hier nicht mehr möglich, der Spion beobachtet nur noch. */
  | { type: 'spyIdle'; owner: number; spyId: number; cityId: number }
  /** Gelungener Auftrag, `amount` ist gestohlenes Gold oder zerstörte Produktion. Das Opfer erfährt den Täter nicht. */
  | { type: 'spyDone'; owner: number; on: number; cityId: number; mission: MissionId; amount: number }
  | { type: 'spyFailed'; owner: number; on: number; cityId: number; caught: boolean }
  | { type: 'gameOver' };
