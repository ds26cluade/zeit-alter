// Spielt zwei Runden zu zweit über einen laufenden Server und räumt danach auf.
// Aufruf: npm run probe -- [Adresse des Servers] [Adresse der Spielseite]
const [server = 'http://localhost:8787', origin = 'http://localhost:8123'] = process.argv.slice(2);
const check = (ok, what) => {
  console.log(ok ? 'ok    ' : 'FEHLER', what);
  if (!ok) process.exitCode = 1;
};
const http = async (path, body, from = origin) => {
  const r = await fetch(server + path, { headers: { Origin: from, 'Content-Type': 'application/json' }, ...(body && { method: 'POST', body: JSON.stringify(body) }) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

/** Verbindung, die alle Nachrichten sammelt. */
class Seat {
  got = [];
  constructor(code) {
    this.ws = new WebSocket(`${server.replace(/^http/, 'ws')}/rooms/${code}/socket`, { headers: { Origin: origin } });
    this.ws.onmessage = (e) => this.got.push(e.data === 'pong' ? { t: 'pong' } : JSON.parse(e.data));
    this.open = new Promise((done, fail) => Object.assign(this.ws, { onopen: done, onerror: fail }));
  }
  say(msg) {
    this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  /** Wartet auf die nächste passende Nachricht und vergisst alles davor. */
  async wait(test, ms = 10_000) {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 15))) {
      const k = this.got.findIndex(test);
      if (k >= 0) return this.got.splice(0, k + 1).at(-1);
    }
    throw new Error(`Keine Antwort: ${test}`);
  }
}

check((await http('/rooms', {}, 'https://example.com')).status === 403, 'fremde Seiten werden abgewiesen');
check((await http('/rooms', { civ: 'rome' })).status === 400, 'unvollständige Partien werden abgewiesen');
check((await http('/rooms/ZZZZZZ')).status === 404, 'unbekannter Raum');
const made = await http('/rooms', { civ: 'rome', rivals: 2, difficulty: 'easy', world: 'continent', length: 'short' });
check(made.status === 201 && /^[A-Z2-9]{6}$/.test(made.body.code), `Raum eröffnet`);
const { code, token } = made.body;
const a = new Seat(code);
await a.open;
a.say({ t: 'hello', token, seq: 0, hash: 0 });
check((await a.wait((m) => m.t === 'room')).room.seats.length === 1, 'Eröffner wartet');
check((await http(`/rooms/${code}`)).body.open, 'Raum ist frei');
check((await http(`/rooms/${code}/join`, { civ: 'rome' })).status === 409, 'vergebenes Volk wird abgewiesen');
const joined = await http(`/rooms/${code}/join`, { civ: 'egypt' });
check(joined.status === 200, 'beigetreten');
check((await http(`/rooms/${code}/join`, { civ: 'greece' })).status === 409, 'ein Dritter kommt nicht hinein');
const { game } = await a.wait((m) => m.t === 'state');
const b = new Seat(code);
await b.open;
b.say({ t: 'do', id: 1, cmd: { type: 'upgradeAll' } });
b.say({ t: 'hello', token: joined.body.token, seq: 0, hash: 0 });
check((await b.wait((m) => m.t === 'state')).game.seed === game.seed, 'beide sehen dieselbe Welt');
b.say('ping');
await b.wait((m) => m.t === 'pong');
const settler = (p) => game.units.find((u) => u.owner === p && u.type === 'settler').id;
a.say({ t: 'do', id: 7, cmd: { type: 'foundCity', unitId: settler(0) } });
b.say({ t: 'do', id: 8, cmd: { type: 'foundCity', unitId: settler(1) } });
const own = (id) => (m) => m.t === 'did' && m.entries[0].id === id;
await Promise.all([a, b].flatMap((s) => [s.wait(own(7)).then(() => s.wait(own(8)))]));
check(true, 'beide gründen gleichzeitig und sehen es voneinander');
a.say({ t: 'do', id: 9, cmd: { type: 'endTurn' } });
a.say({ t: 'do', id: 10, cmd: { type: 'foundCity', unitId: settler(1) } });
check((await a.wait((m) => m.t === 'no')).id === 10, 'unerlaubte Züge werden abgewiesen');
for (let round = 0; round < 2; round++) {
  a.say({ t: 'ready', on: true });
  await b.wait((m) => m.t === 'room' && m.room.seats[0].ready);
  const start = Date.now();
  b.say({ t: 'ready', on: true });
  const end = (m) => m.t === 'did' && m.entries[0].cmd.type === 'endTurn';
  await Promise.all([a.wait(end), b.wait(end)]);
  console.log(`       Rundenende nach ${Date.now() - start} ms`);
}
b.ws.close();
check(!(await a.wait((m) => m.t === 'room' && !m.room.seats[1].online)).room.seats[1].online, 'Abwesenheit wird gemeldet');
const again = new Seat(code);
await again.open;
again.say({ t: 'hello', token: joined.body.token, seq: 0, hash: 0 });
check((await again.wait((m) => m.t === 'state')).game.turn === 3, 'Rückkehr in Runde 3');
again.say({ t: 'leave' });
await a.wait((m) => m.t === 'did' && m.entries[0].cmd.type === 'retire');
a.say({ t: 'leave' });
await a.wait((m) => m.t === 'gone');
check((await http(`/rooms/${code}`)).status === 404, 'Raum ist gelöscht');
process.exit();
