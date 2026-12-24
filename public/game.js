import * as THREE from 'three';
import { connect, WHY } from './net.js';
import { GLTFLoader } from './lib/loaders/GLTFLoader.js';

/* ================= 설정: 디자인 패키지 JSON(V3) 수치 + 게임용 추가값 ================= */
/* ================= 인원별 구성 (1~4명) =================
   spawn: 라운드별 등장 간격(초, 랜덤) / group: 한꺼번에 2~3마리 나올 확률 / max: 동시 최대 마리 / boss: 라운드별 보스 체력 / guard: 보스전 때 같이 나오는 마리 수
   atk: 라운드별 동시에 공격하는 수 / hp: 몬스터 추가 체력 / cancel: 할부 취소에 필요한 타수 / legs: 분노 돌진 추가 구간 / planes: [평소, 분노] 비행기
   needs: 동시 필요소비 / needEvery, itemEvery: 등장 간격(초) / items: 동시 아이템 / nearName: 가까운 몬스터만 이름 표시 / tag: 이름표·체력바 크기 */
const PARTY_SET = {
  1: { spawn: [[1.5, 6.4], [1.4, 5.8], [1.3, 5.7]], group: [.15, .18, .2], max: 7, boss: [24, 34, 42], guard: [2, 3, 4], atk: [2, 3, 4], hp: 0, cancel: 3, legs: 4, planes: [1, 3], needs: 2, needEvery: [8, 13], items: 1, itemEvery: [13, 19], nearName: false, tag: 1 },
  2: { spawn: [[.9, 3.6], [.8, 3.2], [.75, 3.1]], group: [.16, .2, .22], max: 9, boss: [38, 54, 66], guard: [3, 4, 5], atk: [3, 4, 5], hp: 0, cancel: 4, legs: 4, planes: [1, 3], needs: 3, needEvery: [6, 9.5], items: 1, itemEvery: [10, 14], nearName: false, tag: .95 },
  3: { spawn: [[.6, 2.5], [.55, 2.25], [.5, 2.2]], group: [.18, .22, .24], max: 11, boss: [52, 74, 90], guard: [4, 5, 6], atk: [4, 5, 6], hp: 1, cancel: 6, legs: 5, planes: [2, 4], needs: 4, needEvery: [4.5, 7.2], items: 2, itemEvery: [8, 11.5], nearName: true, tag: .82 },
  4: { spawn: [[.45, 1.9], [.42, 1.7], [.4, 1.7]], group: [.2, .24, .26], max: 13, boss: [67, 95, 114], guard: [5, 6, 7], atk: [5, 6, 7], hp: 1, cancel: 8, legs: 5, planes: [2, 4], needs: 5, needEvery: [3.6, 6], items: 2, itemEvery: [6.5, 9.5], nearName: true, tag: .75 },
};
const PARTY = n => PARTY_SET[n]; for (const n in PARTY_SET) PARTY_SET[n].notes = n > 2 ? [3, 5] : [2, 4]; // 헤드셋 음표 수 [평소, 분노]
let party = PARTY(1);
const U = .75; // 전체 크기 배율: 캐릭터·몬스터·보스·아이템·발사체·판정
const CFG = {
  startAssets: 10000000, lifeStart: 85, lifeMax: 100, hearts: 5,
  holdSec: 1.25 / 0.9, holdRange: 1.9 * U, needTtl: 6,     // 필요소비: 초록 원 안에 서 있으면 자동으로 참 (속도 -10% = 약 1.39초), 6초 안에
  comboStep: 10000,                 // 결제 속도·고민은 DESIRE에서 몬스터별로
  paySpeed: 1.3, hitCost: 10000, koCost: 100000, koLife: 6, hitLife: 3, bossLife: 6, hitInvul: 2, stunSec: 5, coinValue: 10000,
  salary: 150000, salaryDay: 10, daySec: 5, days: 30,
  walkSpeed: 5, runSpeed: 9, size: 2 / 3 * U, throwRange: 6.5, throwSpeed: 17, autoRange: 7, homing: 3.5,   // 이 거리 안 가장 가까운 적에게 자동 조준
  eventEvery: [34, 52], eventReward: 50000, eventTime: 16,
};
// atk: 공격 방식 (pearl 펄 발사 / slam 점프 찍기 / pulse 주변 파동 / fan 버튼 3발 / rush 직선 돌진), rng: 공격 사거리
// pay: 결제까지 걸리는 초 / think: [몇 초마다 고민, 몇 초 동안] — 싸면 고민 없이 바로, 비싸면 자주 오래 망설임(그동안 결제 시계 정지)
const DESIRE = [
  { id: 'm_cafe', drain: 1, atk: 'pearl', rng: 6, wind: .55, name: '카페 음료', price: 7000, hp: 1, w: 3, pay: 2.5, think: null },
  { id: 'm_delivery', drain: 1, atk: 'slam', rng: 5, wind: .5, name: '외식·배달', price: 18000, hp: 2, w: 3, pay: 3.2, think: [2, .5] },
  { id: 'm_subscription', drain: 2, atk: 'pulse', rng: 2.7 * U, wind: .8, name: '구독 서비스', price: 29000, hp: 3, w: 2.4, pay: 5.4, think: [3, 1.5] },
  { id: 'm_leisure', drain: 3, atk: 'fan', rng: 6, wind: .7, name: '취미·여가', price: 80000, hp: 4, w: 1.6, pay: 7.7, think: [2.6, 1.8] },
  { id: 'm_fashion', drain: 4, atk: 'rush', rng: 6, wind: .85, name: '유행 의류', price: 120000, hp: 6, w: 1.1, pay: 8.1, think: [2.4, 2.2] },
];
// 라운드 보스 (패키지 BossRounds_V4 수치). price: 30일까지 못 잡으면 결제되는 금액, prize: 처치 보상
const BOSSES = [
  { id: 'b_sneaker', name: '한정판 운동화', hp: 24, r: 1, price: 600000, prize: 300000, hit: 30000, color: 0x3fd6b0, css: '#7dffd8', boss: true },
  { id: 'b_phone', name: '신상 스마트폰', hp: 34, r: 2, price: 1500000, prize: 500000, hit: 40000, color: 0x9a6bff, css: '#cfa8ff', boss: true, bill: 250000, every: 6.5, charge: 2.4, rageEvery: 3.2, rageCharge: 1.8 },
  { id: 'b_ticket', name: '해외 여행 티켓', hp: 42, price: 3000000, prize: 800000, hit: 50000, color: 0xffb03a, css: '#ffd08a', boss: true, r: 3, every: 6, warn: 1.35 },
  // 라운드마다 기존 보스와 이 보스 중 하나가 무작위로 나온다
  { id: 'b_headset', name: '프리미엄 헤드셋', hp: 24, r: 1, price: 700000, prize: 300000, hit: 30000, color: 0x38c8ff, css: '#8fe6ff', boss: true, fresh: true, every: 3.2, rageEvery: 2.3 },
  { id: 'b_pc', name: '게이밍 컴퓨터', hp: 34, r: 2, price: 2000000, prize: 500000, hit: 40000, color: 0xa066ff, css: '#cdb0ff', boss: true, fresh: true, every: 2.8, rageEvery: 2 },
  { id: 'b_bag', name: '명품가방', hp: 42, r: 3, price: 4000000, prize: 800000, hit: 50000, color: 0xffb83a, css: '#ffcf86', boss: true, fresh: true, every: 5, rageEvery: 4.8 },
];
const BOSS_DAY = 18;
// 매번 달라지는 가격: 배달·의류·음료 (커피는 고정). 비싸게 뽑히면 체력도 늘어난다
const priceIn = (a, b, s) => Math.round(rand(a, b) / s) * s;
function priceTag(d) {
  if (d.id === 'm_cafe') return Math.random() < .5 ? { ...d, model: 'm_coffee', name: '커피' } : { ...d, model: 'm_drink', name: '음료', price: priceIn(4500, 9500, 500) };
  if (d.id === 'm_delivery') { const p = priceIn(12000, 36000, 500); return { ...d, price: p, hp: p >= 25000 ? 3 : 2 }; }
  if (d.id === 'm_fashion') { const p = priceIn(49000, 249000, 5000) - 1000; return { ...d, price: p, hp: clamp(Math.round(p / 30000) + 2, 4, 8) }; }
  return d;
}
const NEEDS = [
  { id: 'n_shelter', name: '주거비·월세', price: 180000, up: 12, down: 20 },
  { id: 'n_groceries', name: '식비·생필품', price: 25000, up: 10, down: 20 },
  { id: 'n_transit', name: '교통비', price: 5000, up: 6, down: 12 },
  { id: 'n_utilities', name: '공과금', price: 45000, up: 10, down: 16 },
  { id: 'n_healthcare', name: '의료·보험비', price: 70000, up: 15, down: 15 },
];
const SPECIALS = {
  heart: { color: 0xff5a78, w: 2 },   // 하트 +1 (가득 차 있으면 생활력 +8)
  gold: { color: 0xffc21a, dur: 6, w: 2 },   // 시간이 아니라 던지는 횟수
  speed: { color: 0xffd23e, dur: 8 }, shield: { color: 0x4aa8ff, dur: 8 },
  pierce: { color: 0x7ad7ff, dur: 6, w: 1.5 },   // 던지는 횟수. 몬스터를 뚫고 끝까지 날아간다
  bomb: { color: 0xff7a45 }, jackpot: { color: 0x3fe08f, value: 100000 },
};
const CHARS = [
  { id: 'bear', name: '뱅크', x: 0.75, z: -0.35, yaw: -0.12 }, { id: 'fox', name: '펀디', x: 2.75, z: -0.9, yaw: 0.1 },
  { id: 'rabbit', name: '머니', x: 5.1, z: -0.45, yaw: 0.24 }, { id: 'penguin', name: '코니', x: 1.55, z: 1.8, yaw: -0.1 },
];
const PADS = [{ x: -11.15, z: 1.65 }, { x: 11.15, z: -1.65 }, { x: -5.5, z: -6.9 }, { x: 5.5, z: 6.9 }];
const DECK_Y = 0.78, STREET_Y = -0.15, BOUND_X = 9.2, BOUND_Z = 4.9;
const F_T = '"WG","Malgun Gothic",sans-serif', F_A = '"WG","Malgun Gothic",sans-serif'; let inApp = false; // 게임 제목·숫자 / 게임 글 / 휴대폰 속 금융앱
const face = wt => inApp ? F_A : F_T;
const SCEN = [
  { loss: 5000000, from: '02-3480-**** (서울중앙지검)', msg: '서울중앙지검 수사관입니다. 귀하 명의 계좌가 범죄에 연루되었습니다. 자금을 보호하려면 지금 안내하는 안전계좌로 이체하세요.', ok: '전화를 끊고 112나 금융감독원(1332)에 직접 확인한다', bad: ['수사 협조니까 안내받은 안전계좌로 이체한다', '계좌번호는 숨기고 주민번호만 알려준다'], why: '검찰·경찰은 전화로 이체를 요구하지 않아요. "안전계좌"는 존재하지 않습니다.' },
  { loss: 1000000, from: '010-5521-**** (엄마)', msg: '엄마 폰 액정 깨져서 친구 폰으로 문자해. 급하게 문화상품권 핀번호 좀 찍어서 보내줘.', ok: '기존에 저장된 번호로 직접 전화해 본인인지 확인한다', bad: ['급해 보이니 바로 핀번호를 보낸다', '문자로 이것저것 물어보고 맞으면 보낸다'], why: '가족을 사칭한 메신저피싱이에요. 반드시 원래 알던 번호로 직접 통화로 확인하세요.' },
  { loss: 3000000, from: '[배송불가] 택배 알림', msg: '주소 불일치로 배송이 보류되었습니다. 아래 링크에서 주소를 수정해 주세요. http://bit-xx.kr/addr', ok: '링크를 누르지 않고 택배사 공식 앱에서 확인한 뒤 문자를 삭제한다', bad: ['일단 링크를 눌러서 주소를 수정한다', '링크에서 본인 인증번호를 입력한다'], why: '출처 불명의 링크는 악성 앱 설치로 이어질 수 있어요. 공식 앱·사이트로만 확인하세요.' },
  { loss: 2000000, from: '1588-**** (저금리 대출)', msg: '고객님은 정부지원 저금리 대환대출 승인 대상입니다. 단, 보증보험료 200만원을 먼저 입금하셔야 진행됩니다.', ok: '선입금 요구는 사기라고 판단하고 거절·차단한다', bad: ['200만원만 내면 되니 입금한다', '대출 서류 사진을 먼저 보낸다'], why: '대출 전에 돈을 먼저 요구하면 100% 사기예요. 정식 금융기관은 선입금을 요구하지 않습니다.' },
  { loss: 4000000, from: 'VIP 투자 리딩방 초대', msg: '원금 보장, 월 30% 수익! 오늘까지만 VIP방 입장 가능합니다. 입장료 입금 후 종목을 알려드려요.', ok: '원금보장·고수익 약속은 사기 신호이므로 무시하고 신고한다', bad: ['월 30%면 대박이니 소액만 넣어본다', '지인에게도 알려주고 같이 들어간다'], why: '원금 보장과 고수익을 동시에 약속하는 투자는 없어요. 금융감독원 불법금융 신고센터에 신고하세요.' },
  { loss: 5000000, from: 'OO카드 보안센터', msg: '고객님 카드가 해외에서 도용 의심됩니다. 보안 앱을 설치하면 상담원이 원격으로 도와드립니다.', ok: '앱을 설치하지 않고 카드 뒷면의 공식 번호로 직접 전화한다', bad: ['안내받은 보안 앱을 설치한다', '상담원에게 카드번호와 CVC를 알려준다'], why: '원격제어 앱을 깔면 폰이 통째로 넘어가요. 카드사에는 공식 번호로 직접 전화하세요.' },
  { loss: 3000000, from: '정부24 재난지원 안내', msg: '재난지원금 지급 대상자입니다. 링크에서 신분증 사진과 계좌번호를 입력하면 즉시 입금됩니다.', ok: '링크는 열지 않고 정부 공식 사이트에 직접 접속해 확인한다', bad: ['빨리 받으려고 링크에 정보를 입력한다', '신분증은 빼고 계좌번호만 입력한다'], why: '정부 지원금은 문자 링크로 신분증을 받지 않아요. 공식 사이트에서 직접 조회하세요.' },
  { loss: 2000000, from: '010-8830-**** (친구)', msg: '야 나 지금 급해서 그런데 200만원만 빌려줘. 내 계좌 말고 이 계좌로 보내줘. 내일 바로 갚을게!', ok: '전화나 영상통화로 진짜 친구인지 먼저 확인한다', bad: ['친구 부탁이니 바로 송금한다', '계좌 주인 이름이 달라도 일단 보낸다'], why: '계정이 해킹되면 지인 사칭 메시지가 와요. 송금 전에 목소리로 꼭 확인하세요.' },
];

const $ = id => document.getElementById(id);
const fmt = n => Math.round(n).toLocaleString('ko-KR');
const won = (n, sign) => (n < 0 ? '-' : sign ? '+' : '') + '₩' + fmt(Math.abs(n));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const ease = t => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

const store = { get(k, d) { try { return localStorage.getItem('bc_' + k) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('bc_' + k, v); } catch (e) { } } };

/* ================= 소리: 배경음악 6곡 + 효과음 12종 (WalletGuardians 사운드팩) ================= */
const LEN = { main: 30, select: 34.909093, rush: 26.666667, boss1: 48, boss2: 35.555556, clear: 9.4 };
const SFX = ['click', 'pick', 'coin', 'gain', 'loss', 'spawn', 'attack', 'warn', 'dizzy', 'over', 'bossin', 'plane', 'loot', 'bossdown', 'dodge'];
let AC = null, gB = null, gS = null, volume = +store.get('vol', 70) / 100, music = +store.get('bgm', 60) / 100, wantB = null, curB = null, duck = 1;
const bufs = {}, lastS = {};
function buf(n) { return bufs[n] || (bufs[n] = (async () => { for (const x of n.startsWith('v/') ? ['mp3'] : ['ogg', 'mp3']) try { const r = await fetch(`audio/${n}.${x}`); if (!r.ok) continue; const a = await r.arrayBuffer(), b = await new Promise((res, rej) => { const p = AC.decodeAudioData(a, res, rej); if (p && p.catch) p.catch(rej); }); b.mp3 = x === 'mp3'; return b; } catch (e) { } return null; })()); }
function setVol() { if (!AC) return; const t = AC.currentTime; gB.gain.setTargetAtTime(music * .55 * duck, t, .15); gS.gain.setTargetAtTime(volume, t, .03); }
function ensureAudio() { // 브라우저는 첫 터치/키 입력 뒤에만 소리를 허용한다
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } gB = AC.createGain(); gS = AC.createGain(); gB.gain.value = music * .55; gS.gain.value = volume; gB.connect(AC.destination); gS.connect(AC.destination); SFX.forEach(buf); Object.keys(LEN).forEach((n, i) => setTimeout(() => buf(n), 1500 + i * 500)); if (wantB) playB(); }
  if (AC.state === 'suspended' && !document.hidden) AC.resume();
}
['pointerdown', 'pointerup', 'keydown', 'touchend'].forEach(e => addEventListener(e, ensureAudio, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => { if (AC) document.hidden ? AC.suspend() : AC.resume(); });
function bgm(n) { if (wantB === n) return; wantB = n; if (AC) playB(); }
async function playB() {
  const n = wantB; if (curB) { const o = curB; curB = null; o.g.gain.setTargetAtTime(0, AC.currentTime, .18); o.s.stop(AC.currentTime + 1); } if (!n) return;
  const b = await buf(n); if (!b || wantB !== n || curB) return; const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = b; s.connect(g); g.connect(gB); const st = b.mp3 && b.duration > LEN[n] + .01 ? .025 : 0; if (n !== 'clear') { s.loop = true; s.loopStart = st; s.loopEnd = Math.min(b.duration, st + LEN[n]); } g.gain.setValueAtTime(0, AC.currentTime); g.gain.linearRampToValueAtTime(1, AC.currentTime + .25); s.start(0, st); curB = { s, g, n };
}
const lifeBy = v => { G.life = clamp(G.life + v / (CO.on ? CO.list.length : 1), 0, CFG.lifeMax); }; // 생활력은 함께 쓰므로 오르내리는 값을 인원수로 나눈다
async function sfx(n, v = 1, rate = 1) { // 같이하기: 누군가의 행동에서 난 소리(CO.who)는 그 사람에게만 들린다
  const w = CO.on && CO.who; if (w && w !== CO.mine) { if (CO.sim && CO.host) CO.ev.push(['s', n, v, rate, w.pid]); return; } if (!w) tell('s', n, v, rate); if (window.__sfxlog) window.__sfxlog.push(n); if (!AC || volume <= 0) return; const now = performance.now(), k = n + (rate * 10 | 0); if (now - (lastS[k] || 0) < 70) return; lastS[k] = now; const b = await buf(n); if (!b || AC.state !== 'running') return; const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = b; s.playbackRate.value = rate; g.gain.value = v * .8; s.connect(g); g.connect(gS); s.start(); }
addEventListener('click', e => { const b = e.target.closest && e.target.closest('button'); if (b && !b.closest('#cards') ) sfx('click'); }, true);

/* ================= 렌더러 / 씬 ================= */
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const QUAL = [Math.min(devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1.35 : 1.5), 1, .8]; renderer.setPixelRatio(QUAL[0]);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
function gradTex(stops) { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 256); stops.forEach(([p, k]) => g.addColorStop(p, k)); x.fillStyle = g; x.fillRect(0, 0, 4, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
scene.background = gradTex([[0, '#7fb4dd'], [.6, '#c4dff0'], [1, '#dcecf5']]);
scene.fog = new THREE.Fog('#b4d1e4', 48, 135);
const camera = new THREE.PerspectiveCamera(42, 1, 0.3, 300);
function lights(s, area) {
  const sun = new THREE.DirectionalLight(0xffefd2, 2.5); sun.castShadow = true; sun.shadow.mapSize.setScalar(1024);
  Object.assign(sun.shadow.camera, { left: -area, right: area, top: area, bottom: -area, near: 1, far: 90 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  const fill = new THREE.DirectionalLight(0xbfe0ff, 0.55); fill.position.set(-4, 10, 14);
  s.add(sun, sun.target, new THREE.HemisphereLight(0xd6eaff, 0x7f8aa0, 1.15), fill); return sun;
}
const sun = lights(scene, 12.5); sun.position.set(-13, 26, 11);
function resize() {
  renderer.setSize(innerWidth, innerHeight, false); const a = innerWidth / innerHeight;
  camera.aspect = a; camera.updateProjectionMatrix();
}
addEventListener('resize', () => { camera.clearViewOffset(); viewY = 0; resize(); layoutLobby(); }); resize();

/* ================= 로딩 ================= */
const loader = new GLTFLoader(); let loadedN = 0;
async function load(name) { // 호스팅이 .glb를 못 올려서 gzip+base64 텍스트로 올리고 여기서 푼다
  const r = await fetch(`data/${name}.txt`); if (!r.ok) throw new Error(name + ' ' + r.status);
  const bin = Uint8Array.from(atob(await r.text()), c => c.charCodeAt(0));
  const buf = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const g = await new Promise((res, rej) => loader.parse(buf, '', res, rej));
  $('lin').style.width = (++loadedN / 10 * 100) + '%'; return g;
}
const G = { state: 'loading', t: 0, monsters: [], needs: [], coins: [], specials: [], shots: [], balls: [], buffs: {}, shake: 0, hitstop: 0, assets: CFG.startAssets, disp: CFG.startAssets, income: 0, expense: 0, life: CFG.lifeStart, hearts: CFG.hearts };
const tpl = {}, screenMats = []; let chars = [], player = null, fxTex = null, bossTex = null;
async function boot() {
  try {
    const tl = f => new Promise(res => new THREE.TextureLoader().load(f, res, undefined, () => res(null))), fxP = tl('img/fx.webp'), bfP = tl('img/bossfx.webp');
    const [a, it, ca, bo, bo2, mo, po, ...cs] = await Promise.all([load('arena'), load('items'), load('cars'), load('boss'), load('boss2'), load('mon'), load('pow'), ...CHARS.map(c => load(c.id))]);
    a.scene.traverse(o => {
      if (!o.isMesh) return;
      let p = o, far = false; while (p) { if (p.name.startsWith('far')) far = true; p = p.parent; }
      o.receiveShadow = !far; o.castShadow = false; o.matrixAutoUpdate = false; o.updateMatrix();
      if (/live_financial|live financial/.test(o.material.name)) o.visible = false;
      if (/Cyan screen strip/.test(o.material.name)) o.visible = false;
    });
    scene.add(a.scene);
    const take = g => { g.scene.updateMatrixWorld(true); [...g.scene.children].forEach(c => { c.removeFromParent(); c.traverse(o => { if (o.isMesh) o.castShadow = true; }); const w = new THREE.Group(); w.add(c); tpl[c.name] = w; }); };
    take(it); take(ca); take(bo); take(bo2); take(mo); take(po); prepItems(); for (const k in tpl) if (/^(b_|plane)/.test(k)) tpl[k].traverse(o => { if (o.isMesh && !o.material.userData.lit) { const m = o.material; m.userData.lit = 1; m.metalness = Math.min(m.metalness, .15); if (m.emissive.getHex() === 0) m.emissive.copy(m.color).multiplyScalar(.32); } });
    await Promise.race([Promise.all(['500 16px "WG"', '800 16px "WG"'].map(f => document.fonts.load(f, '가1₩'))), new Promise(r => setTimeout(r, 6000))]).catch(() => { });
    fxTex = await fxP; bossTex = await bfP;
    chars = CHARS.map((d, i) => makeChar(d, cs[i]));
    buildBoard(); buildPhone(); buildCars(); buildPickButtons(); toMenu();
    renderer.compile(scene, camera);
    $('loading').classList.add('hide');
  } catch (e) { console.error(e); $('lerr').textContent = '불러오기 실패: ' + (e && e.message || e); }
}

/* ================= 캔버스 화면 공통 ================= */
function canvasPlane(w, h, pw, ph, opt = {}) {
  const cv = document.createElement('canvas'); cv.width = pw; cv.height = ph;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: !!opt.alpha, toneMapped: false, fog: false, depthWrite: !opt.alpha }));
  return { m, c: cv.getContext('2d'), tex, w: pw, h: ph };
}
function rr(c, x, y, w, h, r, fill) { c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); }
function tx(c, s, x, y, size, color, al = 'left', wt = 700, max) { c.font = `${wt} ${size}px ${face(wt)}`; c.fillStyle = color; c.textAlign = al; if (max) { const w = c.measureText(s).width; if (w > max) c.font = `${wt} ${size * max / w}px ${face(wt)}`; } c.fillText(s, x, y); }

/* ---- 자산 시세 기록: 실제 자산이 움직인 만큼만 움직인다 ---- */
const MK = { line: [], candles: [], t: 0, cur: null };
function resetMarket() { MK.line = [G.assets]; MK.candles = []; MK.cur = { o: G.assets, h: G.assets, l: G.assets, c: G.assets }; MK.t = 0; MK.lt = 0; }
function tickMarket(dt) {
  const v = G.disp, k = MK.cur; k.c = v; k.h = Math.max(k.h, v); k.l = Math.min(k.l, v);
  MK.t += dt; MK.lt += dt;
  if (MK.lt > .5) { MK.lt = 0; MK.line.push(v); if (MK.line.length > 70) MK.line.shift(); BANK.dirty = true; }
  if (MK.t > 2) { MK.t = 0; MK.candles.push(k); if (MK.candles.length > 25) MK.candles.shift(); MK.cur = { o: v, h: v, l: v, c: v }; }
}
function scaleOf(lo, hi, min) { const pad = Math.max(min, (hi - lo) * 1.25) / 2, mid = (lo + hi) / 2; return [mid - pad, mid + pad]; }

/* ================= 전광판: 왼쪽 수익 / 가운데 자산 시세 / 오른쪽 지출 ================= */
const UP = '#7dffc8', DN = '#ff8b97'; let bMid, bIn, bOut, boardT = 0;
const board = { inPop: 0, outPop: 0, inV: 0, outV: 0 };
function buildBoard() {
  const add = (w, h, pw, ph, x, y) => { const p = canvasPlane(w, h, pw, ph); p.m.rotation.x = -.51; p.m.position.set(x, y + .03, x ? -6.12 : -6.06); scene.add(p.m); return p; };
  bMid = add(9.0, 3.25, 1152, 416, 0, 4.1); bIn = add(3.85, 1.78, 532, 252, -6.65, 4.2); bOut = add(3.85, 1.78, 532, 252, 6.65, 4.2);
}
function drawBoard() {
  const c = bMid.c, W = 1152, H = 416; c.textBaseline = 'middle';
  c.fillStyle = '#0c2433'; c.fillRect(0, 0, W, H); c.strokeStyle = '#3fe0d0'; c.lineWidth = 8; c.strokeRect(4, 4, W - 8, H - 8);
  const d = G.disp - CFG.startAssets, pc = d / CFG.startAssets * 100, col = d >= 0 ? UP : DN;
  tx(c, '현재 자산', 40, 52, 38, '#a9dce8'); tx(c, '₩' + fmt(G.disp), 40, 126, 88, '#fff', 'left', 900, 680);
  tx(c, `${d >= 0 ? '▲' : '▼'} ${fmt(Math.abs(d))}`, W - 40, 66, 46, col, 'right', 800); tx(c, `${d >= 0 ? '+' : '-'}${Math.abs(pc).toFixed(2)}%`, W - 40, 124, 46, col, 'right', 800);
  const ks = [...MK.candles, MK.cur], x0 = 40, x1 = W - 190, y0 = 185, y1 = H - 26;
  const [lo, hi] = scaleOf(Math.min(...ks.map(k => k.l)), Math.max(...ks.map(k => k.h)), 120000), Y = v => y1 - (v - lo) / (hi - lo) * (y1 - y0);
  c.strokeStyle = 'rgba(160,215,230,.16)'; c.lineWidth = 2; for (let i = 0; i < 4; i++) { const y = y0 + (y1 - y0) * i / 3; c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke(); }
  const st = (x1 - x0) / 26;
  ks.forEach((k, i) => { const x = x0 + st * (i + .5), u = k.c >= k.o; c.fillStyle = c.strokeStyle = u ? '#35d99a' : '#ff6474'; c.lineWidth = 4; c.beginPath(); c.moveTo(x, Y(k.h)); c.lineTo(x, Y(k.l)); c.stroke(); const a = Y(Math.max(k.o, k.c)), b = Y(Math.min(k.o, k.c)); c.fillRect(x - st * .34, a, st * .68, Math.max(5, b - a)); });
  const y = Y(G.disp); c.setLineDash([10, 8]); c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(x0, y); c.lineTo(x1, y); c.stroke(); c.setLineDash([]);
  rr(c, x1 + 6, y - 21, 148, 42, 8, col); tx(c, (G.disp / 10000).toFixed(1) + '만', x1 + 80, y + 2, 27, '#0c2433', 'center', 900);
  bMid.tex.needsUpdate = true;
  const side = (p, t, v, cl, bg, pop, arrow) => { const c = p.c; c.textBaseline = 'middle'; c.fillStyle = bg; c.fillRect(0, 0, 532, 252); if (pop > 0) { c.globalAlpha = pop * .45; c.fillStyle = cl; c.fillRect(0, 0, 532, 252); c.globalAlpha = 1; } c.strokeStyle = cl; c.lineWidth = 8; c.strokeRect(4, 4, 524, 244); tx(c, arrow + ' ' + t, 266, 70, 46, cl, 'center', 800); tx(c, v, 266, 162, 74 + pop * 10, '#fff', 'center', 900, 470); p.tex.needsUpdate = true; };
  side(bIn, '누적 수익', '+₩' + fmt(board.inV), UP, '#0d3a37', board.inPop, '▲'); side(bOut, '누적 지출', '-₩' + fmt(board.outV), DN, '#401c2b', board.outPop, '▼');
}

/* ================= 스마트폰 금융 앱 (패키지의 FinanceScreen 레이아웃을 실시간으로 그림) ================= */
const BANK = { rows: [], fly: [], dirty: true, acc: 0 }; let phone = null, glare = null, warn = null, warnLight = null;
const ICON = { in: ['↑', '#dff5ec', '#17a27b'], out: ['↓', '#ffe6e2', '#e5604f'], need: ['✓', '#e4edff', '#2f6fe0'], bad: ['!', '#ffe0e4', '#d92f49'] };
function buildPhone() {
  const W = 9.44, H = 5.13, rrect = (S, w, h, r) => { S.moveTo(-w + r, -h); S.lineTo(w - r, -h); S.absarc(w - r, -h + r, r, -Math.PI / 2, 0); S.lineTo(w, h - r); S.absarc(w - r, h - r, r, 0, Math.PI / 2); S.lineTo(-w + r, h); S.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI); S.lineTo(-w, -h + r); S.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5); return S; };
  phone = canvasPlane(2 * W, 2 * H, 1440, 786); const g = new THREE.ShapeGeometry(rrect(new THREE.Shape(), W, H, 1.3), 16), p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + W) / (2 * W), (p.getY(i) + H) / (2 * H));
  const flat = (mat, y, o) => { const m = new THREE.Mesh(g, mat); m.rotation.x = -Math.PI / 2; m.position.y = DECK_Y + y; m.renderOrder = o; scene.add(m); return m; };
  phone.m.geometry = g; phone.m.rotation.x = -Math.PI / 2; phone.m.position.y = DECK_Y + .004; scene.add(phone.m);
  flat(new THREE.ShadowMaterial({ opacity: .2, depthWrite: false }), .012, 2).receiveShadow = true;
  // 테두리: 화면보다 살짝 솟은 검은 베젤 → 화면이 안쪽에 박혀 보인다
  const ring = rrect(new THREE.Shape(), 9.82, 5.48, 1.72); ring.holes.push(rrect(new THREE.Path(), W - .01, H - .01, 1.29));
  const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(ring, { depth: .12, bevelEnabled: true, bevelThickness: .05, bevelSize: .05, bevelOffset: -.05, bevelSegments: 2, curveSegments: 16 }), new THREE.MeshStandardMaterial({ color: 0x05080d, roughness: .28, metalness: .35 })); rim.rotation.x = -Math.PI / 2; rim.position.y = DECK_Y - .09; rim.receiveShadow = true; scene.add(rim);
  // 유리: 가장자리 그늘 + 카메라를 따라 흐르는 반사광
  const mk = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
  const edge = mk(1024, 556, (c, w, h) => { c.lineJoin = 'round'; for (let i = 0; i < 14; i++) { c.strokeStyle = 'rgba(8,24,40,.028)'; c.lineWidth = 3 + i * 3; c.beginPath(); c.roundRect(0, 0, w, h, 70); c.stroke(); } });
  flat(new THREE.MeshBasicMaterial({ map: edge, transparent: true, depthWrite: false, toneMapped: false }), .016, 2);
  glare = mk(512, 256, (c, w, h) => { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.transform(1, 0, -.55, 1, 0, 0); [[170, 90, .085], [285, 26, .06], [430, 60, .045]].forEach(([x, k, a]) => { const q = c.createLinearGradient(x, 0, x + k, 0); q.addColorStop(0, 'rgba(190,225,255,0)'); q.addColorStop(.5, `rgba(190,225,255,${a})`); q.addColorStop(1, 'rgba(190,225,255,0)'); c.fillStyle = q; c.fillRect(x, 0, k, h); }); }); glare.wrapS = THREE.RepeatWrapping;
  flat(new THREE.MeshBasicMaterial({ map: glare, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), .02, 3);
  warn = canvasPlane(13, 3.6, 1300, 360, { alpha: true }); warn.m.rotation.x = -Math.PI / 2; warn.m.position.set(0, DECK_Y + .12, .2); warn.m.renderOrder = 7; warn.m.material.depthTest = false; warn.m.visible = false; scene.add(warn.m);
  warnLight = new THREE.PointLight(0xff1830, 0, 30, 1.2); warnLight.position.set(0, 4, 0); scene.add(warnLight);
}
function record(label, amt, sub, ic) {
  tell('c', label, amt, sub, ic);
  const top = BANK.rows[0];
  if (top && top.label === label && top.amt > 0 === amt > 0 && G.t - top.t < 3) { top.amt += amt; top.t = G.t; top.pop = 1; top.n++; }
  else { BANK.rows.unshift({ label, amt, sub, ic, t: G.t, in: 0, pop: 1, n: 1, day: G.day }); BANK.rows.length = Math.min(6, BANK.rows.length); }
  BANK.fly.push({ amt, t: 0 }); if (BANK.fly.length > 6) BANK.fly.shift();
  if (amt > 0) board.inPop = 1; else board.outPop = 1; BANK.dirty = true;
}
function addIncome(v, label, sub = '입금') { G.assets += v; G.income += v; record(label, v, sub, 'in'); }
function addExpense(v, label, sub = '출금', ic = 'out') { G.assets -= v; G.expense += v; record(label, -v, sub, ic); }
/* ================= 폰 홈 화면 (preview.html 디자인을 가로로) + 알림 ================= */
const APP = { chat: [870, 214], bank: [1052, 214], shop: [1234, 214], food: [1416, 214], wear: [1598, 214], trip: [1780, 214], save: [870, 440], sub: [1598, 440], play: [1780, 440] }, APP_I = ['chat', 'bank', 'shop', 'food', 'wear', 'trip', 'sub', 'play', 'mail'];
const homeImg = new Image(), appImg = new Image(); homeImg.onload = appImg.onload = () => { BANK.dirty = true; }; homeImg.src = 'img/home.webp'; appImg.src = 'img/apps.webp';
const appPos = k => { const [x, y] = APP[k]; return { x: (x - 960) / 101.7, z: (y - 524) / 102.2 }; };
const NOTE = { cur: null, q: [], gap: 0 };
function note(app, title, body, go, top) { if (!top) tell('n', app, title, body); const n = { app, title, body, go, top, t: 0 }; if (top) { NOTE.q = []; NOTE.cur = n; } else if (NOTE.q.length < 3) NOTE.q.push(n); }
function stepNotes(dt) { // true면 다시 그려야 함
  let n = NOTE.cur; if (!n && NOTE.q.length && (G.state === 'play' || G.state === 'boss')) { n = NOTE.cur = NOTE.q.shift(); sfx('click', .9, 1.5); } if (!n) return false;
  n.t += dt; if (n.go && n.t > (n.wait || 1.1) && G.state === 'play') { n.go(); n.go = null; } const len = n.top ? 5 : NOTE.q.length ? 2.8 : 4.2; if (n.t > len && !n.out) n.out = n.t; if (n.out && n.t > n.out + .3) { NOTE.cur = null; return true; } return n.t < 2.6 || !!n.out;
}
function drawPhone() {
  inApp = true; const c = phone.c; if (homeImg.width) c.drawImage(homeImg, 0, 0, 1440, 786); c.save(); c.scale(.75, .75); c.textBaseline = 'middle'; const N = '#24354b', S = '#5d7289';
  const hm = Math.floor(G.t || 0); tx(c, `${9 + Math.floor(hm / 60)}:${String(hm % 60).padStart(2, '0')}`, 150, 52, 32, '#203346', 'left', 800); c.fillStyle = '#203346'; [10, 16, 22, 28].forEach((h, i) => c.fillRect(1690 + i * 11, 66 - h, 8, h)); c.strokeStyle = '#203346'; c.lineWidth = 3; c.beginPath(); c.roundRect(1748, 38, 54, 28, 8); c.stroke(); rr(c, 1753, 43, 38, 18, 4, '#203346');
  tx(c, '나의 생활비 잔액  ›', 166, 184, 32, S, 'left', 600); const k = Math.max(board.inPop, board.outPop); tx(c, fmt(G.disp) + '원', 166, 262, 70 + k * 5, k > .05 ? board.inPop > board.outPop ? '#1c8f62' : '#e2504d' : N, 'left', 800, 540);
  rr(c, 162, 340, 330, 62, 31, '#d5f3e6'); tx(c, '막은 충동 ' + fmt(G.saved || 0) + '원', 327, 372, 30, '#248567', 'center', 700, 290);
  BANK.fly.forEach(f => { if (f.t < 0 || f.t > 1.1) return; c.globalAlpha = Math.min(1, (1.1 - f.t) * 3); tx(c, won(f.amt, 1), 166, 500 - f.t * 26, 46, f.amt > 0 ? '#1c8f62' : '#e2504d', 'left', 800); c.globalAlpha = 1; });
  const ic = (a, x, y, z) => { const i = APP_I.indexOf(a); if (i >= 0 && appImg.width) c.drawImage(appImg, i * 128, 0, 128, 128, x - z / 2, y - z / 2, z, z); };
  const n = NOTE.cur; if (n && APP[n.app] && n.t < 2.5) { const [x, y] = APP[n.app], w = Math.abs(Math.sin(n.t * 6.3)), z = 128 * (1 + .22 * w); c.strokeStyle = '#ff575b'; c.lineWidth = 8; c.globalAlpha = 1 - (n.t * 1.2 % 1); c.beginPath(); c.arc(x, y, 80 + (n.t * 1.2 % 1) * 70, 0, 7); c.stroke(); c.globalAlpha = 1; ic(n.app, x, y, z); }
  for (const a in G.badge || {}) if (APP[a]) { const [x, y] = APP[a]; c.fillStyle = '#ff575b'; c.beginPath(); c.arc(x + 56, y - 56, 25, 0, 7); c.fill(); c.strokeStyle = '#fce5e5'; c.lineWidth = 4; c.stroke(); tx(c, String(Math.min(99, G.badge[a])), x + 56, y - 54, 30, '#fff', 'center', 800, 40); }
  if (n) { // 알림 카드: 평소엔 빈 자리(오른쪽 아래)로 미끄러져 들어오고, 사기 문자는 맨 위에서 내려온다
    const e = n.out ? 1 - Math.min(1, (n.t - n.out) / .3) : ease(Math.min(1, n.t / .4)), w = 980, x = n.top ? 470 : 860 + (1 - e) * 1100, y = n.top ? 74 - (1 - e) * 260 : 596; c.save(); c.shadowColor = 'rgba(38,63,97,.35)'; c.shadowBlur = 30; c.shadowOffsetY = 10; rr(c, x, y, w, 176, 46, 'rgba(255,255,255,.97)'); c.restore(); if (n.top) { c.strokeStyle = '#ff3b4a'; c.lineWidth = 7; c.beginPath(); c.roundRect(x, y, w, 176, 46); c.stroke(); }
    ic(n.app, x + 92, y + 88, 116); tx(c, n.title, x + 176, y + 56, 38, n.top ? '#e2323f' : S, 'left', 700, 600); tx(c, '지금', x + w - 40, y + 56, 28, '#8a9bb0', 'right', 500); tx(c, n.body, x + 176, y + 118, 48, N, 'left', 800, w - 216); }
  c.restore(); inApp = false; phone.tex.needsUpdate = true;
}
function updateScreens(dt) {
  if (stepNotes(dt)) BANK.dirty = true;
  let busy = BANK.dirty; const near = (v, t) => { const n = v + (t - v) * Math.min(1, dt * 7); return Math.abs(t - n) < 1 ? t : n; };
  if (G.disp !== G.assets || board.inV !== G.income || board.outV !== G.expense) busy = true;
  G.disp = near(G.disp, G.assets); board.inV = near(board.inV, G.income); board.outV = near(board.outV, G.expense);
  for (const k of ['inPop', 'outPop']) if (board[k] > 0) { board[k] = Math.max(0, board[k] - dt * 2.2); busy = true; }
  BANK.rows.forEach(r => { if (r.pop > 0) { r.pop = Math.max(0, r.pop - dt * 1.6); busy = true; } if (r.in < 1) { r.in = Math.min(1, r.in + dt * 3); busy = true; } });
  BANK.fly.forEach(f => { f.t += dt * 1.35; busy = true; }); BANK.fly = BANK.fly.filter(f => f.t < 1.15);
  BANK.dirty = BANK.dirty || busy; BANK.acc += dt; boardT += dt;
  if (BANK.dirty && BANK.acc > 1 / 30) { BANK.acc = 0; BANK.dirty = false; drawPhone(); }
  if (boardT > 1 / 12) { boardT = 0; drawBoard(); }
}
const RED = new THREE.Color('#ff3044');
function setScreenAlert(a) { if (!phone) return; phone.m.material.color.setRGB(.93, .94, .95).lerp(RED, a * .8); screenMats.forEach(s => { s.m.color.copy(s.c).lerp(RED, a); s.m.emissive.copy(s.e).lerp(RED, a); }); }
function setWarn(text, sub) {
  if (!text) { warn.m.visible = false; return; }
  const c = warn.c; c.clearRect(0, 0, 1300, 360); c.shadowBlur = 0; rr(c, 10, 10, 1280, 340, 60, 'rgba(70,0,10,.92)'); c.strokeStyle = '#ff3348'; c.lineWidth = 18; c.stroke(); c.textBaseline = 'middle'; c.shadowColor = '#ff2438'; c.shadowBlur = 30;
  tx(c, text, 650, sub ? 145 : 185, 150, '#fff', 'center', 900, 1180); if (sub) tx(c, sub, 650, 275, 70, '#ffb3bb', 'center', 800); warn.tex.needsUpdate = true; warn.m.visible = true;
}

/* ================= 자동차: 광장 둘레 + 한 블록 바깥 순환 도로 + 먼 도로 ================= */
const cars = [], LOOPS = [];
function makeLoop(X0, X1, Z0, Z1, r) { // 반시계 방향 (둥근 모서리)
  const P = [], arc = (cx, cz, a0) => { for (let i = 0; i <= 8; i++) { const a = a0 - i / 8 * Math.PI / 2; P.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } };
  arc(X1 - r, Z1 - r, Math.PI / 2); arc(X1 - r, Z0 + r, 0); arc(X0 + r, Z0 + r, -Math.PI / 2); arc(X0 + r, Z1 - r, Math.PI); P.push(P[0]);
  const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return { P, S, len: S[S.length - 1] };
}
function buildCars() {
  let k = 0; const mk = () => { const g = tpl['car' + k++ % 4].clone(true); scene.add(g); return g; };
  [[makeLoop(-13.9, 14, -11.15, 9.95, 2.4), 9, 4.6], [makeLoop(-23.5, 23.5, -20.5, 11.55, 2.4), 13, 6]].forEach(([L, n, v]) => { for (let i = 0; i < n; i++) cars.push({ g: mk(), L, v, s: L.len / n * i + rand(0, 3) }); });
  [[-31, 1], [27.5, -1], [38, 1], [49, -1]].forEach(([z, d]) => { for (let i = 0; i < 4; i++) cars.push({ g: mk(), z, d, v: 8, s: (i + rand(0, .6)) * 34 }); });
}
function updateCars(dt) {
  if (lowQ === 2) return;
  for (const c of cars) {
    if (c.L) {
      const L = c.L; c.s = (c.s + dt * c.v) % L.len; let i = 1; while (L.S[i] < c.s) i++; const a = L.P[i - 1], b = L.P[i], k = (c.s - L.S[i - 1]) / (L.S[i] - L.S[i - 1] || 1);
      c.g.position.set(a[0] + (b[0] - a[0]) * k, -.29, a[1] + (b[1] - a[1]) * k); c.g.rotation.y += angDiff(Math.atan2(-(b[1] - a[1]), b[0] - a[0]), c.g.rotation.y) * Math.min(1, dt * 9);
    } else { c.s = (c.s + dt * c.v) % 136; c.g.position.set((c.s - 68) * c.d, -.29, c.z); c.g.rotation.y = c.d > 0 ? 0 : Math.PI; }
  }
}

/* ================= 캐릭터 ================= */
function makeChar(def, g) {
  const root = new THREE.Group(), model = g.scenes.reduce((a, b) => (b.children.length > a.children.length ? b : a)); root.add(model);
  let hand = null; model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; if (/Book[_ ]/.test(o.name)) o.visible = false; } if (o.name === 'HandR') hand = o; });
  const mixer = new THREE.AnimationMixer(model), act = {}; g.animations.forEach(cl => { const low = t => /(Thigh|Shin|Foot|Body|Tail|Master)/.test(t.name.split('.')[0]), mk = (n, f) => mixer.clipAction(new THREE.AnimationClip(cl.name + n, cl.duration, cl.tracks.filter(f))); act[cl.name] = { up: mk('_up', t => !low(t)), lo: mk('_lo', low) }; }); // 상체·하체를 따로 재생: 걸으면서 던지기
  const ch = { def, root, model, mixer, act, cur: {}, hop: 0 };
  const L = tpl.ledger.clone(true); L.scale.setScalar(1.5); L.position.set(0, .32, .05); L.rotation.set(-Math.PI / 2, 0, 0); hand.add(L); L.visible = false; ch.ledger = L;
  const proxy = new THREE.Mesh(new THREE.CylinderGeometry(.95, .95, 3.2, 10), new THREE.MeshBasicMaterial({ visible: false })); proxy.position.y = 1.6; proxy.userData.ch = ch; root.add(proxy); ch.proxy = proxy;
  const bub = new THREE.Mesh(new THREE.SphereGeometry(2.1, 20, 14), new THREE.MeshBasicMaterial({ color: 0x4aa8ff, transparent: true, opacity: .22, depthWrite: false })); bub.position.y = 1.7; bub.visible = false; root.add(bub); ch.bubble = bub;
  return ch;
}
function playSlot(ch, slot, name, o = {}) {
  const A = ch.act[name]; if (!A) return; const a = A[slot], prev = ch.cur[slot], ts = o.idle ? 0 : (o.speed || 1);
  if (prev === a && !o.restart) { if (a.timeScale === ts) return; a.setEffectiveTimeScale(ts); if (o.idle) a.time = 0; return; } // 같은 동작이면 속도만 맞춘다 (멈춤 ↔ 걷기)
  a.reset(); a.setLoop(o.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = !!o.once; a.setEffectiveTimeScale(ts); a.setEffectiveWeight(1); a.enabled = true; a.play();
  if (prev && prev !== a) a.crossFadeFrom(prev, o.fade ?? .12, false); ch.cur[slot] = a;
}
function playAnim(ch, name, o) { playSlot(ch, 'up', name, o); playSlot(ch, 'lo', name, o); }

/* ================= 메인 메뉴 / 캐릭터 선택 ================= */
function buildPickButtons() { CHARS.forEach((d, i) => { const b = document.createElement('button'); b.className = 'pc ' + d.id; b.innerHTML = `<span class="pb"></span><img src="img/${d.id}.webp" alt=""><span class="pn"><b>${d.name}</b></span>`; b.onclick = () => { if (G.state !== 'select' || document.querySelector('.pc.on')) return; b.classList.add('on'); sfx('pick'); setTimeout(() => { if (G.state === 'select') choose(chars[i]); }, 520); }; $('cards').appendChild(b); }); }
let nick = store.get('nick', ''), shakeOn = store.get('shake', '1') === '1';
function layoutLobby() { if (touch && document.activeElement === $('nick')) return; // 그림(1672x941) 좌표계를 화면에 맞춰 확대: 왼쪽 입력창은 항상 보이게
  const w = innerWidth, h = innerHeight, s = Math.min(Math.max(w / 1672, h / 941), h / 862, w / 652), free = w - 1672 * s; lob.w = Math.min(1672, Math.max(640, Math.round(1672 * s * Math.min(devicePixelRatio || 1, 1.5)))); lob.drawn = false; $('stage').style.transform = `translate(${free > 0 ? free / 2 : 0}px,${Math.max(0, (h - 941 * s) / 2)}px) scale(${s})`;
}
/* ---- 움직이는 로비 (WalletGuardians Animated Preview의 레이어·움직임 값 그대로) ---- */
const LOBBY = [{"name":"Phone","x":935,"y":5,"w":388,"h":350,"dx":3,"dy":9,"rot":1.6,"cycles":1,"phase":0.15,"breathe":0.018,"shadow":0},{"name":"Sneaker","x":637,"y":75,"w":330,"h":258,"dx":13,"dy":8,"rot":3,"cycles":3,"phase":0.7,"breathe":0.024,"shadow":0},{"name":"Ticket","x":1240,"y":141,"w":385,"h":199,"dx":10,"dy":10,"rot":2.7,"cycles":2,"phase":1.2,"breathe":0.022,"shadow":0},{"name":"Plane","x":1430,"y":95,"w":115,"h":57,"dx":26,"dy":5,"rot":2,"cycles":1,"phase":0.45,"breathe":0,"shadow":0},{"name":"Fundy","x":849,"y":230,"w":405,"h":430,"dx":5,"dy":7,"rot":1.7,"cycles":2,"phase":0.3,"breathe":0.017,"shadow":0},{"name":"Penny","x":569,"y":433,"w":321,"h":315,"dx":4,"dy":9,"rot":3,"cycles":3,"phase":1.1,"breathe":0.035,"shadow":1},{"name":"Munny","x":1178,"y":307,"w":400,"h":484,"dx":5,"dy":9,"rot":2,"cycles":3,"phase":0.5,"breathe":0.023,"shadow":1},{"name":"Bankbie","x":725,"y":443,"w":530,"h":488,"dx":2,"dy":3,"rot":0.7,"cycles":2,"phase":0.2,"breathe":0.019,"shadow":1},{"name":"Ledger","x":700,"y":300,"w":162,"h":141,"dx":16,"dy":20,"rot":12,"cycles":1,"phase":0.6,"breathe":0,"shadow":0},{"name":"Coin","x":548,"y":439,"w":77,"h":70,"dx":6,"dy":9,"rot":9,"cycles":2,"phase":1.7,"breathe":0.03,"shadow":0},{"name":"Coin","x":663,"y":409,"w":49,"h":45,"dx":4,"dy":6,"rot":11,"cycles":2,"phase":0.4,"breathe":0.03,"shadow":0},{"name":"Coin","x":550,"y":744,"w":137,"h":125,"dx":8,"dy":12,"rot":10,"cycles":2,"phase":0.9,"breathe":0.025,"shadow":0},{"name":"Coin","x":1329,"y":795,"w":101,"h":92,"dx":5,"dy":9,"rot":9,"cycles":2,"phase":2,"breathe":0.03,"shadow":0},{"name":"Coin","x":1577,"y":553,"w":65,"h":60,"dx":3,"dy":9,"rot":9,"cycles":2,"phase":2.5,"breathe":0.03,"shadow":0},{"name":"Spark","x":646,"y":735,"w":58,"h":56,"dx":0,"dy":2,"rot":10,"cycles":2,"phase":0.8,"breathe":0.25,"shadow":0},{"name":"Spark","x":1350,"y":784,"w":43,"h":42,"dx":0,"dy":2,"rot":10,"cycles":2,"phase":2,"breathe":0.25,"shadow":0}];
const lob = { img: {}, ready: false, w: 0, still: matchMedia('(prefers-reduced-motion: reduce)').matches, drawn: false };
Promise.all(['Background', ...new Set(LOBBY.map(l => l.name))].map(n => new Promise((res, rej) => { const i = new Image(); i.onload = () => { lob.img[n] = i; res(); }; i.onerror = rej; i.src = `img/lobby/${n.toLowerCase()}.webp`; }))).then(() => { lob.ready = true; }).catch(() => console.error('로비 레이어를 못 불러와 정지 그림을 씁니다'));
function drawLobby(t) {
  if (!lob.ready || (lob.still && lob.drawn)) return; const cv = $('lobCv'), c = cv.getContext('2d'); if (cv.width !== lob.w) { cv.width = lob.w; cv.height = Math.round(lob.w * 941 / 1672); }
  const k = cv.width / 1672; c.setTransform(k, 0, 0, k, 0, 0); c.drawImage(lob.img.Background, 0, 0, 1672, 941);
  for (const l of LOBBY) if (l.shadow) { c.save(); c.translate(l.x + l.w * .51, l.y + l.h * .96); c.scale(l.w * .47, l.h * .075); const q = c.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, 'rgba(4,33,52,.30)'); q.addColorStop(1, 'rgba(4,33,52,0)'); c.fillStyle = q; c.fillRect(-1, -1, 2, 2); c.restore(); }
  for (const l of LOBBY) {
    const a = t / 6 * Math.PI * 2 * l.cycles + l.phase, s = Math.sin(a); c.save(); c.translate(l.x + l.w / 2 + l.dx * Math.cos(a), l.y + l.h / 2 + l.dy * s); c.rotate(l.rot * s * Math.PI / 180);
    if (l.name === 'Spark') c.globalAlpha = .5 + .5 * (s + 1) / 2; c.scale(l.name === 'Coin' ? .45 + .55 * Math.abs(Math.cos(a * .5)) : 1 + l.breathe * s * .55, 1 + l.breathe * s); c.drawImage(lob.img[l.name], -l.w / 2, -l.h / 2, l.w, l.h); c.restore();
  }
  if (!lob.drawn) { lob.drawn = true; cv.style.opacity = 1; }
}
function menuMode(sel) {
  $('lobby').classList.toggle('hide', sel); $('menu').classList.toggle('hide', !sel); G.state = sel ? 'select' : 'title'; bgm(sel ? 'select' : 'main'); document.body.classList.remove('ingame'); document.querySelectorAll('.pc').forEach(b => b.classList.remove('on')); $('back').textContent = prac ? '‹ 도감' : '‹ 로비'; if (sel) $('pickHi').textContent = prac ? `보스 체험 · ${BOSSES[prac - 1].name}` : nick ? `${nick}님, 누구와 함께할까요?` : '누구와 함께할까요?'; else layoutLobby();
}
$('nick').value = nick; $('nick').oninput = e => { nick = [...e.target.value.trim()].slice(0, 8).join(''); store.set('nick', nick); };
$('nick').onblur = () => setTimeout(layoutLobby, 250); $('nick').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) { e.target.blur(); $('play').click(); } };
const modal = (id, on) => $(id).classList.toggle('show', on);
$('btnSet').onclick = () => modal('set', true); document.querySelectorAll('.mClose').forEach(b => { b.onclick = () => { modal('set', false); }; });
let muted = null;
function soundUi() { $('btnSnd').classList.toggle('off', volume + music <= 0); $('btnSnd').setAttribute('aria-pressed', volume + music > 0); $('vol').value = volume * 100; $('volV').textContent = Math.round(volume * 100) + '%'; $('bgmR').value = music * 100; $('bgmV').textContent = Math.round(music * 100) + '%'; $('shk').checked = shakeOn; store.set('vol', volume * 100); store.set('bgm', music * 100); setVol(); }
$('btnSnd').onclick = () => { if (volume + music > 0) { muted = [volume, music]; volume = music = 0; } else [volume, music] = muted || [.7, .6]; soundUi(); };
$('vol').oninput = e => { volume = e.target.value / 100; soundUi(); }; $('vol').onchange = () => sfx('coin'); $('bgmR').oninput = e => { music = e.target.value / 100; soundUi(); }; $('shk').onchange = e => { shakeOn = e.target.checked; store.set('shake', shakeOn ? '1' : '0'); }; soundUi();
let crewN = 1; // 인원: 혼자하기는 1, 같이하기는 방에 있는 사람 수
let prac = 0; // 보스 체험: 0 = 일반 게임, 1~3 = 도감에서 고른 라운드 보스
function toMenu(sel) {
  if (!sel) prac = 0;
  tutStop();
  clearWorld(); player = null; duck = 1; setVol(); if (ev) { ev = null; $('event').classList.remove('show'); } setWarn(null);
  chars.forEach(c => { c.root.position.set(c.def.x, .11, c.def.z); c.root.rotation.y = c.def.yaw; c.root.scale.setScalar(.98); c.root.visible = true; c.ledger.visible = c.bubble.visible = false; scene.remove(c.root); if (c.tag) { c.root.remove(c.tag); c.tag = null; } });
  $('hud').classList.add('hide'); $('result').classList.remove('show'); $('redv').className = ''; bossHud(false); menuMode(!!sel);
}
$('play').onclick = () => { coErr(''); coShow('mode'); }; $('back').onclick = () => { const p = prac; prac = 0; menuMode(false); if (p) dexOpen('boss'); }; $('btnMenu').onclick = () => modal('set', true); $('setPick').onclick = () => { modal('set', false); toMenu(true); };
const paused = () => player && !CO.on && $('set').classList.contains('show');
addEventListener('keydown', e => { if (e.code !== 'Escape' || !player || G.state === 'result' || G.state === 'event') return; if ($('set').classList.contains('show')) modal('set', false); else modal('set', true); });
function choose(ch) {
  if (G.state !== 'select') return; $('menu').classList.add('hide'); 
  player = ch; scene.add(ch.root); ch.root.scale.setScalar(CFG.size); setTag(ch);
  G.month = G.round = prac ? BOSSES[prac - 1].r : 1; G.assets = G.disp = CFG.startAssets; G.income = G.expense = 0; board.inV = board.outV = 0; BANK.rows = []; BANK.fly = []; G.pool = shuffle(SCEN); G.pq = 0; G.day = 1; resetMarket(); startMonth(true);
}
function setTag(ch) { // 머리 위 닉네임
  chars.forEach(c => { if (c.tag) { c.root.remove(c.tag); c.tag = null; } }); if (!nick) return; const s = labelSprite(320, 64, 3), c = s.userData.c; c.font = `800 34px ${F_T}`; const w = Math.min(300, c.measureText(nick).width + 44); c.textBaseline = 'middle'; rr(c, 160 - w / 2, 6, w, 52, 26, 'rgba(12,36,51,.85)'); tx(c, nick, 160, 34, 34, '#fff', 'center', 800, 270); s.userData.tex.needsUpdate = true; s.position.y = 4.1; ch.root.add(s); ch.tag = s;
}
function clearWorld() { clearEvents(); [...G.monsters, ...G.needs, ...G.coins, ...G.specials, ...G.shots, ...G.balls].forEach(m => scene.remove(m.root)); G.balls = []; clearHaz(); G.boss = null; bossHud(false); G.monsters = []; G.needs = []; G.coins = []; G.specials = []; G.shots = []; floats.forEach(f => f.el.remove()); floats.length = 0; pops.forEach(p => scene.remove(p.root)); pops.length = 0; dust.forEach(d => { scene.remove(d.m); dustFree.push(d.m); }); dust.length = 0; }
function startMonth(first) {
  party = PARTY(crewN);
  clearWorld(); setWarn(null); setScreenAlert(0);
  Object.assign(player, { down: false, x: 0, z: 1, yaw: Math.PI, atk: 0, atkCd: 0, stun: 0, invul: 1.5, hurt: 0, kx: 0, kz: 0, hold: 0 }); player.root.position.set(0, DECK_Y, 1); player.root.rotation.y = Math.PI; playAnim(player, 'Cheer');
  Object.assign(G, { t: 0, day: 1, dayT: 0, life: first ? CFG.lifeStart : Math.max(G.life, 50), hearts: CFG.hearts, kills: 0, saved: 0, got: 0, missed: 0, phishOk: 0, phishAll: 0, combo: 0, comboT: 0, best: 0, buffs: {}, spawnT: 1.2, needT: 5, coinT: 6, specT: 10, dodgeT: -9, padIdx: Math.floor(rand(0, 4)), eventT: rand(...CFG.eventEvery), startA: G.assets, needBag: shuffle(NEEDS), shake: 0, hitstop: 0, badge: {}, promoT: 6, lastPromo: null, bossAd: 0 });
  if (!CO.on) G.pick = pickBoss(G.round); if (prac) G.day = BOSS_DAY; G.boss = null; G.bossDone = 0; G.bossT = 0; bossHud(false);
  if (CO.on) coPlace(); bgm('rush'); document.body.classList.add('ingame'); G.state = 'intro'; camT = 0; BANK.dirty = true; $('result').classList.remove('show'); $('hud').classList.remove('hide'); updateHud();
}
function endMonth(over) {
  CO.sim = false; if (CO.on && CO.host) { flush(); CO.room.send({ k: 'end', over: !!over, g: wallet() }); }
  bossHud(false); floats.forEach(f => f.el.remove()); floats.length = 0;
  G.state = 'result'; playAnim(player, over ? 'Knockout' : 'Cheer', { once: over }); player.root.visible = true; player.ledger.visible = false;
  const win = G.bossDone > 0 && !over; bgm(win ? 'clear' : null); relBtn(); $('rImg').src = `img/${player.def.id}.webp`; const B = bossD(), last = win && G.round === 3; if (!over && !win) { addExpense(B.price, B.name, '보스 결제', 'bad'); if (G.assets <= 0) over = true; }
  const d = G.assets - G.startA; $('rNick').textContent = nick ? nick + '님의 결과' : '이번 결과'; $('rTitle').textContent = over ? (G.assets <= 0 ? '자산이 바닥났어요' : '생활력이 바닥났어요') : last ? '3라운드를 모두 지켜냈어요!' : win ? `ROUND ${G.round} 클리어!` : `${B.name}, 결국 사버렸어요`;
  $('rSub').textContent = over && G.assets <= 0 ? '금융사기 한 번이 몇 달치 절약을 날려요. 의심되면 끊고 직접 확인하세요.' : over ? '욕구소비만 막는다고 끝이 아니에요. 필요소비를 제때 챙겨야 생활이 유지돼요.' : !win ? `할부까지 끌어와 ${fmt(B.price)}원이 나갔어요. 보스가 나오면 작은 몬스터보다 보스부터 잡아보세요.` : d >= 0 ? '필요한 데 쓰고, 충동은 막았어요. 자산이 늘었어요!' : '생활은 지켰지만 자산이 줄었어요. 비싼 몬스터부터 막아보세요.';
  $('rAsset').textContent = won(d, 1); $('rAsset').className = d >= 0 ? 'up' : 'dn';
  $('rList').innerHTML = [['인원 구성', crewN + '명'], ['라운드 보스', win ? `${B.name} 처치` : '못 잡음'], ['막아낸 충동 소비', won(G.saved)], ['챙긴 필요소비', `${G.got}번 · 놓침 ${G.missed}번`], ['보이스피싱 방어', `${G.phishOk} / ${G.phishAll}`], ['최고 콤보', `${G.best}`], ['남은 생활력', Math.round(G.life) + '%']].map(r => `<div><span>${r[0]}</span><b>${r[1]}</b></div>`).join('');
  $('rAsset').style.display = prac ? 'none' : ''; $('rMenu').textContent = prac ? '도감으로' : '캐릭터 바꾸기';
  if (prac) { $('rNick').textContent = '보스 체험'; $('rTitle').textContent = over ? `${B.name}, 아직 강해요` : `${B.name} 처치!`; $('rSub').textContent = DEXB[prac - 1].tip; $('rList').innerHTML = [['인원 구성', crewN + '명'], ['걸린 시간', Math.max(0, Math.round(G.t - (G.bT || 0) - 3)) + '초'], ['최고 콤보', G.best], ['남은 생활력', Math.max(0, Math.round(G.life)) + '%']].map(r => `<div><span>${r[0]}</span><b>${r[1]}</b></div>`).join(''); }
  $('rNext').textContent = prac || over ? '다시 도전' : last ? '처음 라운드부터 더 어렵게' : win ? '다음 라운드' : '이 라운드 다시'; $('rNext').onclick = () => { if (prac || over) { const c = player; toMenu(true); choose(c); } else { G.month++; if (win) G.round = last ? 1 : G.round + 1; startMonth(false); } };
  $('rNext').disabled = guest(); if (CO.on) { CO.list.forEach(p => { dropRevive(p.ch); if (p.ch !== player && !p.ch.down) playAnim(p.ch, over ? 'Knockout' : 'Cheer', { once: over }); p.ch.root.visible = true; }); $('rNick').textContent = CO.title; $('rMenu').textContent = '나가기'; if (over && G.life > 0 && G.assets > 0) { $('rTitle').textContent = '모두 쓰러졌어요'; $('rSub').textContent = '쓰러진 친구 옆에 서 있으면 살릴 수 있어요. 한 명은 꼭 살아남아 친구를 챙기세요.'; } if (guest()) $('rNext').textContent = '방장이 고르는 중';
    else $('rNext').onclick = () => { if (!over) { G.month++; if (win) G.round = last ? 1 : G.round + 1; } coGo(over); }; }
  setTimeout(() => { if (G.state === 'result') $('result').classList.add('show'); }, over ? 1300 : 900); sfx(over ? 'over' : 'gain');
}
$('rMenu').onclick = () => { if (CO.on) return coQuit(); const p = prac; toMenu(!p); if (p) dexOpen('boss'); };
/* ================= 도감 ================= */
const DEXI = ['b_sneaker', 'b_phone', 'b_ticket', 'm_cafe', 'm_delivery', 'm_subscription', 'm_leisure', 'm_fashion', 'n_shelter', 'n_groceries', 'n_transit', 'n_utilities', 'n_healthcare', 'heart', 'gold', 'speed', 'shield', 'bomb', 'jackpot', 'pierce', 'b_headset', 'b_pc', 'b_bag']; // img/dex.webp 칸 순서 (5열)
const DEXB = [
  { a: () => '빨간 길이 보이면 지그재그로 돌진해요.', b: () => '돌진이 더 빠르고 넓어지고, 꺾는 횟수도 늘어요.', tip: '돌진을 옆으로 피하고, 지쳐서 멈췄을 때 던지세요.' },
  { a: p => `힘을 다 모으면 할부금 25만 원이 빠져나가요. 모으는 동안 ${p.cancel}번 맞히면 취소돼요.`, b: () => '힘을 더 자주, 더 빨리 모아요.', tip: '힘을 모으기 시작하면 다른 건 두고 바로 집중 공격하세요.' },
  { a: () => '주황 길을 따라 비행기가 지나가요. 맞으면 기절해요.', b: () => '비행기가 늘고, 언제 올지 알 수 없어요.', tip: '길이 뜨면 바로 비키고, 멈추지 말고 계속 움직이세요.' },
  { a: p => `음표 ${p.notes[0]}개를 쏴요. 음표는 벽에 한 번 튕겨서 돌아와요.`, b: p => `음표가 ${p.notes[1]}개로 늘고 더 빨라져요.`, tip: '바닥의 빨간 길이 꺾이는 곳까지 보고 비키세요. 쏘고 나면 잠깐 지쳐요.' },
  { a: () => '빨간 원 안에 넓은 파동을 터뜨려요. 원 밖으로 나가세요.', b: () => '파동이 두 번 와요. 밖으로 피했다가 바로 초록 원 안으로 들어가세요.', tip: '첫 파동은 밖으로, 두 번째 파동은 안으로. 순서만 외우면 쉬워요.' },
  { a: () => '금색 표시가 따라오다 빨갛게 멈추면 가격표가 떨어져요.', b: () => '혼자면 가격표가 떨어진 자리에서 네 방향으로 광선이 나가고, 맞으면 기절해요. 같이하면 표시가 3개로 늘어요.', tip: '계속 움직이다가 표시가 빨개지면 바로 비키세요. 광선은 대각선 쪽이 안전해요.' },
];
const DEXT = [['boss', '보스'], ['mon', '몬스터'], ['need', '필요소비'], ['item', '아이템']], dexImg = id => { const i = DEXI.indexOf(id); return `<i class="dxI" style="background-position:${i % 5 * 25}% ${Math.floor(i / 5) / 4 * 100}%"></i>`; };
function dexOpen(tab) {
  $('dxTabs').innerHTML = DEXT.map(t => `<button data-t="${t[0]}" class="${t[0] === tab ? 'on' : ''}" aria-pressed="${t[0] === tab}">${t[1]}</button>`).join(''); [...$('dxTabs').children].forEach(b => { b.onclick = () => dexOpen(b.dataset.t); });
  const p = PARTY(crewN), L = $('dxList'); L.className = tab; L.scrollTop = 0;
  if (tab === 'boss') { L.innerHTML = [0, 3, 1, 4, 2, 5].map(i => [BOSSES[i], i]).map(([b, i]) => `<div class="dx" style="--b:${b.css}">${dexImg(b.id)}<h4>${b.name}</h4><div class="dxC"><span class="n">ROUND ${b.r}</span><span class="g">체력 ${p.boss[b.r - 1]}</span><span class="r">${b.price / 10000}만원</span></div><p>${DEXB[i].a(p)}</p><p class="rg"><b>체력 50% 이하</b>${DEXB[i].b(p)}</p><button data-r="${i + 1}">도전하기</button></div>`).join(''); L.querySelectorAll('[data-r]').forEach(b => { b.onclick = () => { prac = +b.dataset.r; $('dex').classList.remove('show'); menuMode(true); }; }); }
  else L.innerHTML = [...TUT.filter(q => q.show && !q.pay && q.show[0] === tab)].map(q => { const id = q.show[1], d = tab === 'need' ? NEEDS.find(n => n.id === id) : DESIRE.find(n => n.id === id); return `<div class="dx">${dexImg(id)}<h4>${q.title}</h4><div class="dxC">${q.chips(d).map(c => `<span class="${c[0]}">${c[1]}</span>`).join('')}</div><p>${q.text}</p></div>`; }).join('');
  $('dex').classList.add('show');
}
$('btnDex').onclick = () => dexOpen('boss'); $('dxX').onclick = () => $('dex').classList.remove('show'); addEventListener('keydown', e => { if (e.code === 'Escape') $('dex').classList.remove('show'); });

/* ================= 이름표 (가격 + 체력 칸 + 결제 시계) ================= */
function labelSprite(w, h, sx) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false, fog: false })); s.scale.set(sx, sx * h / w, 1); s.renderOrder = 10; s.userData = { c: cv.getContext('2d'), tex }; return s; }
function nameTag(text, w) { // 발밑 이름 (판 없이 테두리 글자만). 낮은 화면(폰)에서는 더 크게
  w *= innerHeight < 520 ? MOBILE ? 1.2 : 1.45 : 1.15;
  const s = labelSprite(320, 60, w), { c, tex } = s.userData; s.center.set(.5, 1); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `800 40px ${F_T}`; c.lineJoin = 'round'; c.lineWidth = 10; c.strokeStyle = '#0c2433'; c.strokeText(text, 160, 32, 300); c.fillStyle = '#fff'; c.fillText(text, 160, 32, 300); tex.needsUpdate = true; return s;
}
function drawHp(m) { // 위 칸 = 체력, 아래 줄 = 결제까지 차오르는 게이지
  const { c, tex } = m.sp.userData, N = m.d.hp, hot = m.pay < 1.5; c.clearRect(0, 0, 320, 72); rr(c, 2, 2, 316, 68, 18, 'rgba(10,28,42,.92)'); if (hot) { c.strokeStyle = '#ff5c6c'; c.lineWidth = 4; c.stroke(); }
  const g = 5, sw = (292 - g * (N - 1)) / N;
  for (let i = 0; i < N; i++) { const x = 14 + i * (sw + g); rr(c, x, 13, sw, 26, 7, 'rgba(255,255,255,.16)'); const gf = clamp(m.hpGhost - i, 0, 1), f = clamp(m.hpShow - i, 0, 1); if (gf > f) rr(c, x, 13, sw * gf, 26, 7, '#fff'); if (f > 0) rr(c, x, 13, sw * f, 26, 7, '#ff5063'); }
  rr(c, 14, 47, 292, 13, 6, 'rgba(255,255,255,.16)'); rr(c, 14, 47, Math.max(13, 292 * clamp(1 - m.pay / m.d.pay, 0, 1)), 13, 6, m.think > 0 ? '#8fa6b5' : hot ? '#ff5063' : '#ffb03a'); tex.needsUpdate = true;
}

/* ================= 욕구소비 몬스터 ================= */
const orbGeo = new THREE.IcosahedronGeometry(1, 1), discGeo = new THREE.CircleGeometry(1, 40), btnGeo = new THREE.CylinderGeometry(1, 1, .7, 12);
function shoot(m, a, color, v, r, btnShape) { // 몬스터 발사체 (펄 / 게임패드 버튼)
  const y = Math.atan2(m.lx, m.lz) + a, o = new THREE.Mesh(btnShape ? btnGeo : orbGeo, new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .45, flatShading: true })); r *= U; o.scale.setScalar(r); o.castShadow = true; o.position.set(m.x + Math.sin(y) * .6, DECK_Y + .7, m.z + Math.cos(y) * .6); const halo = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xff5063, transparent: true, opacity: .8, depthWrite: false, toneMapped: false })); halo.rotation.x = -Math.PI / 2; halo.scale.setScalar(1.5); halo.position.y = -.56 / r; o.add(halo);
  scene.add(o); G.balls.push({ root: o, vx: Math.sin(y) * v, vz: Math.cos(y) * v, r: r + .55 * U, t: 0 }); tell('o', o.position.x, o.position.z, y, color, v, r / U, btnShape ? 1 : 0); if (!guest()) { const q = CO.sim; CO.sim = false; sfx('attack', .25, 1.5); CO.sim = q; } else if (Math.hypot(m.x - CO.mine.x, m.z - CO.mine.z) < 5) sfx('attack', .25, 1.5);
}
function updateBalls(dt) { const P = player; for (const b of G.balls) { const p = b.root.position; b.t += dt; p.x += b.vx * dt; p.z += b.vz * dt; if (anyAt(p.x, p.z, b.r)) { b.done = true; strikeAt(p.x, p.z, b.r, p.x - b.vx * .1, p.z - b.vz * .1); if (!guest()) burst(p.x, 1.3, p.z, 6, 0xff5063, 4); } if (b.t > 1.5 || Math.abs(p.x) > 10.5 || Math.abs(p.z) > 6) b.done = true; } G.balls = G.balls.filter(b => { if (b.done) { scene.remove(b.root); b.root.material.dispose(); } return !b.done; }); }
function disc(x, z, r, color) { const g = new THREE.Group(), m = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })), e = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .95, depthWrite: false, toneMapped: false })); [m, e].forEach(o => { o.rotation.x = -Math.PI / 2; o.scale.setScalar(r); o.renderOrder = 4; g.add(o); }); g.position.set(x, DECK_Y + .07, z); scene.add(g); const h = { root: g, m, e, t: { offset: { x: 0 } }, life: 0, off: false }; haz.push(h); if (CO.sim) tell('z', tag(h), 0, x, z, r, color); return h; }
/* 블렌더 NormalMonsters_V2의 100프레임(30fps) 모션을 2프레임 간격으로 옮긴 값: [높이, 앞뒤, 숙임, 비틀기, 가로배율, 세로배율]
   1~21 이동 / 26~44 공격 준비 / 45~ 발사·착지 / ~86 복귀 */
const MOTION = {"cup":[[0,0,0,0,1,1],[0,0,0,0,1.06,0.905],[0,0,0,0,1.12,0.81],[0.081,0,-0.055,0,0.979,1.04],[0.247,0,-0.104,0.002,0.935,1.112],[0.402,0,-0.12,0.011,0.962,1.068],[0.47,0,-0.122,0.017,0.98,1.04],[0.381,0,-0.048,0.011,0.969,1.054],[0.193,0,0.065,0.002,0.953,1.076],[0.029,0,0.044,0,1.055,0.935],[0,0,0,0,1.143,0.812],[0,0,0,0,1.056,0.926],[0,0,0,0,1,1],[0,-0.01,0.015,0,1.009,0.986],[0,-0.036,0.052,0,1.03,0.952],[0,-0.068,0.099,0,1.057,0.909],[0,-0.098,0.143,0,1.082,0.869],[0,-0.117,0.17,0,1.098,0.844],[0.005,-0.112,0.161,0,1.095,0.849],[0.036,-0.058,0.07,0,1.059,0.907],[0.082,0.02,-0.059,0,1.007,0.992],[0.122,0.09,-0.176,0,0.96,1.067],[0.14,0.12,-0.227,0,0.94,1.1],[0.116,0.086,-0.158,0,0.952,1.08],[0.067,0.017,-0.015,0,0.976,1.039],[0.027,-0.041,0.103,0,0.997,1.006],[0.023,-0.044,0.111,0,1,1],[0.045,-0.006,0.039,0,1,1],[0.075,0.046,-0.057,0,1,1],[0.097,0.084,-0.128,0,1,1],[0.1,0.09,-0.139,0,1,1],[0.096,0.086,-0.134,0,1,1],[0.09,0.081,-0.125,0,1,1],[0.081,0.073,-0.113,0,1,1],[0.07,0.063,-0.098,0,1,1],[0.059,0.053,-0.082,0,1,1],[0.047,0.042,-0.066,0,1,1],[0.035,0.032,-0.049,0,1,1],[0.024,0.022,-0.034,0,1,1],[0.015,0.013,-0.02,0,1,1],[0.007,0.006,-0.01,0,1,1],[0.002,0.002,-0.003,0,1,1],[0,0,0,0,1,1],[0,0,0,0,1,1]],"m_delivery":[[0,0,0,0,1,1],[0,0,0,0,1.06,0.905],[0,0,0,0,1.12,0.81],[0.085,0,-0.055,0,0.979,1.04],[0.231,0,-0.104,0.002,0.935,1.112],[0.338,0,-0.12,0.011,0.962,1.068],[0.38,0,-0.122,0.017,0.98,1.04],[0.319,0,-0.048,0.011,0.969,1.054],[0.179,0,0.065,0.002,0.953,1.076],[0.031,0,0.044,0,1.055,0.935],[0,0,0,0,1.143,0.812],[0,0,0,0,1.056,0.926],[0,0,0,0,1,1],[0,0,0,0,1.023,0.969],[0,0,0,0,1.077,0.894],[0,0,0,0,1.143,0.806],[0,0,0,0,1.197,0.731],[0,0,0,0,1.22,0.7],[0.062,0.009,-0.018,0,1.182,0.749],[0.225,0.031,-0.058,0,1.095,0.863],[0.455,0.059,-0.103,0,0.998,0.989],[0.717,0.088,-0.135,0,0.93,1.077],[0.978,0.11,-0.13,0,0.92,1.09],[1.209,0.127,-0.068,0,0.924,1.085],[1.387,0.146,0.015,0,0.94,1.068],[1.486,0.177,0.078,0,0.974,1.03],[1.436,0.228,0.084,0,1.034,0.961],[1.025,0.293,0.06,0,1.114,0.862],[0.475,0.355,0.028,0,1.192,0.764],[0.064,0.394,0.004,0,1.243,0.7],[0.008,0.4,0,0,1.236,0.707],[0.055,0.4,0,0,1.152,0.812],[0.112,0.4,0,0,1.05,0.939],[0.14,0.4,0,0,1,1],[0.135,0.386,0,0,1,1],[0.122,0.35,0,0,1,1],[0.104,0.296,0,0,1,1],[0.082,0.233,0,0,1,1],[0.058,0.167,0,0,1,1],[0.036,0.104,0,0,1,1],[0.018,0.05,0,0,1,1],[0.005,0.014,0,0,1,1],[0,0,0,0,1,1],[0,0,0,0,1,1]],"m_subscription":[[0.15,0,0,-0.035,1,1],[0.199,0,0,-0.017,1.005,0.997],[0.291,0,0,0.017,1.015,0.993],[0.34,0,0,0.035,1.02,0.99],[0.307,0,0,0.03,1.015,0.993],[0.231,0,0,0.017,1.005,0.997],[0.15,0,0,0,1,1],[0.092,0,0,-0.017,1,1],[0.06,0,0,-0.03,1,1],[0.05,0,0,-0.035,1,1],[0.066,0,0,-0.035,1,1],[0.105,0,0,-0.035,1,1],[0.15,0,0,-0.035,1,1],[0.19,0,0,-0.039,0.993,1.007],[0.224,0,0,-0.048,0.977,1.026],[0.255,0,0,-0.061,0.955,1.05],[0.283,0,0,-0.074,0.933,1.074],[0.31,0,0,-0.083,0.917,1.093],[0.34,0,0,-0.087,0.91,1.1],[0.372,0,0,-0.067,0.928,1.089],[0.405,0,0,-0.02,0.97,1.061],[0.433,0,0,0.037,1.02,1.029],[0.453,0,0,0.085,1.062,1.001],[0.46,0,0,0.105,1.08,0.99],[0.454,0,0,0.088,1.077,0.993],[0.437,0,0,0.047,1.07,1.002],[0.413,0,0,-0.004,1.06,1.013],[0.384,0,0,-0.052,1.048,1.023],[0.354,0,0,-0.083,1.036,1.029],[0.327,0,0,-0.086,1.025,1.029],[0.302,0,0,-0.074,1.016,1.025],[0.28,0,0,-0.054,1.01,1.019],[0.261,0,0,-0.033,1.005,1.011],[0.244,0,0,-0.014,1.002,1.005],[0.228,0,0,-0.002,1,1.001],[0.213,0,0,0,1,1],[0.198,0,0,-0.004,1,1],[0.185,0,0,-0.009,1,1],[0.173,0,0,-0.016,1,1],[0.164,0,0,-0.023,1,1],[0.156,0,0,-0.029,1,1],[0.152,0,0,-0.033,1,1],[0.15,0,0,-0.035,1,1],[0.15,0,0,-0.035,1,1]],"m_leisure":[[0.15,0,0,-0.035,1,1],[0.207,0,0,-0.017,1.005,0.997],[0.313,0,0,0.017,1.015,0.993],[0.37,0,0,0.035,1.02,0.99],[0.331,0,0,0.03,1.015,0.993],[0.243,0,0,0.017,1.005,0.997],[0.15,0,0,0,1,1],[0.089,0,0,-0.017,1,1],[0.058,0,0,-0.03,1,1],[0.05,0,0,-0.035,1,1],[0.066,0,0,-0.035,1,1],[0.105,0,0,-0.035,1,1],[0.15,0,0,-0.035,1,1],[0.19,-0.008,0.016,-0.031,1.006,0.991],[0.222,-0.028,0.055,-0.023,1.021,0.968],[0.249,-0.052,0.102,-0.012,1.039,0.942],[0.271,-0.072,0.141,-0.004,1.054,0.919],[0.29,-0.08,0.157,0,1.06,0.91],[0.306,-0.061,0.128,0,1.054,0.919],[0.32,-0.017,0.059,0,1.039,0.942],[0.331,0.037,-0.024,0,1.021,0.968],[0.338,0.081,-0.093,0,1.006,0.991],[0.34,0.1,-0.122,0,1,1],[0.314,0.072,-0.081,0,1,1],[0.261,0.015,0.005,0,1,1],[0.217,-0.032,0.076,0,1,1],[0.22,-0.03,0.072,0,1,1],[0.275,0.03,-0.017,0,1,1],[0.33,0.09,-0.107,0,1,1],[0.338,0.1,-0.122,0,1,1],[0.32,0.098,-0.121,0,1,1],[0.292,0.094,-0.118,0,1,1],[0.26,0.088,-0.113,0,1,1],[0.23,0.08,-0.105,0,1,1],[0.206,0.07,-0.093,-0.001,1,1],[0.188,0.059,-0.08,-0.004,1,1],[0.174,0.047,-0.065,-0.009,1,1],[0.164,0.036,-0.049,-0.015,1,1],[0.157,0.025,-0.034,-0.02,1,1],[0.153,0.015,-0.021,-0.026,1,1],[0.151,0.007,-0.01,-0.031,1,1],[0.15,0.002,-0.003,-0.034,1,1],[0.15,0,0,-0.035,1,1],[0.15,0,0,-0.035,1,1]],"m_fashion":[[0.15,0,0,-0.035,1,1],[0.181,0,0,-0.017,1.005,0.997],[0.239,0,0,0.017,1.015,0.993],[0.27,0,0,0.035,1.02,0.99],[0.251,0,0,0.03,1.015,0.993],[0.206,0,0,0.017,1.005,0.997],[0.15,0,0,0,1,1],[0.1,0,0,-0.017,1,1],[0.064,0,0,-0.03,1,1],[0.05,0,0,-0.035,1,1],[0.076,0,0,-0.035,1,1],[0.124,0,0,-0.035,1,1],[0.15,0,0,-0.035,1,1],[0.14,-0.015,0.03,-0.031,1.014,0.982],[0.115,-0.056,0.105,-0.023,1.046,0.94],[0.085,-0.112,0.205,-0.012,1.084,0.89],[0.06,-0.177,0.311,-0.004,1.116,0.848],[0.05,-0.24,0.401,0,1.13,0.83],[0.05,-0.294,0.461,0,1.13,0.83],[0.05,-0.335,0.493,0,1.13,0.83],[0.05,-0.357,0.505,0,1.13,0.83],[0.069,-0.257,0.408,0,1.112,0.848],[0.167,0.401,-0.105,0,1.02,0.94],[0.23,1.3,-0.436,0,0.96,1],[0.219,2.054,-0.436,0,0.96,1],[0.194,2.49,-0.436,0,0.96,1],[0.166,2.55,-0.417,0,0.961,1],[0.14,2.55,-0.287,0,0.97,1],[0.119,2.55,-0.101,0,0.983,1],[0.105,2.55,0.067,0,0.995,1],[0.1,2.55,0.14,0,1,1],[0.104,2.503,0.132,0,1,1],[0.114,2.371,0.112,0,1,1],[0.128,2.17,0.085,0,1,1],[0.142,1.917,0.055,0,1,1],[0.156,1.627,0.028,0,1,1],[0.166,1.316,0.008,0,1,1],[0.17,1,0,0,1,1],[0.168,0.695,0,-0.004,1,1],[0.163,0.422,0,-0.012,1,1],[0.157,0.202,0,-0.023,1,1],[0.152,0.054,0,-0.031,1,1],[0.15,0,0,-0.035,1,1],[0.15,0,0,-0.035,1,1]]};
const _mo = [0, 0, 0, 0, 1, 1];
function motionAt(id, f) { const M = MOTION[id] || MOTION.cup, x = clamp((f - 1) / 2, 0, M.length - 1), i = Math.min(M.length - 2, Math.floor(x)), k = x - i; for (let j = 0; j < 6; j++) _mo[j] = M[i][j] + (M[i + 1][j] - M[i][j]) * k; return _mo; }
/* ================= 폰 알림 이벤트 =================
   야식 → 음식 / 옷 블프 → 의류 / 구독 → 구독 / 게임 → 취미 / 사기 문자 → 퀴즈 / 보스별 광고 */
const PROMO = [
  { app: 'food', title: '냠냠', id: 'm_delivery', from: 0, body: ['출출한 밤, 야식 어때요?', '치즈버거 세트 배달비 0원!', '지금 주문하면 30% 할인'] },
  { app: 'food', title: '냠냠 카페', id: 'm_cafe', from: 0, body: ['음료 한 잔 더? 2잔째 반값!', '오후 3시, 커피 쿠폰 도착'] },
  { app: 'wear', title: '옷장', id: 'm_fashion', from: 28, body: ['블랙프라이데이 최대 80%!', '신상 후드 선착순 100명', '내 사이즈 재입고! 품절 임박'] },
  { app: 'sub', title: '구독팩', id: 'm_subscription', from: 12, body: ['첫 달 100원, 지금 시작!', '무료 체험이 오늘 끝나요'] },
  { app: 'play', title: '게임팡', id: 'm_leisure', from: 12, body: ['한정 스킨 24시간 세일!', '첫 충전 보너스 2배'] },
];
const BOSS_AD = {
  b_sneaker: { app: 'shop', title: '마켓', ids: ['m_fashion', 'm_delivery'], open: '한정판 운동화 오늘 단 하루!', rage: '품절 임박! 남은 수량 3개', body: ['지금 37명이 보고 있어요', '선착순 100명 무료 배송'] },
  b_phone: { app: 'shop', title: '마켓', ids: ['m_subscription', 'm_leisure'], open: '신형 스마트폰 출시!', rage: '오늘까지! 24개월 할부 마감', body: ['월 2만원대로 바꿔요', '쓰던 폰 보상 2배'] },
  b_headset: { app: 'shop', title: '마켓', ids: ['m_subscription', 'm_leisure'], open: '프리미엄 헤드셋 한정 수량!', rage: '마감 5분 전! 지금이 최저가', body: ['오늘만 무이자 6개월', '유명 가수가 쓰는 그 헤드셋'] },
  b_pc: { app: 'shop', title: '마켓', ids: ['m_leisure', 'm_delivery'], open: '게이밍 컴퓨터 새 모델 출시!', rage: '그래픽카드 품절 임박!', body: ['월 5만원대로 시작해요', '모니터까지 사면 더 싸요'] },
  b_bag: { app: 'wear', title: '옷장', ids: ['m_fashion', 'm_leisure'], open: '명품가방 시즌오프!', rage: '내일부터 가격이 올라요', body: ['지금 12명이 담았어요', '나를 위한 선물 어때요?'] },
  b_ticket: { app: 'trip', title: '여행', ids: ['m_leisure', 'm_delivery'], open: '해외 항공권 72시간 특가!', rage: '남은 좌석 2석! 지금 예약', body: ['얼리버드 마감 임박', '지금 떠나면 호텔 반값'] },
};
const pick = a => a[Math.floor(Math.random() * a.length)];
const APP_OF = { m_cafe: 'food', m_delivery: 'food', m_fashion: 'wear', m_subscription: 'sub', m_leisure: 'play' };
const aliveN = () => G.monsters.filter(m => !m.dying).length, capN = () => G.day >= BOSS_DAY - 1 ? G.boss ? 1 + party.guard[G.round - 1] : 0 : party.max;
function popFrom(app, id, n) { // 앱 아이콘에서 몬스터가 튀어나옴
  const p = appPos(app), k = Math.min(n, capN() - aliveN()); ringFx(p.x, DECK_Y + .1, p.z, 0xff575b, 4, .5); for (let i = 0; i < k; i++) { const m = spawnMonster({ x: clamp(p.x + (i - (k - 1) / 2) * 1.5, -8.8, 8.8), z: p.z + .5, deck: true }, id); m.air = 0; m.sq = -.8; }
}
function stepEvents(dt) {
  G.promoT -= dt; if (G.promoT > 0) return;
  if (G.boss) { G.promoT = rand(15, 22); const a = BOSS_AD[G.boss.d.id]; note(a.app, a.title, pick(a.body), () => G.boss && popFrom(a.app, pick(a.ids), party.max > 9 ? 2 : 1)); }
  else if (G.day < BOSS_DAY - 1) { const el = G.t + (G.month - 1) * 40, L = PROMO.filter(p => p.from <= el && p !== G.lastPromo), p = G.lastPromo = pick(L), n = party.max > 9 ? 3 : 2, [lo, hi] = party.spawn[G.round - 1]; G.promoT = rand(12, 19); note(p.app, p.title, pick(p.body), () => { popFrom(p.app, p.id, n); G.spawnT += n * (lo + hi) * .5; }); }
}
function clearEvents() { NOTE.cur = null; NOTE.q = []; BANK.dirty = true; }
function spawnMonster(padI, id, made) {
  const _q = CO.sim; CO.sim = false;
  const pad = typeof padI === 'object' ? padI : PADS[padI], el = G.t + (G.month - 1) * 40, pool = DESIRE.filter(d => d.w && d.hp <= (el < 12 ? 2 : el < 28 ? 4 : 6)); let d = DESIRE.find(x => x.id === id);
  if (!d) { const W = x => x.w && x.w * Math.pow(x.hp, (G.round - 1) * .3); let r = rand(0, pool.reduce((s, x) => s + W(x), 0)); d = pool.find(x => (r -= W(x)) <= 0) || pool[0]; }
  if (made) d = made; else { d = priceTag(d); d = { ...d, hp: d.hp + (d.id === 'm_cafe' ? +(G.round > 2) : G.round - 1) + party.hp }; } const root = new THREE.Group(), body = tpl[d.model || d.id].clone(true), mats = []; body.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); mats.push({ m: o.material, e: o.material.emissive.clone() }); } }); root.add(body);
  const size = .78 + d.hp * .055, ws = CFG.size * size, sp = labelSprite(320, 72, 1.55 * party.tag / ws), nm = nameTag(d.name, 1.9 * party.tag / ws); sp.position.y = 2.95; nm.position.y = -.35; root.add(sp, nm);
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xff5063, transparent: true, opacity: .75, depthWrite: false, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = .12 / CFG.size; ring.scale.setScalar(1.25); root.add(ring);
  root.position.set(pad.x, pad.deck ? DECK_Y : STREET_Y, pad.z); root.scale.setScalar(.01); scene.add(root);
  const m = { root, body, sp, nm, ring, mats, d, size, x: pad.x, z: pad.z, y: pad.deck ? DECK_Y : STREET_Y, hp: d.hp, hpShow: d.hp, hpGhost: d.hp, stagger: 0, born: 0, dying: 0, t: rand(0, 6), kx: 0, kz: 0, mode: 'chase', mt: 0, cd: rand(.5, 1.2), sq: 0, sqv: 0, flash: 0, lhit: false, lastHit: -9, yaw: 0, pay: d.pay, dt: 0, think: 0, thinkCd: d.think ? d.think[0] * rand(.5, 1) : 1e9 };
  m.bub = labelSprite(128, 128, 1.5 / size); const bc = m.bub.userData.c; bc.font = '96px sans-serif'; bc.textAlign = 'center'; bc.textBaseline = 'middle'; bc.fillText('💭', 64, 70); m.bub.visible = false; root.add(m.bub);
  drawHp(m); G.monsters.push(m); burst(pad.x, pad.deck ? 1 : .1, pad.z, 22, 0xffa23a, 5); ringFx(pad.x, pad.deck ? DECK_Y + .1 : .2, pad.z, 0xffc15a, 3.2, .6); sfx('spawn', .35, 1.25); CO.sim = _q; return m;
}
const WHITE = new THREE.Color(1, 1, 1), HOT = new THREE.Color(1, .1, .1);
function damageMonster(m, dmg, ang) {
  if (m.boss) return damageBoss(m, dmg);
  m.hp -= dmg; m.hpGhost = Math.max(m.hpGhost, m.hpShow); m.stagger = .5; m.air = 0; m.act = 0; m.queue = m.rings = null; if (m.haz) { m.haz.off = true; m.haz = null; } m.mode = 'recover'; m.mt = .9; const k = 10 - m.d.hp * .7; m.kx = Math.sin(ang) * k; m.kz = Math.cos(ang) * k; m.sq = 1; m.sqv = 0; m.flash = 1; m.lastHit = G.t; m.think = 0; m.thinkCd = m.d.think ? m.d.think[0] : 1e9; m.pay = Math.min(m.d.pay, m.pay + 1); // 가계부에 맞으면 결제가 1초 밀림
  impact(m.x, m.y + 1.1, m.z, 0, 3.6); burst(m.x, 1.7, m.z, 9, 0xffd36a, 5); G.shake = Math.max(G.shake, .4); G.hitstop = Math.max(G.hitstop, .05);
  if (m.hp <= 0) killMonster(m); else sfx('attack');
}
function killMonster(m) {
  m.dying = .01; m.sp.visible = m.ring.visible = m.bub.visible = false; if (m.nm) m.nm.visible = false; G.kills++; G.combo++; G.comboT = 4.5; G.best = Math.max(G.best, G.combo); G.saved += m.d.price;
  const bonus = G.combo >= 2 ? Math.min(50000, (G.combo - 1) * CFG.comboStep) : 0; addIncome(m.d.price, m.d.name + ' 절약', '충동 방어'); if (bonus) addIncome(bonus, '콤보 보너스', G.combo + '연속 방어');
  float('+' + fmt(m.d.price + bonus), m.x, 3, m.z, bonus ? '#ffe27d' : '#8dffc4'); burst(m.x, 1.3, m.z, 26, 0xffd54a, 7); ringFx(m.x, m.y + .1, m.z, 0xffe27d, 4, .5); sfx('gain', .7); G.hitstop = .09; G.shake = .5;
}
function updateMonster(m, dt) {
  if (CO.on) { const t = nearestTo(m); if (t && t !== player) return withP(t, () => updateMonster(m, dt), m.boss); }
  if (m.boss) return guest() && !m.dying ? bossPuppet(m, dt) : updateBoss(m, dt);
  const P = player; m.t += dt; m.born += dt; m.sqv += (-m.sq * 180 - m.sqv * 11) * dt; m.sq += m.sqv * dt; m.flash = Math.max(0, m.flash - dt * 6);
  const wind = m.mode === 'wind', f = wind ? .3 + .25 * Math.sin(m.t * 30) : m.flash; m.mats.forEach(o => o.m.emissive.copy(o.e).lerp(wind ? HOT : WHITE, f));
  if (m.dying) { m.dying += dt; const k = m.dying / .45, s = CFG.size * m.size; m.root.scale.set(Math.max(.001, 1.5 * (1 - k * .7) * s), Math.max(.001, .25 * (1 - k) * s), Math.max(.001, 1.5 * (1 - k * .7) * s)); if (k >= 1) m.dead = true; return; }
  m.hpShow += (m.hp - m.hpShow) * Math.min(1, dt * 14); if (m.hpGhost > m.hpShow && m.lastHit + .35 < G.t) m.hpGhost = Math.max(m.hpShow, m.hpGhost - dt * 3);
  const q = dt * CFG.paySpeed; if (guest()) { if (!(m.think > 0)) m.pay = Math.max(.05, m.pay - q); } else if (m.think > 0) { m.think -= q; if (m.think <= 0) m.thinkCd = m.d.think[0] * rand(.8, 1.2); }
  else { m.pay -= q; m.thinkCd -= q; if (m.thinkCd <= 0 && m.born > .8 && (m.mode === 'chase' || m.mode === 'recover')) { m.mode = 'chase'; m.think = m.d.think[1]; m.cd = Math.max(m.cd, .5); } }
  const th = m.think > 0; m.bub.visible = th; if (th) { m.bub.position.set(1.15, 2.05 + Math.sin(m.t * 4) * .1, 0); }
  if (m.pay <= 0 && !guest()) { m.pay = m.d.pay; addExpense(m.d.price, m.d.name, '충동 결제', 'bad'); G.badge[APP_OF[m.d.id]] = (G.badge[APP_OF[m.d.id]] || 0) + 1; lifeBy(-m.d.drain); lifeFx('hurt'); float('-' + fmt(m.d.price), m.x, 3.2, m.z, '#ff8b97'); burst(m.x, 1.6, m.z, 12, 0xff5063, 5); ringFx(m.x, m.y + .1, m.z, 0xff5063, 3.4, .5); m.sq = -.5; sfx('loss', .6); }
  m.dt += dt; if (m.dt > .1) { m.dt = 0; const k = Math.round(m.hpShow * 20) + '|' + Math.round(m.hpGhost * 20) + '|' + Math.round(m.pay / m.d.pay * 60) + '|' + (m.pay < 1.5) + (m.think > 0); if (k !== m.hk) { m.hk = k; drawHp(m); } }
  if (m.stagger > 0) { m.stagger -= dt; m.x += m.kx * dt; m.z += m.kz * dt; m.kx *= Math.pow(.015, dt); m.kz *= Math.pow(.015, dt); }
  const dx = P.x - m.x, dz = P.z - m.z, d = Math.hypot(dx, dz) || 1; m.nm.visible = !party.nearName || d < 3;
  if (guest()) { const k = 1 - Math.exp(-dt * 12); if (m.nx !== undefined) { m.x += (m.nx - m.x) * k; m.z += (m.nz - m.z) * k; } m.mt = Math.max(0, m.mt - dt); if (m.mode === 'lunge' && m.d.atk === 'slam') m.air = Math.sin(clamp(1 - m.mt / m.lt, 0, 1) * Math.PI) * 2.1; }
  else if (m.born > .5 && m.stagger <= 0 && !th) {
    const D = m.d, near = D.atk === 'pearl' || D.atk === 'fan' ? 4.2 : 2.2 * U;
    if (m.mode === 'chase') { const v = 2.2 + Math.min(1.2, G.month * .2 + G.kills * .02); m.yaw = Math.atan2(dx, dz); if (d > near) { m.x += dx / d * v * dt; m.z += dz / d * v * dt; } m.cd -= dt;
      if (d <= D.rng && m.cd <= 0 && G.monsters.filter(o => !o.boss && !o.dying && (o.mode === 'wind' || o.mode === 'lunge')).length < (G.boss ? Math.ceil(party.atk[0] / 2) : party.atk[G.round - 1]) && Math.abs(m.x) < 9.8 && Math.abs(m.z) < 5.6) { m.mode = 'wind'; m.mt = D.wind; m.lx = dx / d; m.lz = dz / d; m.tx = P.x; m.tz = P.z; if (D.atk === 'slam') m.haz = disc(P.x, P.z, 1.5 * U, 0xff3348); if (D.atk === 'pulse') m.haz = disc(m.x, m.z, 2.8 * U, 0xff5a8a); if (D.atk === 'rush') m.haz = strip(m.x, m.z, m.x + m.lx * 6, m.z + m.lz * 6, 1.8 * U, 0xff3348); } }
    else if (m.mode === 'wind') { if (D.atk === 'pearl' || D.atk === 'fan') { m.yaw = Math.atan2(dx, dz); m.lx = dx / d; m.lz = dz / d; } m.mt -= dt; if (m.mt <= 0) {
      m.lhit = false; m.mode = 'recover'; m.mt = 1.35; m.act = 45;
      if (D.atk === 'pearl') m.queue = [0, .2, .4].map(t => ({ t, a: 0, c: 0x3a1410, v: 8.5, r: .25 })); else if (D.atk === 'fan') m.queue = [[-.32, 0x5fd9b4], [0, 0xffc83a], [.32, 0x9a7bff]].map(([a, c], i) => ({ t: i * .23, a, c, v: 7.5, r: .36, btn: true }));
      else if (D.atk === 'pulse') { ringFx(m.x, DECK_Y + .1, m.z, 0xff5a8a, 2.9, .3); m.rings = [.2, .4]; if (!strikeAt(m.x, m.z, 2.8 * U, m.x, m.z)) dodged(d < 3.2); sfx('attack', .5, .7); }
      else { m.mode = 'lunge'; m.mt = m.lt = D.atk === 'slam' ? .42 : .4; m.sx = m.x; m.sz = m.z; } } }
    else if (m.mode === 'lunge') { m.mt -= dt; const slam = D.atk === 'slam';
      if (slam) { const k = clamp(1 - m.mt / m.lt, 0, 1); m.x = m.sx + (m.tx - m.sx) * k; m.z = m.sz + (m.tz - m.sz) * k; m.air = Math.sin(k * Math.PI) * 2.1; } else { m.x += m.lx * 15 * dt; m.z += m.lz * 15 * dt; for (let j = -1; j < 2; j++) spark(m.x - m.lx * .8 + m.lz * j * .45, DECK_Y + .6, m.z - m.lz * .8 - m.lx * j * .45, 0x5de8ff, 0, 1, 0); if (!m.lhit && anyAt(m.x, m.z, 1.2 * U)) { m.lhit = true; strikeAt(m.x, m.z, 1.2 * U, m.x, m.z); } }
      if (m.mt <= 0) { m.mode = 'recover'; m.mt = 1.2; m.act = slam ? 60 : 57; m.air = 0; if (m.haz) m.haz.off = true; if (slam) { burst(m.x, DECK_Y + .3, m.z, 12, 0xe0a050, 5); ringFx(m.x, DECK_Y + .1, m.z, 0xffc15a, 2.6, .35); G.shake = Math.max(G.shake, .4); sfx('attack', .7, .6); if (anyAt(m.x, m.z, 1.5 * U)) strikeAt(m.x, m.z, 1.5 * U, m.x - .01, m.z); else dodged(Math.hypot(P.x - m.x, P.z - m.z) < 2.8); } else if (!m.lhit) dodged(Math.abs((P.x - m.sx) * m.lz - (P.z - m.sz) * m.lx) < 2.4 && d < 7); } }
    else { m.mt -= dt; if (m.mt <= 0) { m.mode = 'chase'; m.cd = rand(1.6, 3) * [1, .8, .62][G.round - 1]; } }
  }
  m.root.rotation.y += angDiff(m.yaw, m.root.rotation.y) * Math.min(1, dt * 10); m.y += ((Math.abs(m.x) < 10.3 && Math.abs(m.z) < 5.9 ? DECK_Y : STREET_Y) - m.y) * Math.min(1, dt * 7);
  const walk = m.mode === 'chase' && d > (m.d.rng > 5.5 && m.d.atk !== 'rush' ? 4.2 : 2.2 * U) && m.stagger <= 0 && !th, id = m.d.id, own = m.d.atk === 'slam' || m.d.atk === 'rush';
  if (m.queue) { m.queue = m.queue.filter(o => { o.t -= dt; if (o.t > 0) return true; shoot(m, o.a, o.c, o.v, o.r, o.btn); ringFx(m.x + m.lx * .9, DECK_Y + .8, m.z + m.lz * .9, 0xffd36a, .6, .12); return false; }); if (!m.queue.length) m.queue = null; }
  if (m.rings) { m.rings = m.rings.map(t => t - dt).filter(t => { if (t > 0) return true; ringFx(m.x, DECK_Y + .1, m.z, 0xffa0c4, 2.9, .4); return false; }); if (!m.rings.length) m.rings = null; }
  let fr; if (wind) fr = 26 + 18 * (1 - m.mt / m.d.wind); else if (m.mode === 'lunge') fr = m.d.atk === 'slam' ? 40 + 20 * (1 - m.mt / (m.lt || .42)) : 44 + 12 * (1 - m.mt / (m.lt || .4)); else if (m.act) { m.act += dt * 30; fr = m.act; if (m.act >= 86) m.act = 0; } else { m.wk = ((m.wk || 0) + dt * (walk ? 30 : th ? 9 : 14)) % 20; fr = 1 + m.wk; }
  const o = motionAt(id === 'm_cafe' ? 'cup' : id, fr), calm = !walk && !wind && m.mode !== 'lunge' && !m.act && (id === 'm_cafe' || id === 'm_delivery') ? .25 : 1; // 제자리에서는 살짝만 들썩
  const sx = (1 + (o[4] - 1) * calm) * (1 + .5 * m.sq), sy = (1 + (o[5] - 1) * calm) * (1 - .6 * m.sq), gs = Math.min(1, m.born / .5) * CFG.size * m.size; m.root.scale.setScalar(gs); m.body.scale.set(sx, Math.max(.05, sy), sx);
  m.body.position.set(0, (m.mode === 'lunge' && own ? 0 : o[0] * calm), own && (m.act || m.mode === 'lunge' || wind) ? 0 : o[1]); m.body.rotation.set(o[2] * calm, o[3], th ? Math.sin(m.t * 2.6) * .2 : 0); m.root.position.set(m.x, m.y + (m.air || 0), m.z); if (m.haz && m.mode !== 'wind' && m.mode !== 'lunge') { m.haz.off = true; m.haz = null; }
}

/* ================= 라운드 보스 ================= */
const haz = []; // 바닥 경고 띠 / 비행기
let chevTex = null;
function strip(x0, z0, x1, z1, w, color) {
  if (!chevTex) { const c = document.createElement('canvas'); c.width = c.height = 128; const q = c.getContext('2d'); q.fillStyle = 'rgba(255,255,255,.42)'; q.fillRect(0, 0, 128, 128); q.fillStyle = '#fff'; q.fillRect(0, 0, 128, 9); q.fillRect(0, 119, 128, 9); q.beginPath(); [[30, 24], [62, 24], [98, 64], [62, 104], [30, 104], [66, 64]].forEach(([a, b], i) => i ? q.lineTo(a, b) : q.moveTo(a, b)); q.fill(); chevTex = new THREE.CanvasTexture(c); chevTex.wrapS = THREE.RepeatWrapping; }
  const L = Math.hypot(x1 - x0, z1 - z0), t = chevTex.clone(); t.repeat.set(L / w, 1); t.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(L, w), new THREE.MeshBasicMaterial({ map: t, color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, fog: false })), g = new THREE.Group(); m.rotation.x = -Math.PI / 2; g.add(m); g.rotation.y = Math.atan2(-(z1 - z0), x1 - x0); g.position.set((x0 + x1) / 2, DECK_Y + .06 + haz.length * .004, (z0 + z1) / 2); m.renderOrder = 4; scene.add(g);
  const h = { root: g, m, t, life: 0, off: false }; haz.push(h); if (CO.sim) tell('z', tag(h), 1, x0, z0, x1, z1, w, color); return h;
}
function clearHaz() { haz.forEach(h => scene.remove(h.root)); haz.length = 0; }
function updateHaz(dt) {
  const P = player;
  for (const h of haz) {
    h.life += dt; if (h.tick) { h.tick(dt); continue; }
    if (h.plane) {
      h.s += dt * 27; const x = h.x0 + h.dx * h.s, z = h.z0 + h.dz * h.s; h.root.position.set(x, DECK_Y + 1.15, z); h.root.rotation.x = Math.sin(h.life * 5) * .06; if (Math.random() < dt * 40) spark(x - h.dx * 2, DECK_Y + 1.15, z - h.dz * 2, 0xffffff, 0, 2, 0);
      planeHit(h, x, z);
      if (h.s > 28 && !h.chk) { h.chk = true; if (!h.hit && !guest()) dodged(Math.abs((P.x - h.x0) * h.dz - (P.z - h.z0) * h.dx) < 5); }
      if (h.s > h.len) h.done = true;
    } else { h.t.offset.x -= dt * 2.2; h.m.material.opacity = h.off ? Math.max(0, h.m.material.opacity - dt * 5) : Math.min(1, h.life * 6) * (h.e ? .38 : .62) + .1 * Math.sin(h.life * 16); if (h.e) h.e.material.opacity = h.off ? h.m.material.opacity : .95; if (h.off && h.m.material.opacity <= 0) h.done = true; }
  }
  for (let i = haz.length - 1; i >= 0; i--) if (haz[i].done) { scene.remove(haz[i].root); if (haz[i].own) haz[i].own.forEach(m => { if (m.geometry !== discGeo && m.geometry !== ringGeo) m.geometry.dispose(); m.material.dispose(); }); haz.splice(i, 1); }
}
function bossHud(on) { $('boss').classList.remove('rage'); $('boss').classList.toggle('hide', !on); if (!on) $('warn').classList.remove('show'); }
function drawBossHud(b) { $('bHp').style.width = Math.max(0, b.hpShow / b.d.hp * 100) + '%'; $('bGhost').style.width = Math.max(0, b.hpGhost / b.d.hp * 100) + '%'; }
function startBoss(hp0) {
  CO.sim = false;
  const d = bossD(), hp = hp0 || Math.round(party.boss[G.round - 1] * (1 + .25 * Math.floor((G.month - 1) / 3))), root = new THREE.Group(), body = tpl[d.id].clone(true), mats = []; body.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); mats.push({ m: o.material, e: o.material.emissive.clone() }); } }); root.add(body); if (d.id === 'b_sneaker') body.position.y = -.44; // V7: 발이 없어서 밑창을 바닥에 붙임
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: d.color, transparent: true, opacity: .85, depthWrite: false, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = .12; ring.scale.setScalar(2); root.add(ring); root.scale.setScalar(.95 * U); root.position.set(0, 16, -2.4); root.visible = false; scene.add(root);
  const jet = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false })); if (bossTex) { const t = bossTex.clone(); t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(1 / 3 - .004, 1); t.offset.set(.002, 0); t.needsUpdate = true; jet.material.map = t; } jet.visible = false; scene.add(jet); haz.push({ root: jet, t: { offset: {} }, m: { material: {} }, life: 0, jet: true });
  G.balls.forEach(x => scene.remove(x.root)); G.balls = []; haz.forEach(x => { if (!x.jet) x.off = true; });
  G.monsters.forEach(m => { if (!m.dying) { m.dying = .01; m.sp.visible = m.ring.visible = m.bub.visible = false; if (m.nm) m.nm.visible = false; burst(m.x, 1.2, m.z, 10, 0xffffff, 5); } });
  const b = { boss: true, d: { ...d, hp }, root, body, ring, mats, jet, sp: new THREE.Object3D(), bub: new THREE.Object3D(), x: 0, z: -2.4, y: DECK_Y, hp, hpShow: hp, hpGhost: hp, t: 0, born: 1, dying: 0, sq: 0, sqv: 0, flash: 0, lastHit: -9, yaw: 0, mode: 'idle', mt: 1.2, skill: 2.5, hits: 0, it: -2.3 };
  G.boss = b; G.monsters.push(b); G.state = 'boss'; player.root.visible = true; player.yaw = Math.PI; playAnim(player, 'Walk', { idle: true }); player.ledger.visible = false; $('bName').textContent = d.name; $('boss').style.setProperty('--b', d.css); drawBossHud(b); bgm(null); sfx('bossin'); G.bT = G.t; G.specials = G.specials.filter(x => { if (x.type === 'jackpot') scene.remove(x.root); return x.type !== 'jackpot'; }); $('warn').classList.add('show'); b.siren = 0; NOTE.q = []; G.promoT = 11;
}
function bossIntro(dt) { // 하늘에서 떨어져 착지 (글씨 없이 연출만)
  const b = G.boss, p = b.it; b.it += dt; if (b.it < 0) { b.siren -= dt;  for (const m of G.monsters) if (m !== b && !m.dead) updateMonster(m, dt); return; } if (p < 0) { $('warn').classList.remove('show'); b.root.visible = true; bossHud(true); bgm(G.round === 3 ? 'boss2' : 'boss1'); } const k = clamp(b.it / .75, 0, 1); b.root.position.y = DECK_Y + 15 * (1 - k * k); if (p < .75 && b.it >= .75) { b.sq = 1.1; G.shake = 1.4; ringFx(0, DECK_Y + .1, -2.4, b.d.color, 9, .7); ringFx(0, DECK_Y + .1, -2.4, 0xffffff, 6, .5); burst(0, 1, -2.4, 34, b.d.color, 9); sfx('attack', 1, .45); sfx('spawn', 1, .6); }
  b.sqv += (-b.sq * 180 - b.sqv * 9) * dt; b.sq += b.sqv * dt; b.body.scale.set(1 + .35 * b.sq, 1 - .4 * b.sq, 1 + .35 * b.sq); for (const m of G.monsters) if (m !== b && !m.dead) updateMonster(m, dt); if (b.it > 2.1) G.state = 'play';
}
function enrage(b) { // 체력 50% 이하: 공격 강화 (운동화 넓고 빠른 돌진 / 스마트폰 할부 주기 단축 / 티켓 비행기 3대)
  { const a = BOSS_AD[b.d.id]; note(a.app, a.title, a.rage); }
  b.rage = true; if (curB && /^boss/.test(curB.n)) curB.s.playbackRate.setTargetAtTime(1.06, AC.currentTime, .4); b.skill = Math.min(b.skill, 1.2); b.sq = -.9; $('boss').classList.add('rage'); burst(b.x, 2, b.z, 30, 0xff3048, 9); ringFx(b.x, DECK_Y + .1, b.z, 0xff3048, 10, .7); ringFx(b.x, DECK_Y + .1, b.z, 0xffffff, 6, .45); G.shake = 1.2; sfx('spawn', 1, .5); sfx('attack', 1, .45);
}
function damageBoss(b, dmg) {
  b.hp -= dmg; b.hpGhost = Math.max(b.hpGhost, b.hpShow); b.lastHit = G.t; b.sq = .5; b.sqv = 0; b.flash = 1; b.hits += dmg; impact(b.x + rand(-.5, .5), b.y + rand(1.4, 2.4), b.z + .6, 0, 4); burst(b.x, 2.2, b.z, 10, 0xffd36a, 6); G.shake = Math.max(G.shake, .35); G.hitstop = Math.max(G.hitstop, .045); sfx('attack', .9, .85); CO.who = null; // 맞힌 소리만 던진 사람에게, 보스가 화내거나 쓰러지는 소리는 모두에게
  $('boss').classList.remove('hit'); void $('boss').offsetWidth; $('boss').classList.add('hit'); if (b.hp > 0) { if (!b.rage && b.hp <= b.d.hp / 2) enrage(b); return; } $('warn').classList.remove('show');
  b.dying = .01; b.ring.visible = b.jet.visible = false; haz.forEach(h => { if (!h.jet) h.off = true; if (h.plane) h.done = true; }); G.kills++; G.saved += b.d.price; G.bossDone = .01; G.boss = null; G.monsters.forEach(m => { if (!m.boss && !m.dying) killMonster(m); });
  addIncome(b.d.prize, b.d.name + ' 방어', '보스 처치'); float('+' + fmt(b.d.prize), b.x, 4.4, b.z, '#8dffc4'); G.hitstop = .3; G.shake = 1.6; sfx('bossdown'); $('bHp').style.width = 0; setTimeout(() => { if (!G.boss) bossHud(false); }, 900);
}
function updateBoss(b, dt) {
  const P = player, D = b.d; b.t += dt; b.mt -= dt; b.sqv += (-b.sq * 180 - b.sqv * 11) * dt; b.sq += b.sqv * dt; b.flash = Math.max(0, b.flash - dt * 6);
  b.hpShow += (b.hp - b.hpShow) * Math.min(1, dt * 12); if (b.hpGhost > b.hpShow && b.lastHit + .4 < G.t) b.hpGhost = Math.max(b.hpShow, b.hpGhost - dt * D.hp * .5); if (!b.dying) drawBossHud(b);
  const hot = b.mode === 'prep' || b.mode === 'wind' || b.mode === 'charge'; b.mats.forEach(o => o.m.emissive.copy(o.e).lerp(hot || b.rage && b.flash < .1 ? HOT : WHITE, hot ? Math.max(b.flash, .16 + .14 * Math.sin(b.t * 24)) : b.rage && b.flash < .1 ? .1 + .07 * Math.sin(b.t * 9) : b.flash * .8));
  if (b.dying) { const _q = CO.sim; CO.sim = false; b.dying += dt; const k = b.dying / 1.5; b.body.rotation.y += dt * (4 + k * 22); b.body.scale.setScalar(Math.max(.001, 1 + .25 * Math.sin(k * 20) * (1 - k) - k * k)); b.root.position.y = b.y + k * 1.6; if (Math.random() < dt * 26) { const c = Math.random() < .5 ? D.color : 0xffd54a; burst(b.x + rand(-1, 1), 1.5 + rand(0, 1.6), b.z, 5, c, 7); } if (k >= 1) { b.dead = true; burst(b.x, 2.4, b.z, 44, 0xffd54a, 11); ringFx(b.x, DECK_Y + .1, b.z, 0xffe27d, 11, .8); G.shake = 1.2; } CO.sim = _q; return; }
  const dx = P.x - b.x, dz = P.z - b.z, d = Math.hypot(dx, dz) || 1, face = Math.atan2(dx, dz); let sx = 1, sy = 1, lean = 0, hop = 0; b.skill -= dt;
  const walk = v => { b.yaw = face; if (d > 2.6 * U) { b.x += dx / d * v * dt; b.z += dz / d * v * dt; hop = Math.abs(Math.sin(b.t * 7)) * .22; } };
  const melee = () => { if (d < 3 * U && b.mt <= 0) { b.mode = 'wind'; b.mt = .7; } };
  const nu = D.fresh && b.mode !== 'wind' && b.mode !== 'lunge' ? newBoss(b, D, dt, { walk, melee, face }) : null; if (nu) { sx = nu.sx; sy = nu.sy; lean = nu.lean; hop = Math.max(hop, nu.hop); }
  else if (b.mode === 'wind') { b.yaw = face; const w = 1 - b.mt / .7; sy = 1 - .2 * w; sx = 1 + .12 * w; if (b.mt <= 0) { b.mode = 'lunge'; b.mt = .24; b.lx = dx / d; b.lz = dz / d; b.lhit = false; } }
  else if (b.mode === 'lunge') { b.x += b.lx * 11 * dt; b.z += b.lz * 11 * dt; if (!b.lhit && anyAt(b.x, b.z, 1.7 * U)) { b.lhit = true; strikeAt(b.x, b.z, 1.7 * U, b.x, b.z, 0, undefined, D); } if (b.mt <= 0) { b.mode = 'idle'; b.mt = 1.8; } }
  else if (D.id === 'b_sneaker') { // R1: 빨간 경로 예고 → 지그재그 고속 돌진 → 지침(공격 기회)
    if (b.mode === 'idle') { walk(1.8); if (b.skill <= 0) { b.mode = 'prep'; b.mt = b.pw = b.rage ? .85 : 1.05; b.path = [[b.x, b.z]]; let [x, z] = b.path[0]; const far = (tx, tz) => { let ex = tx - x, ez = tz - z; const l = Math.hypot(ex, ez) || 1; ex /= l; ez /= l; let r = 0; while (r < 22 && Math.abs(x + ex * (r + .5)) < 8 && Math.abs(z + ez * (r + .5)) < 3.9) r += .5; r = Math.max(r, .5); x = clamp(x + ex * r, -8, 8); z = clamp(z + ez * r, -3.9, 3.9); b.path.push([x, z]); }; far(P.x, P.z); let s = x > 0 ? -1 : 1; if (b.rage) for (let i = 0; i < party.legs; i++) { if (Math.abs(x + s * 4) > 8) s = -s; far(x + s * rand(5, 9), z > 0 ? -3.9 : 3.9); } else { far(x + s * rand(5, 8), z > 0 ? -3.9 : 3.9); far(x + s * rand(4, 7), z > 0 ? -3.9 : 3.9); } b.str = []; for (let i = 1; i < b.path.length; i++) b.str.push(strip(...b.path[i - 1], ...b.path[i], (b.rage ? 2.9 : 2.3) * U, 0xff3348)); b.pi = 1; sfx('spawn', .6, 1.3); } }
    else if (b.mode === 'prep') { const n = b.path[1]; b.yaw = Math.atan2(n[0] - b.x, n[1] - b.z); const w = 1 - b.mt / b.pw; lean = -.28 * w; sy = 1 - .16 * w; sx = 1 + .1 * w; b.x += rand(-1, 1) * .02; if (b.mt <= 0) { b.mode = 'dash'; b.dhit = false; } }
    else if (b.mode === 'dash') { const n = b.path[b.pi], ex = n[0] - b.x, ez = n[1] - b.z, l = Math.hypot(ex, ez), st = (b.rage ? 28 : 23) * dt; b.yaw = Math.atan2(ex, ez); b.root.rotation.y = b.yaw; lean = .2; sx = .92; b.dhit = strikeAt(b.x, b.z, (b.rage ? 1.9 : 1.55) * U, b.x, b.z, 0, undefined, D) || b.dhit; if (Math.random() < .7) spark(b.x, DECK_Y + .3, b.z, 0x5dffb4, rand(-2, 2), 3, rand(-2, 2)); if (l <= st) { b.x = n[0]; b.z = n[1]; b.str[b.pi - 1].off = true; ringFx(b.x, DECK_Y + .1, b.z, D.color, 4, .4); G.shake = .6; sfx('attack', .5, .6); if (++b.pi >= b.path.length) { b.mode = 'tired'; b.mt = b.rage ? 1.7 : 2.6; if (!b.dhit) dodged(true); } } else { b.x += ex / l * st; b.z += ez / l * st; b.jet.visible = true; b.jet.position.set(b.x - ex / l * 1.5, DECK_Y + 1.05, b.z - ez / l * 1.5); b.jet.material.rotation = Math.atan2(-ez * .72, ex); b.jet.scale.set(3.75, 3.75, 1); } }
    else if (b.mode === 'tired') { b.jet.visible = false; sy = .9 + Math.sin(b.t * 9) * .05; lean = .12; if (b.mt <= 0) { b.mode = 'idle'; b.skill = b.rage ? 1.1 : 2.4; } }
  } else if (D.id === 'b_phone') { // R2: 자동 할부 — 충전 중 3번 맞히면 취소
    if (b.mode === 'idle') { walk(2); melee(); if (b.skill <= 0 && b.mode === 'idle') { b.mode = 'charge'; b.mt = b.cw = b.rage ? D.rageCharge : D.charge; b.hits = 0; b.pt = 0; sfx('spawn', .6, 1.6); } }
    else if (b.mode === 'charge') { b.yaw = face; const w = 1 - b.mt / b.cw; b.pt -= dt; if (b.pt <= 0) { b.pt = .34; ringFx(b.x, DECK_Y + .1, b.z, 0xb47bff, 2 + w * 5, .5); } sy = 1 + w * .08; b.root.position.x += 0; lean = Math.sin(b.t * 40) * .03 * w; hop = w * .35;
      if (b.hits >= party.cancel) { b.mode = 'tired'; b.mt = 2; b.skill = b.rage ? D.rageEvery : D.every; burst(b.x, 2.6, b.z, 20, 0xb47bff, 7); sfx('dodge'); }
      else if (b.mt <= 0) { b.mode = 'idle'; b.mt = 1; b.skill = b.rage ? D.rageEvery : D.every; addExpense(D.bill, '스마트폰 할부금', '자동 할부', 'bad'); float('-' + fmt(D.bill), b.x, 4.4, b.z, '#e3b8ff'); impact(b.x, DECK_Y + 1.8, b.z + .8, 1, 8, .8, true); ringFx(b.x, DECK_Y + .1, b.z, 0xd9a0ff, 9, .7); G.shake = 1; sfx('loss'); } }
    else if (b.mode === 'tired') { sy = .9 + Math.sin(b.t * 9) * .04; lean = .1; if (b.mt <= 0) b.mode = 'idle'; }
  } else { // R3: 비행 통로 예고 → 비행기 통과 → 맞으면 기절
    walk(1.7); melee();
    if (b.skill <= 0 && b.mode === 'idle') { // 분노: 비행기마다 등장 시점·예고 시간·쉬는 시간이 전부 불규칙 (예고는 최소 0.85초 보장)
      const n = party.planes[+!!b.rage]; b.air = b.air || []; let at = 0;
      for (let i = 0; i < n; i++) { if (b.rage) { if (i) at += Math.random() < .4 ? rand(.12, .35) : rand(.7, 1.8); b.air.push({ i, d: at, t: rand(.85, 1.7) }); } else b.air.push({ i, d: 0, t: D.warn + i * .55 }); }
      b.skill = b.rage ? at + rand(1.6, 5.2) : D.every; }
  }
  if (b.air) { b.air = b.air.filter(a => { if (!a.st) { a.d -= dt; if (a.d > 0) return true; const i = a.i, r = i ? (i === 1 ? rand(.8, 1.4) : i === 2 ? rand(1.75, 2.35) : rand(-.35, .35)) : rand(-.5, .5) + (Math.random() < .5 ? Math.PI : 0), ex = Math.cos(r), ez = Math.sin(r), cx = i ? clamp(P.x + (i === 1 ? -1 : 1) * rand(1.5, 4), -8, 8) : P.x, cz = i === 3 ? clamp(-P.z || 2, -4, 4) : P.z; Object.assign(a, { ex, ez, cx, cz, st: strip(cx - ex * 22, cz - ez * 22, cx + ex * 22, cz + ez * 22, 2.9 * U, 0xff9a2a) }); sfx('spawn', .6, 1.5); }
    a.t -= dt; if (a.t > 0) return true; a.st.off = true; flyPlane(a.cx - a.ex * 26, a.cz - a.ez * 26, a.ex, a.ez); return false; }); }
  b.x = clamp(b.x, -8.4, 8.4); b.z = clamp(b.z, -4.2, 4.2); b.root.rotation.y += angDiff(b.yaw, b.root.rotation.y) * Math.min(1, dt * 8); if (b.mode !== 'charge') sy *= 1 + Math.sin(b.t * 4) * .025;
  b.body.scale.set(sx * (1 + .22 * b.sq), sy * (1 - .26 * b.sq), sx * (1 + .22 * b.sq)); b.body.rotation.x = lean; const fly = D.id !== 'b_sneaker', w = b.t * 4.19; // V7 스마트폰·티켓: 1.5초 주기로 떠다니며 좌우로 기울기
  if (fly && b.mode === 'idle') { hop = 0; if (d > 2.6 * U) b.body.rotation.x = .1; } b.body.rotation.z = fly ? Math.sin(w) * (D.id === 'b_ticket' ? .07 : .04) : hop && b.mode === 'idle' ? Math.sin(b.t * 7) * .07 : 0; b.root.position.set(b.x, b.y + hop + (fly ? .06 + Math.sin(w) * .12 : 0), b.z);
}

/* ================= 추가 보스 3종 (WalletGuardians_NewBossFX_V4.blend) =================
   헤드셋: 벽에 한 번 튕기는 음표 / 게이밍 PC: 넓은 파동(밖으로) → 분노하면 바깥 파동(안으로) / 명품가방: 따라오는 가격표, 혼자일 때 분노하면 네 방향 광선 */
const WX = 8.9, WZ = 4.7, bossNo = () => TU.on ? 0 : prac ? prac - 1 : G.pick || 0, bossD = () => BOSSES[bossNo()];
const pickBoss = r => { const l = BOSSES.map((b, i) => i).filter(i => BOSSES[i].r === r); return l[Math.floor(Math.random() * l.length)]; };
const quiet = fn => { const s = CO.sim; CO.sim = false; try { fn(); } finally { CO.sim = s; } };
function toWall(x, z, ex, ez) { // 벽까지 가는 거리와 튕긴 뒤의 방향
  const a = ex ? ((ex > 0 ? WX : -WX) - x) / ex : 1e9, b = ez ? ((ez > 0 ? WZ : -WZ) - z) / ez : 1e9, t = Math.max(0, Math.min(a, b)); return [x + ex * t, z + ez * t, a <= b ? -ex : ex, a <= b ? ez : -ez];
}
function noteShot(x, z, ex, ez, v) {
  const g = new THREE.Group(), m = tpl.p_note.clone(true), ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x38d8ff, transparent: true, opacity: .9, depthWrite: false, toneMapped: false })); m.scale.setScalar(1.25); m.position.y = .35; ring.rotation.x = -Math.PI / 2; ring.position.y = .07; ring.scale.setScalar(.6); g.add(m, ring); g.position.set(x, DECK_Y, z); scene.add(g);
  const h = { root: g, x, z, ex, ez, n: 1, life: 0, off: false, tick(dt) {
    if (h.off) { h.done = true; return; } h.x += h.ex * v * dt; h.z += h.ez * v * dt; const ox = Math.abs(h.x) > WX, oz = Math.abs(h.z) > WZ;
    if (ox || oz) { h.x = clamp(h.x, -WX, WX); h.z = clamp(h.z, -WZ, WZ); quiet(() => { ringFx(h.x, DECK_Y + .1, h.z, 0x7fe9ff, 2.4, .35); burst(h.x, 1.4, h.z, 7, 0x7fe9ff, 5); if (h.n) sfx('pick', .5, 1.5); }); if (h.n-- <= 0) { h.done = true; return; } if (ox) h.ex *= -1; else h.ez *= -1; }
    g.position.set(h.x, DECK_Y, h.z); m.rotation.y = Math.sin(h.life * 7) * .5; m.position.y = .35 + Math.abs(Math.sin(h.life * 9)) * .18; if (Math.random() < dt * 45) spark(h.x - h.ex * .4, DECK_Y + rand(.3, .9), h.z - h.ez * .4, 0x5fe4ff, 0, 1, 0);
    if (anyAt(h.x, h.z, .82 * U)) { strikeAt(h.x, h.z, .82 * U, h.x - h.ex, h.z - h.ez, 0, undefined, BOSSES[3]); h.done = true; quiet(() => burst(h.x, 1.4, h.z, 10, 0x7fe9ff, 5)); }
  } }; haz.push(h); tell('w', x, z, Math.round(ex * 1e4) / 100, Math.round(ez * 1e4) / 100, v); return h;
}
function bandGeo(cx, cz, r0, r1) { // 폰 화면 밖으로 안 나가게 자른 원·고리
  const N = 72, p = [], ix = [], X = 9.3, Z = 5; for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), o = Math.min(c ? ((c > 0 ? X : -X) - cx) / c : 1e9, s ? ((s > 0 ? Z : -Z) - cz) / s : 1e9); for (const r of [Math.min(r0, o), Math.min(r1, o)]) p.push(c * r, 0, s * r); if (i < N) { const k = i * 2; ix.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); return g;
}
const flat = (geo, color, o) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false })); m.userData.o = o; m.renderOrder = 4; return m; };
function zone(x, z, r0, r1) { // 빨간 곳 = 위험. r0가 있으면 가운데 초록 원이 안전한 곳
  const g = new THREE.Group(), L = [flat(bandGeo(x, z, r0, r1), 0xff2a3c, .42), flat(bandGeo(x, z, r1 - .12, r1), 0xff5a68, .95)]; let ch = null;
  if (r0) { L.push(flat(bandGeo(x, z, 0, r0), 0x1fe08a, .34), flat(bandGeo(x, z, r0 - .13, r0), 0x7dffc0, 1)); const s = new THREE.Shape(); [[-.34, .3], [0, -.05], [.34, .3], [.34, .02], [0, -.33], [-.34, .02]].forEach(([a, b], i) => i ? s.lineTo(a, b) : s.moveTo(a, b)); const sg = new THREE.ShapeGeometry(s); sg.rotateX(Math.PI / 2); ch = new THREE.Group(); for (let i = 0; i < 8; i++) { const q = new THREE.Group(), m = flat(sg, 0x9dffd0, 1); q.rotation.y = i * Math.PI / 4; m.position.z = r0 + .7; q.add(m); ch.add(q); L.push(m); } ch.position.y = .02; }
  L.forEach((m, i) => { if (!m.parent) { m.position.y = i * .004; g.add(m); } }); if (ch) g.add(ch); g.position.set(x, DECK_Y + .07, z); scene.add(g);
  const h = { root: g, own: L, life: 0, off: false, tick(dt) { h.f = h.off ? (h.f || 0) + dt * 5 : 0; const k = Math.max(0, 1 - h.f) * Math.min(1, h.life * 7); L.forEach(m => { m.material.opacity = m.userData.o * k * (.86 + .14 * Math.sin(h.life * 15)); }); if (ch) ch.children.forEach(q => { q.children[0].position.z = r0 + .95 - (h.life * 1.5 % 1) * .7; }); if (h.f >= 1) h.done = true; } };
  haz.push(h); if (CO.sim) tell('z', tag(h), 2, x, z, r0, r1); return h;
}
function flash(x, z, r0, r1, color) { // 파동이 터지는 순간
  tell('y', x, z, r0, r1, color); const m = flat(bandGeo(x, z, r0, r1), color, .5), g = new THREE.Group(); g.add(m); g.position.set(x, DECK_Y + .1, z); scene.add(g); const h = { root: g, own: [m], life: 0, off: false, tick() { m.material.opacity = .5 * Math.max(0, 1 - h.life / .4); if (h.life > .4) h.done = true; } }; haz.push(h);
  quiet(() => { [0xa066ff, 0xffffff, 0x4fe3ff].forEach((c, i) => ringFx(x, DECK_Y + .12 + i * .01, z, c, Math.min(r1, 5) / U * (1 - i * .1), .42)); for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, r = rand(r0, Math.min(r1, 8)), px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (Math.abs(px) < 9 && Math.abs(pz) < 4.9) spark(px, DECK_Y + .2, pz, i % 2 ? 0xc9a0ff : 0x7ff0ff, 0, rand(3, 7), 0); } });
}
const TRACK = 1.7, LOCK = .8;
function markOn(ch, r, ox = 0, oz = 0) { // 따라다니다가(금색) 멈추고(빨강) 가격표가 떨어진다
  const g = new THREE.Group(), d = flat(discGeo, 0xffb52e, .3), e = flat(ringGeo, 0xffb52e, 1), t = tpl.p_tag.clone(true), tk = new THREE.Group(); [d, e].forEach(m => { m.rotation.x = -Math.PI / 2; m.scale.setScalar(r); g.add(m); }); const bg = new THREE.PlaneGeometry(.3, .3); for (let i = 0; i < 4; i++) { const q = flat(bg, 0xfff0a8, 1), a = i * Math.PI / 2; q.rotation.set(-Math.PI / 2, 0, Math.PI / 4); q.position.set(Math.cos(a) * r, .01, Math.sin(a) * r); tk.add(q); } g.add(tk); t.scale.setScalar(1.5); g.add(t); g.position.set(ch.x + ox, DECK_Y + .08, ch.z + oz); scene.add(g);
  const mats = [d, e, ...tk.children], h = { root: g, own: mats, ch, r, life: 0, off: false, x: ch.x + ox, z: ch.z + oz, lock: 0, tick(dt) {
    if (h.off) { t.visible = false; h.f = (h.f || 0) + dt * 6; if (h.f >= 1) h.done = true; }
    else if (!h.lock) { const k = Math.min(1, dt * 7); h.x += (clamp(h.ch.x + ox, -WX, WX) - h.x) * k; h.z += (clamp(h.ch.z + oz, -WZ, WZ) - h.z) * k; } else h.lock += dt;
    g.position.x = h.x; g.position.z = h.z; tk.rotation.y += dt * (h.lock ? 5 : 1.6); t.rotation.y += dt * (h.lock ? 9 : 2.5); t.position.y = h.lock ? 2.7 * (1 - Math.pow(clamp((h.lock - LOCK + .28) / .28, 0, 1), 2)) + .1 : 2.5 + Math.sin(h.life * 5) * .12;
    const c = h.lock ? 0xff3348 : 0xffb52e, k = (1 - (h.f || 0)) * (h.lock ? .75 + .25 * Math.sin(h.life * 26) : 1); d.material.color.setHex(c); e.material.color.setHex(c); mats.forEach(m => { m.material.opacity = m.userData.o * k * (m === d && h.lock ? 1.7 : 1); });
  } }; haz.push(h); if (CO.sim) tell('m', tag(h), ch.pid, r, ox, oz); return h;
}
function markLock(h, x, z) { h.x = x; h.z = z; h.lock = .001; if (CO.sim) tell('ml', h.nid, x, z); }
function tagHit(x, z, r) { tell('mh', x, z, r); quiet(() => { ringFx(x, DECK_Y + .1, z, 0xffc83a, r / U * 1.25, .45); ringFx(x, DECK_Y + .11, z, 0xffffff, r / U * .8, .35); burst(x, 1, z, 18, 0xffd54a, 7); impact(x, DECK_Y + 1, z, 0, 4.4); sfx('attack', .8, .6); }); G.shake = Math.max(G.shake, .7); }
function beams(x, z, w) { // 네 방향 광선
  tell('bm', x, z, w); const g = new THREE.Group(), L = [], add = (ww, o, c) => { for (const [x0, z0, x1, z1] of [[-9.2, z - ww / 2, 9.2, z + ww / 2], [x - ww / 2, -4.9, x + ww / 2, 4.9]]) { const m = flat(new THREE.PlaneGeometry(x1 - x0, z1 - z0), c, o); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, L.length * .004, (z0 + z1) / 2); g.add(m); L.push(m); } }; add(w, .85, 0xffa01e); add(w * .55, .8, 0xffe27a); add(w * .16, 1, 0xffffff); g.position.y = DECK_Y + .1; scene.add(g);
  const h = { root: g, own: L, life: 0, off: false, tick() { const k = Math.max(0, 1 - h.life / .5); L.forEach(m => { m.material.opacity = m.userData.o * k; }); if (h.life > .5) h.done = true; } }; haz.push(h);
  quiet(() => { for (let i = 0; i < 34; i++) i % 2 ? spark(rand(-9, 9), DECK_Y + .2, z + rand(-w, w) * .45, 0xffd54a, 0, rand(3, 8), 0) : spark(x + rand(-w, w) * .45, DECK_Y + .2, rand(-4.8, 4.8), 0xffd54a, 0, rand(3, 8), 0); ringFx(x, DECK_Y + .12, z, 0xffffff, 5, .4); sfx('attack', 1, .5); sfx('loot', .5, .7); }); G.shake = 1;
}
const BAG_W = 2;
function newBoss(b, D, dt, a) { // a: updateBoss의 도구들
  const P = player, al = alive(), out = { sx: 1, sy: 1, lean: 0, hop: 0 };
  if (b.mode === 'tired') { out.sy = .9 + Math.sin(b.t * 9) * .05; out.lean = .1; if (b.mt <= 0) b.mode = 'idle'; return out; }
  if (D.id === 'b_headset') {
    if (b.mode === 'idle') { a.walk(1.8); a.melee(); if (b.skill <= 0 && b.mode === 'idle' && al.length) {
      b.mode = 'charge'; b.mt = b.cw = b.rage ? .95 : 1.15; b.pt = 0; const n = party.notes[+!!b.rage], v = b.rage ? 11 : 9.5, s = Math.random() < .5 ? 1 : -1, off = [0, .75, -.75, 1.6, -1.6]; b.dirs = []; b.str = [];
      for (let i = 0; i < n; i++) { const q = al[i % al.length], k = Math.floor(i / al.length), y = Math.atan2(q.x - b.x, q.z - b.z) + s * (off[k] || 0) + (k ? rand(-.2, .2) : 0), ex = Math.sin(y), ez = Math.cos(y), [x1, z1, fx, fz] = toWall(b.x, b.z, ex, ez), [x2, z2] = toWall(x1, z1, fx, fz); b.dirs.push([ex, ez, v]); b.str.push(strip(b.x, b.z, x1, z1, .8 * U, 0xff3348)); if (Math.hypot(x2 - x1, z2 - z1) > .3) b.str.push(strip(x1, z1, x2, z2, .8 * U, 0xff3348)); } sfx('spawn', .6, 1.7); } }
    else if (b.mode === 'charge') { b.yaw = a.face; const w = 1 - b.mt / b.cw; b.pt -= dt; if (b.pt <= 0) { b.pt = .26; ringFx(b.x, DECK_Y + 1.4, b.z, 0x5fe4ff, 2 + w * 2.5, .4); } out.sx = 1 + .1 * Math.sin(b.t * 30) * w; out.lean = -.22 * w;
      if (b.mt <= 0) { b.str.forEach(q => { q.off = true; }); b.dirs.forEach(q => noteShot(b.x, b.z, ...q)); b.sq = -.6; b.mode = 'tired'; b.mt = b.rage ? 1 : 1.5; b.skill = b.rage ? D.rageEvery : D.every; sfx('attack', .9, 1.4); sfx('gain', .5, 1.6); } }
  } else if (D.id === 'b_pc') {
    const R1 = 3.7, R2 = 2.9;
    if (b.mode === 'idle') { a.walk(1.9); const k = Math.min(1, dt * 4); b.x += (clamp(b.x, -4.6, 4.6) - b.x) * k; b.z += (clamp(b.z, -1.4, 1.4) - b.z) * k; a.melee(); if (b.skill <= 0 && b.mode === 'idle') { b.mode = 'charge'; b.ph = 1; b.mt = b.cw = b.rage ? 1.2 : 1.4; b.pt = 0; b.zn = zone(b.x, b.z, 0, R1); sfx('spawn', .7, 1.2); } }
    else if (b.mode === 'charge') { const w = 1 - b.mt / b.cw; b.yaw = 0; b.pt -= dt; if (b.pt <= 0) { b.pt = .24; ringFx(b.x, DECK_Y + 1 + w * 1.6, b.z, b.ph === 2 ? 0x5dffb4 : 0xff5cf0, 1.9, .3); } out.sy = 1 + .1 * w; out.sx = 1 - .06 * w; out.lean = Math.sin(b.t * 44) * .03 * w; out.hop = w * .3;
      if (b.mt <= 0) { b.zn.off = true; b.sq = .9; G.shake = 1; sfx('attack', 1, .55); sfx('loss', .35, 1.8);
        if (b.ph === 1) { flash(b.x, b.z, 0, R1, 0x9a4dff); strikeAt(b.x, b.z, R1 - .2, b.x, b.z, 0, undefined, D); }
        else { flash(b.x, b.z, R2, 20, 0xe04dff); al.forEach(q => { if (Math.hypot(q.x - b.x, q.z - b.z) > R2 + .2) withP(q, () => hurtPlayer(q.x * 2 - b.x, q.z * 2 - b.z, 0, undefined, D)); }); }
        if (b.ph === 1 && b.rage) { b.ph = 2; b.mt = b.cw = 1.35; b.pt = 0; b.zn = zone(b.x, b.z, R2, 20); sfx('spawn', .7, 1.6); } else { b.mode = 'tired'; b.mt = b.rage ? 1.5 : 1.9; b.skill = b.rage ? D.rageEvery : D.every; } } }
  } else { // b_bag
    const solo = team().length === 1; if (!b.card) { a.walk(b.marks && b.marks.length ? .9 : 1.7); if (!b.marks || !b.marks.length) a.melee(); } else b.yaw = a.face;
    if (b.skill <= 0 && b.mode === 'idle' && !b.card && !(b.marks && b.marks.length) && al.length) { const n = solo ? 1 : b.rage ? 3 : 2, l = shuffle([...al]); b.marks = []; for (let i = 0; i < n; i++) { const far = i >= l.length, w = rand(0, 6.28); b.marks.push(markOn(l[i % l.length], solo ? 1.75 : 1.45, far ? Math.cos(w) * 2.4 : 0, far ? Math.sin(w) * 2 : 0)); } b.skill = b.rage ? D.rageEvery : D.every; sfx('spawn', .7, 1.4); }
    if (b.marks && b.marks.length) { out.lean = -.12; b.marks = b.marks.filter(h => { if (h.off) return false; if (!h.lock) { if (h.life > (b.rage ? TRACK * .82 : TRACK)) { markLock(h, h.x, h.z); sfx('pick', .6, .7); } return true; } if (h.lock < LOCK) return true; h.off = true; tagHit(h.x, h.z, h.r); strikeAt(h.x, h.z, h.r, h.x, h.z, 0, undefined, D);
      if (solo && b.rage) b.card = { x: h.x, z: h.z, t: 1.05, st: [[-9.2, h.z], [9.2, h.z], [h.x, -4.9], [h.x, 4.9]].filter(q => Math.hypot(q[0] - h.x, q[1] - h.z) > .4).map(q => strip(h.x, h.z, q[0], q[1], BAG_W, 0xff7a1a)) }; return false; }); if (b.card) sfx('spawn', .7, 1.1); }
    if (b.card) { const c = b.card; c.t -= dt; out.sy = 1 + .06 * Math.sin(b.t * 30); if (c.t <= 0) { c.st.forEach(q => { q.off = true; }); beams(c.x, c.z, BAG_W); al.forEach(q => { if (Math.abs(q.x - c.x) < BAG_W / 2 || Math.abs(q.z - c.z) < BAG_W / 2) withP(q, () => hurtPlayer(c.x, c.z, 2.2, 2, D)); }); b.card = null; b.mode = 'tired'; b.mt = 1.3; } }
  }
  return out;
}

/* ================= 필요소비: 원 안에 서 있으면 자동 획득 ================= */
/* ================= 아이템 디자인 (WalletGuardians_Items.blend 모델·모션) ================= */
const ITR = {"x_heart_0":[[-0.55,0.7,0.0,0.0],[-0.55,0.7,0.0,0.0],[-0.55,0.8,0.0,0.6],[-0.55,1.04,0.04,0.83],[-0.55,1.21,0.12,0.95],[-0.55,1.35,0.21,0.99],[-0.55,1.5,0.25,1.0],[-0.55,1.69,0.25,0.84],[-0.55,1.89,0.25,0.5],[-0.55,2.04,0.25,0.16],[-0.55,2.1,0.25,0.0],[-0.55,2.1,0.25,0.0],[-0.55,2.09,0.25,0.0]],"x_heart_1":[[0.0,0.7,0.0,0.0],[0.0,0.7,0.0,0.0],[0.0,0.8,0.0,0.6],[0.0,1.04,0.04,0.83],[0.0,1.21,0.12,0.95],[0.0,1.35,0.21,0.99],[0.0,1.5,0.25,1.0],[0.0,1.69,0.25,0.84],[0.0,1.89,0.25,0.5],[0.0,2.04,0.25,0.16],[0.0,2.1,0.25,0.0],[0.0,2.1,0.25,0.0],[0.0,2.09,0.25,0.0]],"x_heart_2":[[0.55,0.7,0.0,0.0],[0.55,0.7,0.0,0.0],[0.55,0.8,0.0,0.6],[0.55,1.04,0.04,0.83],[0.55,1.21,0.12,0.95],[0.55,1.35,0.21,0.99],[0.55,1.5,0.25,1.0],[0.55,1.69,0.25,0.84],[0.55,1.89,0.25,0.5],[0.55,2.04,0.25,0.16],[0.55,2.1,0.25,0.0],[0.55,2.1,0.25,0.0],[0.55,2.09,0.25,0.0]],"x_gold_0":[[0.7,1.05,0.0,0.0],[0.7,1.05,0.0,0.0],[0.7,1.05,0.0,0.7],[0.7,1.05,0.0,1.16],[0.7,1.05,0.0,1.4],[0.7,1.05,0.0,1.49],[0.7,1.05,0.0,1.5],[0.7,1.05,0.0,1.2],[0.7,1.05,0.0,0.59],[0.7,1.05,0.0,0.08],[0.7,1.05,0.0,0.0],[0.7,1.05,0.0,0.0],[0.7,1.05,0.0,0.0]],"x_gold_1":[[0.22,1.05,-0.67,0.0],[0.22,1.05,-0.67,0.0],[0.22,1.05,-0.67,0.7],[0.22,1.05,-0.67,1.16],[0.22,1.05,-0.67,1.4],[0.22,1.05,-0.67,1.49],[0.22,1.05,-0.67,1.5],[0.22,1.05,-0.67,1.2],[0.22,1.05,-0.67,0.59],[0.22,1.05,-0.67,0.08],[0.22,1.05,-0.67,0.0],[0.22,1.05,-0.67,0.0],[0.22,1.05,-0.67,0.0]],"x_gold_2":[[-0.57,1.05,-0.41,0.0],[-0.57,1.05,-0.41,0.0],[-0.57,1.05,-0.41,0.7],[-0.57,1.05,-0.41,1.16],[-0.57,1.05,-0.41,1.4],[-0.57,1.05,-0.41,1.49],[-0.57,1.05,-0.41,1.5],[-0.57,1.05,-0.41,1.2],[-0.57,1.05,-0.41,0.59],[-0.57,1.05,-0.41,0.08],[-0.57,1.05,-0.41,0.0],[-0.57,1.05,-0.41,0.0],[-0.57,1.05,-0.41,0.0]],"x_gold_3":[[-0.57,1.05,0.41,0.0],[-0.57,1.05,0.41,0.0],[-0.57,1.05,0.41,0.7],[-0.57,1.05,0.41,1.16],[-0.57,1.05,0.41,1.4],[-0.57,1.05,0.41,1.49],[-0.57,1.05,0.41,1.5],[-0.57,1.05,0.41,1.2],[-0.57,1.05,0.41,0.59],[-0.57,1.05,0.41,0.08],[-0.57,1.05,0.41,0.0],[-0.57,1.05,0.41,0.0],[-0.57,1.05,0.41,0.0]],"x_gold_4":[[0.22,1.05,0.67,0.0],[0.22,1.05,0.67,0.0],[0.22,1.05,0.67,0.7],[0.22,1.05,0.67,1.16],[0.22,1.05,0.67,1.4],[0.22,1.05,0.67,1.49],[0.22,1.05,0.67,1.5],[0.22,1.05,0.67,1.2],[0.22,1.05,0.67,0.59],[0.22,1.05,0.67,0.08],[0.22,1.05,0.67,0.0],[0.22,1.05,0.67,0.0],[0.22,1.05,0.67,0.0]],"x_speed_0":[[-0.47,0.36,0.3,0.0],[-0.47,0.36,0.3,0.0],[-0.47,0.36,0.3,0.8],[-0.47,0.36,0.3,1.35],[-0.47,0.36,0.3,1.49],[-0.47,0.36,0.3,1.39],[-0.47,0.36,0.3,0.75],[-0.47,0.36,0.3,0.11],[-0.47,0.36,0.3,0.0],[-0.47,0.36,0.3,0.0],[-0.47,0.36,0.3,0.0],[-0.47,0.36,0.3,0.0],[-0.47,0.36,0.3,0.0]],"x_speed_1":[[-0.47,0.68,0.1,0.0],[-0.47,0.68,0.1,0.0],[-0.47,0.68,0.1,0.8],[-0.47,0.68,0.1,1.35],[-0.47,0.68,0.1,1.49],[-0.47,0.68,0.1,1.39],[-0.47,0.68,0.1,0.75],[-0.47,0.68,0.1,0.11],[-0.47,0.68,0.1,0.0],[-0.47,0.68,0.1,0.0],[-0.47,0.68,0.1,0.0],[-0.47,0.68,0.1,0.0],[-0.47,0.68,0.1,0.0]],"x_speed_2":[[-0.47,1.0,-0.1,0.0],[-0.47,1.0,-0.1,0.0],[-0.47,1.0,-0.1,0.8],[-0.47,1.0,-0.1,1.35],[-0.47,1.0,-0.1,1.49],[-0.47,1.0,-0.1,1.39],[-0.47,1.0,-0.1,0.75],[-0.47,1.0,-0.1,0.11],[-0.47,1.0,-0.1,0.0],[-0.47,1.0,-0.1,0.0],[-0.47,1.0,-0.1,0.0],[-0.47,1.0,-0.1,0.0],[-0.47,1.0,-0.1,0.0]],"x_speed_3":[[-0.47,1.32,-0.3,0.0],[-0.47,1.32,-0.3,0.0],[-0.47,1.32,-0.3,0.8],[-0.47,1.32,-0.3,1.35],[-0.47,1.32,-0.3,1.49],[-0.47,1.32,-0.3,1.39],[-0.47,1.32,-0.3,0.75],[-0.47,1.32,-0.3,0.11],[-0.47,1.32,-0.3,0.0],[-0.47,1.32,-0.3,0.0],[-0.47,1.32,-0.3,0.0],[-0.47,1.32,-0.3,0.0],[-0.47,1.32,-0.3,0.0]],"x_shield_0":[[0.0,0.9,0.0,0.0],[0.0,0.9,0.0,0.0],[0.0,0.9,0.0,0.7],[0.0,0.9,0.0,1.16],[0.0,0.9,0.0,1.4],[0.0,0.9,0.0,1.49],[0.0,0.9,0.0,1.5],[0.0,0.9,0.0,1.34],[0.0,0.9,0.0,0.97],[0.0,0.9,0.0,0.53],[0.0,0.9,0.0,0.16],[0.0,0.9,0.0,0.0],[0.0,0.9,0.0,0.0]],"x_shield_1":[[0.0,0.9,0.0,0.0],[0.0,0.9,0.0,0.0],[0.0,0.9,0.0,0.7],[0.0,0.9,0.0,1.16],[0.0,0.9,0.0,1.4],[0.0,0.9,0.0,1.49],[0.0,0.9,0.0,1.5],[0.0,0.9,0.0,1.34],[0.0,0.9,0.0,0.97],[0.0,0.9,0.0,0.53],[0.0,0.9,0.0,0.16],[0.0,0.9,0.0,0.0],[0.0,0.9,0.0,0.0]],"x_bomb_0":[[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.2],[0.0,0.08,0.0,0.79],[0.0,0.08,0.0,1.32],[0.0,0.08,0.0,1.73],[0.0,0.08,0.0,1.97],[0.0,0.08,0.0,1.48],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0]],"x_bomb_1":[[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.5],[0.0,0.08,0.0,1.06],[0.0,0.08,0.0,1.54],[0.0,0.08,0.0,1.88],[0.0,0.08,0.0,2.0],[0.0,0.08,0.0,0.52],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0]],"x_bomb_2":[[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.2],[0.0,0.08,0.0,0.79],[0.0,0.08,0.0,1.32],[0.0,0.08,0.0,1.73],[0.0,0.08,0.0,1.97],[0.0,0.08,0.0,1.48],[0.0,0.08,0.0,0.0],[0.0,0.08,0.0,0.0]],"x_jackpot_0":[[0.0,0.6,0.0,0.0],[0.0,0.6,0.0,0.0],[0.25,0.65,0.0,1.0],[0.55,0.88,0.0,1.0],[0.71,1.16,0.0,1.0],[0.78,1.43,0.0,1.0],[0.82,1.6,0.0,1.0],[0.9,1.62,0.0,0.96],[1.02,1.53,0.0,0.68],[1.15,1.4,0.0,0.32],[1.24,1.29,0.0,0.04],[1.25,1.22,0.0,0.0],[1.24,1.17,0.0,0.0]],"x_jackpot_1":[[0.0,0.6,0.0,0.0],[0.0,0.6,0.0,0.0],[0.12,0.65,-0.22,1.0],[0.28,0.88,-0.48,1.0],[0.35,1.16,-0.61,1.0],[0.39,1.43,-0.67,1.0],[0.41,1.6,-0.71,1.0],[0.45,1.62,-0.78,0.96],[0.51,1.53,-0.89,0.68],[0.58,1.4,-1.0,0.32],[0.62,1.29,-1.07,0.04],[0.62,1.22,-1.08,0.0],[0.62,1.17,-1.08,0.0]],"x_jackpot_2":[[0.0,0.6,0.0,0.0],[0.0,0.6,0.0,0.0],[-0.12,0.65,-0.22,1.0],[-0.28,0.88,-0.48,1.0],[-0.35,1.16,-0.61,1.0],[-0.39,1.43,-0.67,1.0],[-0.41,1.6,-0.71,1.0],[-0.45,1.62,-0.78,0.96],[-0.51,1.53,-0.89,0.68],[-0.58,1.4,-1.0,0.32],[-0.62,1.29,-1.07,0.04],[-0.62,1.22,-1.08,0.0],[-0.62,1.17,-1.08,0.0]],"x_jackpot_3":[[0.0,0.6,0.0,0.0],[0.0,0.6,0.0,0.0],[-0.25,0.65,0.0,1.0],[-0.55,0.88,0.0,1.0],[-0.71,1.16,0.0,1.0],[-0.78,1.43,0.0,1.0],[-0.82,1.6,0.0,1.0],[-0.9,1.62,0.0,0.96],[-1.02,1.53,0.0,0.68],[-1.15,1.4,0.0,0.32],[-1.24,1.29,0.0,0.04],[-1.25,1.22,0.0,0.0],[-1.24,1.17,0.0,0.0]],"x_jackpot_4":[[0.0,0.6,0.0,0.0],[0.0,0.6,0.0,0.0],[-0.12,0.65,0.22,1.0],[-0.28,0.88,0.48,1.0],[-0.35,1.16,0.61,1.0],[-0.39,1.43,0.67,1.0],[-0.41,1.6,0.71,1.0],[-0.45,1.62,0.78,0.96],[-0.51,1.53,0.89,0.68],[-0.58,1.4,1.0,0.32],[-0.62,1.29,1.07,0.04],[-0.62,1.22,1.08,0.0],[-0.62,1.17,1.08,0.0]],"x_jackpot_5":[[0.0,0.6,0.0,0.0],[0.0,0.6,0.0,0.0],[0.12,0.65,0.22,1.0],[0.28,0.88,0.48,1.0],[0.35,1.16,0.61,1.0],[0.39,1.43,0.67,1.0],[0.41,1.6,0.71,1.0],[0.45,1.62,0.78,0.96],[0.51,1.53,0.89,0.68],[0.58,1.4,1.0,0.32],[0.62,1.29,1.07,0.04],[0.62,1.22,1.08,0.0],[0.62,1.17,1.08,0.0]],"x_wave":[[0.0,0.05,0.0,0.0],[0.0,0.05,0.0,0.0],[0.0,0.05,0.0,0.4],[0.0,0.05,0.0,1.07],[0.0,0.05,0.0,1.38],[0.0,0.05,0.0,1.5],[0.0,0.05,0.0,1.6],[0.0,0.05,0.0,1.79],[0.0,0.05,0.0,1.97],[0.0,0.05,0.0,1.0],[0.0,0.05,0.0,0.0],[0.0,0.05,0.0,0.0],[0.0,0.05,0.0,0.0]],"x_spark_1":[[0.0,0.65,0.0,0.0],[0.0,0.65,0.0,0.0],[0.25,0.65,0.0,0.1],[0.69,0.71,0.0,0.1],[0.89,0.85,0.0,0.1],[0.97,1.06,0.0,0.1],[1.03,1.29,0.0,0.09],[1.15,1.51,0.0,0.06],[1.28,1.69,0.0,0.03],[1.39,1.79,0.0,0.01],[1.4,1.81,0.0,0.0],[1.39,1.8,0.0,0.0],[1.38,1.79,0.0,0.0]],"x_spark_2":[[0.0,0.81,0.0,0.0],[0.0,0.81,0.0,0.0],[0.18,0.81,-0.18,0.1],[0.48,0.87,-0.48,0.1],[0.63,1.01,-0.63,0.1],[0.69,1.22,-0.69,0.1],[0.73,1.45,-0.73,0.09],[0.81,1.67,-0.81,0.06],[0.91,1.85,-0.91,0.03],[0.98,1.96,-0.98,0.01],[0.99,1.97,-0.99,0.0],[0.98,1.96,-0.98,0.0],[0.98,1.95,-0.98,0.0]],"x_spark_3":[[0.0,0.97,0.0,0.0],[0.0,0.97,0.0,0.0],[0.0,0.97,-0.25,0.1],[0.0,1.03,-0.69,0.1],[0.0,1.18,-0.89,0.1],[0.0,1.38,-0.97,0.1],[0.0,1.61,-1.03,0.09],[0.0,1.83,-1.15,0.06],[0.0,2.01,-1.28,0.03],[0.0,2.12,-1.39,0.01],[0.0,2.13,-1.4,0.0],[0.0,2.12,-1.39,0.0],[0.0,2.11,-1.38,0.0]],"x_spark_4":[[0.0,0.65,0.0,0.0],[0.0,0.65,0.0,0.0],[-0.18,0.65,-0.18,0.1],[-0.48,0.71,-0.48,0.1],[-0.63,0.85,-0.63,0.1],[-0.69,1.06,-0.69,0.1],[-0.73,1.29,-0.73,0.09],[-0.81,1.51,-0.81,0.06],[-0.91,1.69,-0.91,0.03],[-0.98,1.79,-0.98,0.01],[-0.99,1.81,-0.99,0.0],[-0.98,1.8,-0.98,0.0],[-0.98,1.79,-0.98,0.0]],"x_spark_5":[[0.0,0.81,0.0,0.0],[0.0,0.81,0.0,0.0],[-0.25,0.81,0.0,0.1],[-0.69,0.87,0.0,0.1],[-0.89,1.01,0.0,0.1],[-0.97,1.22,0.0,0.1],[-1.03,1.45,0.0,0.09],[-1.15,1.67,0.0,0.06],[-1.28,1.85,0.0,0.03],[-1.39,1.96,0.0,0.01],[-1.4,1.97,0.0,0.0],[-1.39,1.96,0.0,0.0],[-1.38,1.95,0.0,0.0]],"x_spark_6":[[0.0,0.97,0.0,0.0],[0.0,0.97,0.0,0.0],[-0.18,0.97,0.18,0.1],[-0.48,1.03,0.48,0.1],[-0.63,1.18,0.63,0.1],[-0.69,1.38,0.69,0.1],[-0.73,1.61,0.73,0.09],[-0.81,1.83,0.81,0.06],[-0.91,2.01,0.91,0.03],[-0.98,2.12,0.98,0.01],[-0.99,2.13,0.99,0.0],[-0.98,2.12,0.98,0.0],[-0.98,2.11,0.98,0.0]],"x_spark_7":[[0.0,0.65,0.0,0.0],[0.0,0.65,0.0,0.0],[0.0,0.65,0.25,0.1],[0.0,0.71,0.69,0.1],[0.0,0.85,0.89,0.1],[0.0,1.06,0.97,0.1],[0.0,1.29,1.03,0.09],[0.0,1.51,1.15,0.06],[0.0,1.69,1.28,0.03],[0.0,1.79,1.39,0.01],[0.0,1.81,1.4,0.0],[0.0,1.8,1.39,0.0],[0.0,1.79,1.38,0.0]],"x_spark_8":[[0.0,0.81,0.0,0.0],[0.0,0.81,0.0,0.0],[0.18,0.81,0.18,0.1],[0.48,0.87,0.48,0.1],[0.63,1.01,0.63,0.1],[0.69,1.22,0.69,0.1],[0.73,1.45,0.73,0.09],[0.81,1.67,0.81,0.06],[0.91,1.85,0.91,0.03],[0.98,1.96,0.98,0.01],[0.99,1.97,0.99,0.0],[0.98,1.96,0.98,0.0],[0.98,1.95,0.98,0.0]],"idle":[[0.0,0.26,0.0,1.0,-0.07],[0.0,0.28,0.0,1.0,-0.05],[0.0,0.33,0.0,1.0,0.0],[0.0,0.36,0.0,1.0,0.04],[0.0,0.37,0.0,1.0,0.06],[0.0,0.35,0.0,1.0,0.07],[0.0,0.32,0.0,1.0,0.07],[0.0,0.28,0.0,1.0,0.07],[0.0,0.24,0.0,1.0,0.07],[0.0,0.22,0.0,1.0,0.05],[0.0,0.2,0.0,1.0,0.01],[0.0,0.2,0.0,1.0,-0.02],[0.0,0.2,0.0,1.0,-0.04],[0.0,0.21,0.0,1.0,-0.06],[0.0,0.24,0.0,1.0,-0.07],[0.0,0.29,0.0,1.0,0.0]],"take":[[0.0,0.29,0.0,1.0,0.0],[0.0,0.38,0.0,1.08,0.12],[0.0,0.48,0.0,1.16,0.16],[0.0,0.59,0.0,1.16,0.19],[0.0,0.7,0.0,1.14,0.23],[0.0,0.82,0.0,1.1,0.28],[0.0,0.96,0.0,1.03,0.35],[0.0,1.12,0.0,0.72,0.43],[0.0,1.25,0.0,0.25,0.49],[0.0,1.31,0.0,0.0,0.52],[0.0,1.31,0.0,0.0,0.52]],"nidle":[[0.0,0.13,0.0,1.0,-0.07],[0.0,0.15,0.0,1.0,-0.05],[0.0,0.2,0.0,1.0,0.0],[0.0,0.23,0.0,1.0,0.04],[0.0,0.24,0.0,1.0,0.06],[0.0,0.22,0.0,1.0,0.07],[0.0,0.18,0.0,1.0,0.07],[0.0,0.15,0.0,1.0,0.07],[0.0,0.11,0.0,1.0,0.07],[0.0,0.09,0.0,1.0,0.05],[0.0,0.07,0.0,1.0,0.01],[0.0,0.07,0.0,1.0,-0.02],[0.0,0.07,0.0,1.0,-0.04],[0.0,0.08,0.0,1.0,-0.06],[0.0,0.11,0.0,1.0,-0.07],[0.0,0.17,0.0,1.0,0.0]],"ngo":[[0.0,0.17,0.0,1.0,0.0],[0.06,0.25,-0.03,1.0,0.0],[0.21,0.32,-0.09,1.0,0.0],[0.42,0.36,-0.18,1.0,0.0],[0.62,0.41,-0.27,1.0,0.0],[0.79,0.44,-0.33,1.0,0.0],[0.89,0.46,-0.36,1.0,0.0],[0.96,0.48,-0.38,1.0,0.0],[1.02,0.5,-0.39,1.01,0.0],[1.06,0.52,-0.4,1.01,0.0],[1.09,0.53,-0.41,1.02,0.0],[1.1,0.54,-0.42,1.02,0.0],[1.11,0.55,-0.42,1.03,0.0]],"ntake":[[1.12,0.6,-0.42,1.11,0.0],[1.12,0.6,-0.42,1.12,0.0],[1.1,0.63,-0.41,1.12,0.01],[0.98,0.72,-0.35,1.13,0.05],[0.76,0.86,-0.25,1.14,0.1],[0.51,1.04,-0.15,1.08,0.1],[0.26,1.2,-0.07,0.69,0.06],[0.07,1.33,-0.02,0.23,0.02],[0.0,1.38,0.0,0.0,0.0]]};
const FXN = { heart: 3, gold: 5, speed: 4, shield: 2, bomb: 3, jackpot: 6 }, itemSpark = new THREE.IcosahedronGeometry(1, 0), pops = [], ITEM_S = 1.12;
function trk(L, sec, loop) { let f = sec * 15; const n = L.length - 1; f = loop ? f % n : Math.min(f, n); const i = Math.min(n - 1, Math.floor(f)), k = f - i; return L[i].map((v, q) => v + (L[i + 1][q] - v) * k); }
function prepItems() {
  for (const k in tpl) if (/^(x_|z_|s_)/.test(k)) tpl[k].traverse(o => { if (o.isMesh && k[0] !== 's') o.castShadow = false; });
  { // 예산 화살 모델: 동전 두 개를 꿰뚫은 화살
    const M = c => new THREE.MeshStandardMaterial({ color: c, roughness: .55, flatShading: true }), g = new THREE.Group(), a = new THREE.Group(), add = (geo, m, y, r) => { const o = new THREE.Mesh(geo, m); o.position.y = y; if (r) o.rotation.set(...r); o.castShadow = true; a.add(o); return o; }, blue = M(0x35a7f0), gold = M(0xffc53a), wood = M(0xf3e3c3);
    add(new THREE.CylinderGeometry(.07, .07, 1.75, 6), wood, 0); add(new THREE.ConeGeometry(.3, .52, 4), blue, 1.06); for (const y of [.36, -.02]) { add(new THREE.CylinderGeometry(.36, .36, .13, 10), gold, y); add(new THREE.CylinderGeometry(.24, .24, .16, 10), M(0xe79a14), y); }
    for (let i = 0; i < 3; i++) { const f = add(new THREE.BoxGeometry(.3, .42, .045), M(i ? 0x35a7f0 : 0xff6b6b), -.7, [0, i * Math.PI * 2 / 3, 0]); f.translateX(.16); }
    a.rotation.z = -.72; a.scale.setScalar(1.12); a.position.y = 1.12; g.add(a); tpl.s_pierce = g;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(.34, .8, 4), new THREE.MeshBasicMaterial({ color: 0x9be4ff, toneMapped: false })); tip.rotation.x = Math.PI / 2; tpl.tip = new THREE.Group(); tpl.tip.add(tip); }
  const lit = new Set(); for (const k in tpl) if (/^(s_|n_|x_jackpot)/.test(k)) tpl[k].traverse(o => { if (o.isMesh && !lit.has(o.material)) { const m = o.material; lit.add(m); m.metalness = 0; if (m.emissive.getHex() === 0) { m.emissive.copy(m.color); m.emissiveIntensity = .38; } } });
  tpl.z_disc.traverse(o => { if (o.isMesh) { o.material.transparent = true; o.material.opacity = .62; o.material.depthWrite = false; } });
  const g = tpl.s_gold.clone(true), w = new THREE.Group(); g.position.set(0, -.88, -.1); w.add(g); w.rotation.x = -Math.PI / 2; w.scale.setScalar(.42); tpl.goldL = new THREE.Group(); tpl.goldL.add(w);
}
function popItem(id, x, z, L, color, o = {}) {
  tell('p', id, x, z, L === ITR.ntake ? 1 : 0, color, o.type || 0);
  const root = new THREE.Group(), icon = tpl[id].clone(true), k = o.s || ITEM_S, parts = []; root.position.set(x, DECK_Y, z); root.scale.setScalar(k * U); root.add(icon);
  const wave = tpl.x_wave.clone(true), glow = new THREE.MeshBasicMaterial({ color, toneMapped: false }); wave.traverse(m => { if (m.isMesh) m.material = glow; }); root.add(wave); parts.push([wave, ITR.x_wave]);
  for (let i = 1; i < 9; i++) { const m = new THREE.Mesh(itemSpark, glow); root.add(m); parts.push([m, ITR['x_spark_' + i]]); }
  if (o.type) for (let i = 0; i < FXN[o.type]; i++) { const key = `x_${o.type}_${i}`, m = tpl[key].clone(true); root.add(m); parts.push([m, ITR[key], o.type === 'jackpot']); }
  scene.add(root); pops.push({ root, icon, parts, L, t: 0, glow }); stepPops(0);
}
function stepPops(dt) {
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i]; p.t += dt; const a = trk(p.L, p.t); p.icon.position.set(a[0], a[1], a[2]); p.icon.scale.setScalar(Math.max(.001, a[3])); p.icon.rotation.y = a[4];
    for (const [m, L, spin] of p.parts) { const v = trk(L, p.t); m.position.set(v[0], v[1], v[2]); m.scale.setScalar(Math.max(.001, v[3])); m.visible = v[3] > .01; if (spin) m.rotation.y = p.t * 9; }
    if (p.t > .82) { scene.remove(p.root); p.glow.dispose(); pops.splice(i, 1); }
  }
}
function spawnNeed(id, at) {
  const _q = CO.sim; CO.sim = false;
  if (!G.needBag.length) G.needBag = shuffle(NEEDS); const d = NEEDS.find(n => n.id === id) || G.needBag.pop(); let x, z, k = 0; do { x = rand(-7.5, 7.5); z = rand(-3.4, 3.8); } while (Math.hypot(x - player.x, z - player.z) < 3.5 && k++ < 20); if (at) [x, z] = at;
  const root = new THREE.Group(), body = tpl[d.id].clone(true), ring = new THREE.Group(), gauge = tpl.z_gauge.clone(true), fills = []; root.add(body);
  ring.add(tpl.z_claim.clone(true), tpl.z_disc.clone(true)); ring.scale.setScalar(CFG.holdRange / 1.48 / U); ring.position.y = .06; root.add(ring);
  for (let i = 0; i < 8; i++) { const f = tpl.z_fill.clone(true); f.position.set(-.77 + i * .22, 0, .14); gauge.add(f); fills.push(f); } gauge.scale.setScalar(1.3); gauge.rotation.x = -.5; root.add(gauge);
  const sp = nameTag(d.name, 1.9 / U); sp.position.set(0, .1, 2.05); root.add(sp); root.position.set(x, DECK_Y, z); root.scale.setScalar(.01); scene.add(root);
  const n = { root, body, ring, gauge, fills, sp, d, x, z, t: 0, go: 0, ttl: CFG.needTtl, hold: 0 }; G.needs.push(n); ringFx(x, DECK_Y + .1, z, 0x5dffb4, 4, .7); sfx('click', .9, .8); CO.sim = _q; return n;
}
function updateNeeds(dt) {
  const on = new Set(); if (guest()) G.needs.forEach(n => { if (n.held) on.add(n); }); else for (const P of alive()) { let cur = null, bd = CFG.holdRange; if (P.stun > 0 || P.hurt > 0) continue; for (const n of G.needs) { const d = Math.hypot(n.x - P.x, n.z - P.z); if (d < bd) { bd = d; cur = n; } } if (cur) { on.add(cur); cur.by = P; } } G.needs.forEach(n => { n.held = on.has(n); });
  for (const n of G.needs) {
    n.t += dt;
    if (on.has(n)) { n.hold += dt; if (Math.random() < dt * 22) spark(n.x + rand(-1, 1), DECK_Y + .2, n.z + rand(-1, 1), 0x5dffb4, 0, rand(3, 6), 0); if (n.hold >= CFG.holdSec && !guest()) { n.done = true; G.got++; addExpense(n.d.price, n.d.name, '필요 소비', 'need'); lifeBy(n.d.up); lifeFx('heal'); popItem(n.d.id, n.x, n.z, ITR.ntake, 0x5dffb4); byWho(n.by, () => sfx('loot')); } }
    else { n.hold = Math.max(0, n.hold - dt * 3); n.ttl -= dt; if (n.ttl <= 0 && !guest()) { n.done = true; G.missed++; lifeBy(-n.d.down); G.lifeHit = 1; lifeFx('hurt'); burst(n.x, 1.2, n.z, 18, 0x8a97a8, 5); sfx('loss', .8, .85); } }
    const s = Math.min(1, n.t / .35), h = n.hold / CFG.holdSec; n.root.scale.setScalar(Math.max(.01, ease(s)) * U); n.go = clamp(n.go + (on.has(n) ? dt : -dt * 1.6), 0, .8);
    const a = trk(ITR.nidle, n.t, true), b = trk(ITR.ngo, n.go), g = Math.min(1, n.go / .4); n.body.position.set(b[0] * 1.25, a[1] * (1 - g) + b[1] * g, b[2] * 1.25); n.body.rotation.y = a[4] * (1 - g); n.body.scale.setScalar((1 + .1 * h) * ITEM_S);
    n.gauge.position.y = 2.75 + .6 * g; const c = h * 8; n.fills.forEach((f, i) => { const v = clamp(c - i, 0, 1); f.visible = v > .02; f.scale.x = Math.max(.02, v); }); n.ring.scale.setScalar(CFG.holdRange / 1.48 / U * (n.ttl < 2 && !on.has(n) ? 1 + .06 * Math.sin(n.t * 16) : 1)); n.body.visible = !(n.ttl < 1.5 && !on.has(n) && Math.floor(n.t * 9) % 2);
  }
  G.needs = G.needs.filter(n => { if (n.done) scene.remove(n.root); return !n.done; });

}

/* ================= 코인 / 특수 아이템 ================= */
const COIN_S = 2.6;
function mkCoin(x, z, t) { const m = tpl.x_jackpot_0.clone(true); m.scale.setScalar(COIN_S); const g = new THREE.Group(), c = { root: g, x, z, t, ttl: 14 }; g.add(m); g.position.set(x, DECK_Y + .85, z); g.scale.setScalar(.01); scene.add(g); G.coins.push(c); return c; }
function spawnCoins() { const cx = rand(-7, 7), cz = rand(-3.4, 3.4), a = rand(0, Math.PI); for (let i = 0; i < 4; i++) mkCoin(clamp(cx + Math.cos(a) * (i - 1.5) * 1.15, -BOUND_X, BOUND_X), clamp(cz + Math.sin(a) * (i - 1.5) * 1.15, -BOUND_Z, BOUND_Z), i * .1); }
function spawnSpecial(force, at) {
  if (G.specials.length >= party.items && !at) return; const ks = Object.keys(SPECIALS).filter(k => k !== 'jackpot' || G.day < BOSS_DAY && !G.boss).flatMap(k => Array(Math.round(2 * (k === 'heart' && G.hearts <= 2 ? 6 : SPECIALS[k].w || 1))).fill(k)), type = force || ks[Math.floor(Math.random() * ks.length)], d = SPECIALS[type], g = new THREE.Group();
  const core = tpl['s_' + type].clone(true); core.scale.setScalar(ITEM_S); const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: d.color, transparent: true, opacity: .75, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = .1; ring.renderOrder = 4; g.add(core, ring);
  const [x, z] = at || [rand(-7.5, 7.5), rand(-3.8, 3.8)]; g.position.set(x, DECK_Y, z); g.scale.setScalar(.01); scene.add(g); G.specials.push({ root: g, core, ring, type, x, z, t: 0, ttl: 18 });
}
function takeSpecial(s) {
  const d = SPECIALS[s.type], P = player; popItem('s_' + s.type, s.x, s.z, ITR.take, d.color, { type: s.type }); sfx('loot'); if (d.dur) G.buffs[s.type] = d.dur;
  if (s.type === 'heart') { if (G.hearts < CFG.hearts) { G.hearts++; float('❤ +1', s.x, 4, s.z, '#ff9db0'); } else { lifeBy(8); lifeFx('heal'); } }
  if (s.type === 'jackpot') { addIncome(d.value, '비상금 발견'); float('+' + fmt(d.value), s.x, 4, s.z, '#8dffc4'); }
  if (s.type === 'bomb') { ringFx(P.x, DECK_Y + .1, P.z, 0xff9a4a, 14, .6); G.shake = .9; sfx('attack', 1, .5); [...G.monsters].forEach(m => { if (!m.dying) damageMonster(m, 2, Math.atan2(m.x - P.x, m.z - P.z)); }); }
}

/* ================= 입력 / 이펙트 / 소리 ================= */
const keys = {}; let zPressed = false;
addEventListener('keydown', e => {
  if (/^(Arrow|Space)/.test(e.code) && G.state !== 'title' && G.state !== 'select' && G.state !== 'result') e.preventDefault();
  if (e.code === 'KeyZ' && !e.repeat) zPressed = true; keys[e.code] = true;
  if (G.state === 'event' && ev && !ev.done && /^(Digit|Numpad)[123]$/.test(e.code)) answer(+e.code.slice(-1) - 1);
});
addEventListener('keyup', e => { keys[e.code] = false; }); addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
const sparks = [], fxr = [], imps = [], floats = [], sparkGeo = new THREE.BoxGeometry(.2, .2, .2), ringGeo = new THREE.RingGeometry(.88, 1, 48);
const sparkMat = {}, sparkFree = [];
function spark(x, y, z, color, vx, vy, vz) { if (sparks.length > SPARKS[lowQ]) return; const m = sparkFree.pop() || new THREE.Mesh(sparkGeo), mt = sparkMat[color] || (sparkMat[color] = new THREE.MeshBasicMaterial({ color, toneMapped: false })); m.material = mt; m.position.set(x, y, z); sparks.push({ m, vx, vy, vz, life: rand(.5, .9) }); scene.add(m); }
function burst(x, y, z, n, color, v) { tell('b', x, y, z, n, color, v); for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = rand(v * .4, v); spark(x, y, z, color, Math.cos(a) * s, rand(3, 8), Math.sin(a) * s); } }
function ringFx(x, y, z, color, size, dur) { tell('r', x, y, z, color, size, dur); size *= U; const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); m.position.set(x, y, z); m.rotation.x = -Math.PI / 2; m.renderOrder = 5; m.scale.setScalar(.01); scene.add(m); fxr.push({ m, size, dur, t: 0 }); }
// 디자인 패키지 FX Atlas: 왼쪽 절반=공격(금색), 오른쪽 절반=피격(코랄)
function impact(x, y, z, kind, size, dur = .38, boss) { tell('i', x, y, z, kind, size, dur, boss ? 1 : 0); size *= U; y = DECK_Y + (y - DECK_Y) * U; const src = boss ? bossTex : fxTex, n = boss ? 3 : 2; if (!src) return; const t = src.clone(); t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(1 / n - .004, 1); t.offset.set(kind / n + .002, 0); t.needsUpdate = true; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, rotation: rand(-.6, .6) })); s.position.set(x, y, z); s.renderOrder = 12; s.scale.setScalar(.01); scene.add(s); imps.push({ s, t: 0, size, dur, v: rand(-1, 1) }); }
function lifeFx(c) { tell('l', c); const e = $('card'); e.classList.remove('hurt', 'heal'); void e.offsetWidth; e.classList.add(c); } // 생활력 변화는 글자 대신 바를 번쩍
function float(text, x, y, z, color) { tell('f', text, x, y, z, color); const el = document.createElement('div'); el.className = 'fl'; el.textContent = text; el.style.color = color; document.body.appendChild(el); floats.push({ el, p: new THREE.Vector3(x, .2 + y * U, z), t: 0 }); }
const _v = new THREE.Vector3(); 
function updateFx(dt) {
  stepPops(dt);
  for (let i = sparks.length - 1; i >= 0; i--) { const s = sparks[i]; s.life -= dt; s.vy -= 22 * dt; s.m.position.x += s.vx * dt; s.m.position.y += s.vy * dt; s.m.position.z += s.vz * dt; s.m.rotation.x += dt * 8; s.m.rotation.y += dt * 6; s.m.scale.setScalar(Math.max(.05, s.life * 1.15)); if (s.life <= 0) { scene.remove(s.m); sparkFree.push(s.m); sparks.splice(i, 1); } }
  for (let i = fxr.length - 1; i >= 0; i--) { const r = fxr[i]; r.t += dt; const k = r.t / r.dur; r.m.scale.setScalar(Math.max(.01, r.size * ease(k))); r.m.material.opacity = Math.max(0, .9 * (1 - k)); if (k >= 1) { scene.remove(r.m); r.m.material.dispose(); fxr.splice(i, 1); } }
  for (let i = imps.length - 1; i >= 0; i--) { const p = imps[i]; p.t += dt; const k = p.t / p.dur; p.s.scale.setScalar(p.size * (.35 + .75 * ease(k * 1.6))); p.s.material.rotation += p.v * dt; p.s.material.opacity = k < .35 ? 1 : Math.max(0, 1 - (k - .35) / .65); if (k >= 1) { scene.remove(p.s); p.s.material.map.dispose(); p.s.material.dispose(); imps.splice(i, 1); } }
  for (let i = floats.length - 1; i >= 0; i--) { const f = floats[i]; f.t += dt; f.p.y += dt * 1.4; _v.copy(f.p).project(camera); f.el.style.transform = `translate(${(_v.x * .5 + .5) * innerWidth}px,${(-_v.y * .5 + .5) * innerHeight}px) translate(-50%,-50%) scale(${1 + .5 * Math.max(0, 1 - f.t * 6)})`; f.el.style.opacity = clamp(1.6 - f.t * 1.2, 0, 1); if (f.t > 1.3) { f.el.remove(); floats.splice(i, 1); } }
}

/* ================= HUD ================= */
$('hearts').innerHTML = '<i></i>'.repeat(CFG.hearts);
const BUFF_UI = { gold: '📒 ×', speed: '⚡', shield: '🛡️', pierce: '🏹 ×' }; let hudH = -1;
const EDGE = []; // 화면 밖 필요소비·보스·아이템·몬스터를 가장자리 화살표로 알려준다 (모바일)
function edgeMarks() {
  let n = 0; if (player && closeCam() && (G.state === 'play' || G.state === 'boss')) { const w = innerWidth, h = innerHeight, put = (o, y, c, r) => { const [x, z] = scr(o.x, DECK_Y + y, o.z); if (x > 6 && x < w - 6 && z > 40 && z < h - 4 || n >= 8) return; const X = clamp(x, 22, w - 22), Y = clamp(z, 96, h - 26); let e = EDGE[n]; if (!e) { e = EDGE[n] = document.createElement('i'); e.className = 'edge'; $('hud').appendChild(e); } n++; e.style.display = 'block'; e.style.color = c; e.style.transform = `translate(${X}px,${Y}px) scale(${r}) rotate(${Math.atan2(z - Y || 0, x - X || 0)}rad)`; };
    if (G.boss && G.boss.it > 0) put(G.boss, 1.5, '#ff3048', 1.35); G.needs.forEach(o => { if (!o.done) put(o, 1, '#5dffb4', 1.25); }); if (CO.on) CO.list.forEach(p => { if (p.ch !== CO.mine) put(p.ch, 1, p.ch.down ? '#ffffff' : '#5ab8ff', p.ch.down ? 1.3 : .9); }); G.specials.forEach(o => put(o, 1, '#ffcf3d', 1)); G.monsters.forEach(o => { if (!o.boss && !o.dying) put(o, .8, '#ff8b97', .8); }); }
  for (; n < EDGE.length; n++) EDGE[n].style.display = 'none';
}
const _hud = {}; const setH = (id, k, v) => { const q = id + k; if (_hud[q] === v) return; _hud[q] = v; if (k === 'w') $(id).style.width = v; else $(id)[k] = v; };
function updateHud() {
  edgeMarks(); setH('assetV', 'textContent', fmt(Math.round(G.disp)) + '원');
  if (hudH !== G.hearts) { [...$('hearts').children].forEach((h, i) => { h.classList.toggle('off', i >= G.hearts); if (i === G.hearts && hudH > G.hearts) { h.classList.remove('pop'); void h.getBoundingClientRect(); h.classList.add('pop'); } }); hudH = G.hearts; }
  setH('lifeIn', 'w', G.life.toFixed(1) + '%'); $('card').classList.toggle('low', G.life < 30);
  setH('dayV', 'textContent', `ROUND ${G.round} · ${G.day}일`); setH('dayIn', 'w', (((G.day - 1) + G.dayT / CFG.daySec) / CFG.days * 100).toFixed(1) + '%'); $('day').classList.toggle('hide', !!G.boss || TU.on || !!prac); if (G.boss) setH('bRound', 'textContent', prac ? `체력 ${Math.max(0, Math.ceil(G.boss.hp))}/${G.boss.d.hp}` : TU.on ? '연습 보스' : `ROUND ${G.round} · ${G.day}일`); if (TU.on) $('goal').classList.toggle('low', !!G.boss);
  setH('combo', 'textContent', G.combo >= 2 ? 'COMBO ×' + G.combo : ''); setH('comboBar', 'w', G.combo >= 2 ? Math.round(G.comboT / 4.5 * 100) + '%' : '0');
  setH('buffs', 'innerHTML', Object.keys(BUFF_UI).filter(k => G.buffs[k] > 0).map(k => `<span>${BUFF_UI[k]}${/gold|pierce/.test(k) ? '' : ' '}${Math.ceil(G.buffs[k])}</span>`).join(''));
}

/* ================= 카메라 ================= */
let camT = 0, viewY = 0; const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), OV = new THREE.Vector3(26, 34, 40);
const MOBILE = matchMedia('(pointer: coarse)').matches; document.body.classList.toggle('mob', MOBILE); // 가까운 구도는 폰·태블릿에서만. PC는 창 크기와 상관없이 기존 구도
const closeCam = () => MOBILE && (camera.aspect < 1.3 || innerHeight < 520) && G.state !== 'tut';
function updateCamera(dt) {
  if (window.__free) { camera.position.copy(window.__free.p); camera.lookAt(window.__free.l); return; }
  if (!player) return; const nar = camera.aspect < 1.3, low = !nar && innerHeight < 520, x = player.x * (nar ? .85 : low ? .55 : .24), z = player.z * (low ? .5 : .22);
  if (G.state === 'tut' && TU.show) { const q = nar ? 11.5 : low ? 9.4 : 8.6; _a.set(0, DECK_Y + q * .42, q - .6); _b.set(0, DECK_Y + (nar ? -.5 : low ? .1 : .2), -.6); } else if (G.state === 'event') { _a.set(0, 15.5, 15); _b.set(0, 0, -1.4); } else if (G.state === 'boss' && G.boss && G.boss.it > -.35) { _a.set(0, 5.4, 6.4); _b.set(0, 2.2, -2); } else { _a.set(x, DECK_Y + (nar ? 14 : 11.4), z + (nar ? 16.4 : 14.9)); _b.set(x, DECK_Y, z + (nar ? .6 : -.95)); if (low) { _a.set(x, DECK_Y + 9.2, z + 12.2); _b.set(x, DECK_Y, z - .7); } if (closeCam()) { const X = player.x * (nar ? .86 : .5), Z = player.z * (nar ? .45 : .6); if (nar) { _a.set(X, DECK_Y + 11.9, Z + 7.5); _b.set(X, DECK_Y, Z + .5); } else { _a.set(X, DECK_Y + 8, Z + 7.3); _b.set(X, DECK_Y, Z - .1); } } }
  if (G.state === 'intro') { camT += dt / 2.2; const e = camT >= 1 ? 1 : camT * camT * (3 - 2 * camT); camPos.lerpVectors(OV, _a, e); camLook.set(0, 0, 0).lerp(_b, e); if (camT >= 1) { G.state = 'play'; playAnim(player, 'Walk', { idle: true }); } }
  else { const k = 1 - Math.pow(.0006, dt); camPos.lerp(_a, k); camLook.lerp(_b, k); }
  if (glare) glare.offset.x = camPos.x * .035; camera.position.copy(camPos); if (G.shake > 0 && shakeOn) camera.position.add(_v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(G.shake * .3)); camera.lookAt(camLook); const f = nar ? 56 : 42; if (camera.fov !== f) { camera.fov = f; camera.updateProjectionMatrix(); }
  // 보스전: 상단 체력바 자리만큼 화면을 내려 전광판이 안 가려지게
  const bOn = G.boss && G.boss.it > 0, want = G.state === 'tut' && TU.show ? 0 : closeCam() ? (camera.aspect < 1.3 ? -14 : bOn ? 30 : 24) : camera.aspect < 1 ? (bOn ? 92 : 70) : innerHeight < 520 ? (bOn ? 56 : 46) : bOn ? 74 : 38; if (Math.abs(viewY - want) > .3) { viewY += (want - viewY) * Math.min(1, dt * 4); camera.setViewOffset(innerWidth, innerHeight, 0, -viewY, innerWidth, innerHeight); } else if (!want && viewY) { viewY = 0; camera.clearViewOffset(); }
}

/* ================= 플레이어: 가계부 던지기 / 피격 ================= */
const REL = .14; // 투척 클립 11프레임째(0.417초)에 놓음, 3배속
let touch = matchMedia('(pointer: coarse)').matches; const joy = { id: null, x: 0, z: 0, m: 0 }, aim = { id: null };
function setTouch(on) { if (on === touch && document.body.classList.contains('touch') === on) return; touch = on; document.body.classList.toggle('touch', on); }
const STICKS = [];
function makeStick(st, zone, base, knob) { // 손가락을 댄 자리가 중심이 되는 스틱
  const z = $(zone), b = $(base), k = $(knob), R = 38; let ox = 0, oy = 0;
  const off = () => { st.id = null; st.x = st.z = st.m = 0; b.classList.remove('on'); b.style.cssText = ''; k.style.transform = ''; };
  const mv = e => { let x = e.clientX - ox, y = e.clientY - oy; const l = Math.hypot(x, y); if (l > R) { x *= R / l; y *= R / l; } st.m = Math.min(1, l / R); const dead = l < 11; st.x = dead ? 0 : x / R; st.z = dead ? 0 : y / R; k.style.transform = `translate(${x}px,${y}px)`; };
  z.addEventListener('pointerdown', e => { if (st.id !== null) return; st.id = e.pointerId; try { z.setPointerCapture(e.pointerId); } catch (_) { } ox = clamp(e.clientX, 52, innerWidth - 52); oy = clamp(e.clientY, 52, innerHeight - 52); b.style.cssText = `left:${ox}px;top:${oy}px;right:auto;bottom:auto`; b.classList.add('on'); mv(e); });
  z.addEventListener('pointermove', e => { if (e.pointerId === st.id) mv(e); });
  z.addEventListener('pointerup', e => { if (e.pointerId === st.id) off(); }); ['pointercancel', 'lostpointercapture'].forEach(n => z.addEventListener(n, e => { if (e.pointerId === st.id) off(); })); z.addEventListener('contextmenu', e => e.preventDefault());
  STICKS.push(off);
}
function relBtn() { STICKS.forEach(f => f()); }
document.body.classList.toggle('touch', touch); addEventListener('pointerdown', e => { if (e.pointerType === 'touch') setTouch(true); }, true); addEventListener('keydown', e => { if (/^(Arrow|KeyZ)/.test(e.code)) setTouch(false); });
makeStick(joy, 'joyZone', 'joy', 'knob'); 
{ // 던지기 버튼: 누르면 가까운 적에게 자동으로 던지고, 누르고 있으면 계속 던진다 (PC의 Z와 같은 조준)
  const z = $('aimZone'), b = $('aim'), off = () => { aim.id = null; b.classList.remove('on'); };
  z.addEventListener('pointerdown', e => { if (aim.id !== null) return; aim.id = e.pointerId; try { z.setPointerCapture(e.pointerId); } catch (_) { } zPressed = true; b.classList.add('on'); });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(n => z.addEventListener(n, e => { if (e.pointerId === aim.id) off(); })); z.addEventListener('contextmenu', e => e.preventDefault()); STICKS.push(off);
}
function axis() { if (joy.x || joy.z) return [joy.x, joy.z]; return [(keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0), (keys.ArrowDown ? 1 : 0) - (keys.ArrowUp ? 1 : 0)]; }
const dustGeo = new THREE.IcosahedronGeometry(1, 1), dustMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(.42, .53, .56), roughness: .82, flatShading: true, emissive: new THREE.Color(.12, .16, .18), transparent: true, opacity: .88 }), dust = [], dustFree = []; let dustT = 0, dustFoot = 1;
const DUST = [.1, .15, .19, .2, .2, .2, .2, .19, .16, .12, .07, .03];
function runDust(P, dt, on) {
  dustT -= dt; if (!on) dustT = Math.min(dustT, .04);
  else if (dustT <= 0) { dustT = 3 / 24; dustFoot *= -1; const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw), k = CFG.size * 1.5;
    for (let i = 0; i < 3; i++) { const m = dustFree.pop() || new THREE.Mesh(dustGeo, dustMat), side = dustFoot * .28 + (i - 1) * .34 + rand(-.08, .08), back = .15 + Math.abs(i - 1) * .3 + rand(0, .25); m.rotation.set(rand(0, 6), rand(0, 6), 0); m.position.set(P.x - (fx * back - fz * side) * k, DECK_Y + rand(.12, .18) * k, P.z - (fz * back + fx * side) * k); scene.add(m); dust.push({ m, t: 0, s: (i === 1 ? 1.25 : .8) * rand(.85, 1.1) * k, vx: (-fx * 1.05 + rand(-.3, .3)) * k, vz: (-fz * 1.05 + rand(-.3, .3)) * k, vy: .42 * k }); } }
  for (let i = dust.length - 1; i >= 0; i--) { const d = dust[i]; d.t += dt; const f = d.t * 24; if (f >= 11) { scene.remove(d.m); dustFree.push(d.m); dust.splice(i, 1); continue; } const a = Math.floor(f); d.m.scale.setScalar((DUST[a] + (DUST[a + 1] - DUST[a]) * (f - a)) * d.s); d.m.position.x += d.vx * dt; d.m.position.y += d.vy * dt; d.m.position.z += d.vz * dt; }
}
function nearest(x, z, max) { let b = null, bd = max; for (const m of G.monsters) { if (m.dying || m.born < .3) continue; const d = Math.hypot(m.x - x, m.z - z) - (m.boss ? 1 : 0); if (d < bd) { bd = d; b = m; } } return b; }
function playerAttack() {
  const P = player; P.target = null;
  { const t = nearest(P.x, P.z, CFG.autoRange), [vx, vz] = axis(); if (t) { P.target = t; P.yaw = Math.atan2(t.x - P.x, t.z - P.z); } else if (vx || vz) P.yaw = Math.atan2(vx, vz); }
  P.atk = .45; P.atkCd = .55; P.thrown = false; P.throwYaw = P.yaw; playAnim(P, 'LedgerThrow', { once: true, speed: 3, restart: true, fade: .05 });
}

function gild(L, on) { const u = L.userData; if (on && !u.g) { u.base = [...L.children]; u.g = tpl.goldL.clone(true); L.add(u.g); } if (u.g) { u.g.visible = on; u.base.forEach(o => { o.visible = !on; }); } }
function doThrow() {
  const P = player; if (P.target && !P.target.dying) P.yaw = Math.atan2(P.target.x - P.x, P.target.z - P.z);
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw), root = new THREE.Group(), L = tpl.ledger.clone(true); const gold = G.buffs.gold > 0; const pierce = !gold && G.buffs.pierce > 0; if (gold) G.buffs.gold--; else if (pierce) G.buffs.pierce--; L.scale.setScalar((gold ? 2.3 : 1.45) * U); if (gold) { gild(L, true); impact(P.x + fx, DECK_Y + 1.4, P.z + fz, 0, 2.6, .25); } root.add(L); root.position.set(P.x + fx * .55, DECK_Y + .95, P.z + fz * .55); scene.add(root);
  G.shots.push({ root, L, vx: fx * CFG.throwSpeed, vz: fz * CFG.throwSpeed, yaw: P.yaw, dist: 0, tr: 0, gold, pierce, seen: new Set(), target: P.target, by: P }); if (pierce) { const s = G.shots[G.shots.length - 1]; s.tip = tpl.tip.clone(true); s.tip.scale.setScalar(U); root.add(s.tip); impact(P.x + fx, DECK_Y + 1.4, P.z + fz, 0, 2, .2); } sfx('attack', .3, pierce ? 2.1 : 1.6);
}
function updateShots(dt) {
  for (const s of G.shots) {
    const p = s.root.position; if (s.target && !s.target.dying && !s.seen.has(s.target)) { s.yaw += clamp(angDiff(Math.atan2(s.target.x - p.x, s.target.z - p.z), s.yaw), -CFG.homing * dt, CFG.homing * dt); s.vx = Math.sin(s.yaw) * CFG.throwSpeed; s.vz = Math.cos(s.yaw) * CFG.throwSpeed; } p.x += s.vx * dt; p.z += s.vz * dt; if (s.tip) { s.tip.rotation.y = s.yaw; s.tip.position.set(Math.sin(s.yaw) * .75, 0, Math.cos(s.yaw) * .75); } s.dist += CFG.throwSpeed * dt; s.L.rotation.y += dt * 24; s.L.rotation.z = Math.sin(s.dist) * .3; s.tr += dt; if (s.tr > .03) { s.tr = 0; spark(p.x, p.y, p.z, s.gold ? 0xffd23e : s.pierce ? 0x7ad7ff : 0x5de8d0, 0, 1.5, 0); }
    for (const m of G.monsters) if (!m.dying && m.born > .3 && Math.hypot(m.x - p.x, m.z - p.z) < (m.boss ? 1.7 : 1.15) * U) { if (s.seen.has(m)) continue; s.seen.add(m); if (!guest()) byWho(s.by, () => damageMonster(m, s.gold && !m.boss ? 99 : 1, s.yaw)); if (s.pierce) burst(p.x, p.y, p.z, 8, 0x9be4ff, 5); else if (!s.gold || m.boss) { s.done = true; break; } }
    if (!s.done && s.dist >= CFG.throwRange * (s.pierce ? 1.8 : 1)) { s.done = true; burst(p.x, p.y, p.z, 5, 0xfff1cf, 2.5); }
  }
  G.shots = G.shots.filter(s => { if (s.done) scene.remove(s.root); return !s.done; });
}
function dodged(near) { const P = player; if (!near || P.invul > 0 || P.stun > 0 || G.t - G.dodgeT < 1) return; G.dodgeT = G.t; sfx('dodge', .8); ringFx(P.x, DECK_Y + .12, P.z, 0x7dfff0, 2.6, .4); for (let i = 0; i < 6; i++) spark(P.x + rand(-.5, .5), DECK_Y + .6, P.z + rand(-.5, .5), 0x7dfff0, 0, rand(3, 6), 0); }
function hurtPlayer(sx, sz, stun, fx, boss) {
  const P = player; if (P.invul > 0 || P.stun > 0 || G.buffs.shield > 0) return false;
  G.hearts--; const ko = G.hearts <= 0, cost = ko ? CFG.koCost : boss ? boss.hit : CFG.hitCost, lf = (boss ? CFG.bossLife : CFG.hitLife) + (ko ? CFG.koLife : 0); addExpense(cost, ko ? '충동구매 폭발' : boss ? boss.name : '충동 지출', boss ? '보스 공격' : '몬스터 공격', 'bad'); lifeBy(-lf); P.invul = CFG.hitInvul; P.hurt = .42; P.atk = 0; G.combo = 0; const dx = P.x - sx, dz = P.z - sz, d = Math.hypot(dx, dz) || 1; P.kx = dx / d * 9; P.kz = dz / d * 9; P.yaw = Math.atan2(-dx, -dz);
  if (!CO.on || P === CO.mine) { G.shake = 1; G.hitstop = .09; $('redv').className = ''; void $('redv').offsetWidth; $('redv').className = 'hit'; } fx === undefined ? impact(P.x, DECK_Y + 1.5, P.z, 1, 4.6) : impact(P.x, DECK_Y + 1.6, P.z, fx, 6, .9, true); burst(P.x, 2, P.z, 14, 0xff5c6c, 6); sfx('attack', .8, .9); sfx('loss', .5); float('-' + fmt(cost), P.x, 3.4, P.z, '#ff8b97'); lifeFx('hurt');
  if (ko && CO.on) { knock(P); sfx('dizzy'); CO.ev.push(['h', P.pid, 0, 0, 0, 0, r2(P.yaw), 0, 1]); return true; }
  if (CO.on) CO.ev.push(['h', P.pid, r2(P.kx), r2(P.kz), stun || 0, r2(stun ? stun + CFG.hitInvul : P.invul), r2(P.yaw), G.hearts, 0]);
  if (ko) { P.stun = CFG.stunSec; P.invul = CFG.stunSec + CFG.hitInvul; playAnim(P, 'Knockout', { once: true, fade: .08 }); sfx('dizzy'); setTimeout(() => { if (P === player && P.stun > .5) sfx('dizzy', .7); }, 2300); } else if (stun) { P.stun = stun; P.invul = stun + CFG.hitInvul; sfx('dizzy', .8, 1.1); playAnim(P, 'Knockout', { once: true, speed: 1.4, fade: .06 }); } else playAnim(P, 'HitReaction', { once: true, speed: 1.9, restart: true, fade: .04 }); return true;
}

/* ================= 보이스피싱 이벤트: 바닥 경보 → 문자 도착 → 답장 선택 → 결과 ================= */
let ev = null, evSiren = 0;
function bubble(cls, html) {
  const d = document.createElement('div'); d.className = 'bub ' + cls; d.innerHTML = html; $('smsBody').appendChild(d);
  $('smsBody').scrollTop = $('smsBody').scrollHeight; return d;
}
function startEvent(net) {
  const s = net ? net.s : G.pool[G.pq++ % G.pool.length]; G.phishAll++;
  const raw = [{ t: s.ok, ok: true }, ...s.bad.map(t => ({ t, ok: false }))], od = net ? net.o : shuffle(raw.map((_, i) => i)), opts = od.map(i => raw[i]);
  if (CO.on && CO.host) { flush(); CO.room.send({ k: 'q', s: SCEN.indexOf(s), o: od }); }
  ev = { votes: {}, wait: 0, s, opts, t: CFG.eventTime, done: false, phase: 'alarm', pt: 1.8, ok: false };
  G.state = 'event'; evSiren = 0; duck = .3; setVol(); relBtn();
  { const f = s.from.match(/^(.*?)\s*\((.*)\)$/); note('mail', '새 문자', f ? `${f[2]} · ${f[1]}` : s.from, null, true); }
  setWarn('⚠ 금융 사기 발생!');  player.root.visible = true;
  floats.forEach(f => f.el.remove()); floats.length = 0;
}
function openSms() {
  const s = ev.s; ev.phase = 'chat'; setWarn('⚠ 금융 사기 발생!');
  const m = s.from.match(/^(.*?)\s*\((.*)\)$/);
  $('smsName').textContent = m ? m[2] : s.from.replace(/^\[|\]/g, ''); $('smsNum').textContent = m ? m[1] : '문자 메시지';
  $('smsBody').innerHTML = '<div class="day">오늘</div>'; bubble('in', s.msg);
  const box = $('evOpts'); box.innerHTML = ''; box.style.display = '';
  ev.opts.forEach((o, i) => { const b = document.createElement('button'); b.className = 'opt'; b.textContent = (i + 1) + '. ' + o.t; b.onclick = () => answer(i); box.appendChild(b); });
  $('evNext').style.display = 'none'; $('evTimer').style.visibility = ''; $('evTin').style.width = '100%';
  $('event').classList.add('show'); sfx('click');
}
function answer(i) {
  if (!ev || ev.done || ev.phase !== 'chat') return; if (CO.on) return coAnswer(i); ev.done = true;
  const ok = i >= 0 && ev.opts[i].ok; ev.ok = ok;
  $('evOpts').style.display = 'none'; $('evTimer').style.visibility = 'hidden';
  if (i >= 0) bubble('out', ev.opts[i].t);
  if (ok) { G.phishOk++; addIncome(CFG.eventReward, '사기 차단 보상'); bubble('sys ok', `<b>사기 차단 +${fmt(CFG.eventReward)}원</b><br>${ev.s.why}`); setWarn(null); sfx('dodge'); }
  else { addExpense(ev.s.loss, '보이스피싱 피해'); bubble('sys no', `<b>${i < 0 ? '시간 초과' : '사기 피해'} -${fmt(ev.s.loss)}원</b><br>${ev.s.why}<br><span>정답: ${ev.s.ok}</span>`); sfx('loss'); }
  $('evNext').style.display = 'block';
}
function endEvent() {
  duck = 1; setVol(); setWarn(null); ev = null; NOTE.cur = null; BANK.dirty = true; G.state = 'play';  G.eventT = rand(CFG.eventEvery[0], CFG.eventEvery[1]);
  player.invul = 1.5; 
}
$('evNext').onclick = () => { if (!CO.on) evClose(); };
function evClose() {
  if (!ev) return; $('event').classList.remove('show');
  if (ev.ok) return endEvent();
  ev.phase = 'damage'; ev.pt = 2; G.shake = 1; setWarn('⚠ 금융 사기 피해!', `-${fmt(ev.s.loss)}원`); 
}
function updateEvent(real, now) {
  if (!ev) return;
  const calm = ev.done && ev.ok, a = calm ? 0 : 0.6 + 0.4 * Math.sin(now / 130);
  alertA = a; setScreenAlert(a); warnLight.intensity = a * 60; warn.m.scale.setScalar(1 + a * 0.04);
  if (ev.phase === 'alarm' || (ev.phase === 'chat' && !ev.done)) { evSiren -= real; if (evSiren <= 0) { evSiren = 1e9; sfx('warn'); } }
  if (ev.phase === 'alarm') { ev.pt -= real; if (ev.pt <= 0) openSms(); }
  else if (ev.phase === 'chat' && !ev.done) { ev.t -= real; $('evTin').style.width = Math.max(0, ev.t / CFG.eventTime * 100) + '%'; if (ev.t <= 0) answer(-1); }
  else if (ev.phase === 'damage') { ev.pt -= real; if (ev.pt <= 0) endEvent(); }
}
let alertA = 0;


function stepMe(dt) {
  const P = player;
  if (aim.id !== null) zPressed = true; // 버튼을 누르고 있으면 계속 던지기
  let dusty = false;
  P.atkCd = Math.max(0, P.atkCd - dt); P.invul = Math.max(0, P.invul - dt); P.hurt = Math.max(0, P.hurt - dt); for (const k in G.buffs) if (k !== 'gold' && k !== 'pierce') G.buffs[k] = Math.max(0, G.buffs[k] - dt); P.kx *= Math.pow(.01, dt); P.kz *= Math.pow(.01, dt); let mvx = P.kx * dt, mvz = P.kz * dt;
  if (P.stun > 0) { P.stun -= dt; if (P.stun <= 0) { if (G.hearts <= 0 && !CO.on) G.hearts = CFG.hearts; playAnim(P, 'Walk', { idle: true, fade: .2 }); } }
  else if (P.hurt <= 0) {
    if (zPressed && P.atkCd <= 0) playerAttack(); const [vx, vz] = axis(), mv = vx || vz, run = keys.ShiftLeft || keys.ShiftRight || joy.m > .82; P.mv = mv ? run ? 2 : 1 : 0; if (mv && P.atk <= 0) P.yaw = Math.atan2(vx, vz);
    if (mv) { const l = Math.hypot(vx, vz), v = (run ? CFG.runSpeed : CFG.walkSpeed) * (G.buffs.speed > 0 ? 1.4 : 1) * (G.life < 30 ? .75 : 1) * (P.atk > 0 ? .6 : 1); mvx += vx / l * v * dt; mvz += vz / l * v * dt; dusty = run; }
    if (P.atk > 0) { P.atk -= dt; if (mv) playSlot(P, 'lo', run ? 'Run' : 'Walk', { fade: .08 }); else if (P.cur.lo !== P.act.LedgerThrow.lo) playSlot(P, 'lo', 'Walk', { idle: true, fade: .1 }); if (!P.thrown && P.atk < .45 - REL) { P.thrown = true; throwLedger(); } } else if (mv) playAnim(P, run ? 'Run' : 'Walk'); else playAnim(P, 'Walk', { idle: true, fade: .15 });
  }
  runDust(P, dt, dusty);
  zPressed = false; P.x = clamp(P.x + mvx, -BOUND_X, BOUND_X); P.z = clamp(P.z + mvz, -BOUND_Z, BOUND_Z); P.root.position.set(P.x, DECK_Y, P.z); P.root.rotation.y += angDiff(P.yaw, P.root.rotation.y) * Math.min(1, dt * 18);
  P.mixer.update(dt); P.ledger.visible = P.atk > 0 && !P.thrown || G.buffs.gold > 0; if (P.gilt !== G.buffs.gold > 0) { P.gilt = G.buffs.gold > 0; gild(P.ledger, P.gilt); P.ledger.scale.setScalar(P.gilt ? 2.1 : 1.5); } if (P.gilt && Math.random() < dt * 20) spark(P.x + rand(-.6, .6), DECK_Y + rand(.4, 2), P.z + rand(-.6, .6), 0xffd23e, 0, 3, 0); P.root.visible = P.invul > 0 && P.stun <= 0 && P.hurt <= 0 ? Math.floor(G.t * 14) % 2 === 0 : true; P.bubble.visible = G.buffs.shield > 0;
}
function stepItems(dt) {
  const item = (list, rad, spin, got) => list.filter(c => { c.t += dt; c.ttl -= dt; c.root.scale.setScalar(clamp(c.t / .3, .01, 1) * (c.ttl < 3 && Math.floor(c.t * 8) % 2 ? .6 : 1) * U); spin(c); const hit = guest() ? null : alive().find(P => P.stun <= 0 && Math.hypot(c.x - P.x, c.z - P.z) < rad); if (hit) withP(hit, () => got(c)); if (hit || c.ttl <= 0 && !guest()) { scene.remove(c.root); return false; } return true; });
  G.coins = item(G.coins, 1.2 * U, c => { c.root.rotation.y += dt * 3.2; }, c => { addIncome(CFG.coinValue, '부수입'); float('+' + fmt(CFG.coinValue), c.x, 3, c.z, '#ffe27d'); burst(c.x, 1.6, c.z, 8, 0xffd54a, 4); sfx('coin'); });
  G.specials = item(G.specials, 1.4 * U, s => { const a = trk(ITR.idle, s.t, true); s.core.position.y = a[1] + .1; s.core.rotation.y = a[4] * 2.6; s.ring.scale.setScalar(1.15 + .1 * Math.sin(s.t * 4)); }, takeSpecial);
}

/* ================= 메인 업데이트 ================= */
function updatePlay(dt) {
  if (guest()) return guestPlay(dt); CO.sim = CO.on && CO.host;
  if (TU.on && tutTick(dt)) return; if (prac) { G.dayT = 0; G.needT = 99; } // 체험: 시간 제한·필요소비 없이 보스만
  const P = player; G.t += dt; G.dayT += dt;
  if (G.dayT >= CFG.daySec) { G.dayT -= CFG.daySec; if (G.day >= CFG.days) { if (!G.bossDone) return endMonth(false); } else G.day++; if (G.day % CFG.salaryDay === 1) { addIncome(CFG.salary, '소득 입금', '월급'); float('+' + fmt(CFG.salary), P.x, 4, P.z, '#8dffc4'); sfx('gain'); } }
  stepMe(dt); if (CO.on) for (const p of CO.list) if (p.ch !== CO.mine) stepRemote(p.ch, dt); updateShots(dt);
  stepEvents(dt);
  G.spawnT -= dt; if (G.spawnT <= 0) { const R = G.round - 1, [lo, hi] = party.spawn[R], loop = Math.pow(.9, Math.floor((G.month - 1) / 3)); G.spawnT = rand(lo, hi) * loop;
    const cap = capN(), alive = aliveN(), n = Math.min(cap - alive, Math.random() < party.group[R] ? 2 + (Math.random() < .3) : 1), pads = shuffle([0, 1, 2, 3]);
    for (let i = 0; i < n; i++) spawnMonster(pads[i]); }
  for (const m of [...G.monsters]) updateMonster(m, dt);
  for (let i = 0; i < G.monsters.length; i++) { const a = G.monsters[i]; if (a.dying || a.boss) continue; for (let j = i + 1; j < G.monsters.length; j++) { const b = G.monsters[j]; if (b.dying || b.boss) continue; const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d > 0 && d < 1.7 * U) { const f = (1.7 * U - d) / 2 / d; a.x -= dx * f; a.z -= dz * f; b.x += dx * f; b.z += dz * f; } } for (const P of alive()) { const dx = a.x - P.x, dz = a.z - P.z, d = Math.hypot(dx, dz); if (d > 0 && d < 1.1 * U && a.mode !== 'lunge') { const f = (1.1 * U - d) / d * .5; a.x += dx * f; a.z += dz * f; } } }
  G.monsters = G.monsters.filter(m => { if (m.dead) scene.remove(m.root); return !m.dead; }); if (G.comboT > 0 && (G.comboT -= dt) <= 0) G.combo = 0;
  G.needT -= dt; if (G.needT <= 0) { G.needT = rand(...party.needEvery); if (G.needs.length < party.needs) spawnNeed(); } updateNeeds(dt); stepRevive(dt); if (G.state === 'result') return; if ((G.life <= 0 || G.assets <= 0) && !TU.on) return endMonth(true);
  G.coinT -= dt; if (G.coinT <= 0) { G.coinT = 12; if (G.coins.length < 4) spawnCoins(); } G.specT -= dt; if (G.specT <= 0) { G.specT = rand(...party.itemEvery); spawnSpecial(); }
  stepItems(dt);
  if (G.bossDone) { G.bossDone += dt; if (G.bossDone > 3.2 && !TU.on) return endMonth(false); } else if (!G.boss && G.day >= BOSS_DAY && (CO.on || P.stun <= 0)) { // 광고 알림이 먼저 뜨고, 이어서 보스 등장
    if (!G.bossAd) { G.bossAd = 1; const a = BOSS_AD[bossD().id]; NOTE.cur = null; NOTE.q = []; note(a.app, a.title, a.open, () => { G.bossAd = 2; }); NOTE.q[0].wait = 1.9; G.badge[a.app] = (G.badge[a.app] || 0) + 1; }
    if (G.bossAd === 2) return startBoss(); }
  updateHaz(dt); updateBalls(dt); if (!G.boss && !G.bossDone && G.day < BOSS_DAY - 1) G.eventT -= dt; if (G.eventT <= 0 && (CO.on || P.stun <= 0) && !G.monsters.some(m => m.mode === 'lunge')) { CO.sim = false; startEvent(); } tickMarket(dt); CO.sim = false;
}

/* ================= 같이하기 =================
   방장 브라우저가 몬스터·보스·돈을 계산해서 1초에 12번 보내고, 나머지는 받아서 그린다.
   자기 캐릭터의 이동과 던지기는 각자 바로 움직이고 위치만 보낸다 (조작이 밀리지 않게) */
const CO = { on: false, host: false, sim: false, ev: [], seq: 0, list: [], mine: null, room: null, net: null, title: '', max: 4, tick: 0, up: 0, over: 0, last: 0 };
const guest = () => CO.on && !CO.host, r2 = v => Math.round(v * 100) / 100, REVIVE = 2.5, SEND = 1 / 12;
const team = () => CO.on ? CO.list.map(p => p.ch) : player ? [player] : [], alive = () => team().filter(p => !p.down);
const withP = (p, fn, all) => { const o = player, w = CO.who; player = p; if (!all) CO.who = p; try { return fn(); } finally { player = o; CO.who = w; } }; // CO.who: 지금 나는 소리의 주인. all이면 모두에게 들리는 소리
const byWho = (p, fn) => { const w = CO.who; CO.who = p; try { return fn(); } finally { CO.who = w; } };
const byPid = id => CO.list.find(p => p.pid === id);
const tell = (...e) => { if (CO.sim && CO.host) CO.ev.push(e.map(v => typeof v === 'number' ? r2(v) : v)); };
const nearestTo = o => { let b = null, bd = 1e9; const L = alive(); for (const p of L.length ? L : team()) { const d = Math.hypot(p.x - o.x, p.z - o.z); if (d < bd) { bd = d; b = p; } } return b; };
const anyAt = (x, z, r) => alive().some(p => Math.hypot(p.x - x, p.z - z) < r);
function strikeAt(x, z, r, ...a) { if (guest()) return false; let hit = false; for (const p of alive()) if (Math.hypot(p.x - x, p.z - z) < r && withP(p, () => hurtPlayer(...a))) hit = true; return hit; }
Object.defineProperties(G, { // 체력과 버프는 사람마다 따로, 돈과 생활력은 함께
  hearts: { get: () => player && player.hearts !== undefined ? player.hearts : CFG.hearts, set: v => { if (player) player.hearts = v; } },
  buffs: { get: () => player ? player.buffs || (player.buffs = {}) : {}, set: v => { if (player) player.buffs = v; } } });

/* ---- 다른 사람 캐릭터 ---- */
function stepRemote(P, dt) {
  const k = 1 - Math.exp(-dt * 13), R = P.root; P.atk = Math.max(0, P.atk - dt); P.invul = Math.max(0, P.invul - dt); P.hurt = Math.max(0, P.hurt - dt); const B = P.buffs || (P.buffs = {}); for (const q of ['speed', 'shield']) B[q] = Math.max(0, (B[q] || 0) - dt);
  R.position.x += (P.x - R.position.x) * k; R.position.z += (P.z - R.position.z) * k; R.position.y = DECK_Y; R.rotation.y += angDiff(P.yaw, R.rotation.y) * k;
  const mv = P.mv ? P.mv === 2 ? 'Run' : 'Walk' : null; if (P.down) { } else if (P.stun > 0) { P.stun -= dt; if (P.stun <= 0) playAnim(P, 'Walk', { idle: true, fade: .2 }); } else if (P.hurt <= 0) { if (P.atk > 0) { if (mv) playSlot(P, 'lo', mv, { fade: .08 }); } else if (mv) playAnim(P, mv); else playAnim(P, 'Walk', { idle: true, fade: .15 }); }
  const gold = B.gold > 0; if (P.gilt !== gold) { P.gilt = gold; gild(P.ledger, gold); P.ledger.scale.setScalar(gold ? 2.1 : 1.5); } P.ledger.visible = gold || P.atk > .3; P.bubble.visible = B.shield > 0; R.visible = !(P.invul > 0 && P.stun <= 0 && P.hurt <= 0 && Math.floor(G.t * 14) % 2); P.mixer.update(dt);
}
/* ---- 쓰러진 친구 살리기: 필요소비처럼 옆에 서 있으면 찬다 ---- */
function reviveFx(P) {
  const root = new THREE.Group(), ring = new THREE.Group(), gauge = tpl.z_gauge.clone(true), fills = []; ring.add(tpl.z_claim.clone(true), tpl.z_disc.clone(true)); ring.scale.setScalar(CFG.holdRange / 1.48 / U); ring.position.y = .06; root.add(ring);
  for (let i = 0; i < 8; i++) { const f = tpl.z_fill.clone(true); f.position.set(-.77 + i * .22, 0, .14); gauge.add(f); fills.push(f); } gauge.scale.setScalar(1.3); gauge.rotation.x = -.5; gauge.position.y = 2.6; root.add(gauge); root.scale.setScalar(U); scene.add(root); return P.rfx = { root, fills, ring };
}
function dropRevive(P) { if (P.rfx) { scene.remove(P.rfx.root); P.rfx = null; } }
function getUp(P) { P.down = false; P.stun = 0; P.rev = 0; P.hearts = 3; P.invul = 2; P.hurt = 0; dropRevive(P); playAnim(P, 'Walk', { idle: true, fade: .25 }); ringFx(P.x, DECK_Y + .1, P.z, 0x5dffb4, 4.5, .6); burst(P.x, 1.4, P.z, 18, 0x5dffb4, 5); if (P === CO.mine) sfx('loot'); }
function stepRevive(dt) {
  if (!CO.on) return; let left = 0;
  for (const { ch: P } of CO.list) {
    if (!P.down) { left++; dropRevive(P); continue; }
    if (CO.host) { const by = alive().find(p => p.stun <= 0 && p.hurt <= 0 && Math.hypot(p.x - P.x, p.z - P.z) < CFG.holdRange); P.rev = by ? P.rev + dt : Math.max(0, P.rev - dt * 1.5); if (P.rev >= REVIVE) { const s = CO.sim; CO.sim = false; getUp(P); CO.sim = s; CO.ev.push(['v', P.pid]); left++; continue; } }
    const f = P.rfx || reviveFx(P), c = P.rev / REVIVE * 8; f.root.position.set(P.x, DECK_Y, P.z); f.fills.forEach((q, i) => { const v = clamp(c - i, 0, 1); q.visible = v > .02; q.scale.x = Math.max(.02, v); }); f.ring.scale.setScalar(CFG.holdRange / 1.48 / U * (P.rev > 0 ? 1 : 1 + .05 * Math.sin(G.t * 7)));
  }
  if (CO.host) { CO.over = left ? 0 : CO.over + dt; if (CO.over > 1.4) endMonth(true); }
}
/* ---- 비행기 ---- */
function flyPlane(x0, z0, ex, ez) { const g = tpl.plane.clone(true); g.scale.setScalar(.82 * U); g.rotation.order = 'YXZ'; g.rotation.y = Math.atan2(ex, ez); g.position.set(x0, DECK_Y + 1.15, z0); scene.add(g); haz.push({ root: g, plane: true, x0, z0, dx: ex, dz: ez, s: 0, len: 54, life: 0, was: new Set() }); tell('a', x0, z0, Math.round(ex * 1e4) / 100, Math.round(ez * 1e4) / 100); const s = CO.sim; CO.sim = false; sfx('plane', .95); CO.sim = s; }
function planeHit(h, x, z) { if (guest()) return; for (const P of alive()) { const ax = P.x - x, az = P.z - z; if (Math.abs(ax * h.dx + az * h.dz) < 2 * U && Math.abs(ax * h.dz - az * h.dx) < 1.35 * U && withP(P, () => hurtPlayer(P.x - h.dx, P.z - h.dz, 2.2, 2, BOSSES[2]))) h.hit = true; } }

/* ---- 보내기 (방장) ---- */
const MODES = ['chase', 'wind', 'lunge', 'recover'], NID = NEEDS.map(n => n.id), SID = Object.keys(SPECIALS), MID = ['m_coffee', 'm_drink', ...DESIRE.map(d => d.id)];
const tag = o => o.nid || (o.nid = ++CO.seq);
const wallet = () => [G.assets, G.income, G.expense, r2(G.life), G.day, r2(G.dayT), G.combo, r2(G.comboT), G.kills, G.saved, G.got, G.missed, G.phishOk, G.phishAll, G.best, G.bossDone ? 1 : 0].map(v => Math.round(v * 100) / 100);
function snapshot() {
  const b = G.boss, B = b && b.body; return { k: 's', n: ++CO.seq, g: wallet(),
    p: CO.list.map(({ pid, ch: c }) => [pid, r2(c.x), r2(c.z), r2(c.yaw), c.mv || 0, c.hearts, c.down ? 1 : 0, r2(c.rev || 0), c.buffs.gold || 0, c.buffs.pierce || 0, r2(c.buffs.speed || 0), r2(c.buffs.shield || 0)]),
    m: G.monsters.filter(m => !m.boss && !m.dying).map(m => [tag(m), MID.indexOf(m.d.model || m.d.id), r2(m.x), r2(m.z), r2(m.yaw), m.hp, m.d.hp, m.d.price, r2(m.pay), MODES.indexOf(m.mode), r2(Math.max(0, m.mt)), m.think > 0 ? 1 : 0]),
    d: G.needs.map(n => [tag(n), NID.indexOf(n.d.id), r2(n.x), r2(n.z), r2(n.hold), r2(n.ttl), n.held ? 1 : 0]), c: G.coins.map(c => [tag(c), r2(c.x), r2(c.z), r2(c.ttl)]), i: G.specials.map(s => [tag(s), SID.indexOf(s.type), r2(s.x), r2(s.z), r2(s.ttl)]),
    b: b ? [b.hp, b.d.hp, r2(b.x), r2(b.z), r2(b.root.rotation.y), r2(B.scale.x), r2(B.scale.y), r2(B.rotation.x), r2(B.rotation.z), r2(b.root.position.y), /prep|wind|charge/.test(b.mode) ? 1 : 0, b.rage ? 1 : 0, b.jet.visible ? [r2(b.jet.position.x), r2(b.jet.position.z), r2(b.jet.material.rotation)] : 0] : 0 };
}
function flush() { const e = CO.ev; CO.ev = []; let part = [], len = 0; for (const x of e) { const l = JSON.stringify(x).length + 1; if (len + l > 3300) { CO.room.send({ k: 'e', e: part }); part = []; len = 0; } part.push(x); len += l; } if (part.length) CO.room.send({ k: 'e', e: part }); }
function coTick(dt) {
  if (!CO.on) return; CO.tick += dt; const live = G.state === 'play' || G.state === 'boss' || G.state === 'intro';
  if (CO.host) { for (const h of haz) if (h.nid && h.off && !h.told) { h.told = 1; CO.ev.push(['zo', h.nid]); } if (CO.tick >= SEND) { CO.tick = 0; flush(); if (live) CO.room.blast(snapshot()); } if (ev && G.state === 'event') coQuiz(dt); }
  else if (CO.tick >= 1 / 15 && live) { CO.tick = 0; const P = CO.mine; CO.room.blast({ k: 'u', x: r2(P.x), z: r2(P.z), y: r2(P.yaw), m: P.mv || 0 }); }
}
/* ---- 받기 (참가자) ---- */
function sync(list, rows, make, set, gone) { const seen = new Set(); for (const r of rows) { seen.add(r[0]); let o = list().find(x => x.nid === r[0]); if (!o) { o = make(r); if (!o) continue; o.nid = r[0]; } set(o, r); } for (const o of [...list()]) if (o.nid && !seen.has(o.nid)) gone(o); }
function applyWallet(g) { [G.assets, G.income, G.expense, G.life, G.day, G.dayT, G.combo, G.comboT, G.kills, G.saved, G.got, G.missed, G.phishOk, G.phishAll, G.best] = g; if (!g[15]) G.bossDone = 0; else if (!G.bossDone) { G.bossDone = .01; bossGone(); } }
function bossGone() { const b = G.boss; if (!b) return; b.dying = .01; b.ring.visible = b.jet.visible = false; haz.forEach(h => { if (!h.jet) h.off = true; if (h.plane) h.done = true; }); G.boss = null; G.shake = 1.6; $('bHp').style.width = 0; $('warn').classList.remove('show'); setTimeout(() => { if (!G.boss) bossHud(false); }, 900); }
function applySnap(s) {
  if (s.n <= CO.last || !player || G.state === 'result' || G.state === 'title') return; CO.last = s.n; applyWallet(s.g);
  for (const [pid, x, z, yaw, mv, hearts, down, rev, gold, pierce, speed, shield] of s.p) { const q = byPid(pid); if (!q) continue; const c = q.ch, me = c === CO.mine; c.hearts = hearts; c.rev = rev; c.buffs = { gold, pierce, speed, shield }; if (!me) { c.x = x; c.z = z; c.yaw = yaw; c.mv = mv; } if (down && !c.down) knock(c); else if (!down && c.down) getUp(c); }
  if (G.state === 'event') return;
  if (s.b && !G.boss && !G.bossDone) startBoss(s.b[1]);
  sync(() => G.monsters.filter(m => !m.boss && !m.dying), s.m, r => { const id = MID[r[1]], base = DESIRE.find(d => d.id === (/^m_(coffee|drink)$/.test(id) ? 'm_cafe' : id)); if (!base || G.boss && G.boss.it < 0) return null; return spawnMonster({ x: r[2], z: r[3], deck: Math.abs(r[2]) < 10 && Math.abs(r[3]) < 5.6 }, base.id, { ...base, hp: r[6], price: r[7], ...(base.id === 'm_cafe' ? { model: id, name: id === 'm_drink' ? '음료' : '커피' } : {}) }); },
    (m, r) => { m.nx = r[2]; m.nz = r[3]; m.yaw = r[4]; if (r[5] < m.hp) { m.hpGhost = Math.max(m.hpGhost, m.hpShow); m.sq = 1; m.sqv = 0; m.flash = 1; m.lastHit = G.t; } m.hp = r[5]; m.pay = r[8]; const mode = MODES[r[9]] || 'chase', slam = m.d.atk === 'slam'; if (mode !== m.mode) { if (mode === 'recover' && m.mode === 'wind') m.act = 45; if (mode === 'recover' && m.mode === 'lunge') m.act = slam ? 60 : 57; if (mode === 'lunge') m.lt = slam ? .42 : .4; m.air = 0; m.mode = mode; } m.mt = r[10]; m.think = r[11]; },
    m => { m.dying = .01; m.sp.visible = m.ring.visible = m.bub.visible = false; if (m.nm) m.nm.visible = false; });
  sync(() => G.needs, s.d, r => spawnNeed(NID[r[1]], [r[2], r[3]]), (n, r) => { if (Math.abs(n.hold - r[4]) > .12) n.hold = r[4]; n.ttl = r[5]; n.held = !!r[6]; }, n => { scene.remove(n.root); G.needs = G.needs.filter(x => x !== n); });
  sync(() => G.coins, s.c, r => mkCoin(r[1], r[2], 0), (c, r) => { c.ttl = r[3]; }, c => { scene.remove(c.root); G.coins = G.coins.filter(x => x !== c); });
  sync(() => G.specials, s.i, r => { spawnSpecial(SID[r[1]], [r[2], r[3]]); return G.specials[G.specials.length - 1]; }, (c, r) => { c.ttl = r[4]; }, c => { scene.remove(c.root); G.specials = G.specials.filter(x => x !== c); });
  const b = G.boss; if (s.b && b) { if (s.b[0] < b.hp) { b.hpGhost = Math.max(b.hpGhost, b.hpShow); b.flash = 1; b.lastHit = G.t; $('boss').classList.remove('hit'); void $('boss').offsetWidth; $('boss').classList.add('hit'); } b.hp = s.b[0]; b.net = s.b; if (s.b[11] && !b.rage) { b.rage = true; $('boss').classList.add('rage'); if (curB && /^boss/.test(curB.n)) curB.s.playbackRate.setTargetAtTime(1.06, AC.currentTime, .4); } }
}
function bossPuppet(b, dt) {
  const D = b.d, n = b.net; b.t += dt; b.flash = Math.max(0, b.flash - dt * 6); b.hpShow += (b.hp - b.hpShow) * Math.min(1, dt * 12); if (b.hpGhost > b.hpShow && b.lastHit + .4 < G.t) b.hpGhost = Math.max(b.hpShow, b.hpGhost - dt * D.hp * .5); drawBossHud(b); if (!n) return;
  const k = 1 - Math.exp(-dt * 16), R = b.root, B = b.body, go = (o, q, v) => { o[q] += (v - o[q]) * k; }; go(b, 'x', n[2]); go(b, 'z', n[3]); R.rotation.y += angDiff(n[4], R.rotation.y) * k; go(B.scale, 'x', n[5]); go(B.scale, 'y', n[6]); B.scale.z = B.scale.x; go(B.rotation, 'x', n[7]); go(B.rotation, 'z', n[8]); go(R.position, 'y', n[9]); R.position.x = b.x; R.position.z = b.z;
  b.mats.forEach(o => o.m.emissive.copy(o.e).lerp(n[10] || b.rage && b.flash < .1 ? HOT : WHITE, n[10] ? Math.max(b.flash, .16 + .14 * Math.sin(b.t * 24)) : b.rage && b.flash < .1 ? .1 + .07 * Math.sin(b.t * 9) : b.flash * .8)); b.jet.visible = !!n[12]; if (n[12]) { b.jet.position.set(n[12][0], DECK_Y + 1.05, n[12][1]); b.jet.material.rotation = n[12][2]; b.jet.scale.set(3.75, 3.75, 1); }
}
function knock(c) { c.down = true; c.stun = 1e9; c.rev = 0; c.atk = 0; playAnim(c, 'Knockout', { once: true, fade: .08 }); }
const EV = {
  s: (n, v, r, pid) => { if (!pid || pid === CO.mine.pid) sfx(n, v, r); }, b: (...a) => burst(...a), r: (...a) => ringFx(...a), i: (x, y, z, k, s, d, b) => impact(x, y, z, k, s, d, b), f: (...a) => float(...a), l: c => lifeFx(c), c: (...a) => record(...a), n: (a, t, b) => note(a, t, b),
  p: (id, x, z, n, color, type) => popItem(id, x, z, n ? ITR.ntake : ITR.take, color, type ? { type } : {}),
  z: (id, kind, ...a) => { const h = kind === 2 ? zone(...a) : kind ? strip(...a) : disc(...a); h.nid = id; }, zo: id => { const h = haz.find(q => q.nid === id); if (h) h.off = true; },
  o: (x, z, y, color, v, r, btn) => shoot({ x: x - Math.sin(y) * .6, z: z - Math.cos(y) * .6, lx: Math.sin(y), lz: Math.cos(y) }, 0, color, v, r, !!btn), a: (x, z, ex, ez) => flyPlane(x, z, ex / 100, ez / 100),
  t: (pid, x, z, yaw, gold, pierce, tg) => { const q = byPid(pid); if (!q || q.ch === CO.mine) return; const c = q.ch; c.x = x; c.z = z; c.yaw = yaw; c.buffs = { ...c.buffs, gold: gold ? 2 : 0, pierce: pierce ? 2 : 0 }; c.target = G.monsters.find(m => m.nid === tg) || (tg === -1 ? G.boss : null); remoteThrow(c); },
  h: (pid, kx, kz, stun, invul, yaw, hearts, down) => { const q = byPid(pid); if (!q) return; const c = q.ch; c.hearts = hearts; c.invul = invul; c.hurt = .42; c.atk = 0; if (down) knock(c); else if (stun) { c.stun = stun; playAnim(c, 'Knockout', { once: true, speed: 1.4, fade: .06 }); } else playAnim(c, 'HitReaction', { once: true, speed: 1.9, restart: true, fade: .04 }); if (c === CO.mine) { c.kx = kx; c.kz = kz; c.yaw = yaw; G.shake = 1; $('redv').className = ''; void $('redv').offsetWidth; $('redv').className = 'hit'; } },
  w: (x, z, ex, ez, v) => noteShot(x, z, ex / 100, ez / 100, v), y: (...a) => flash(...a), mh: (...a) => tagHit(...a), bm: (...a) => beams(...a),
  m: (id, pid, r, ox, oz) => { const q = byPid(pid); if (q) markOn(q.ch, r, ox, oz).nid = id; }, ml: (id, x, z) => { const h = haz.find(q => q.nid === id); if (h) markLock(h, x, z); },
  v: pid => { const q = byPid(pid); if (q && q.ch.down) getUp(q.ch); },
};
function remoteThrow(c) { c.atk = .45; c.thrown = true; playAnim(c, 'LedgerThrow', { once: true, speed: 3, restart: true, fade: .05 }); withP(c, doThrow); }
function throwLedger() {
  const P = player, s = CO.sim; CO.sim = false; doThrow(); CO.sim = s; if (!CO.on) return; const q = G.shots[G.shots.length - 1], tg = P.target ? P.target.boss ? -1 : P.target.nid || (CO.host ? tag(P.target) : 0) : 0;
  if (CO.host) CO.ev.push(['t', P.pid, r2(P.x), r2(P.z), r2(P.yaw), q.gold ? 1 : 0, q.pierce ? 1 : 0, tg]); else CO.room.send({ k: 't', x: r2(P.x), z: r2(P.z), y: r2(P.yaw), g: tg }, CO.room.host);
}
function guestPlay(dt) {
  G.t += dt; G.dayT += dt; stepMe(dt); for (const p of CO.list) if (p.ch !== CO.mine) stepRemote(p.ch, dt); updateShots(dt); for (const m of [...G.monsters]) updateMonster(m, dt); G.monsters = G.monsters.filter(m => { if (m.dead) scene.remove(m.root); return !m.dead; }); if (G.comboT > 0) G.comboT -= dt;
  updateNeeds(dt); stepRevive(dt); stepItems(dt); if (G.bossDone) G.bossDone += dt; updateHaz(dt); updateBalls(dt); tickMarket(dt);
}
/* ---- 사기 문자: 각자 답하고, 절반 이상 맞히면 막는다 ---- */
function coAnswer(i) { if (ev.mine !== undefined) return; ev.mine = i; if (i >= 0) bubble('out', ev.opts[i].t); $('evOpts').style.display = 'none'; bubble('sys', CO.list.length > 1 ? `친구들의 답을 기다리는 중이에요<br>${CO.list.length}명 중 ${Math.ceil(CO.list.length / 2)}명 이상 맞히면 막아요` : ''); if (CO.host) ev.votes[CO.mine.pid] = i; else CO.room.send({ k: 'v', i }, CO.room.host); }
function coQuiz(dt) {
  if (ev.phase === 'alarm') return; ev.wait += dt;
  if (!ev.done) { const n = CO.list.filter(p => ev.votes[p.pid] !== undefined).length; if (n >= CO.list.length || ev.wait > CFG.eventTime + 1.5) { const good = CO.list.filter(p => ev.votes[p.pid] >= 0 && ev.opts[ev.votes[p.pid]].ok).length, ok = good * 2 >= CO.list.length; CO.sim = true; settle(ok, good); CO.sim = false; flush(); CO.room.send({ k: 'qr', ok, good, g: wallet() }); ev.wait = 0; } }
  else if (ev.phase === 'chat' && ev.wait > 8) { CO.room.send({ k: 'qe' }); evClose(); }
}
function settle(ok, good) {
  ev.done = true; ev.ok = ok; $('evOpts').style.display = 'none'; $('evTimer').style.visibility = 'hidden'; const n = `<br>${CO.list.length}명 중 ${good}명이 맞혔어요`;
  if (ok) { if (CO.host) { G.phishOk++; addIncome(CFG.eventReward, '사기 차단 보상'); } bubble('sys ok', `<b>사기 차단 +${fmt(CFG.eventReward)}원</b>${n}<br>${ev.s.why}`); setWarn(null); sfx('dodge'); }
  else { if (CO.host) addExpense(ev.s.loss, '보이스피싱 피해'); bubble('sys no', `<b>사기 피해 -${fmt(ev.s.loss)}원</b>${n}<br>${ev.s.why}<br><span>정답: ${ev.s.ok}</span>`); sfx('loss'); }
}

/* ---- 방 ---- */
const coShow = v => { $('co').classList.toggle('show', !!v); document.querySelectorAll('#co [data-v]').forEach(e => { e.style.display = e.dataset.v === v ? '' : 'none'; }); CO.view = v; };
const coErr = m => { $('coMsg').textContent = m || ''; }, nameOf = i => CHARS[i].name || CHARS[i].kr || ['뱅크', '펀디', '머니', '코니'][i];
let offRooms = null;
async function coLobby(msg) {
  coErr(msg); coShow('list'); $('coRooms').textContent = ''; const st = $('coState'); st.style.display = ''; st.textContent = '서버에 연결하는 중…'; const slow = setTimeout(() => { st.textContent = '서버를 깨우는 중이에요. 처음에는 1분쯤 걸릴 수 있어요'; }, 4000);
  try { CO.net = await connect(); clearTimeout(slow); if (offRooms) offRooms(); offRooms = CO.net.onRooms(drawRooms); } catch (e) { clearTimeout(slow); st.textContent = WHY[e.message] || WHY.net; }
}
function drawRooms(l) {
  const box = $('coRooms'), st = $('coState'); box.textContent = ''; const open = l.filter(r => !r.on && r.n < r.max); st.style.display = open.length ? 'none' : ''; st.textContent = '열린 방이 없어요. 방을 만들어 보세요';
  for (const r of open) { const b = document.createElement('button'), t = document.createElement('b'), n = document.createElement('span'); t.textContent = r.title; n.textContent = `${r.n}/${r.max}명`; b.append(t, n); b.onclick = () => coEnter(() => CO.net.join(r.id), false, r.title, r.max); box.appendChild(b); }
}
async function coEnter(fn, host, title, max) {
  if (CO.busy) return; CO.busy = true; coErr(''); try { const R = await fn(); Object.assign(CO, { room: R, host, title, max, list: [], seq: 0, last: 0, ev: [] }); wire(R); if (host) { CO.roster = [{ pid: R.me, nick: nick || '수호대원' }]; drawWait(); } else { CO.roster = []; drawWait(); R.send({ k: 'hi', nick }, R.host); } coShow('wait'); } catch (e) { coErr(WHY[e.message] || WHY.net); } CO.busy = false;
}
function wire(R) {
  const mineRoom = () => CO.room === R;
  R.on((from, m) => {
    if (!mineRoom() || !m || typeof m !== 'object') return;
    if (CO.host) {
      if (m.k === 'hi') { if (!CO.roster.some(p => p.pid === from) && CO.roster.length < CO.max && !CO.on) CO.roster.push({ pid: from, nick: [...String(m.nick || '').replace(/[<>]/g, '')].slice(0, 8).join('') || '수호대원' }); return share(); }
      const q = byPid(from); if (!CO.on || !q) return; const c = q.ch;
      if (m.k === 'u' && !c.down) { c.x = clamp(+m.x || 0, -BOUND_X, BOUND_X); c.z = clamp(+m.z || 0, -BOUND_Z, BOUND_Z); c.yaw = +m.y || 0; c.mv = m.m | 0; }
      else if (m.k === 't' && !c.down && c.stun <= 0 && (G.state === 'play') && G.t - (c.lastT || -9) > .4) { c.lastT = G.t; c.x = clamp(+m.x || 0, -BOUND_X, BOUND_X); c.z = clamp(+m.z || 0, -BOUND_Z, BOUND_Z); c.yaw = +m.y || 0; c.target = m.g === -1 ? G.boss : G.monsters.find(x => x.nid === m.g) || null; remoteThrow(c); const s = G.shots[G.shots.length - 1]; CO.ev.push(['t', from, c.x, c.z, r2(c.yaw), s.gold ? 1 : 0, s.pierce ? 1 : 0, m.g || 0]); }
      else if (m.k === 'v' && ev && !ev.done) ev.votes[from] = m.i | 0;
      return;
    }
    if (from !== R.host) return;
    if (m.k === 'ros') { CO.roster = m.l; CO.title = m.title; CO.max = m.max; if (!CO.on) drawWait(); }
    else if (m.k === 'go') coStart(m);
    else if (!CO.on) return;
    else if (m.k === 's') applySnap(m);
    else if (m.k === 'e') { if (G.state === 'play' || G.state === 'boss' || G.state === 'event') for (const [k, ...a] of m.e) if (EV[k]) EV[k](...a); }
    else if (m.k === 'q') startEvent({ s: SCEN[m.s], o: m.o });
    else if (m.k === 'qr') { if (ev) { if (ev.phase === 'alarm') openSms(); applyWallet(m.g); settle(m.ok, m.good); } }
    else if (m.k === 'qe') { if (ev) evClose(); }
    else if (m.k === 'gone') coGone(m.id);
    else if (m.k === 'end') { applyWallet(m.g); if (ev) { ev = null; duck = 1; setVol(); $('event').classList.remove('show'); setWarn(null); } endMonth(m.over); }
  });
  R.onLeave(id => { if (!mineRoom() || !CO.host) return; CO.roster = CO.roster.filter(p => p.pid !== id); if (CO.on) { CO.room.send({ k: 'gone', id }); coGone(id); } share(); });
  R.onClosed(why => { if (mineRoom()) coQuit(why === 'host' ? '방장이 나가서 방이 닫혔어요' : WHY.net); });
}
function share() { drawWait(); if (CO.room) CO.room.send({ k: 'ros', l: CO.roster, title: CO.title, max: CO.max }); }
function drawWait() {
  if (CO.on) return; $('coTitle').textContent = CO.title; $('coN').textContent = `${CO.roster.length}/${CO.max}명`; const w = $('coSeats'); w.textContent = '';
  for (let i = 0; i < CO.max; i++) { const p = CO.roster[i], d = document.createElement('div'), im = document.createElement('img'), b = document.createElement('b'), s = document.createElement('span'); w.style.setProperty('--n', CO.max); d.className = 'seat' + (p ? ' on' : '') + (p && p.pid === CO.room.me ? ' me' : ''); im.src = `img/${CHARS[i].id}.webp`; im.alt = ''; b.textContent = nameOf(i); s.textContent = p ? p.nick + (i ? '' : ' (방장)') : '기다리는 중'; d.append(im, b, s); w.appendChild(d); }
  const g = $('coGo'); g.disabled = !CO.host || CO.roster.length < 2; g.textContent = CO.host ? CO.roster.length < 2 ? '친구를 기다리는 중' : `${CO.roster.length}명으로 시작` : '방장이 시작하면 바로 들어가요';
}
function coGo(first) { const m = { k: 'go', l: CO.roster, round: G.round, month: G.month, first, boss: pickBoss(first ? 1 : G.round) }; CO.room.setOn(true); CO.room.send(m); coStart(m); }
function coStart(m) { // 모두 같은 순간에 라운드 시작
  prac = 0; if (!CO.on || m.first) { const keep = CO.room; if (player) toMenu(true); CO.room = keep; }
  CO.on = true; CO.roster = m.l; CO.last = 0; CO.ev = []; CO.over = 0; CO.sim = false; coShow(null); $('menu').classList.add('hide'); $('lobby').classList.add('hide'); document.body.classList.add('coop');
  CO.list = m.l.map((p, i) => { const ch = chars[i]; ch.pid = p.pid; return { ...p, ch }; }); CO.mine = byPid(CO.room.me).ch; player = CO.mine; crewN = CO.list.length;
  for (const p of CO.list) { scene.add(p.ch.root); p.ch.root.scale.setScalar(CFG.size); coTag(p); }
  if (m.first) { G.month = G.round = 1; G.assets = G.disp = CFG.startAssets; G.income = G.expense = 0; board.inV = board.outV = 0; BANK.rows = []; BANK.fly = []; G.pool = shuffle(SCEN); G.pq = 0; G.day = 1; resetMarket(); }
  G.round = m.round; G.month = m.month; G.pick = BOSSES[m.boss] ? m.boss : G.round - 1; if (m.first) G.round = G.month = 1; startMonth(!!m.first);
}
function coTag(p) { const ch = p.ch; if (ch.tag) ch.root.remove(ch.tag); const s = labelSprite(320, 64, 3), c = s.userData.c; c.font = `800 34px ${F_T}`; const w = Math.min(300, c.measureText(p.nick).width + 44); c.textBaseline = 'middle'; rr(c, 160 - w / 2, 6, w, 52, 26, 'rgba(12,36,51,.85)'); tx(c, p.nick, 160, 34, 34, ch === CO.mine ? '#ffcf3d' : '#fff', 'center', 800, 270); s.userData.tex.needsUpdate = true; s.position.y = 4.1; ch.root.add(s); ch.tag = s; }
function coPlace() { // 시작 위치와 상태
  const n = CO.list.length; CO.list.forEach(({ ch }, i) => { dropRevive(ch); Object.assign(ch, { x: (i - (n - 1) / 2) * 2, z: 1, yaw: Math.PI, mv: 0, atk: 0, atkCd: 0, stun: 0, invul: 1.5, hurt: 0, kx: 0, kz: 0, hearts: CFG.hearts, buffs: {}, down: false, rev: 0, target: null, lastT: -9 }); ch.root.position.set(ch.x, DECK_Y, 1); ch.root.rotation.y = Math.PI; ch.root.visible = true; playAnim(ch, 'Cheer'); });
}
function coGone(id) { const p = byPid(id); if (!p) return; dropRevive(p.ch); scene.remove(p.ch.root); p.ch.down = false; CO.list = CO.list.filter(q => q !== p); CO.roster = CO.roster.filter(q => q.pid !== id); if (CO.list.length) { crewN = CO.list.length; party = PARTY(crewN); } }
function coQuit(msg) { const R = CO.room; CO.room = null; if (R) R.leave(); CO.list.forEach(p => { dropRevive(p.ch); p.ch.down = false; }); Object.assign(CO, { on: false, host: false, sim: false, list: [], mine: null, ev: [] }); document.body.classList.remove('coop'); crewN = 1; modal('set', false); if (player) toMenu(false); coLobby(msg); }
$('mdSolo').onclick = () => { coShow(null); prac = 0; crewN = 1; menuMode(true); }; $('mdCo').onclick = () => coLobby(); document.querySelectorAll('.coX').forEach(b => { b.onclick = () => { if (offRooms) offRooms(); offRooms = null; coErr(''); coShow(null); }; });
$('coMake').onclick = () => { if (!CO.net) return; coErr(''); $('rmTitle').value = nick ? nick + '님의 방' : ''; coShow('make'); }; $('rmBack').onclick = () => coShow('list'); let rmMax = 4; const rmUi = () => [...$('rmMax').children].forEach(b => { b.classList.toggle('on', +b.dataset.n === rmMax); b.setAttribute('aria-pressed', +b.dataset.n === rmMax); }); [...$('rmMax').children].forEach(b => { b.onclick = () => { rmMax = +b.dataset.n; rmUi(); }; }); rmUi();
$('rmOk').onclick = () => { const title = [...$('rmTitle').value.replace(/[<>]/g, '').trim()].slice(0, 16).join('') || '지갑 수호대'; coEnter(() => CO.net.open({ title, max: rmMax }), true, title, rmMax); }; $('rmTitle').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) $('rmOk').click(); };
$('coGo').onclick = () => { if (CO.host && CO.roster.length > 1) coGo(true); }; $('coOut').onclick = () => { const R = CO.room; CO.room = null; if (R) R.leave(); coLobby(); }; $('setOut').onclick = () => coQuit();
addEventListener('beforeunload', () => { if (CO.room) CO.room.leave(); });
{ // 방장이 다른 탭을 보면 화면 갱신이 멈추므로, 그동안은 워커 시계로 계산만 계속한다
  let w = null; const go = () => { if (!w) try { w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),40)'], { type: 'text/javascript' }))); w.onmessage = () => { if (document.hidden && CO.on && !window.__stop) { const k = window.__nr; window.__nr = true; try { step(performance.now()); } catch (e) { console.error(e); } window.__nr = k; } }; } catch (e) { } };
  document.addEventListener('visibilitychange', () => { if (document.hidden && CO.on) go(); });
}

/* ================= 튜토리얼: 설명(talk) → 직접 해보기(do)를 번갈아 진행 =================
   talk: 게임을 멈추고 카드로 설명. show가 있으면 모델을 가운데 크게 보여준다
   do: 실제 게임으로 미션. start에서 준비하고 check가 true면 다음으로 */
const K = (a, b) => () => touch ? b : a; // PC 문구 / 모바일 문구
const TCH = ['시작', '필요소비', '욕구소비', '아이템', '유혹과 사기', '보스'];
const needT = (id, title, text) => ({ ch: 1, show: ['need', id], title, text, chips: d => [['g', `챙기면 생활력 +${d.up}`], ['r', `놓치면 생활력 -${d.down}`]] });
const monT = (id, title, text, price, model) => ({ ch: 2, show: ['mon', id, model], title, text, chips: d => [['r', price], ['r', `결제될 때마다 생활력 -${d.drain}`]] });
const itemT = (id, title, text, chip) => ({ ch: 3, show: ['item', id], title, text, chips: () => [['g', chip]] });
const put = (id, x, z) => { const n = spawnNeed(id); n.x = x; n.z = z; n.root.position.set(x, DECK_Y, z); return n; };
const drop = (type, x, z) => { G.specials.forEach(s => scene.remove(s.root)); G.specials = []; spawnSpecial(type); const s = G.specials[0]; s.x = x; s.z = z; s.root.position.set(x, DECK_Y, z); };
const TUT = [
  { ch: 0, hl: 'phone', title: '지갑 수호대에 온 걸 환영해요!', text: '이 커다란 폰은 우리의 생활비 통장이에요. 여기서 돈을 지키는 법을 하나씩 직접 해볼게요.' },
  { ch: 0, hl: 'card', title: '체력과 생활력', text: '몬스터에게 맞으면 체력이 한 칸씩 줄어요. 생활력은 필요한 것을 못 챙기거나 충동구매를 하면 줄고, 0이 되면 끝나요.' },
  { ch: 0, hl: 'board', title: '내 돈이 보이는 전광판', text: '가운데가 지금 가진 돈이에요. 왼쪽은 지금까지 들어온 돈, 오른쪽은 나간 돈이에요. 가진 돈이 0이 되어도 끝나요.' },
  { ch: 0, goal: K('방향키로 움직여 동전 줍기 (Shift 달리기)', '왼쪽 스틱으로 움직여 동전 줍기'), n: 4, key: 'move', start() { spawnCoins(); G.coins.forEach((c, i) => { c.x = -4.5 + i * 3; c.z = i % 2 ? 2.6 : -1.4; c.root.position.set(c.x, DECK_Y + .85, c.z); }); }, count: () => 4 - G.coins.length },

  { ch: 1, title: '필요소비란?', text: '돈이 나가더라도 생활하려면 꼭 챙겨야 하는 지출이에요. 아껴 쓸 수는 있지만 안 쓸 수는 없어요. 다섯 가지를 볼게요.' },
  needT('n_shelter', '주거비·월세', '살 곳을 지키는 돈이에요. 매달 나가는 금액이 큰 편이라, 돈이 들어오면 가장 먼저 떼어 두는 게 좋아요.'),
  needT('n_groceries', '식비·생필품', '밥, 휴지, 치약처럼 매일 쓰는 것들이에요. 살 것을 미리 적어 가면 같은 돈으로 더 알차게 챙겨요.'),
  needT('n_transit', '교통비', '학교나 회사에 가려면 꼭 필요한 돈이에요. 정기권이나 교통비 할인 제도를 쓰면 줄일 수 있어요.'),
  needT('n_utilities', '공과금', '전기, 수도, 가스 요금이에요. 제때 안 내면 연체료가 붙을 수 있으니 자동이체를 걸어두면 편해요.'),
  needT('n_healthcare', '의료·보험비', '아플 때 큰돈이 한꺼번에 나가지 않게 막아줘요. 건강할 때 조금씩 준비하는 돈이에요.'),
  { ch: 1, goal: K('초록 원 안에 서서 필요소비 챙기기', '초록 원 안에 서서 필요소비 챙기기'), n: 3, key: 'move', start() { G.life = 60; put('n_groceries', -4, 1); this.next = ['n_transit', 'n_shelter']; }, tick() { if (!G.needs.length && this.next.length) { const id = this.next.shift(); put(id, id === 'n_transit' ? 0 : 4.5, id === 'n_transit' ? 2.4 : -.6); } }, count: () => G.got },
  { ch: 1, hl: 'life', title: '돈은 줄고 생활력은 올랐어요', text: '필요소비는 돈을 내고 생활력을 지키는 일이에요. 진짜 게임에서는 6초 안에 챙겨야 하고, 놓치면 생활력이 크게 떨어져요.' },

  { ch: 2, title: '욕구소비란?', text: '없어도 생활은 되지만 갖고 싶어서 쓰는 돈이에요. 나쁜 돈은 아니에요. 하지만 계획 없이 반복되면 통장을 비우는 몬스터가 돼요.' },
  monT('m_cafe', '커피·음료', '한 잔은 작아 보여도 매일 5,000원이면 한 달에 15만 원이에요. 싸서 고민 없이 가장 빨리 결제돼요.', '4,500~9,500원', 'm_coffee'),
  monT('m_delivery', '외식·배달', '장을 봐서 해 먹는 밥은 필요소비, 습관처럼 시키는 배달은 욕구소비에 가까워요. 배달비도 따로 붙어요.', '12,000~36,000원'),
  monT('m_subscription', '구독 서비스', '한 번 가입하면 안 써도 매달 돈이 나가요. 안 쓰는 구독부터 찾아서 해지해 보세요.', '29,000원'),
  monT('m_leisure', '취미·여가', '즐거움에 쓰는 돈도 필요해요. 대신 한 달 한도를 정해 두세요. 한도를 넘는 순간부터 몬스터예요.', '80,000원'),
  monT('m_fashion', '유행 의류', '유행은 금방 지나가요. 비쌀수록 체력도 높아요. 사고 싶을 땐 하루만 기다렸다가 다시 생각해 보세요.', '48,000~248,000원'),
  { ch: 2, show: ['mon', 'm_delivery'], pay: true, title: '노란 게이지를 조심해요', text: '빨간 칸은 몬스터의 체력, 노란 줄은 결제 게이지예요. 노란 줄이 꽉 차면 돈과 생활력이 함께 줄어요. 가계부로 맞히면 결제가 1초 늦춰져요.' },
  { ch: 2, goal: K('Z를 눌러 가계부 던지기 (가까운 적 자동 조준)', '던지기 버튼을 눌러 가계부 던지기 (가까운 적 자동 조준)'), n: 3, key: 'throw', start() { this.q = ['m_cafe', 'm_delivery', 'm_subscription']; this.w = 0; }, tick(dt) { if (!aliveN() && this.q.length && (this.w -= dt) <= 0) { spawnMonster(this.q.length % 2, this.q.shift()); this.w = .7; } }, count: () => G.kills },
  { ch: 2, title: '가계부가 무기인 이유', text: '어디에 쓰는지 적기만 해도 충동구매가 눈에 보여요. 몬스터를 막으면 그 금액만큼 돈을 지키고, 연달아 막으면 콤보 보너스도 받아요.' },

  { ch: 3, title: '도움이 되는 아이템', text: '가끔 바닥에 아이템이 나타나요. 걸어가서 닿기만 하면 돼요. 하나씩 볼게요.' },
  itemT('heart', '하트', '몸이 건강해야 돈도 벌고 지킬 수 있어요. 건강은 가장 중요한 자산이에요.', '체력 +1 (가득 차 있으면 생활력 +8)'),
  itemT('gold', '황금 가계부', '꾸준히 기록하는 습관이 가장 강한 무기예요. 충동구매를 단번에 끊어내요.', '6번 던지는 동안 일반 몬스터가 한 방'),
  itemT('speed', '번개', '자동이체처럼 미리 정해두면 고민할 시간이 줄어요. 더 빨리 움직여서 먼저 챙기세요.', '8초 동안 이동 속도 1.4배'),
  itemT('shield', '방패', '은행이 문을 닫아도 예금을 지켜주는 예금자보호제도를 닮았어요. 금융회사마다 원금과 이자를 합쳐 1인당 1억 원까지 보호돼요.', '8초 동안 공격을 막아줘요'),
  itemT('bomb', '폭탄', '안 쓰는 구독과 멤버십을 한 번에 정리하는 날이에요. 화면의 몬스터가 모두 피해를 입어요.', '모든 몬스터 체력 -2'),
  itemT('jackpot', '비상금', '갑자기 아프거나 물건이 고장 날 때를 위한 돈이에요. 보통 3~6개월 치 생활비를 목표로 조금씩 모아요.', '자산 +100,000원'),
  { ...itemT('pierce', '예산 화살', '예산을 미리 나눠두면 여러 유혹을 한 번에 걸러낼 수 있어요. 줄지어 오는 몬스터를 한꺼번에 뚫어요.', '6번 던지는 동안 몬스터를 관통'), v: 'pierce' },
  { ch: 3, goal: K('황금 가계부를 줍고 몬스터 3마리 막기', '황금 가계부를 줍고 몬스터 3마리 막기'), n: 3, start() { drop('gold', 3, 1); this.on = false; }, tick() { if (G.buffs.gold > 0 && !this.on) { this.on = true; ['m_delivery', 'm_leisure', 'm_fashion'].forEach((id, i) => spawnMonster(i, id)); } if (this.on && !(G.buffs.gold > 0) && aliveN() && !G.specials.length && !G.shots.length) drop('gold', player.x > 0 ? -3 : 3, 1); }, count: () => G.kills },

  { ch: 4, title: '할인 알림이 뜨면?', text: '"최대 80% 할인", "선착순 100명"은 급하게 사도록 만드는 말이에요. 알림이 뜬 앱에서 몬스터가 튀어나오니 아이콘을 잘 보세요.' },
  { ch: 4, goal: K('알림이 뜬 앱을 보고 유행 의류 막기', '알림이 뜬 앱을 보고 유행 의류 막기'), n: 1, start() { note('wear', '옷장', '블랙프라이데이 최대 80%!', () => popFrom('wear', 'm_fashion', 1)); }, count: () => G.kills },
  { ch: 4, title: '의심스러운 문자가 와요', text: '가족, 검찰, 은행인 척 돈을 보내라는 문자는 먼저 의심하세요. 바로 답하지 말고, 원래 알던 번호나 공식 앱으로 직접 확인하는 게 정답이에요.' },
  { ch: 4, goal: K('문자를 읽고 안전한 답 고르기', '문자를 읽고 안전한 답 고르기'), n: 1, start() { this.p = G.phishAll; this.w = .8; }, tick(dt) { if (this.p === G.phishAll && (this.w -= dt) <= 0) startEvent(); }, count() { return G.phishAll > this.p ? 1 : 0; } },
  { ch: 4, title: '사기는 한 번이 가장 커요', text: '커피값을 몇 달 아껴도 사기 한 번이면 사라져요. 이미 돈을 보냈다면 바로 112나 은행에 전화해 지급정지를 요청하세요.' },

  { ch: 5, title: '마지막! 보스가 와요', text: '후반이 되면 마켓에서 강한 알림이 오고, 큰 지출이 보스로 나타나요. 바닥에 빨간 길이 보이면 옆으로 피하고, 돌진이 끝나 지쳤을 때 가계부를 던지세요. 연습이라 체력은 절반 아래로 낮췄어요.', chips: () => [['r', '진짜 게임에서 못 잡으면 60만 원 결제']] },
  { ch: 5, goal: K('빨간 길을 피하고 보스 잡기', '빨간 길을 피하고 보스 잡기'), n: 1, start() { this.go = false; const a = BOSS_AD.b_sneaker; note(a.app, a.title, a.open, () => { this.go = true; }); NOTE.q[0].wait = 1.9; }, tick() { if (this.go) { this.go = false; startBoss(10); } }, count() { return G.bossDone > 0 ? 1 : 0; }, hold: 2.2 },
  { ch: 5, end: true, title: '튜토리얼 완료!', text: '<b class="g">필요소비</b>는 제때 챙기고, <b class="r">욕구소비</b>는 한 번 더 생각하고, 의심스러운 문자는 직접 확인하기. 이 세 가지면 돈을 지킬 수 있어요.' },
];
{ let n = 0; TUT.forEach(q => { if (!q.v) q.v = String(n++).padStart(2, '0'); }); } // 음성 파일 이름
const TU = { on: false, i: -1, wait: 0, show: null, step: null };
function tutStop() { if (!TU.on) return; TU.on = false; dimA = 0; dimCv.style.display = 'none'; $('tfr').classList.remove('show'); if (guide) guide.path.visible = guide.mk.visible = false; delete document.body.dataset.key; tutShow(null); document.body.classList.remove('tut', 'tutTalk', 'tutDo', 'tutDim'); $('tut').classList.remove('show'); $('goal').classList.remove('show'); $('card').classList.remove('hl', 'life'); voice(null); }
function tutStart() { prac = 0; const keep = crewN; modal('set', false); toMenu(true); crewN = 1; choose(chars[0]); crewN = keep; TU.on = true; TU.i = -1; TU.step = null; document.body.classList.add('tut'); }
function tutGo(i) {
  const s = TUT[i]; if (!s) return; TU.i = i; TU.step = s; TU.wait = 0; relBtn(); zPressed = false; for (const k in keys) keys[k] = false;
  clearWorld(); Object.assign(G, { buffs: {}, hearts: CFG.hearts, kills: 0, got: 0, combo: 0, comboT: 0, bossDone: 0, bossAd: 0, day: 1, dayT: 0, hitstop: 0, shake: 0, assets: Math.max(G.assets, 6000000) }); tutHold();
  const P = player; Object.assign(P, { stun: 0, hurt: 0, atk: 0, atkCd: 0, invul: 0, kx: 0, kz: 0 }); if (!s.goal) { P.x = 0; P.z = .4; P.yaw = 0; P.root.position.set(0, DECK_Y, .4); P.root.rotation.y = 0; } P.root.visible = true; P.ledger.visible = P.bubble.visible = false; playAnim(P, 'Walk', { idle: true });
  const talk = !s.goal; document.body.classList.toggle('tutTalk', talk); document.body.classList.toggle('tutDo', !talk); $('tut').classList.remove('show'); void $('tut').offsetWidth; $('tut').classList.toggle('show', talk); $('goal').classList.toggle('show', !talk); $('card').classList.toggle('hl', s.hl === 'card' || s.hl === 'life'); $('card').classList.toggle('life', s.hl === 'life'); document.body.classList.toggle('tutDim', !!(talk && (s.show || s.hl)));
  $('tCh').innerHTML = TCH.map((n, k) => `<i class="${k < s.ch ? 'ok' : k === s.ch ? 'on' : ''}"></i>`).join('') + `<span>${TCH[s.ch]}</span>`; tutShow(talk ? s.show : null);
  voice(i); document.body.dataset.key = s.key || '';
  if (talk) {
    const d = TU.show ? TU.show.d : null, same = TUT.filter(q => q.ch === s.ch && q.show && !q.pay), at = same.indexOf(s); $('tTitle').innerHTML = s.title + (at >= 0 && same.length > 1 ? `<small>${at + 1}/${same.length}</small>` : ''); $('tText').innerHTML = s.text; $('tChips').innerHTML = s.chips ? s.chips(d).map(c => `<span class="${c[0]}">${c[1]}</span>`).join('') : '';
    $('tBack').style.visibility = i > 0 && !TUT[i - 1].goal ? '' : 'hidden'; $('tNext').textContent = s.end ? '게임 시작' : TUT[i + 1].goal ? '해보기' : '다음'; $('tSkip').textContent = s.end ? '처음 화면으로' : '이 단계 건너뛰기'; G.state = 'tut'; if (s.end) { sfx('gain'); playAnim(P, 'Cheer'); store.set('tutDone', 1); } else sfx('click');
  } else { G.state = 'play'; s.start(); tutGoal(); }
}
/* 머니 목소리: 단계 번호와 같은 audio/v/NN 파일. 문구를 바꾸면 음성도 다시 만들어야 한다 */
let vo = null, voOn = store.get('voice', '1') === '1', voN = null;
async function voice(n) {
  voN = n; if (vo) { const o = vo; vo = null; try { o.g.gain.setTargetAtTime(0, AC.currentTime, .03); o.s.stop(AC.currentTime + .12); } catch (e) { } } $('tut').classList.remove('say'); if (n === null || !voOn || !AC) { if (duck < 1 && !ev) { duck = 1; setVol(); } return; }
  const name = i => 'v/' + TUT[i].v, b = await buf(name(n)); if (n + 1 < TUT.length) buf(name(n + 1)); if (!b && voN === n && duck < 1 && !ev) { duck = 1; setVol(); } if (!b || voN !== n || !voOn || !TU.on) return; if (AC.state !== 'running') { try { await AC.resume(); } catch (e) { } if (voN !== n || AC.state !== 'running') return; }
  const s = AC.createBufferSource(), g = AC.createGain(); s.buffer = b; g.gain.value = 1.15; s.connect(g); g.connect(gS); s.start(); vo = { s, g }; duck = .3; setVol(); $('tut').classList.add('say'); s.onended = () => { if (vo && vo.s === s) { vo = null; $('tut').classList.remove('say'); if (!ev) { duck = 1; setVol(); } } };
}
const voUi = () => { $('tVoice').classList.toggle('off', !voOn); $('tVoice').setAttribute('aria-pressed', voOn); };
$('tVoice').onclick = () => { voOn = !voOn; store.set('voice', voOn ? '1' : '0'); voUi(); voice(voOn && TU.on ? TU.i : null); }; voUi();
function tutHold() { G.dayT = 0; G.spawnT = G.needT = G.coinT = G.specT = G.promoT = G.eventT = 99; G.life = Math.max(30, G.life); G.assets = Math.max(1000000, G.assets); G.needs.forEach(n => { n.ttl = 99; }); G.coins.forEach(c => { c.ttl = 99; }); G.specials.forEach(s => { s.ttl = 99; }); }
function tutGoal() { const s = TU.step, c = clamp(s.count(), 0, s.n); $('gText').textContent = s.goal(); $('gNum').textContent = TU.wait ? '성공!' : `${c}/${s.n}`; $('goal').classList.toggle('ok', !!TU.wait); }
function tutTick(dt) { // updatePlay 맨 앞에서 매 프레임
  if (TU.i < 0) { tutGo(0); return true; } const s = TU.step; tutHold(); if (s.tick) s.tick(dt);
  if (TU.wait) { TU.wait -= dt; if (TU.wait <= 0) { tutGo(TU.i + 1); return true; } } else if (s.count() >= s.n) { TU.wait = s.hold || 1.1; sfx('dodge'); }
  tutGoal(); return false;
}
const tutNext = () => { if (!TU.on || G.state !== 'tut' || paused()) return; if (TU.step.end) { toMenu(true); return; } tutGo(TU.i + 1); };
$('tNext').onclick = tutNext; $('tBack').onclick = () => { if (G.state === 'tut' && TU.i > 0) tutGo(TU.i - 1); };
const tutSkip = () => { if (!TU.on) return; if (TU.step.end) return toMenu(false); const j = TUT.findIndex(q => q.ch > TU.step.ch); if (ev) { ev = null; duck = 1; setVol(); $('event').classList.remove('show'); setWarn(null); } tutGo(j < 0 ? TUT.length - 1 : j); };
$('tSkip').onclick = tutSkip; $('gSkip').onclick = () => { if (G.state === 'play') tutSkip(); };
addEventListener('keydown', e => { if (!TU.on || G.state !== 'tut' || paused() || e.repeat || !/^(Enter|NumpadEnter|Space)$/.test(e.code)) return; e.preventDefault(); tutNext(); });
$('btnHow').onclick = tutStart; $('setHow').onclick = tutStart;
/* 가운데에 모델을 크게 세워두는 진열대 */
const _box = new THREE.Box3(), _sz = new THREE.Vector3(), _ct = new THREE.Vector3();
function tutShow(a) {
  if (TU.show) { scene.remove(TU.show.root); TU.show = null; } if (player && TU.on) player.root.visible = !a; if (!a) return;
  const [kind, id, model] = a, d = kind === 'need' ? NEEDS.find(n => n.id === id) : kind === 'item' ? SPECIALS[id] : DESIRE.find(n => n.id === id) || BOSSES.find(n => n.id === id), root = new THREE.Group(), spin = new THREE.Group(), body = tpl[kind === 'item' ? 's_' + id : model || id].clone(true);
  body.updateMatrixWorld(true); _box.setFromObject(body); _box.getSize(_sz); _box.getCenter(_ct); const k = Math.min(2.5 / _sz.y, 3 / Math.max(_sz.x, _sz.z)); body.scale.multiplyScalar(k); body.position.set(-_ct.x * k, -_box.min.y * k + .12, -_ct.z * k); spin.add(body); root.add(spin);
  const color = kind === 'need' ? 0x5dffb4 : kind === 'item' ? d.color : 0xff5063, ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, depthWrite: false, toneMapped: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = .06; root.add(ring);
  const o = { root, spin, ring, d, t: 0, h: _sz.y * k }; if (kind === 'mon' && !d.boss) { const big = TU.step.pay ? 3.6 : 2.2; o.sp = labelSprite(320, 72, big); o.sp.position.y = o.h + (TU.step.pay ? .72 : .55); root.add(o.sp); o.d2 = { d, sp: o.sp, hpShow: d.hp, hpGhost: d.hp, pay: d.pay, think: 0 }; }
  root.position.set(0, DECK_Y, -.6); scene.add(root); TU.show = o; ringFx(0, DECK_Y + .1, -.6, color, 5, .5);
}
function tutShowTick(dt) {
  const o = TU.show; if (!o) return; o.t += dt; const e = ease(Math.min(1, o.t / .35)); o.root.scale.setScalar(Math.max(.01, e)); o.spin.rotation.y = Math.sin(o.t * 1.1) * .55; o.spin.position.y = Math.abs(Math.sin(o.t * 2.2)) * .1; o.ring.scale.setScalar(1.75 + .08 * Math.sin(o.t * 4));
  if (o.d2) { const m = o.d2; m.pay -= dt * CFG.paySpeed * .8; if (m.pay <= 0) { m.pay = m.d.pay; if (TU.step.pay) { ringFx(0, DECK_Y + .1, -.6, 0xff5063, 4.5, .5); burst(0, 2, -.6, 12, 0xff5063, 5); float('-18,000', 0, 4.6, -.6, '#ff8b97'); } } drawHp(m); }
}

/* 강조: 봐야 할 곳만 밝게 두고 나머지는 어둡게 + 주울 것까지 화살표 */
const dimCv = $('tdim'), dimC = dimCv.getContext('2d'), _pv = new THREE.Vector3(); let dimA = 0, guide = null, irisK = '', irisT = 0;
function scr(x, y, z) { _pv.set(x, y, z).project(camera); return [(_pv.x + 1) / 2 * innerWidth, (1 - _pv.y) / 2 * innerHeight]; }
function tutTarget() { // 지금 주워야 하는 것
  const P = player; if (G.state !== 'play' || TU.wait) return null; const L = G.needs.length ? G.needs : G.specials.length ? G.specials : G.coins; let b = null, bd = 1e9; for (const o of L) { if (o.done) continue; const d = Math.hypot(o.x - P.x, o.z - P.z); if (d < bd) { bd = d; b = o; } } if (b) return { x: b.x, z: b.z, d: bd, y: L === G.needs ? 2.95 : L === G.specials ? 2.1 : 1.6, far: 1.5 };
  for (const m of G.monsters) { if (m.dying || m.born < .3) continue; const d = Math.hypot(m.x - P.x, m.z - P.z); if (d < bd) { bd = d; b = m; } } return b && { x: b.x, z: b.z, d: bd, y: b.boss ? 3.1 : 2.15, far: 5.5 };
}
function buildGuide() {
  const mat = () => new THREE.MeshBasicMaterial({ color: 0xff8a00, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false }), sh = new THREE.Shape(); [[0, .62], [.6, 0], [.6, -.36], [0, .26], [-.6, -.36], [-.6, 0]].forEach(([a, b], i) => i ? sh.lineTo(a, b) : sh.moveTo(a, b));
  const g = new THREE.ShapeGeometry(sh), path = new THREE.Group(), ch = [0, 1, 2, 3].map(() => { const m = new THREE.Mesh(g, mat()); m.rotation.x = Math.PI / 2; m.renderOrder = 5; path.add(m); return m; });
  const dn = new THREE.Shape(); [[0, 0], [.62, .72], [.26, .72], [.26, 1.4], [-.26, 1.4], [-.26, .72], [-.62, .72]].forEach(([a, b], i) => i ? dn.lineTo(a, b) : dn.moveTo(a, b)); const eg = new THREE.ExtrudeGeometry(dn, { depth: .24, bevelEnabled: false }); eg.translate(0, 0, -.12);
  const mk = new THREE.Mesh(eg, new THREE.MeshStandardMaterial({ color: 0xffc21a, emissive: 0xffa800, emissiveIntensity: .55, roughness: .6, flatShading: true })); mk.scale.setScalar(.8); scene.add(path, mk); guide = { path, ch, mk };
}
function tutFx(dt, now) {
  if (!TU.on || !TU.step) return; if (paused()) { if (vo) voice(null); return; } if (!guide) buildGuide(); const s = TU.step, t = tutTarget(), T = now / 1000, P = player;
  guide.path.visible = !!t && t.d > t.far; guide.mk.visible = !!t;
  if (t) {
    guide.mk.position.set(t.x, DECK_Y + t.y + Math.abs(Math.sin(T * 4)) * .4, t.z); guide.mk.rotation.y = Math.sin(T * 2) * .5;
    const a = Math.atan2(t.x - P.x, t.z - P.z), len = Math.min(3.4, t.d - .9); guide.path.position.set(P.x, DECK_Y + .13, P.z); guide.path.rotation.y = a; guide.ch.forEach((m, i) => { const k = (i / 4 + T * .9) % 1; m.position.z = .75 + k * len; m.scale.setScalar(.8); m.material.opacity = Math.sin(k * Math.PI); m.visible = i < Math.ceil(len) + 1; });
  }
  // 창 설명: 화면이 어두워지며 빛이 그 창으로 좁혀지고, 테두리가 번쩍인다 (줍기·전투 중에는 어둡게 하지 않음)
  const H = [], F = [], h = innerHeight; let want = 0; const box = pts => { const q = pts.map(p => scr(...p)), xs = q.map(p => p[0]), ys = q.map(p => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
  if (G.state === 'tut') { want = .66;
    if (TU.show) { const o = TU.show, a = scr(0, DECK_Y + .1, -.6), b = scr(0, DECK_Y + o.h + (o.sp ? .9 : .2), -.6); H.push([a[0], (a[1] + b[1]) / 2, Math.abs(a[1] - b[1]) * .5 + h * .11]); }
    else if (s.hl === 'card') { const r = $('card').getBoundingClientRect(); F.push([r.left, r.top, r.right, r.bottom]); }
    else if (s.hl === 'board') F.push(box([[-8.7, 5.75, -6.1], [8.7, 5.75, -6.1], [-8.7, 2.5, -6.1], [8.7, 2.5, -6.1]]));
    else if (s.hl === 'phone') F.push(box([[-10.2, DECK_Y, -5.6], [10.2, DECK_Y, -5.6], [-10.2, DECK_Y, 5.6], [10.2, DECK_Y, 5.6]]));
    else if (s.hl === 'life') { const r = $('lifeRow').getBoundingClientRect(); F.push([r.left - 4, r.top, r.right + 4, r.bottom]); } else want = 0;
    if (s.pay && TU.show && TU.show.sp) { const w = TU.show.sp.scale.x, H2 = TU.show.sp.scale.y, c0 = TU.show.sp.getWorldPosition(new THREE.Vector3()), R = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), V = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), at = (a, b) => { const q = c0.clone().addScaledVector(R, (a / 320 - .5) * w).addScaledVector(V, (.5 - b / 72) * H2); return [q.x, q.y, q.z]; }; F.push(box([at(10, 43), at(310, 64)])); } }
  else if (G.state === 'play' && NOTE.cur && !NOTE.cur.out && NOTE.cur.t > .35 && !G.boss && !aliveN() && APP[NOTE.cur.app] && !TU.wait) { want = .6; const a = appPos(NOTE.cur.app), p = scr(a.x, DECK_Y, a.z), W = (x, y) => [(x - 960) / 101.7, DECK_Y, (y - 524) / 102.2]; H.push([...p, h * .1]); F.push(box([W(860, 596), W(1840, 596), W(860, 772), W(1840, 772)])); }
  const key = TU.i + '|' + (NOTE.cur && want && G.state === 'play' ? 1 : 0); if (key !== irisK) { irisK = key; irisT = 0; } irisT += dt; const e = ease(Math.min(1, irisT / .55)), wide = 1 + (1 - e) * 2.6;
  F.length = Math.min(F.length, 1); const f = F[0], fr = $('tfr'); fr.classList.toggle('show', !!f && !!want); if (f) { const pad = 9, x0 = Math.max(5, f[0] - pad), y0 = Math.max(5, f[1] - pad), x1 = Math.min(innerWidth - 5, f[2] + pad), y1 = Math.min(h - 5, f[3] + pad); fr.style.left = x0 + 'px'; fr.style.top = y0 + 'px'; fr.style.width = x1 - x0 + 'px'; fr.style.height = y1 - y0 + 'px'; fr.style.transform = `scale(${1 + (1 - e) * .7 + .018 * Math.sin(T * 7)})`; fr.style.opacity = e; }
  dimA += (want - dimA) * Math.min(1, dt * 7); dimCv.style.display = dimA > .01 ? 'block' : 'none'; if (dimA <= .01) return;
  const w = Math.ceil(innerWidth / 4), hh = Math.ceil(h / 4); if (dimCv.width !== w || dimCv.height !== hh) { dimCv.width = w; dimCv.height = hh; }
  const c = dimC; c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, hh); c.fillStyle = `rgba(3,14,26,${dimA})`; c.fillRect(0, 0, w, hh); c.globalCompositeOperation = 'destination-out';
  for (const [x, y, r, sq] of H) { c.save(); c.translate(x / 4, y / 4); c.scale(r / 4 * wide, r / 4 * wide * (sq || 1)); const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, '#000'); g.addColorStop(.72, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore(); }
  if (f) { c.save(); c.shadowColor = '#000'; c.shadowBlur = 5; c.fillStyle = '#000'; const cx = (f[0] + f[2]) / 8, cy = (f[1] + f[3]) / 8, hw = ((f[2] - f[0]) / 8 + 2) * wide, hh2 = ((f[3] - f[1]) / 8 + 2) * wide; c.beginPath(); c.roundRect(cx - hw, cy - hh2, hw * 2, hh2 * 2, 5); c.fill(); c.restore(); }
}
/* 자동 화질: 2초 평균이 초당 28장 아래면 한 단계씩 낮춘다 (1: 해상도 / 2: 해상도 + 그림자·자동차 끔) */
let lowQ = 0, qT = 0, qN = 0; const SPARKS = [160, 90, 45];
function autoQuality(ms, test) { if (window.__stop && !test) return; if (G.state !== 'play' || document.hidden || ms > 250) { qT = qN = 0; return; } qT += ms; qN++; if (qT < 2000) return; const slow = qT / qN > 36; qT = qN = 0; if (!slow || lowQ >= 2) return; lowQ++; renderer.setPixelRatio(Math.min(QUAL[0], QUAL[lowQ])); if (lowQ === 2) { renderer.shadowMap.enabled = false; sun.castShadow = false; cars.forEach(c => { c.g.visible = false; }); } resize(); }
let last = performance.now();
function frame(now) { requestAnimationFrame(frame); if (window.__stop) return; try { step(now); } catch (e) { console.error(e); } }
function step(now) {
  autoQuality(now - last); const real = clamp((now - last) / 1000, 0, .05); last = now; if (G.state === 'loading' || paused()) return;
  if (G.state === 'title') drawLobby(now / 1000); if (G.state === 'title' || G.state === 'select') return;
  if (CO.on) G.hitstop = 0; let dt = real; if (G.hitstop > 0) { G.hitstop -= real; dt = real * .08; } G.shake = Math.max(0, G.shake - real * 2.6);
  if (G.state === 'play') updatePlay(dt); else if (G.state === 'tut') { tutShowTick(real); player.mixer.update(real); } else if (G.state === 'event') updateEvent(real, now); else { if (G.state === 'boss') bossIntro(real); for (const p of team()) p.mixer.update(real); } coTick(real);
  if (G.state !== 'event' && alertA > .001) { alertA = Math.max(0, alertA - real * 3); setScreenAlert(alertA); warnLight.intensity = alertA * 60; }
  if (G.state !== 'event') { updateFx(dt); updateCars(dt); } updateScreens(real); updateHud(); updateCamera(real); tutFx(real, now); if (!window.__nr) renderer.render(scene, camera);
}
layoutLobby(); window.__G = G; window.__dbg = { get lowQ() { return lowQ; }, autoQuality, CO, coGo, withP, renderer, scene, tpl, dexOpen, sfx, bgm, get audio() { return { wantB, cur: curB && curB.n, st: AC && AC.state, bufs }; }, joy, aim,  kill: m => killMonster(m), get player() { return player; }, chars, spawnMonster, spawnNeed, spawnCoins, spawnSpecial, choose, menuMode, toMenu, startEvent, startBoss, TU, TUT, tutGo, tutStart, BOSSES, haz, openSms, answer, hurtPlayer, endMonth, playerAttack, step, CFG, PARTY, hit: damageMonster, get ev() { return ev; }, dmg: n => G.boss && damageBoss(G.boss, n), setCrew(n) { crewN = n; }, THREE, keys, C: () => chars };
requestAnimationFrame(frame); boot();
