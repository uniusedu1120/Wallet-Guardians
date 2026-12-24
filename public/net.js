/* 멀티 통신: 게임 쪽에서는 어디에 연결됐는지 몰라도 된다
   - 서버(server.js)로 열었을 때: 웹소켓 (/ws). 게임 파일과 서버 주소가 다르면 config.js의 WG_SERVER에 적는다
   - 클로드 아티팩트로 열었을 때: room 기능 (테스트용)
   connect() → { id, onRooms(fn), open({title,max}), join(roomId) }  /  방 → { id, host, peers, send(d,to), blast(d), on(fn), onJoin, onLeave, onClosed, setOn(bool), leave() } */
const emitter = () => { const L = new Set(); const f = fn => { L.add(fn); return () => L.delete(fn); }; f.fire = (...a) => [...L].forEach(x => x(...a)); return f; };
const mkRoom = o => ({ onJoin: emitter(), onLeave: emitter(), onClosed: emitter(), on: emitter(), ...o });
export const WHY = { full: '방이 가득 찼어요', gone: '사라진 방이에요', on: '이미 시작한 방이에요', busy: '지금은 방이 너무 많아요', net: '연결이 끊겼어요', none: '여기서는 같이하기를 쓸 수 없어요' };

function socket(url) {
  return new Promise((res, rej) => {
    let ws; try { ws = new WebSocket(url); } catch (e) { return rej(new Error('none')); }
    const say = o => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); }, rooms = emitter(); let me = null, room = null, wait = null, last = [];
    const t = setTimeout(() => { ws.close(); rej(new Error('net')); }, 60000); // 무료 클라우드는 잠들었다 깨는 데 1분 가까이 걸린다
    const enter = m => new Promise((ok, no) => { wait = { ok, no }; say(m); });
    const api = { kind: 'server', get id() { return me; }, onRooms(fn) { const off = rooms(fn); fn(last); return off; }, open: ({ title, max }) => enter({ op: 'open', title, max }), join: id => enter({ op: 'join', room: id }), onDown: emitter(), close() { ws.close(); } };
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch (_) { return; }
      if (m.op === 'm') { if (room) room.on.fire(m.from, m.d); }
      else if (m.op === 'hi') { clearTimeout(t); me = m.id; last = m.l; res(api); }
      else if (m.op === 'rooms') { last = m.l; rooms.fire(last); }
      else if (m.op === 'in') { room = mkRoom({ id: m.room, host: m.host, me, peers: new Set(m.peers), send: (d, to) => say({ op: 'm', d, to }), blast: d => say({ op: 'm', d, drop: 1 }), setOn: v => say({ op: 'on', v }), leave() { room = null; say({ op: 'leave' }); } }); if (wait) wait.ok(room); wait = null; }
      else if (m.op === 'no') { if (wait) wait.no(new Error(m.why)); wait = null; }
      else if (m.op === 'came') { if (room) { room.peers.add(m.id); room.onJoin.fire(m.id); } }
      else if (m.op === 'left') { if (room) { room.peers.delete(m.id); room.onLeave.fire(m.id); } }
      else if (m.op === 'closed') { const r = room; room = null; if (r) r.onClosed.fire('host'); }
    };
    ws.onclose = () => { clearTimeout(t); rej(new Error('net')); if (wait) wait.no(new Error('net')); wait = null; const r = room; room = null; if (r) r.onClosed.fire('net'); api.onDown.fire(); };
  });
}

/* 클로드 아티팩트: 로비 presence에 방 정보를 올리고, 방마다 이름 있는 room에 모인다 */
async function claudeRoom() {
  const R = await Promise.race([window.claude.use('room'), new Promise(r => setTimeout(() => r(null), 8000))]); if (!R) throw new Error('none');
  for (let i = 0; i < 40 && !(R.connected() && R.peers().some(p => p.sameTab)); i++) await new Promise(r => setTimeout(r, 200));
  const mine = R.peers().find(p => p.sameTab); if (!mine || !R.connected()) throw new Error('none');
  const me = mine.peer, ads = () => R.peers().filter(p => p.presence && p.presence.ad && p.peer !== me).map(p => ({ id: String(p.presence.ad.id), title: String(p.presence.ad.title).slice(0, 16), n: +p.presence.ad.n || 1, max: +p.presence.ad.max || 4, on: !!p.presence.ad.on, host: p.peer }));
  const enter = async (id, host, ad) => {
    const N = await R.join(id), known = new Set(); let live = true; const seen = {};
    const room = mkRoom({ id, host, me, peers: known, send: (d, to) => { N.emit('m', { to, d }).catch(() => { }); }, blast: d => { N.presence({ s: d }).catch(() => { }); }, setOn(v) { ad.on = v; R.presence({ ad: { ...ad } }); }, leave() { live = false; if (ad) R.presence({ ad: null }); N.leave().catch(() => { }); } });
    N.on('m', m => { if (live && !m.sameTab && m.data && (!m.data.to || m.data.to === me)) room.on.fire(m.peer, m.data.d); });
    N.onPeers(c => { if (!live) return; c.joined.forEach(p => { if (p.peer !== me && !known.has(p.peer)) { known.add(p.peer); room.onJoin.fire(p.peer); } }); c.left.forEach(p => { if (known.delete(p.peer)) { if (p.peer === host) { live = false; room.onClosed.fire('host'); } else room.onLeave.fire(p.peer); } }); c.peers.forEach(p => { const s = p.presence.s; if (p.peer !== me && s && seen[p.peer] !== s) { seen[p.peer] = s; room.on.fire(p.peer, s); } }); if (ad && ad.n !== known.size + 1) { ad.n = known.size + 1; R.presence({ ad: { ...ad } }); } });
    return room;
  };
  return { kind: 'claude', id: me, onRooms(fn) { fn(ads()); return R.onPeers(() => fn(ads())); }, onDown: emitter(), close() { },
    async open({ title, max }) { const id = 'g-' + Math.random().toString(36).slice(2, 9), ad = { id, title, max, n: 1, on: false }, r = await enter(id, me, ad); await R.presence({ ad: { ...ad } }); return r; },
    async join(id) { const a = ads().find(x => x.id === id); if (!a) throw new Error('gone'); if (a.on) throw new Error('on'); if (a.n >= a.max) throw new Error('full'); return enter(id, a.host, null); } };
}
let conn = null;
export function connect() {
  if (conn) return conn; const cfg = (window.WG_SERVER || '').trim();
  conn = (window.claude && window.claude.use && !cfg ? claudeRoom() : socket(cfg || location.origin.replace(/^http/, 'ws') + '/ws')).then(c => { c.onDown(() => { conn = null; }); return c; }); conn.catch(() => { conn = null; }); return conn;
}
