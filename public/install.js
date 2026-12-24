/* 홈 화면에 설치: 안드로이드·PC는 버튼 한 번, 아이폰은 사파리 메뉴에서 직접 추가해야 해서 순서를 보여준다 */
(() => {
  if ('serviceWorker' in navigator) addEventListener('load', () => setTimeout(() => navigator.serviceWorker.register('./sw.js').catch(() => { }), 3000));
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), inApp = /KAKAOTALK|Instagram|FBAN|FBAV|NAVER\(inapp|Line\//i.test(ua), T = (() => { try { return parent.document ? parent : window; } catch (e) { return window; } })(), /* 폰에서는 m.html 틀 안에서 열린다 */ app = T.matchMedia('(display-mode: standalone),(display-mode: fullscreen)').matches || T.navigator.standalone;
  const btn = document.getElementById('btnInst'), box = document.getElementById('inst'), list = document.getElementById('instL'); let ask = null; if (app || !btn) return;
  const show = v => { btn.style.display = v ? 'block' : 'none'; };
  const steps = a => { list.textContent = ''; for (const [svg, t] of a) { const li = document.createElement('li'), i = document.createElement('i'), s = document.createElement('span'); i.innerHTML = svg; s.textContent = t; li.append(i, s); list.appendChild(li); } box.classList.add('show'); };
  const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const SHARE = ic('<path d="M12 15V3m-4 4 4-4 4 4M7 11H5v10h14V11h-2"/>'), PLUS = ic('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8m-4-4h8"/>'), OK = ic('<path d="m5 13 4 4L19 7"/>'), OUT = ic('<circle cx="12" cy="12" r="9"/><path d="m15.5 8.500-2 5-5 2 2-5z"/>'), MENU = ic('<path d="M12 5h.01M12 12h.01M12 19h.01"/>');
  const got = () => { ask = T.__bip; show(true); }; if (T !== window) { T.__onbip = got; if (T.__bip) got(); } else addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; show(true); }); T.addEventListener('appinstalled', () => show(false)); if (ios || inApp) show(true);
  btn.onclick = async () => {
    if (ask) { ask.prompt(); await ask.userChoice; ask = null; show(false); return; }
    if (inApp) return steps([[MENU, '지금 앱의 메뉴(점 세 개)를 눌러요'], [OUT, ios ? '"Safari로 열기"를 골라요' : '"다른 브라우저로 열기"를 골라요'], [PLUS, '새로 열린 화면에서 다시 이 버튼을 눌러요']]);
    steps([[SHARE, '화면 아래나 위의 공유 버튼을 눌러요'], [PLUS, '목록을 내려서 "홈 화면에 추가"를 골라요'], [OK, '"추가"를 누르면 홈 화면에 아이콘이 생겨요']]);
  };
  document.getElementById('instX').addEventListener('click', () => box.classList.remove('show'));
})();
