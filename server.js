// WALLET GUARDIANS 서버: 게임 파일 제공 + 멀티 방 목록·메시지 중계
// 게임 계산은 방장 브라우저가 하고 서버는 전달만 하므로 작은 무료 서버로도 충분하다.
const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8080, ROOT = path.join(__dirname, 'public'), MAX_ROOMS = +process.env.MAX_ROOMS || 200;
const ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean); // 게임을 다른 주소(깃허브 페이지 등)에서 열 때만 필요. 비우면 모두 허용
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.webp': 'image/webp', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json; charset=utf-8' };
const zip = new Map(); // 압축 결과 보관 (js/html/txt)

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  let p; try { p = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (p === '/health') { res.writeHead(200); return res.end('ok'); }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('없는 파일이에요'); }
    const ext = path.extname(file), tag = `"${st.size.toString(36)}-${st.mtimeMs.toString(36)}"`, head = { 'Content-Type': TYPES[ext] || 'application/octet-stream', ETag: tag, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' };
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
    if (/\.(html|js|txt)$/.test(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      const send = buf => { res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': buf.length }); res.end(req.method === 'HEAD' ? undefined : buf); }, hit = zip.get(file);
      if (hit && hit.tag === tag) return send(hit.buf);
      return fs.readFile(file, (e, d) => { if (e) { res.writeHead(500); return res.end(); } zlib.gzip(d, (e2, buf) => { if (e2) { res.writeHead(500); return res.end(); } zip.set(file, { tag, buf }); send(buf); }); });
    }
    res.writeHead(200, { ...head, 'Content-Length': st.size }); if (req.method === 'HEAD') return res.end(); fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
});

/* ---- 방: 방장이 만들고(open), 나머지가 들어온다(join). 방장이 나가면 방도 사라진다 ---- */
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 32 * 1024, verifyClient: ({ origin }) => !ORIGINS.length || ORIGINS.includes(origin) });
const rooms = new Map(); let seq = 0;
const say = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };
const list = () => [...rooms.values()].map(r => ({ id: r.id, title: r.title, n: r.in.size, max: r.max, on: r.on }));
let dirty = false; const push = () => { dirty = true; };
setInterval(() => { if (!dirty) return; dirty = false; const l = list(); for (const c of wss.clients) if (!c.room) say(c, { op: 'rooms', l }); }, 400);
function out(ws) {
  const r = ws.room; if (!r) return; ws.room = null; r.in.delete(ws.id);
  if (r.host === ws) { for (const c of r.in.values()) { c.room = null; say(c, { op: 'closed' }); } rooms.delete(r.id); } else for (const c of r.in.values()) say(c, { op: 'left', id: ws.id });
  push();
}
const text = (s, n) => [...String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim()].slice(0, n).join('');
wss.on('connection', ws => {
  ws.id = 'p' + (++seq).toString(36); ws.alive = true; ws.room = null; ws.cnt = 0; ws.on('pong', () => { ws.alive = true; }); ws.on('error', () => { });
  say(ws, { op: 'hi', id: ws.id, l: list() });
  ws.on('message', raw => {
    if (++ws.cnt > 150) return; // 1초에 150개 넘게 보내면 무시
    let m; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return; const r = ws.room;
    if (m.op === 'm') { if (!r) return; const o = JSON.stringify({ op: 'm', from: ws.id, d: m.d }); if (m.to) { const c = r.in.get(m.to); if (c && c.readyState === 1) c.send(o); } else for (const c of r.in.values()) if (c !== ws && c.readyState === 1 && (!m.drop || c.bufferedAmount < 60000)) c.send(o); }
    else if (m.op === 'open') { if (r) out(ws); if (rooms.size >= MAX_ROOMS) return say(ws, { op: 'no', why: 'busy' }); const id = 'r' + (++seq).toString(36), n = { id, title: text(m.title, 16) || '지갑 수호대', max: Math.min(4, Math.max(2, m.max | 0)), on: false, host: ws, in: new Map([[ws.id, ws]]) }; rooms.set(id, n); ws.room = n; say(ws, { op: 'in', room: id, host: ws.id, peers: [] }); push(); }
    else if (m.op === 'join') { if (r) out(ws); const n = rooms.get(m.room); if (!n) return say(ws, { op: 'no', why: 'gone' }); if (n.on) return say(ws, { op: 'no', why: 'on' }); if (n.in.size >= n.max) return say(ws, { op: 'no', why: 'full' }); for (const c of n.in.values()) say(c, { op: 'came', id: ws.id }); say(ws, { op: 'in', room: n.id, host: n.host.id, peers: [...n.in.keys()] }); n.in.set(ws.id, ws); ws.room = n; push(); }
    else if (m.op === 'on') { if (r && r.host === ws) { r.on = !!m.v; push(); } }
    else if (m.op === 'leave') { out(ws); say(ws, { op: 'rooms', l: list() }); }
  });
  ws.on('close', () => out(ws));
});
setInterval(() => { for (const c of wss.clients) c.cnt = 0; }, 1000);
setInterval(() => { for (const c of wss.clients) { if (!c.alive) { c.terminate(); continue; } c.alive = false; c.ping(); } }, 25000);
server.listen(PORT, () => console.log(`WALLET GUARDIANS → http://localhost:${PORT}`));
