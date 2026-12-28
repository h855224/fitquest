'use strict';
const KEY = 'fitquest_v1';
const VERSION = '1.8.0';
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ===== 日期工具 =====
const z2 = n => String(n).padStart(2, '0');
const dk = d => d.getFullYear() + '-' + z2(d.getMonth() + 1) + '-' + z2(d.getDate());
const todayK = () => dk(new Date());
const pd = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = pd(k); d.setDate(d.getDate() + n); return dk(d); };
const monday = k => { const d = pd(k); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return dk(d); };
const WD = ['日', '一', '二', '三', '四', '五', '六'];
// 全身 A/B 輪替:建議和上一次全身訓練相反的版本,使用者可自由改選
function suggestedType(k) {
  const last = Object.keys(S.days).filter(x => x < k && S.days[x].workoutDone && /^F/.test(S.days[x].type || '')).sort().pop();
  return last && S.days[last].type === 'F1' ? 'F2' : 'F1';
}
const dayType = k => { const d = S.days[k]; if (d && d.workoutDone && d.type) return d.type; return (d && d.ov) || suggestedType(k); };
// 歷史記錄用:沒有訓練的日子不套課表名稱
const histType = k => { const d = S.days[k]; return d && d.workoutDone && TYPES[d.type] ? TYPES[d.type] : { n: '日常記錄', e: '' }; };
// 組數調整:A、B 版共用同一動作的設定,其他課表各自獨立
const MAX_SETS = 5;
const planKey = (t, id) => (/^F/.test(t) ? 'F' : t) + ':' + id;
const extraSets = (t, id) => (S.plan && S.plan[planKey(t, id)] && S.plan[planKey(t, id)].extra) || 0;
const setCount = (t, x, ph) => Math.min(MAX_SETS, x.sets[ph] + extraSets(t, x.id));

// ===== 狀態 =====
function defState() {
  return {
    v: 1, start: todayK(), energy: 0, coins: 60, days: {}, logs: {}, col: {}, weekly: {}, gear: [],
    garden: { eggs: [{ id: 1, r: 0, inv: 0, need: EGG_NEED[0], wilted: false }], trees: [{ id: 2, r: 0, inv: 0, need: TREE_NEED[0], wilted: false }], slots: { egg: 2, tree: 2 } },
    body: [{ date: '2026-11-23', w: 101.2, fat: 35.6, fatkg: 36.0, musc: 36.2, waist: 114.2, whr: 0.99, vlevel: 15, varea: 166 }],
    goal: { w: 85, date: '2027-08-31' }, plan: {}, lastBackup: null, theme: 'auto', nid: 3, walks: [], stride: 72
  };
}
function load() {
  try { const r = localStorage.getItem(KEY); if (r) return migrate(Object.assign(defState(), JSON.parse(r))); } catch (e) { }
  return defState();
}
// 舊版資料補上新欄位(第一筆體組成報告的脂肪重、腰臀比、內臟脂肪)
function migrate(o) {
  const b0 = o.body && o.body[0];
  if (b0 && b0.date === '2026-11-23' && b0.fatkg == null) Object.assign(b0, { fatkg: 36.0, whr: 0.99, vlevel: 15, varea: 166 });
  // 1.8.0 以前依星期排課,把當時的課表名稱存進已完成的日子,歷史記錄才不會變
  for (const k in o.days) { const d = o.days[k]; if (d.workoutDone && !d.type) d.type = d.ov || ({ 1: 'A', 3: 'B', 4: 'C' })[pd(k).getDay()] || 'C'; }
  return o;
}
let S = load();
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('儲存失敗,請先備份資料'); } }
const UI = { tab: 'today', sub: null, date: todayK(), me: 'goal', gq: '', gf: '全部', gid: null, gearTab: 'lib', colf: 'all', fin: { rpe: 5, knee: 0, ankle: 0 } };

function day(k) { if (!S.days[k]) S.days[k] = { claimed: {}, diet: {} }; const d = S.days[k]; if (!d.claimed) d.claimed = {}; if (!d.diet) d.diet = {}; return d; }

// ===== 獎勵 =====
function award(k, key, e, c, msg) {
  const d = day(k);
  if (d.claimed[key]) return false;
  d.claimed[key] = 1; S.energy += e; S.coins += c; d.e = (d.e || 0) + e; d.c = (d.c || 0) + c;
  toast('+' + e + ' ⚡ ' + (c ? '+' + c + ' 🪙 ' : '') + (msg || ''));
  return true;
}

// ===== 穩定週數與階段 =====
function weekSessions(mk) { let n = 0; for (let i = 0; i < 7; i++) { const d = S.days[addDays(mk, i)]; if (d && d.workoutDone) n++; } return n; }
function effectiveWeeks() {
  let n = 0; const cur = monday(todayK());
  for (let m = monday(S.start); m < cur; m = addDays(m, 7)) if (weekSessions(m) >= 2) n++;
  return n;
}
function phase() { const w = effectiveWeeks(); return w < 4 ? 0 : w < 12 ? 1 : 2; }
const PHASE_NAME = ['動作學習期', '基礎期', '進階期'];

// ===== 枯萎機制(只計平日,可用免死牌) =====
function missedWorkdays() {
  const t = todayK(); const dt = S.days[t];
  if (dt && dt.e > 0) return 0;
  let n = 0;
  for (let i = 1; i <= 30; i++) {
    const k = addDays(t, -i); if (k < S.start) break;
    const d = S.days[k]; if (d && d.e > 0) break;
    if (d && d.excused) continue;
    const w = pd(k).getDay(); if (w >= 1 && w <= 5) n++;
  }
  return n;
}
function healthLevel() { const m = missedWorkdays(); return m >= 5 ? 2 : m >= 3 ? 1 : 0; }
function updateWilt() {
  if (healthLevel() === 2) { let ch = false; [...S.garden.eggs, ...S.garden.trees].forEach(x => { if (!x.wilted) { x.wilted = true; ch = true; } }); if (ch) save(); }
}
function excusesThisWeek() { let n = 0; const m = monday(todayK()); for (let i = 0; i < 7; i++) { const d = S.days[addDays(m, i)]; if (d && d.excused) n++; } return n; }

// ===== 照片(IndexedDB) =====
const idb = {
  open() { return new Promise((res, rej) => { const r = indexedDB.open('fq', 1); r.onupgradeneeded = () => r.result.createObjectStore('ph'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async put(k, v) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('ph', 'readwrite'); t.objectStore('ph').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); },
  async get(k) { const db = await this.open(); return new Promise((res, rej) => { const q = db.transaction('ph').objectStore('ph').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); },
  async del(k) { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction('ph', 'readwrite'); t.objectStore('ph').delete(k); t.oncomplete = res; t.onerror = () => rej(t.error); }); }
};
function resizeImg(file) {
  return new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, 640 / Math.max(img.width, img.height)); const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); c.toBlob(b => b ? res(b) : rej(new Error('fail')), 'image/jpeg', 0.8);
    };
    img.onerror = () => rej(new Error('img')); img.src = url;
  });
}
async function hydratePhotos() {
  for (const im of document.querySelectorAll('img[data-ph]')) {
    try { const b = await idb.get(im.dataset.ph); if (b) im.src = URL.createObjectURL(b); } catch (e) { }
  }
}

// ===== 介面小工具 =====
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400); }
function modal(h) { $('#modal').innerHTML = '<div class="mbox">' + h + '<button class="btn ghost" onclick="A.close()">關閉</button></div>'; $('#modal').classList.add('show'); }
function closeModal() { $('#modal').classList.remove('show'); }
function bar(p) { return '<div class="bar"><i style="width:' + Math.max(0, Math.min(100, p)) + '%"></i></div>'; }

// ===== 動畫示意 =====
function animSvg(type) {
  if (!type) return '';
  const path = (vals, extra) => '<path fill="none" stroke="#2f8f5b" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" d="' + vals[0] + '"><animate attributeName="d" values="' + vals.join(';') + ';' + vals[0] + '" dur="3.2s" repeatCount="indefinite"/></path>';
  const head = (p) => '<circle r="7" fill="#2f8f5b" cx="' + p[0][0] + '" cy="' + p[0][1] + '"><animate attributeName="cx" values="' + p.map(x => x[0]).join(';') + ';' + p[0][0] + '" dur="3.2s" repeatCount="indefinite"/><animate attributeName="cy" values="' + p.map(x => x[1]).join(';') + ';' + p[0][1] + '" dur="3.2s" repeatCount="indefinite"/></circle>';
  const seatBody = 'M60 92 L62 70 L40 68 L44 40';
  const defs = {
    legs: { b: ['M50 90 L50 65 L50 45 L50 22', 'M50 90 L68 68 L40 66 L50 40'], h: [[50, 12], [54, 30]], a: ['M50 22 L62 30', 'M50 40 L62 46'] },
    hinge: { b: ['M50 90 L50 65 L50 45 L50 22', 'M50 90 L52 68 L38 52 L70 46'], h: [[50, 12], [78, 44]], a: ['M50 22 L50 48', 'M70 46 L68 74'] },
    push: { b: [seatBody, seatBody], h: [[46, 28], [46, 28]], a: ['M44 40 L52 52 L60 42', 'M44 40 L66 40 L88 40'] },
    pull: { b: [seatBody, seatBody], h: [[46, 28], [46, 28]], a: ['M44 40 L56 22 L62 6', 'M44 40 L62 46 L60 30'] }
  };
  let inner;
  if (type === 'plank') inner = '<path fill="none" stroke="#2f8f5b" stroke-width="4" stroke-linecap="round" d="M15 82 L45 76 L82 70 L84 84"/><circle cx="90" cy="66" r="7" fill="#2f8f5b"/>';
  else { const x = defs[type]; inner = path(x.b) + path(x.a) + head(x.h); }
  return '<svg class="anim" viewBox="0 0 120 100"><line x1="10" y1="94" x2="110" y2="94" stroke="#c9d6cc" stroke-width="2"/>' + inner + '<text x="60" y="99" font-size="6" text-anchor="middle" fill="#7a8a7f">示意動畫(簡化版)</text></svg>';
}

function itemHtml(id) {
  const it = ITEMS[id];
  return '<h3>' + esc(it.name) + ' <small>' + esc(it.en) + '</small></h3><p class="muted">' + esc(it.kind) + ' · ' + esc(it.muscle) + (it.alias ? ' · 也叫:' + esc(it.alias) : '') + '</p>' + animSvg(it.anim) +
    '<h4>怎麼做</h4><ol>' + it.steps.map(s => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    '<h4>常見錯誤</h4><ul>' + it.mistakes.map(s => '<li>' + esc(s) + '</li>').join('') + '</ul>' +
    itemHist(id) + '<p class="tipbox">💡 ' + esc(it.tip) + '</p>' + (it.knee ? '<p class="warnbox">🦵 膝蓋會痛時請減輕重量、縮小動作幅度,連續痛感偏高就先停止這個動作。</p>' : '');
}

// ===== 今日頁 =====
function dateChips() {
  const t = todayK();
  return '<div class="chips">' + [0, -1, -2].map(i => { const k = addDays(t, i); return '<span class="chip ' + (UI.date === k ? 'on' : '') + '" onclick="A.setDate(\'' + k + '\')">' + (i === 0 ? '今天' : i === -1 ? '昨天' : '前天') + ' 週' + WD[pd(k).getDay()] + '</span>'; }).join('') + '</div>';
}
function task(icon, title, sub, reward, done, body) {
  return '<div class="card task ' + (done ? 'done' : '') + '"><div class="row"><div><b>' + icon + ' ' + title + '</b><div class="muted">' + sub + '</div></div><div class="rw">' + (done ? '✅' : reward) + '</div></div>' + (body || '') + '</div>';
}
function hydTarget(d, t) { const w = latestBody().w; const trained = d.workoutDone || d.swim || Object.values(d.ex || {}).some(e => e.done);
  return Math.round(w * 25 / 100) * 100 + (trained ? 500 : 0); }
function drinkTotals(d) {
  let cc = 0, f = 0, caf = 0, sug = 0, kcal = 0;
  DRINKS.forEach(x => { const n = (d.drinks && d.drinks[x.id]) || 0; cc += n * x.cc; f += n * x.cc * x.f; caf += n * x.caf; sug += x.sug ? n : 0; kcal += n * x.kcal; });
  cc += d.xcc || 0; f += (d.xcc || 0) * 0.9; kcal += d.xkcal || 0;
  return { cc, f: Math.round(f), caf, sug, kcal };
}
function xdrinkHtml(d) {
  return '<div class="muted" style="margin-top:8px">其他飲料' + ((d.xcc || d.xkcal) ? '(已記 ' + (d.xcc || 0) + ' cc / ' + (d.xkcal || 0) + ' kcal,<span class="tag" onclick="A.xclear()">清除</span>)' : '') + '</div><div class="inrow"><input id="xcc" type="number" inputmode="numeric" placeholder="容量 cc"><input id="xkc" type="number" inputmode="numeric" placeholder="熱量 kcal(選填)"><button class="btn sm" onclick="A.xdrink()">加入</button></div>';
}
function drinkHtml(d, k, t) {
  const tg = hydTarget(d, t), T = drinkTotals(d), L = drinkLists(d), vis = L.vis, rest = L.rest;
  const row = x => '<div class="dk"><span>' + x.e + ' ' + x.n + ' <small>' + x.cc + 'cc</small></span><span class="stp"><button onclick="A.drink(\'' + x.id + '\',-1)">−</button><b>' + ((d.drinks && d.drinks[x.id]) || 0) + '</b><button onclick="A.drink(\'' + x.id + '\',1)">+</button></span></div>';
  return '<h4>🥤 飲料(今日水分目標約 ' + tg + ' cc)</h4>' + bar(T.f / tg * 100) +
    '<div class="muted">水分約 ' + T.f + ' / ' + tg + ' cc · 咖啡因約 ' + T.caf + ' mg(建議 400 以內) · 含糖飲 ' + T.sug + ' 杯 · 飲料熱量約 ' + T.kcal + ' kcal</div>' +
    '<div class="drinks">' + vis.map(row).join('') + '</div>' +
    '<div class="chips"><span class="chip" onclick="A.dmore()">' + (UI.dmore ? '收起 ▲' : '更多飲料(' + rest.length + ' 種)▼') + '</span></div>' +
    (UI.dmore ? '<div class="drinks">' + rest.map(row).join('') + '</div>' + xdrinkHtml(d) : '') +
    '<div class="muted">目標 = 體重 × 25 cc,運動或游泳日再加 500 cc;咖啡和含糖飲按 0.8 左右折算。數值是估算,不是醫療建議。</div>';
}
// 常用飲料:固定 水、黑咖啡、無糖豆漿,再加上最常喝的 2 種(沒記錄時預設無糖茶、無糖拿鐵);今天有記的也一併顯示
const PIN_DRINKS = ['water', 'coffee0', 'soy'];
function dcounts() {
  if (!S.dcount) { S.dcount = {}; for (const k in S.days) { const dr = S.days[k].drinks; if (dr) for (const id in dr) S.dcount[id] = (S.dcount[id] || 0) + dr[id]; } }
  return S.dcount;
}
function drinkLists(d) {
  const c = dcounts(), ids = DRINKS.map(x => x.id).filter(id => !PIN_DRINKS.includes(id));
  const top = ids.filter(id => (c[id] || 0) > 0).sort((a, b) => c[b] - c[a]).slice(0, 2);
  ['tea0', 'latte'].forEach(id => { if (top.length < 2 && !top.includes(id)) top.push(id); });
  const show = id => PIN_DRINKS.includes(id) || top.includes(id) || ((d.drinks && d.drinks[id]) || 0) > 0;
  return { vis: DRINKS.filter(x => show(x.id)), rest: DRINKS.filter(x => !show(x.id)) };
}
// ===== 環島 =====
function totalSteps() { let n = 0; for (const k in S.days) n += S.days[k].steps || 0; return n; }
function routeKm() { return totalSteps() * (S.stride || 72) / 100 / 1000; }
function nextStop(km) { return ROUTE.find(p => p.km > km); }
function grantItem(kind, r) { const G = S.garden; (kind === 'egg' ? G.eggs : G.trees).push({ id: S.nid++, r, inv: 0, need: (kind === 'egg' ? EGG_NEED : TREE_NEED)[r], wilted: false }); }
function rewardText(r) {
  r = r || {}; const a = [];
  if (r.c) a.push('+' + r.c + '🪙'); if (r.e) a.push('+' + r.e + '⚡');
  if (r.egg != null) a.push('免費' + RAR[r.egg] + '蛋'); if (r.tree != null) a.push('免費' + RAR[r.tree] + '樹苗');
  return a.join(' ') || '—';
}
function checkRoute() {
  const km = routeKm(), got = [];
  ROUTE.forEach((p, i) => {
    if (i === 0 || p.km > km || S.weekly['rt' + i]) return;
    S.weekly['rt' + i] = 1; const r = p.r || {}; S.coins += r.c || 0; S.energy += r.e || 0;
    if (r.egg != null) grantItem('egg', r.egg); if (r.tree != null) grantItem('tree', r.tree); got.push(p);
  });
  if (got.length) { save(); modal('<h3>🗺 抵達 ' + got.map(p => p.n).join('、') + '!</h3>' + got.map(p => '<p>' + p.n + ':' + p.t + '</p><p class="muted">獎勵:' + rewardText(p.r) + '</p>').join('')); }
}
function tripLine() {
  const km = routeKm(), nx = nextStop(km);
  return '<div class="card" onclick="A.me2(\'trip\')">🗺 虛擬環島 <b>' + km.toFixed(0) + '</b> / ' + ROUTE_TOTAL + ' km' + bar(km / ROUTE_TOTAL * 100) +
    '<div class="muted">' + (nx ? '下一站 ' + nx.n + ',還要走約 ' + Math.max(0, nx.km - km).toFixed(0) + ' km' : '環島完成!') + '</div></div>';
}
function vTrip() {
  const km = routeKm(), nx = nextStop(km), walks = S.walks || [];
  const longest = walks.reduce((m, w) => Math.max(m, w.km), 0);
  let n = 0, sum = 0;
  for (let i = 0; i < 30; i++) { const d = S.days[addDays(todayK(), -i)]; if (d && d.steps) { n++; sum += d.steps; } }
  const avg = n ? Math.round(sum / n) : 0;
  const set = {}; walks.forEach(w => { set[w.date] = Math.max(set[w.date] || 0, w.km); });
  const b2b = Object.keys(set).some(dt => set[dt] >= 15 && set[addDays(dt, 1)] >= 15);
  const fbs = Object.keys(S.days).filter(x => S.days[x].fb).sort().slice(-4).map(x => S.days[x].fb);
  const painOk = fbs.length >= 2 && fbs.every(f => f.knee <= 3 && f.ankle <= 3);
  const chk = [
    [avg >= 8000, '近 30 天平均步數 ≥ 8000(目前 ' + avg + ')'],
    [longest >= 20, '單次長距離步行 ≥ 20 km(最長 ' + longest + ' km)'],
    [b2b, '連續兩天各走 ≥ 15 km'],
    [painOk, '最近 4 次訓練的膝蓋、腳踝痛感都 ≤ 3(至少要有 2 次記錄)']
  ];
  const ready = chk.filter(c => c[0]).length;
  let h = '<div class="card"><b>🗺 虛擬環島</b><div class="big">' + km.toFixed(1) + ' / ' + ROUTE_TOTAL + ' km</div>' + bar(km / ROUTE_TOTAL * 100) +
    '<div class="muted">' + (nx ? '下一站 ' + nx.n + ',還要走約 ' + Math.max(0, nx.km - km).toFixed(1) + ' km' : '環島完成!') + '</div>' +
    '<p class="muted">里程 = 累積步數 × 步幅。每天記錄的步數都會自動累計,不用另外輸入。路線里程是概估,和實際走的路線會有差異。</p>' +
    '<div class="inrow"><input id="stride" type="number" inputmode="decimal" value="' + (S.stride || 72) + '"><span class="muted">步幅(公分)</span><button class="btn sm" onclick="A.stride()">更新</button></div></div>';
  h += '<div class="card"><b>站點與獎勵</b>' + ROUTE.map((p, i) => '<div class="rt"><span>' + (km >= p.km ? '✅' : '🔒') + ' ' + p.n + '</span><span class="muted">' + p.km + ' km' + (i && p.r ? ' · ' + rewardText(p.r) : '') + '</span></div>').join('') + '</div>';
  h += '<div class="card"><b>🥾 實際環島準備度 ' + ready + ' / 4</b>' + chk.map(c => '<div class="rt"><span>' + (c[0] ? '✅' : '⬜') + ' ' + c[1] + '</span></div>').join('') +
    '<p class="muted">這是自我檢查用的參考,不是醫療判斷。出發前建議做一次健康檢查,並先把鞋子穿合腳。距離每次增加不要超過 10~20%,腳踝或膝蓋不舒服就休息。</p></div>';
  h += '<div class="card"><b>➕ 記錄長距離步行</b><p class="muted">單次走到 10 / 15 / 20 / 25 / 30 公里各有一次獎勵。距離已經包含在當天步數裡,所以不會重複累計環島里程。</p>' +
    '<div class="inrow"><input id="wkm" type="number" step="0.1" inputmode="decimal" placeholder="距離 km"><input id="wmin" type="number" inputmode="numeric" placeholder="時間(分鐘,選填)"></div><button class="btn" onclick="A.addWalk()">記錄(' + UI.date.slice(5) + ')</button>' +
    walks.slice(-5).reverse().map(w => '<div class="rt"><span>' + w.date.slice(5) + ' · ' + w.km + ' km' + (w.min ? ' · ' + w.min + ' 分' : '') + '</span><span class="tag" onclick="A.delWalk(' + w.id + ')">刪除</span></div>').join('') + '</div>';
  return h;
}
// ===== 連續天數 =====
function streak() {
  let n = 0, k = todayK(); const dt = S.days[k]; if (!(dt && dt.e > 0)) k = addDays(k, -1);
  for (let i = 0; i < 500; i++) {
    if (k < S.start) break; const d = S.days[k], w = pd(k).getDay();
    if (d && d.e > 0) n++; else if (d && d.excused) { } else if (w === 0 || w === 6) { } else break;
    k = addDays(k, -1);
  }
  return n;
}
function itemHist(id) {
  const L = (S.logs[id] || []).slice(-5).reverse(); if (!L.length) return '';
  return '<h4>我的最近記錄</h4><ul>' + L.map(l => '<li>' + l.date.slice(5) + ':' + (l.w != null ? l.w + ' kg × ' : '') + (l.r != null ? l.r : '-') + '</li>').join('') + '</ul>';
}
// ===== 成就 =====
function achStats() {
  let sess = 0, swimN = 0, swimM = 0, good = 0, st10 = 0;
  for (const k in S.days) { const d = S.days[k]; if (d.workoutDone) sess++; if (d.swim) { swimN++; swimM += d.swimM || 0; } ['lunch', 'dinner', 'snack'].forEach(m => { if (d.diet && d.diet[m] === 'good') good++; }); if ((d.steps || 0) >= 10000) st10++; }
  const lb = latestBody(), first = S.body[0];
  return { sess, swimN, swimM, good, st10, ew: effectiveWeeks(), col: Object.keys(S.col).length, km: routeKm(), longest: (S.walks || []).reduce((m, w) => Math.max(m, w.km), 0), loss: first.w - lb.w, goalHit: lb.w <= S.goal.w };
}
const ACH = [
  ['first', '🏁', '第一次訓練', '完成第一次重訓', s => s.sess >= 1, 30], ['s10', '💪', '訓練 10 次', '累計完成 10 次訓練', s => s.sess >= 10, 80], ['s25', '💪', '訓練 25 次', '累計完成 25 次訓練', s => s.sess >= 25, 150], ['s50', '🏋️', '訓練 50 次', '累計完成 50 次訓練', s => s.sess >= 50, 300],
  ['w1', '📅', '穩定一週', '一週訓練 2 次以上', s => s.ew >= 1, 50], ['w4', '🗓', '穩定四週', '累積 4 個穩定週', s => s.ew >= 4, 150], ['w12', '🗓', '穩定十二週', '累積 12 個穩定週', s => s.ew >= 12, 400],
  ['st1', '👟', '一萬步', '單日走滿 10000 步', s => s.st10 >= 1, 30], ['st10', '👟', '十天破萬步', '累計 10 天走滿 10000 步', s => s.st10 >= 10, 100],
  ['sw1', '🏊', '第一次游泳', '完成一次游泳記錄', s => s.swimN >= 1, 30], ['sw5k', '🏊', '游泳 5 公里', '游泳累計 5000 公尺', s => s.swimM >= 5000, 150],
  ['h1', '🥚', '第一次孵化', '孵出第一個生物', s => s.col >= 1, 30], ['c10', '📖', '圖鑑 10 種', '收集 10 種動植物', s => s.col >= 10, 100], ['c25', '📖', '圖鑑 25 種', '收集 25 種動植物', s => s.col >= 25, 300], ['call', '🏆', '圖鑑全收集', '收集所有動植物', s => s.col >= SPECIES.length, 800],
  ['k100', '🗺', '環島 100 公里', '虛擬環島累積 100 公里', s => s.km >= 100, 60], ['k500', '🗺', '環島 500 公里', '虛擬環島累積 500 公里', s => s.km >= 500, 200], ['kall', '🗺', '環島完成', '走完虛擬環島', s => s.km >= ROUTE_TOTAL, 500], ['wk20', '🥾', '單次 20 公里', '單次長距離步行 20 公里', s => s.longest >= 20, 100],
  ['l2', '⚖️', '減 2 公斤', '體重比第一筆少 2 公斤', s => s.loss >= 2, 80], ['l5', '⚖️', '減 5 公斤', '體重比第一筆少 5 公斤', s => s.loss >= 5, 200], ['l10', '⚖️', '減 10 公斤', '體重比第一筆少 10 公斤', s => s.loss >= 10, 400], ['goal', '🎯', '達成目標體重', '體重達到長期目標', s => s.goalHit, 800],
  ['g20', '🥗', '20 餐健康餐', '累計 20 餐標記為健康', s => s.good >= 20, 80], ['g100', '🥗', '100 餐健康餐', '累計 100 餐標記為健康', s => s.good >= 100, 300]
].map(a => ({ id: a[0], e: a[1], n: a[2], d: a[3], ok: a[4], c: a[5] }));
function checkAch() {
  const s = achStats(), got = []; ACH.forEach(a => { if (!S.weekly['ach_' + a.id] && a.ok(s)) { S.weekly['ach_' + a.id] = 1; S.coins += a.c; got.push(a); } });
  if (got.length) { save(); toast('🏆 解鎖成就:' + got.map(a => a.n).join('、') + ' +' + got.reduce((n, a) => n + a.c, 0) + '🪙'); }
}
function vAch() {
  const done = ACH.filter(a => S.weekly['ach_' + a.id]).length;
  return '<p class="muted">已解鎖 ' + done + ' / ' + ACH.length + '。成就達成時自動領取金幣。</p>' + ACH.map(a => { const ok = S.weekly['ach_' + a.id]; return '<div class="card row ' + (ok ? 'done' : '') + '"><div><b>' + (ok ? a.e : '🔒') + ' ' + a.n + '</b><div class="muted">' + a.d + '</div></div><span class="rw">' + (ok ? '✅' : '+' + a.c + '🪙') + '</span></div>'; }).join('');
}
// ===== 歷史記錄(3 天以前只能查看、刪除) =====
function compactOld() {
  const lim = addDays(todayK(), -3); let ch = false;
  for (const k in S.days) {
    if (k >= lim) continue; const d = S.days[k];
    if (d.ex) { d.exn = Object.keys(d.ex).filter(i => d.ex[i] && d.ex[i].done).length; delete d.ex; ch = true; }
    if (d.drinks || d.xcc || d.xkcal) { d.dr = drinkTotals(d); delete d.drinks; delete d.xcc; delete d.xkcal; ch = true; }
  }
  if (ch) save();
}
function wipeDay(k) {
  const d = S.days[k]; if (!d) return false;
  S.energy = Math.max(0, S.energy - (d.e || 0)); S.coins = Math.max(0, S.coins - (d.c || 0));
  delete S.days[k]; for (const id in S.logs) S.logs[id] = S.logs[id].filter(l => l.date !== k);
  S.walks = (S.walks || []).filter(w => w.date !== k); return true;
}
function dayRow(k) {
  const d = S.days[k], T = histType(k), M = { good: '😀', ok: '😐', bad: '😬' };
  const meals = ['lunch', 'dinner', 'snack'].map(m => M[(d.diet || {})[m]] || '').join('');
  return '<div class="rt" onclick="A.hday(\'' + k + '\')"><span>' + k.slice(5) + ' 週' + WD[pd(k).getDay()] + ' ' + T.e + (d.workoutDone ? '🏋️' : '') + (d.swim ? '🏊' : '') + (d.note ? '📝' : '') + '</span><span class="muted">' + (d.sleep != null ? '😴' + d.sleep + 'h ' : '') + (d.steps || 0) + ' 步 ' + meals + '</span></div>';
}
function vHist() {
  const keys = Object.keys(S.days).filter(k => { const d = S.days[k]; return d.e || d.steps || d.workoutDone || d.swim || d.sleep != null || d.note || Object.keys(d.diet || {}).length; }).sort().reverse();
  const n = UI.hn || 30;
  return '<p class="muted">共 ' + keys.length + ' 天有記錄。最近 3 天可以修改,更早的只能查看或刪除。點一天看詳細內容。</p><div class="card">' +
    (keys.slice(0, n).map(dayRow).join('') || '<div class="muted">還沒有記錄</div>') + '</div>' + (keys.length > n ? '<button class="btn ghost" onclick="A.more()">載入更多</button>' : '');
}
function weekStrip(k) {
  const m = monday(k), w = weekStats(m);
  const dots = [0, 1, 2, 3, 4, 5, 6].map(i => { const kk = addDays(m, i), d = S.days[kk]; return '<div class="wd ' + (d && d.e > 0 ? 'on' : '') + (kk === todayK() ? ' now' : '') + '"><span>' + (d && d.workoutDone ? '🏋️' : (d && d.e > 0 ? '✔' : '')) + '</span><small>' + WD[pd(kk).getDay()] + '</small></div>'; }).join('');
  return '<div class="card"><b>📆 本週進度</b><div class="week">' + dots + '</div><div class="muted">訓練 ' + w.s + ' / 3 次 · 平均步數 ' + w.avg + ' · 本週賺 ' + w.e + ' ⚡</div>' + bar(Math.min(100, w.s / 3 * 100)) + '</div>';
}
function daysSinceWorkout(k) {
  const last = Object.keys(S.days).filter(x => x < k && S.days[x].workoutDone).sort().pop();
  return last ? Math.round((pd(k) - pd(last)) / 864e5) : 0;
}
function metaHtml(x) {
  const m = EXMETA[dayType(UI.date) + ':' + x.id]; if (!m) return '';
  return '<div class="muted">🎯 ' + m.m + '</div><div class="muted">⚖️ 起始參考:' + m.w + '</div>';
}
function vToday() {
  const k = UI.date, d = day(k), t = dayType(k), T = TYPES[t];
  let h = dateChips();
  const lvl = healthLevel(), m = missedWorkdays();
  if (lvl === 2) h += '<div class="warnbox">🥀 已經 ' + m + ' 個平日沒有運動,花園裡的蛋冷掉了、樹枯萎了。到「花園」用能量就能救回來,圖鑑裡的收藏不會消失。</div>';
  else if (lvl === 1) h += '<div class="warnbox">🍂 已經 ' + m + ' 個平日沒打卡,樹葉開始變黃。今天完成任何一項就會恢復。</div>';
  if (!S.lastBackup || (Date.now() - S.lastBackup) > 14 * 864e5) h += '<div class="tipbox">💾 已超過 14 天沒有備份了。到「我的 → 設定」匯出備份,換手機或清除資料時才不會遺失。</div>';
  h += '<div class="hero"><div class="big">' + T.e + ' ' + (k === todayK() ? '今天' : k) + ' · ' + T.n + '</div><div class="muted">' + T.d + '</div><div class="muted">目前階段:' + PHASE_NAME[phase()] + (streak() ? ' · 🔥 連續 ' + streak() + ' 天' : '') + '</div></div>';
  h += weekStrip(k) + tripLine();
  if (d.excused) h += '<div class="tipbox">🛌 這天已使用免死牌,不會被計入中斷。</div>';
  if (!d.sess) h += '<div class="card"><b>今天練什麼?</b><div class="muted">哪一天都可以練,★ 是照 A、B 輪替的建議,想換就換。</div><div class="chips">' + ['F1', 'F2', 'A', 'B', 'C'].map(c => '<span class="chip ' + (t === c ? 'on' : '') + '" onclick="A.ov(\'' + c + '\')">' + TYPES[c].n + (suggestedType(k) === c ? ' ★' : '') + '</span>').join('') + '</div>' + (daysSinceWorkout(k) >= 14 ? '<div class="tipbox">距離上次訓練 ' + daysSinceWorkout(k) + ' 天了,版本自己挑,第一次重量放輕一點。</div>' : '') + '</div>';

  if (T.sess) {
    const P = SESS[t]; const done = d.sess;
    const cnt = P.ex.filter(x => d.ex && d.ex[x.id] && d.ex[x.id].done).length;
    h += task('🏋️', T.n + '訓練', '共 ' + P.ex.length + ' 項,已完成 ' + cnt + ' 項', '+' + T.e1 + '⚡ +' + T.c1 + '🪙', done,
      '<button class="btn" onclick="A.openSession()">' + (done ? '再看一次課表' : '開始訓練 →') + '</button>');
  }
  // 步數
  const st = d.steps || 0;
  h += task('👟', '步數', '6000 / 8000 / 10000 三階段獎勵', '最多 +15⚡ +5🪙', st >= 10000,
    '<div class="inrow"><input type="number" inputmode="numeric" id="steps" placeholder="今天走了幾步" value="' + (st || '') + '"><button class="btn sm" onclick="A.steps()">記錄</button></div>' + bar(st / 100) +
    '<div class="muted">' + st + ' / 10000 步' + (st >= 6000 ? ' · 已達 6000' : '') + (st >= 8000 ? ' · 已達 8000' : '') + '</div>');
  // 飲食
  const meals = [['lunch', '午餐'], ['dinner', '晚餐'], ['snack', '消夜']];
  const opts = [['good', '😀 健康'], ['ok', '😐 普通'], ['bad', '😬 重口味'], ['none', '— 沒吃']];
  let dh = meals.map(mm => '<div class="meal"><span>' + mm[1] + '</span><div class="seg">' + opts.map(o => '<span class="' + (d.diet[mm[0]] === o[0] ? 'on' : '') + '" onclick="A.meal(\'' + mm[0] + '\',\'' + o[0] + '\')">' + o[1] + '</span>').join('') + '</div></div>').join('');
  dh += '<div class="inrow"><label class="ck"><input type="checkbox" ' + (d.protein ? 'checked' : '') + ' onchange="A.flag(\'protein\',this.checked,3,0,\'蛋白質\')"> 蛋白質有吃夠(每餐一個手掌)</label></div>' +
    drinkHtml(d, k, t);
  dh += '<div class="muted">🌙 想吃消夜的話:' + SNACKS.slice(0, 3).join('、') + ' 等,份量小一點就好。</div>';
  const dietDone = d.diet.lunch && d.diet.dinner;
  h += task('🍱', '飲食打卡', '健康餐 +4⚡、普通 +1⚡;午晚餐都記錄 +5🪙', '', dietDone && d.claimed.dietday, dh);
  // 伸展 / 游泳 / 周末活動
  h += task('🧘', '伸展 5 分鐘', '大腿前後側、小腿、胸、背,每個約 30 秒', '+3⚡', d.stretch,
    d.stretch ? '' : '<button class="btn sm" onclick="A.flag(\'stretch\',true,3,0,\'伸展\')">完成了</button>');
  h += task('🏊', '游泳(選配)', '中午前去,二、四、五比較有空;10 分鐘或 200 公尺以上算一次,500 / 1000 公尺有額外獎勵', '+25⚡ +15🪙', d.swim,
    (d.swim ? '<div class="muted">今天:' + (d.swimM || 0) + ' 公尺 / ' + (d.swimMin || 0) + ' 分鐘</div>' : '') +
    '<div class="inrow"><input type="number" id="swm" inputmode="numeric" placeholder="距離(公尺)" value="' + (d.swimM || '') + '"><input type="number" id="swt" inputmode="numeric" placeholder="時間(分鐘)" value="' + (d.swimMin || '') + '"><button class="btn sm" onclick="A.swim()">記錄</button></div>');
  if (pd(k).getDay() % 6 === 0) h += task('☀️', '放鬆日活動', '散步、爬山、騎車等任何有動 20 分鐘以上', '+20⚡ +10🪙', d.activity,
    d.activity ? '' : '<button class="btn sm" onclick="A.flag(\'activity\',true,20,10,\'活動\')">有動!</button>');
  // 每日小記(睡眠、備註;不給獎勵,純記錄)
  h += '<div class="card"><b>📝 今日小記</b><div class="muted">昨晚睡幾小時、今天身體感覺、動作心得(例如「深蹲膝蓋內夾」)。只做記錄,沒有獎勵。</div>' +
    '<div class="inrow"><input type="number" id="slp" inputmode="decimal" step="0.5" placeholder="睡眠時數(小時)" value="' + (d.sleep != null ? d.sleep : '') + '"></div>' +
    '<textarea id="note" maxlength="300" placeholder="備註(選填,最多 300 字)">' + esc(d.note || '') + '</textarea>' +
    '<button class="btn sm" onclick="A.note()">儲存小記</button></div>';
  // 免死牌
  const left = 2 - excusesThisWeek();
  if (!d.excused) h += '<div class="card"><div class="muted">身體不舒服或臨時加班?可以用免死牌,這天不算中斷(本週剩 ' + left + ' 張)。</div><button class="btn ghost sm" ' + (left <= 0 ? 'disabled' : '') + ' onclick="A.excuse()">使用免死牌</button></div>';
  if (S.days[k] && (S.days[k].e || S.days[k].c || S.days[k].steps || S.days[k].ex)) h += '<div class="card"><div class="muted">這天的記錄輸入錯了或只是測試?可以整天清除,並扣回這天獲得的能量和金幣。</div><button class="btn danger sm" onclick="A.resetDay()">清除這天的記錄</button></div>';
  return h;
}

// ===== 課表頁 =====
function suggest(x) {
  const it = ITEMS[x.id];
  const p = S.plan && S.plan[planKey(dayType(UI.date), x.id)]; const L = (S.logs[x.id] || []).filter(l => l.date !== UI.date); const last = L[L.length - 1];
  if (!last) return '首次練習:選一個「能輕鬆做 ' + x.reps[1] + ' ' + (x.unit || '下') + '」的重量,寧輕勿重。';
  const fb = (S.days[last.date] && S.days[last.date].fb) || {};
  const prev = L[L.length - 2]; const fbp = prev && S.days[prev.date] && S.days[prev.date].fb || {};
  if (x.unit === '秒') return last.r >= x.reps[1] ? '上次撐到 ' + last.r + ' 秒 → 今天試著再多 5 秒。' : '上次 ' + last.r + ' 秒 → 今天目標 ' + x.reps[1] + ' 秒。';
  if (it.knee && fb.knee >= 4 && fbp.knee >= 4 && last.w) return '⚠️ 膝蓋連續兩次痛感偏高 → 建議降到 ' + (Math.round(last.w * 0.9 * 2) / 2) + 'kg,並縮小動作幅度;若持續請找復健科或骨科檢查。';
  if (p && p.heavier && !(it.knee && fb.knee >= 4)) return last.w ? '💪 你選了加重量 → 上次 ' + last.w + 'kg,今天試 ' + (last.w + (it.muscle === '下肢' ? 5 : 2.5)) + 'kg。' : '💪 你選了加重量 → 今天加一級,並記下重量。';
  if (!last.w) return '上次沒有記錄重量,今天記一下吧。';
  if (it.knee && fb.knee >= 4) return '上次膝蓋有點痛 → 維持 ' + last.w + 'kg,不要加重,注意膝蓋與腳尖同方向。';
  const inc = it.muscle === '下肢' ? 5 : 2.5;
  if (last.r >= x.reps[1] && (fb.rpe || 5) <= 8) return '上次 ' + last.w + 'kg × ' + last.r + ' → 今天可以試 ' + (last.w + inc) + 'kg。';
  return '上次 ' + last.w + 'kg × ' + last.r + ' → 維持重量,目標每組都做到 ' + x.reps[1] + ' 下。';
}
function exRow(x, ph) {
  const it = ITEMS[x.id]; const d = day(UI.date); const e = (d.ex && d.ex[x.id]) || {};
  if (x.cardio) return '<div class="card ex ' + (e.done ? 'done' : '') + '"><div class="row"><div onclick="A.item(\'' + x.id + '\')"><b>' + it.name + '</b> <span class="tag">ⓘ</span></div><b>' + x.min + ' 分鐘輕鬆走</b></div><button class="btn sm" onclick="A.togEx(\'' + x.id + '\')">' + (e.done ? '已完成 ✔' : '完成') + '</button></div>';
  const timed = x.unit === '秒';
  return '<div class="card ex ' + (e.done ? 'done' : '') + '"><div class="row"><div onclick="A.item(\'' + x.id + '\')"><b>' + it.name + '</b> <span class="tag">ⓘ 教學</span></div><b>' + setCount(dayType(UI.date), x, ph) + ' 組 × ' + x.reps[0] + '~' + x.reps[1] + ' ' + (x.unit || '下') + '</b></div>' +
    metaHtml(x) + (extraSets(dayType(UI.date), x.id) ? '<div class="muted">已加 ' + extraSets(dayType(UI.date), x.id) + ' 組 · <span class="tag" onclick="A.lessSet(\'' + x.id + '\')">減 1 組</span></div>' : '') + '<div class="sug">' + suggest(x) + '</div><div class="inrow">' +
    (timed ? '' : '<input type="number" inputmode="decimal" step="0.5" placeholder="重量 kg" value="' + (e.w != null ? e.w : '') + '" onchange="A.setEx(\'' + x.id + '\',\'w\',this.value)">') +
    '<input type="number" inputmode="numeric" placeholder="每組最少做幾' + (timed ? '秒' : '下') + '" value="' + (e.r != null ? e.r : '') + '" onchange="A.setEx(\'' + x.id + '\',\'r\',this.value)">' +
    '<button class="btn sm" onclick="A.togEx(\'' + x.id + '\')">' + (e.done ? '已完成 ✔' : '完成') + '</button></div></div>';
}
function vSession() {
  const k = UI.date, t = dayType(k), T = TYPES[t], P = SESS[t], ph = phase();
  return '<div class="back" onclick="A.back()">← 回到今日</div><h2>' + T.e + ' ' + T.n + '</h2><p class="muted">階段:' + PHASE_NAME[ph] + ' · 每組休息 90~120 秒 · 全程不超過 1 小時</p>' +
    '<div class="tipbox">🎯 ' + FOCUS[t] + '</div><div class="tipbox">🔥 熱身:' + P.warm + '</div>' + P.ex.map(x => exRow(x, ph)).join('') +
    '<div class="row"><button class="btn ghost" onclick="A.rest(90)">⏱ 休息 90 秒</button><button class="btn" onclick="A.finish()">完成訓練 ✔</button></div>' +
    '<p class="muted">痛感規則:膝蓋或腳踝痛感超過 3 分就停止該動作,不要硬撐。</p>';
}

// ===== 花園 =====
function itemCard(x, kind) {
  const isEgg = kind === 'egg'; const need = x.need; const p = x.inv / need * 100; const left = Math.max(0, S.energy);
  const icon = x.wilted ? (isEgg ? '🥶' : '🥀') : (isEgg ? '🥚' : (p >= 60 ? '🌳' : p >= 25 ? '🌿' : '🌱'));
  let btns;
  if (x.wilted) btns = '<button class="btn sm" onclick="A.revive(\'' + kind + '\',' + x.id + ')">花 20⚡ ' + (isEgg ? '暖回來' : '救活') + '</button>';
  else btns = '<button class="btn sm" ' + (left < 10 ? 'disabled' : '') + ' onclick="A.feed(\'' + kind + '\',' + x.id + ',10)">+10⚡</button><button class="btn sm" ' + (left < 50 ? 'disabled' : '') + ' onclick="A.feed(\'' + kind + '\',' + x.id + ',50)">+50⚡</button><button class="btn sm" ' + (left < 1 ? 'disabled' : '') + ' onclick="A.feed(\'' + kind + '\',' + x.id + ',-1)">全部</button>';
  return '<div class="card gi"><div class="gico">' + icon + '</div><div class="gb"><b style="color:' + RAR_COLOR[x.r] + '">' + RAR[x.r] + (isEgg ? '蛋' : '樹苗') + '</b>' + (healthLevel() === 1 && !x.wilted ? ' 🍂' : '') + bar(p) + '<div class="muted">' + x.inv + ' / ' + need + ' ⚡' + (x.wilted ? ' · ' + (isEgg ? '蛋冷掉了' : '枯萎了') : '') + '</div><div class="inrow">' + btns + '</div></div></div>';
}
function vGarden() {
  const G = S.garden; const ew = effectiveWeeks();
  let h = '<h2>🌱 花園</h2><p class="muted">運動賺的能量(⚡)用來孵蛋、種樹;金幣(🪙)用來買蛋和樹苗。穩定運動的週數越多,越稀有的蛋才會解鎖。</p>';
  h += '<h3>🥚 孵蛋(' + G.eggs.length + '/' + G.slots.egg + ' 格)</h3>' + (G.eggs.map(x => itemCard(x, 'egg')).join('') || '<div class="card muted">空的,到下面的商店買一顆蛋吧。</div>');
  h += '<h3>🌲 種樹(' + G.trees.length + '/' + G.slots.tree + ' 格)</h3>' + (G.trees.map(x => itemCard(x, 'tree')).join('') || '<div class="card muted">空的,到下面的商店買一株樹苗吧。</div>');
  h += '<h3>🛒 商店</h3><p class="muted">目前累積 ' + ew + ' 個穩定週(每週訓練至少 2 次算一週)</p>';
  for (let r = 0; r < 5; r++) {
    const lock = ew < UNLOCK_WEEKS[r];
    h += '<div class="card shop ' + (lock ? 'lock' : '') + '"><b style="color:' + RAR_COLOR[r] + '">' + RAR[r] + '</b>' + (lock ? '<div class="muted">🔒 需要累積 ' + UNLOCK_WEEKS[r] + ' 個穩定週(還差 ' + (UNLOCK_WEEKS[r] - ew) + ' 週)</div>' : '<div class="inrow"><button class="btn sm" onclick="A.buy(\'egg\',' + r + ')">🥚 蛋 ' + EGG_COST[r] + '🪙 · 需 ' + EGG_NEED[r] + '⚡</button><button class="btn sm" onclick="A.buy(\'tree\',' + r + ')">🌱 樹苗 ' + TREE_COST[r] + '🪙 · 需 ' + TREE_NEED[r] + '⚡</button></div>') + '</div>';
  }
  const ec = 150 * (G.slots.egg - 1), tc = 150 * (G.slots.tree - 1);
  h += '<h3>🏡 擴充格子</h3><div class="inrow">' + (G.slots.egg < 5 ? '<button class="btn sm" onclick="A.slot(\'egg\')">蛋格 +1(' + ec + '🪙)</button>' : '') + (G.slots.tree < 5 ? '<button class="btn sm" onclick="A.slot(\'tree\')">樹格 +1(' + tc + '🪙)</button>' : '') + '</div>';
  return h;
}

// ===== 圖鑑 =====
function vCol() {
  const f = UI.colf; const list = SPECIES.filter(s => f === 'all' || s.t === f);
  const own = SPECIES.filter(s => S.col[s.id]).length;
  let h = '<h2>📖 圖鑑 <small>' + own + ' / ' + SPECIES.length + '</small></h2>' + bar(own / SPECIES.length * 100);
  h += '<div class="chips">' + [['all', '全部'], ['a', '🐾 動物'], ['p', '🌿 植物']].map(c => '<span class="chip ' + (f === c[0] ? 'on' : '') + '" onclick="A.colf(\'' + c[0] + '\')">' + c[1] + '</span>').join('') + '</div>';
  for (let r = 4; r >= 0; r--) {
    const g = list.filter(s => s.r === r); if (!g.length) continue;
    h += '<h4 style="color:' + RAR_COLOR[r] + '">' + RAR[r] + ' ' + g.filter(s => S.col[s.id]).length + '/' + g.length + '</h4><div class="grid">' +
      g.map(s => S.col[s.id] ? '<div class="sp" onclick="A.sp(\'' + s.id + '\')"><div class="em">' + s.em + '</div><div>' + s.name + '</div>' + (S.col[s.id] > 1 ? '<small>×' + S.col[s.id] + '</small>' : '') + '</div>' : '<div class="sp unk"><div class="em">❔</div><div>???</div></div>').join('') + '</div>';
  }
  return h;
}

// ===== 器材 =====
function vGear() {
  let h = '<h2>🏋️ 器材與動作</h2><div class="chips"><span class="chip ' + (UI.gearTab === 'lib' ? 'on' : '') + '" onclick="A.gtab(\'lib\')">動作圖鑑</span><span class="chip ' + (UI.gearTab === 'mine' ? 'on' : '') + '" onclick="A.gtab(\'mine\')">我的健身房</span></div>';
  if (UI.gid) return '<div class="back" onclick="A.gid(null)">← 返回</div>' + itemHtml(UI.gid);
  if (UI.gearTab === 'mine') {
    h += '<div class="card"><b>➕ 加入我的器材</b><p class="muted">在健身房拍下器材,取個名字存起來。不確定怎麼用的話,把照片傳給 Claude 詢問,再把使用方式記在備註。</p>' +
      '<input id="gname" placeholder="器材名稱(例如:靠窗那台下拉機)"><input id="gnote" placeholder="備註(使用心得、座位高度等)"><select id="glink"><option value="">對應的動作(選填)</option>' + Object.keys(ITEMS).map(id => '<option value="' + id + '">' + ITEMS[id].name + '</option>').join('') + '</select><input type="file" id="gphoto" accept="image/*" capture="environment"><button class="btn" onclick="A.addGear()">儲存</button></div>';
    h += S.gear.map(g => '<div class="card gearc">' + (g.photo ? '<img data-ph="' + g.id + '" alt="">' : '') + '<div><b>' + esc(g.name) + '</b><div class="muted">' + esc(g.note) + '</div>' + (g.link ? '<span class="tag" onclick="A.gid(\'' + g.link + '\')">看「' + ITEMS[g.link].name + '」教學 →</span>' : '') + '<br><span class="tag" onclick="A.delGear(' + g.id + ')">刪除</span></div></div>').join('') || '<p class="muted">還沒有加入器材。</p>';
    return h;
  }
  h += '<input id="gq" placeholder="搜尋名稱,例如:腿推、下拉" value="' + esc(UI.gq) + '" oninput="A.gq(this.value)">';
  h += '<div class="chips">' + ['全部', '下肢', '胸背肩', '核心', '有氧'].map(c => '<span class="chip ' + (UI.gf === c ? 'on' : '') + '" onclick="A.gf(\'' + c + '\')">' + c + '</span>').join('') + '</div><div id="glist">' + gearList() + '</div>';
  return h;
}
function gearList() {
  const q = UI.gq.trim().toLowerCase();
  return Object.keys(ITEMS).filter(id => { const it = ITEMS[id]; return (UI.gf === '全部' || it.muscle === UI.gf) && (!q || (it.name + it.en + (it.alias || '')).toLowerCase().includes(q)); })
    .map(id => { const it = ITEMS[id]; return '<div class="card" onclick="A.gid(\'' + id + '\')"><b>' + it.name + '</b> <span class="tag">' + it.kind + '</span><div class="muted">' + it.en + ' · ' + it.muscle + (it.knee ? ' · 🦵 注意膝蓋' : '') + '</div></div>'; }).join('') || '<p class="muted">找不到,可以換個關鍵字,或把照片傳給 Claude 辨識。</p>';
}

// ===== 我的 =====
function latestBody() { return S.body[S.body.length - 1]; }
function chart() {
  const b = S.body; if (b.length < 2) return '<p class="muted">至少要有 2 筆記錄才會畫出趨勢圖。</p>';
  const ws = b.map(x => x.w), mn = Math.min(...ws, S.goal.w) - 2, mx = Math.max(...ws) + 2;
  const X = i => 20 + i * (260 / (b.length - 1)), Y = v => 10 + (mx - v) / (mx - mn) * 100;
  return '<svg viewBox="0 0 300 130" class="chart"><line x1="20" x2="280" y1="' + Y(S.goal.w) + '" y2="' + Y(S.goal.w) + '" stroke="#d98a00" stroke-dasharray="4"/><polyline fill="none" stroke="#2f8f5b" stroke-width="2.5" points="' + b.map((x, i) => X(i) + ',' + Y(x.w)).join(' ') + '"/>' + b.map((x, i) => '<circle cx="' + X(i) + '" cy="' + Y(x.w) + '" r="3" fill="#2f8f5b"/><text x="' + X(i) + '" y="' + (Y(x.w) - 6) + '" font-size="8" text-anchor="middle">' + x.w + '</text>').join('') + '<text x="282" y="' + (Y(S.goal.w) + 3) + '" font-size="8" fill="#d98a00">目標</text></svg>';
}
function vGoal() {
  const lb = latestBody(), g = S.goal, first = S.body[0], t = todayK();
  const left = Math.max(0, lb.w - g.w), days = Math.max(1, (pd(g.date) - pd(t)) / 864e5), per = left / days * 7;
  const prog = first.w > g.w ? Math.max(0, Math.min(100, (first.w - lb.w) / (first.w - g.w) * 100)) : 100;
  const now = pd(t), mEnd = dk(new Date(now.getFullYear(), now.getMonth() + 1, 0)), mStart = dk(new Date(now.getFullYear(), now.getMonth(), 1));
  const frac = Math.max(0, Math.min(1, (pd(mEnd) - pd(first.date)) / Math.max(1, (pd(g.date) - pd(first.date)))));
  const mt = Math.max(g.w, first.w - (first.w - g.w) * frac).toFixed(1);
  let sess = 0, stepsN = 0, stepsSum = 0, swN = 0, swM = 0;
  for (let k = mStart; k <= mEnd; k = addDays(k, 1)) { const d = S.days[k]; if (d) { if (d.swim) { swN++; swM += d.swimM || 0; } if (d.workoutDone) sess++; if (d.steps) { stepsN++; stepsSum += d.steps; } } }
  const avg = stepsN ? Math.round(stepsSum / stepsN) : 0; const mo = now.getMonth() + 1;
  const stage = (now.getFullYear() === 2026 || mo <= 3) ? '建立習慣:每週練 3 次、步數平均 8000 以上' : mo <= 7 ? '增加耐力:每月安排一次 10~15 公里的長距離步行' : '環島準備:每月 2 次 15~20 公里步行,穿同一雙鞋練習';
  return '<div class="card"><b>🎯 長期目標</b><div class="big">' + g.date.slice(0, 7) + ' 後約 ' + g.w + ' kg</div><div class="muted">目前 ' + lb.w + ' kg(' + lb.date + '),還差 ' + left.toFixed(1) + ' kg,平均每週約 ' + per.toFixed(2) + ' kg</div>' + bar(prog) + '<div class="muted">目標:有良好體能,10 月後可徒步環島</div></div>' +
    '<div class="card"><b>📅 本月中期目標</b><ul><li>月底體重約 ' + mt + ' kg(只當參考,每天體重會上下波動)</li><li>訓練 ' + sess + ' / 10 次</li><li>平均步數 ' + avg + ' / 8000</li><li>游泳 ' + swN + ' 次、共 ' + swM + ' 公尺</li><li>階段重點:' + stage + '</li></ul></div>' +
    '<div class="card"><b>📈 體重趨勢</b>' + chart() + '</div>';
}
function weekStats(mk) {
  let s = 0, st = 0, sn = 0, good = 0, e = 0, sw = 0, swn = 0;
  for (let i = 0; i < 7; i++) { const d = S.days[addDays(mk, i)]; if (!d) continue; if (d.workoutDone) s++; if (d.swim) { swn++; sw += d.swimM || 0; } if (d.steps) { st += d.steps; sn++; } ['lunch', 'dinner', 'snack'].forEach(m => { if (d.diet && d.diet[m] === 'good') good++; }); e += d.e || 0; }
  return { s, avg: sn ? Math.round(st / sn) : 0, good, e, sw, swn };
}
function vReview() {
  const cur = monday(todayK()); const weeks = [addDays(cur, -7), cur]; let h = '';
  weeks.forEach((mk, i) => {
    const w = weekStats(mk), claimed = S.weekly['chest_' + mk];
    h += '<div class="card"><b>' + (i ? '本週' : '上週') + ' ' + mk.slice(5) + ' 起</b><ul><li>訓練 ' + w.s + ' 次(目標 3 次)</li><li>平均步數 ' + w.avg + '</li><li>健康餐 ' + w.good + ' 餐</li><li>游泳 ' + w.swn + ' 次、共 ' + w.sw + ' 公尺</li><li>賺到能量 ' + w.e + ' ⚡</li></ul>' +
      (claimed ? '<div class="muted">🎁 已領取週獎勵</div>' : w.s >= 2 ? '<button class="btn" onclick="A.chest(\'' + mk + '\')">🎁 領取週獎勵(' + (w.s >= 3 ? '+50🪙 +20⚡' : '+25🪙') + ')</button>' : '<div class="muted">本週訓練滿 2 次可領獎勵(3 次更多)</div>') + '</div>';
  });
  const ew = effectiveWeeks();
  h += '<h3>🏆 階段獎勵</h3><p class="muted">累積穩定週數:' + ew + '(每週訓練至少 2 次)</p>';
  PHASE_REWARDS.forEach((p, i) => { const got = S.weekly['ph' + i]; h += '<div class="card row"><div><b>' + p[2] + '</b><div class="muted">累積 ' + p[0] + ' 週 → 免費' + RAR[p[1]] + '蛋</div></div>' + (got ? '<span>✅</span>' : ew >= p[0] ? '<button class="btn sm" onclick="A.phaseGift(' + i + ')">領取</button>' : '<span class="muted">' + ew + '/' + p[0] + '</span>') + '</div>'; });
  return h;
}
const BODY_M = [['w', '體重', 'kg', 1], ['fat', '體脂率', '%', 1], ['fatkg', '脂肪重', 'kg', 1], ['musc', '骨骼肌', 'kg', 1], ['waist', '腰圍', 'cm', 1], ['whr', '腰臀比', '', 2], ['vlevel', '內臟脂肪程度', '', 0], ['varea', '內臟脂肪面積', 'cm²', 0]];
function vBody() {
  const b = S.body, last = b[b.length - 1], first = b[0];
  const f = (v, u) => v != null ? v + (u ? ' ' + u : '') : '-';
  const dl = (k, d) => { if (b.length < 2 || last[k] == null || first[k] == null) return ''; const x = +(last[k] - first[k]).toFixed(d); return ' <small>(' + (x > 0 ? '+' : '') + x + ')</small>'; };
  const rows = b.slice().reverse().map(x => '<tr><td>' + x.date.slice(2) + '</td>' + BODY_M.map(m => '<td>' + (x[m[0]] != null ? x[m[0]] : '-') + '</td>').join('') + '</tr>').join('');
  const inp = (id, ph, step) => '<input id="' + id + '" type="number" step="' + step + '" inputmode="decimal" placeholder="' + ph + '">';
  return '<div class="card"><b>最新數值 ' + last.date + '</b>' + BODY_M.map(m => '<div class="rt"><span>' + m[1] + '</span><span>' + f(last[m[0]], m[2]) + dl(m[0], m[3]) + '</span></div>').join('') + '<div class="muted">括號是和第一筆記錄相比的變化</div></div>' +
    '<div class="card"><b>➕ 新增身體記錄</b><p class="muted">建議每月一次,用同一台體脂機、同樣的時間。每月第一次記錄 +30⚡ +100🪙。同一天再儲存,有填的欄位會更新,沒填的保留原本的值。</p>' +
    inp('bw', '體重 kg', '0.1') + inp('bf', '體脂率 %(選填)', '0.1') + inp('bfk', '脂肪重 kg(選填)', '0.1') + inp('bm', '骨骼肌 kg(選填)', '0.1') + inp('bwa', '腰圍 cm(選填)', '0.1') + inp('bwhr', '腰臀比(選填,例如 0.95)', '0.01') + inp('bvl', '內臟脂肪程度(選填)', '1') + inp('bva', '內臟脂肪面積 cm²(選填)', '1') +
    '<button class="btn" onclick="A.addBody()">儲存</button></div>' +
    '<div class="card" style="overflow-x:auto"><table class="wide"><tr><th>日期</th><th>體重</th><th>體脂%</th><th>脂肪</th><th>肌肉</th><th>腰圍</th><th>腰臀比</th><th>內臟級</th><th>內臟面積</th></tr>' + rows + '</table></div>';
}
function vSet() {
  return '<div class="card"><b>💾 備份與換手機</b><p class="muted">資料存在這支手機的瀏覽器裡。換手機前先匯出備份檔,在新手機打開同一個網址後匯入即可。上次備份:' + (S.lastBackup ? new Date(S.lastBackup).toLocaleDateString() : '還沒有') + '</p><button class="btn" onclick="A.exp()">匯出備份檔</button><input type="file" id="imp" accept=".json,application/json" onchange="A.imp(this)"></div>' +
    '<div class="card"><b>🌗 外觀</b><div class="chips">' + [['auto', '跟隨手機'], ['light', '淺色'], ['dark', '深色']].map(c => '<span class="chip ' + ((S.theme || 'auto') === c[0] ? 'on' : '') + '" onclick="A.theme(\'' + c[0] + '\')">' + c[1] + '</span>').join('') + '</div><div class="muted">晚上 21:00 後運動時,深色比較不刺眼。</div></div>' +
    '<div class="card"><b>🎯 目標設定</b><div class="inrow"><input id="gw" type="number" step="0.5" value="' + S.goal.w + '"><input id="gd" type="date" value="' + S.goal.date + '"></div><button class="btn sm" onclick="A.setGoal()">更新長期目標</button></div>' +
    '<div class="card"><div class="muted">版本 ' + VERSION + ' · 記錄資料約 ' + Math.max(1, Math.round(JSON.stringify(S).length / 1024)) + ' KB</div><button class="btn ghost" onclick="A.update()">🔄 重新載入最新版(不會刪除記錄)</button><button class="btn ghost" id="inst" style="display:none" onclick="A.install()">📲 安裝到主畫面</button><button class="btn ghost" onclick="A.persist()">🔒 要求瀏覽器保留資料</button><button class="btn danger" onclick="A.reset()">清除全部資料</button></div>';
}
function vPlan() {
  const ph = phase();
  let h = '<p class="muted">目前階段:' + PHASE_NAME[ph] + '。重量是起始參考,每台器材配重不同,第一次請從輕的開始,找到「做完還剩 3~4 下力氣」的重量。</p>' +
    '<div class="card"><b>安排方式</b><div class="muted">不固定星期。有空就練,目標每週 3 次;全身 A、B 版輪替,下肢日、上肢日、輕量全身可隨時改選。</div></div>';
  ['F1', 'F2', 'A', 'B', 'C'].forEach(t => {
    const T = TYPES[t], P = SESS[t];
    h += '<div class="card"><b>' + T.e + ' ' + T.n + '</b><div class="muted">' + FOCUS[t] + '</div><div class="muted">🔥 熱身:' + P.warm + '</div>' +
      P.ex.map(x => { const it = ITEMS[x.id], m = EXMETA[t + ':' + x.id] || {}; return '<div class="plr" onclick="A.item(\'' + x.id + '\')"><b>' + it.name + '</b> · ' + (x.cardio ? x.min + ' 分鐘' : setCount(t, x, ph) + ' 組 × ' + x.reps[0] + '~' + x.reps[1] + ' ' + (x.unit || '下')) + '<div class="muted">🎯 ' + (m.m || '') + '<br>⚖️ ' + (m.w || '') + '</div></div>'; }).join('') + '</div>';
  });
  return h;
}
function vMe() {
  const tabs = [['goal', '目標'], ['plan', '課表'], ['trip', '環島'], ['review', '回顧'], ['ach', '成就'], ['hist', '歷史'], ['body', '身體'], ['set', '設定']];
  const body = UI.me === 'goal' ? vGoal() : UI.me === 'plan' ? vPlan() : UI.me === 'trip' ? vTrip() : UI.me === 'hist' ? vHist() : UI.me === 'ach' ? vAch() : UI.me === 'review' ? vReview() : UI.me === 'body' ? vBody() : vSet();
  return '<div class="chips tabs">' + tabs.map(t => '<span class="chip ' + (UI.me === t[0] ? 'on' : '') + '" onclick="A.me(\'' + t[0] + '\')">' + t[1] + '</span>').join('') + '</div>' + body;
}

// ===== 渲染 =====
function applyTheme() {
  const t = S.theme || 'auto', r = document.documentElement;
  if (t === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', t);
  let dark = t === 'dark'; try { if (t === 'auto') dark = window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { }
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#1d6b43' : '#2f8f5b';
}
function render() {
  applyTheme(); updateWilt(); checkAch();
  if (UI.sub === 'session' && !TYPES[dayType(UI.date)].sess) UI.sub = null;
  const v = $('#view'); let h = '';
  if (UI.tab === 'today') h = UI.sub === 'session' ? vSession() : vToday();
  else if (UI.tab === 'garden') h = vGarden();
  else if (UI.tab === 'col') h = vCol();
  else if (UI.tab === 'gear') h = vGear();
  else h = vMe();
  v.innerHTML = h;
  const lvl = healthLevel();
  $('#stat').innerHTML = '<span>⚡ ' + S.energy + '</span><span>🪙 ' + S.coins + '</span><span>' + ['🌳', '🍂', '🥀'][lvl] + '</span>';
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.t === UI.tab));
  hydratePhotos();
}

// ===== 計時器 =====
let restTimer = null;
function beep() { try { const c = new (window.AudioContext || window.webkitAudioContext)(); const o = c.createOscillator(); o.connect(c.destination); o.frequency.value = 880; o.start(); setTimeout(() => { o.stop(); c.close(); }, 300); } catch (e) { } try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) { } }

// ===== 動作處理 =====
const A = {
  tab(t) { UI.tab = t; UI.sub = null; UI.gid = null; closeModal(); render(); window.scrollTo(0, 0); },
  setDate(k) { UI.date = k; UI.sub = null; render(); },
  close: closeModal,
  back() { UI.sub = null; render(); },
  openSession() { UI.sub = 'session'; render(); window.scrollTo(0, 0); },
  item(id) { modal(itemHtml(id)); },
  theme(t) { S.theme = t; save(); render(); },
  note() {
    const k = UI.date, d = day(k), v = $('#slp').value.trim(), n = $('#note').value.trim().slice(0, 300);
    if (v !== '') { const x = parseFloat(v); if (isNaN(x) || x < 0 || x > 24) return toast('睡眠時數請填 0~24'); d.sleep = x; } else delete d.sleep;
    if (n) d.note = n; else delete d.note;
    save(); render(); toast('已儲存小記');
  },
  steps() {
    const n = parseInt($('#steps').value, 10); if (isNaN(n) || n < 0) return toast('請輸入步數');
    const k = UI.date, d = day(k); d.steps = n;
    if (n >= 6000) award(k, 'st6', 5, 0, '6000 步');
    if (n >= 8000) award(k, 'st8', 5, 0, '8000 步');
    if (n >= 10000) award(k, 'st10', 5, 5, '10000 步!');
    save(); checkRoute();
    save(); render();
  },
  meal(m, v) {
    const k = UI.date, d = day(k); d.diet[m] = v;
    if (v === 'good') award(k, 'meal_' + m, 4, 0, '健康餐');
    else if (v === 'ok') award(k, 'meal_' + m, 1, 0, '有記錄');
    if (d.diet.lunch && d.diet.dinner) award(k, 'dietday', 0, 5, '飲食記錄完整');
    save(); render();
  },
  drink(id, n) {
    const k = UI.date, d = day(k); d.drinks = d.drinks || {}; const old = d.drinks[id] || 0; d.drinks[id] = Math.max(0, old + n);
    const c = dcounts(); c[id] = Math.max(0, (c[id] || 0) + (d.drinks[id] - old));
    if (drinkTotals(d).f >= hydTarget(d, dayType(k))) award(k, 'water', 3, 0, '喝水達標');
    save(); render();
  },
  dmore() { UI.dmore = !UI.dmore; render(); },
  xdrink() {
    const cc = parseInt($('#xcc').value, 10), kc = parseInt($('#xkc').value, 10) || 0; if (isNaN(cc) || cc <= 0) return toast('請輸入容量 cc');
    const k = UI.date, d = day(k); d.xcc = (d.xcc || 0) + cc; d.xkcal = (d.xkcal || 0) + kc;
    if (drinkTotals(d).f >= hydTarget(d, dayType(k))) award(k, 'water', 3, 0, '喝水達標');
    save(); render();
  },
  xclear() { const d = day(UI.date); delete d.xcc; delete d.xkcal; save(); render(); },
  ov(t) { const d = day(UI.date); if (d.sess) return; d.ov = t; save(); render(); },
  flag(key, on, e, c, msg) { const k = UI.date, d = day(k); d[key] = on; if (on) award(k, key, e, c, msg); save(); render(); },
  excuse() { const k = UI.date; if (excusesThisWeek() >= 2) return; day(k).excused = true; save(); render(); toast('已使用免死牌,好好休息'); },
  setEx(id, f, v) { const d = day(UI.date); d.ex = d.ex || {}; d.ex[id] = d.ex[id] || {}; d.ex[id][f] = v === '' ? null : parseFloat(v); save(); },
  togEx(id) {
    const k = UI.date, d = day(k); d.ex = d.ex || {}; const e = d.ex[id] = d.ex[id] || {};
    e.done = !e.done; S.logs[id] = (S.logs[id] || []).filter(l => l.date !== k);
    if (e.done) S.logs[id].push({ date: k, w: e.w, r: e.r });
    save(); render();
  },
  rest(sec) {
    clearInterval(restTimer); let end = Date.now() + sec * 1000; const el = $('#rest'); el.classList.add('show');
    const tick = () => { const left = Math.ceil((end - Date.now()) / 1000); if (left <= 0) { clearInterval(restTimer); el.innerHTML = '<span>休息結束,開始下一組 💪</span><button onclick="A.stopRest()">好</button>'; beep(); return; } el.innerHTML = '<span>休息中 ' + left + ' 秒</span><button onclick="A.stopRest()">略過</button>'; };
    tick(); restTimer = setInterval(tick, 250);
  },
  stopRest() { clearInterval(restTimer); $('#rest').classList.remove('show'); },
  finish() {
    const k = UI.date, t = dayType(k), P = SESS[t], d = day(k);
    const done = P.ex.filter(x => d.ex && d.ex[x.id] && d.ex[x.id].done).length;
    if (done < Math.ceil(P.ex.length / 2)) return toast('至少完成一半的動作才能結算');
    UI.fin = { rpe: 5, knee: 0, ankle: 0 };
    modal('<h3>今天感覺如何?</h3><p class="muted">這些回報會用來調整下次的重量建議。</p><div class="seg" id="rpe">' + [[3, '輕鬆'], [5, '適中'], [7, '吃力'], [9, '很吃力']].map(x => '<span class="' + (x[0] === 5 ? 'on' : '') + '" onclick="A.rpe(' + x[0] + ',this)">' + x[1] + '</span>').join('') + '</div>' +
      '<label>膝蓋痛感 <b id="kv">0</b> / 10</label><input type="range" min="0" max="10" value="0" oninput="A.pain(\'knee\',this.value)">' +
      '<label>腳踝痛感 <b id="av">0</b> / 10</label><input type="range" min="0" max="10" value="0" oninput="A.pain(\'ankle\',this.value)">' +
      '<button class="btn" onclick="A.submitFin()">結算獎勵</button>');
  },
  rpe(v, el) { UI.fin.rpe = v; document.querySelectorAll('#rpe span').forEach(s => s.classList.remove('on')); el.classList.add('on'); },
  pain(w, v) { UI.fin[w] = +v; $(w === 'knee' ? '#kv' : '#av').textContent = v; },
  submitFin() {
    const k = UI.date, t = dayType(k), T = TYPES[t], d = day(k); d.fb = Object.assign({}, UI.fin); d.sess = true; d.workoutDone = true; d.type = t;
    award(k, 'sess', T.e1, T.c1, T.n + '完成!'); award(k, 'fb', 5, 0, '回報完成');
    const done = SESS[t].ex.filter(x => !x.cardio && d.ex && d.ex[x.id] && d.ex[x.id].done);
    done.forEach(x => { const p = S.plan[planKey(t, x.id)]; if (p) delete p.heavier; });
    save(); closeModal(); UI.sub = null; render();
    if (d.fb.rpe <= 3 && d.fb.knee < 4 && d.fb.ankle < 4 && t !== 'C' && done.length) setTimeout(() => A.askMore(t, done), 400);
    const prevFb = Object.keys(S.days).filter(x => x < k && S.days[x].fb).sort().pop();
    const pk = prevFb ? S.days[prevFb].fb.knee : 0;
    if (d.fb.knee >= 4 && pk >= 4) setTimeout(() => modal('<h3>🦵 膝蓋連續兩次痛感偏高</h3><p>下次的重量建議會自動調低。如果痛感持續,建議找復健科或骨科檢查動作與肌力,不要硬撐。這個 App 不能取代專業評估。</p>'), 400);
    else if (d.fb.knee >= 4 || d.fb.ankle >= 4) setTimeout(() => modal('<h3>注意一下</h3><p>今天膝蓋或腳踝痛感偏高,下次先維持重量、縮小動作幅度,並留意動作姿勢。</p>'), 400);
  },
  askMore(t, list) {
    const ph = phase();
    UI.more = { t, pick: {} };
    modal('<h3>今天覺得輕鬆,要加量嗎?</h3><p class="muted">每個動作分開選,下次生效。沒選的維持原樣,每個動作最多 ' + MAX_SETS + ' 組。</p>' + list.map(x => {
      const n = setCount(t, x, ph), opts = [['keep', '維持 ' + n + ' 組']];
      if (n < MAX_SETS) opts.push(['set', '加到 ' + (n + 1) + ' 組']);
      if (x.unit !== '秒' && ITEMS[x.id].kind !== '徒手') opts.push(['heavy', '加重量']);
      return '<h4>' + ITEMS[x.id].name + '</h4><div class="seg">' + opts.map((o, i) => '<span class="' + (i ? '' : 'on') + '" onclick="A.pick(\'' + x.id + '\',\'' + o[0] + '\',this)">' + o[1] + '</span>').join('') + '</div>';
    }).join('') + '<button class="btn" onclick="A.saveMore()">確定</button>');
  },
  pick(id, v, el) { UI.more.pick[id] = v; el.parentNode.querySelectorAll('span').forEach(s => s.classList.remove('on')); el.classList.add('on'); },
  saveMore() {
    const { t, pick } = UI.more;
    for (const id in pick) {
      if (pick[id] === 'keep') continue;
      const p = S.plan[planKey(t, id)] = S.plan[planKey(t, id)] || {};
      if (pick[id] === 'set') p.extra = (p.extra || 0) + 1; else p.heavier = true;
    }
    save(); closeModal(); render(); toast('已更新下次的安排');
  },
  lessSet(id) { const p = S.plan[planKey(dayType(UI.date), id)]; if (p && p.extra > 0) { p.extra--; save(); render(); } },
  feed(kind, id, amt) {
    const list = kind === 'egg' ? S.garden.eggs : S.garden.trees; const x = list.find(y => y.id === id); if (!x || x.wilted) return;
    let a = amt < 0 ? Math.min(S.energy, x.need - x.inv) : Math.min(amt, S.energy, x.need - x.inv); if (a <= 0) return toast('能量不足');
    x.inv += a; S.energy -= a;
    if (x.inv >= x.need) A.finishItem(kind, x); else { save(); render(); }
  },
  finishItem(kind, x) {
    const isEgg = kind === 'egg'; const pool = SPECIES.filter(s => s.t === (isEgg ? 'a' : 'p') && s.r === x.r);
    const unowned = pool.filter(s => !S.col[s.id]); const src = unowned.length && Math.random() < 0.85 ? unowned : pool;
    const sp = src[Math.floor(Math.random() * src.length)]; const dup = !!S.col[sp.id]; S.col[sp.id] = (S.col[sp.id] || 0) + 1;
    const list = isEgg ? S.garden.eggs : S.garden.trees; list.splice(list.indexOf(x), 1);
    let bonus = ''; if (dup) { const b = Math.round((isEgg ? EGG_COST : TREE_COST)[x.r] * 0.3); S.coins += b; bonus = '<p class="muted">已經有這個了,獲得 ' + b + ' 🪙 補償。</p>'; }
    save(); render();
    modal('<div class="reveal"><div class="em big2">' + sp.em + '</div><h3>' + (isEgg ? '孵化成功!' : '長成了!') + '</h3><b style="color:' + RAR_COLOR[sp.r] + '">' + RAR[sp.r] + '</b> · ' + sp.name + '<p>' + sp.d + '</p>' + (dup ? '' : '<p>🎉 新發現!已加入圖鑑</p>') + bonus + '</div>');
  },
  revive(kind, id) {
    const list = kind === 'egg' ? S.garden.eggs : S.garden.trees; const x = list.find(y => y.id === id);
    if (S.energy < 20) return toast('需要 20 ⚡ 才能救活'); S.energy -= 20; x.wilted = false; save(); render(); toast('救回來了!');
  },
  buy(kind, r) {
    const G = S.garden, isEgg = kind === 'egg', list = isEgg ? G.eggs : G.trees, cap = isEgg ? G.slots.egg : G.slots.tree;
    if (effectiveWeeks() < UNLOCK_WEEKS[r]) return toast('還沒解鎖');
    if (list.length >= cap) return toast('格子滿了,先孵完或擴充格子');
    const cost = (isEgg ? EGG_COST : TREE_COST)[r]; if (S.coins < cost) return toast('金幣不足');
    S.coins -= cost; list.push({ id: S.nid++, r, inv: 0, need: (isEgg ? EGG_NEED : TREE_NEED)[r], wilted: false }); save(); render(); toast('購買成功');
  },
  slot(kind) { const n = S.garden.slots[kind], c = 150 * (n - 1); if (S.coins < c) return toast('金幣不足'); S.coins -= c; S.garden.slots[kind]++; save(); render(); },
  colf(f) { UI.colf = f; render(); },
  sp(id) { const s = SPECIES.find(x => x.id === id); modal('<div class="reveal"><div class="em big2">' + s.em + '</div><h3>' + s.name + '</h3><b style="color:' + RAR_COLOR[s.r] + '">' + RAR[s.r] + '</b><p>' + s.d + '</p><p class="muted">收集數量:' + S.col[id] + '</p></div>'); },
  gtab(t) { UI.gearTab = t; UI.gid = null; render(); },
  gid(id) { UI.gid = id; render(); window.scrollTo(0, 0); },
  gq(v) { UI.gq = v; $('#glist').innerHTML = gearList(); },
  gf(v) { UI.gf = v; render(); },
  async addGear() {
    const name = $('#gname').value.trim(); if (!name) return toast('請輸入器材名稱');
    const g = { id: S.nid++, name, note: $('#gnote').value.trim(), link: $('#glink').value, photo: false };
    const f = $('#gphoto').files[0];
    if (f) { try { await idb.put(g.id, await resizeImg(f)); g.photo = true; } catch (e) { toast('照片儲存失敗'); } }
    S.gear.push(g); save(); render(); toast('已加入我的健身房');
  },
  async delGear(id) { if (!confirm('確定刪除這個器材?')) return; S.gear = S.gear.filter(g => g.id !== id); try { await idb.del(id); } catch (e) { } save(); render(); },
  me(t) { UI.me = t; render(); },
  chest(mk) {
    const n = weekSessions(mk); if (S.weekly['chest_' + mk]) return; S.weekly['chest_' + mk] = 1;
    if (n >= 3) { S.coins += 50; S.energy += 20; toast('+50🪙 +20⚡ 週獎勵!'); } else if (n >= 2) { S.coins += 25; toast('+25🪙 週獎勵'); }
    save(); render();
  },
  phaseGift(i) {
    const p = PHASE_REWARDS[i]; if (S.weekly['ph' + i] || effectiveWeeks() < p[0]) return; S.weekly['ph' + i] = 1;
    S.garden.eggs.push({ id: S.nid++, r: p[1], inv: 0, need: EGG_NEED[p[1]], wilted: false }); save(); render();
    modal('<h3>🎁 階段獎勵</h3><p>獲得一顆免費的' + RAR[p[1]] + '蛋,已放進花園!</p>');
  },
  addBody() {
    const w = parseFloat($('#bw').value); if (isNaN(w)) return toast('請輸入體重');
    const g = id => { const v = parseFloat($(id).value); return isNaN(v) ? null : v; };
    const t = todayK(), prev = S.body.find(b => b.date === t) || {}, nv = { w, fat: g('#bf'), fatkg: g('#bfk'), musc: g('#bm'), waist: g('#bwa'), whr: g('#bwhr'), vlevel: g('#bvl'), varea: g('#bva') };
    const rec = { date: t }; Object.keys(nv).forEach(k => { rec[k] = nv[k] != null ? nv[k] : (prev[k] != null ? prev[k] : null); });
    S.body = S.body.filter(b => b.date !== t); S.body.push(rec); S.body.sort((a, b) => a.date < b.date ? -1 : 1);
    const mk = 'body_' + t.slice(0, 7); if (!S.weekly[mk]) { S.weekly[mk] = 1; S.energy += 30; S.coins += 100; toast('+30⚡ +100🪙 本月身體記錄!'); }
    save(); render();
  },
  setGoal() { const w = parseFloat($('#gw').value), d = $('#gd').value; if (isNaN(w) || !d) return; S.goal = { w, date: d }; save(); toast('已更新目標'); },
  async exp() {
    const photos = {};
    for (const g of S.gear) if (g.photo) { try { const b = await idb.get(g.id); if (b) photos[g.id] = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); } catch (e) { } }
    S.lastBackup = Date.now(); save();
    const blob = new Blob([JSON.stringify({ app: 'fitquest', state: S, photos })], { type: 'application/json' }); const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'fitquest-backup-' + todayK() + '.json'; document.body.appendChild(a); a.click(); a.remove(); toast('已匯出備份檔,請存到雲端或傳給自己');
  },
  imp(inp) {
    const f = inp.files[0]; if (!f) return; const fr = new FileReader();
    fr.onload = async () => {
      try {
        const o = JSON.parse(fr.result); if (o.app !== 'fitquest' || !o.state) throw 0;
        if (!confirm('匯入會覆蓋目前這支手機上的資料,確定嗎?')) return;
        S = migrate(Object.assign(defState(), o.state)); save();
        for (const id in (o.photos || {})) { const b = await (await fetch(o.photos[id])).blob(); await idb.put(+id, b); }
        render(); toast('匯入完成');
      } catch (e) { toast('檔案格式不正確'); }
    };
    fr.readAsText(f);
  },
  resetDay() {
    const k = UI.date; if (!S.days[k]) return toast('這天沒有記錄');
    if (!confirm('要清除 ' + k + ' 這天的所有記錄,並扣回這天獲得的能量和金幣嗎?')) return;
    wipeDay(k); UI.sub = null; save(); render(); toast('已清除這天記錄,獎勵已扣回');
  },
  hday(k) {
    const d = S.days[k]; if (!d) return; const T = histType(k);
    const M = { good: '😀 健康', ok: '😐 普通', bad: '😬 重口味', none: '— 沒吃' }, df = d.diet || {};
    const exs = Object.keys(S.logs).map(id => { const l = (S.logs[id] || []).find(x => x.date === k); return l && ITEMS[id] ? '<li>' + ITEMS[id].name + ':' + (l.w != null ? l.w + ' kg × ' : '') + (l.r != null ? l.r : '-') + '</li>' : ''; }).join('');
    const dr = d.dr || drinkTotals(d), fb = d.fb, editable = k >= addDays(todayK(), -2);
    modal('<h3>' + k + ' 週' + WD[pd(k).getDay()] + ' · ' + T.n + '</h3><ul><li>步數 ' + (d.steps || 0) + '</li>' +
      (d.workoutDone ? '<li>🏋️ 完成訓練' + (fb ? '(辛苦程度 ' + fb.rpe + '、膝蓋 ' + fb.knee + '、腳踝 ' + fb.ankle + ')' : '') + '</li>' : '') +
      (exs ? '<li>動作記錄<ul>' + exs + '</ul></li>' : '') +
      (d.swim ? '<li>🏊 游泳 ' + (d.swimM || 0) + ' 公尺 / ' + (d.swimMin || 0) + ' 分鐘</li>' : '') +
      '<li>午餐 ' + (M[df.lunch] || '-') + ' · 晚餐 ' + (M[df.dinner] || '-') + ' · 消夜 ' + (M[df.snack] || '-') + '</li>' +
      '<li>水分約 ' + dr.f + ' cc、咖啡因約 ' + dr.caf + ' mg、含糖飲 ' + dr.sug + ' 杯</li>' +
      (d.sleep != null ? '<li>😴 睡眠 ' + d.sleep + ' 小時</li>' : '') + (d.note ? '<li>📝 ' + esc(d.note) + '</li>' : '') +
      '<li>當天獲得 ' + (d.e || 0) + ' ⚡ ' + (d.c || 0) + ' 🪙</li></ul>' +
      (editable ? '<button class="btn" onclick="A.edit(\'' + k + '\')">去修改這天</button>' : '') +
      '<button class="btn danger" onclick="A.delDay(\'' + k + '\')">刪除這天(扣回獎勵)</button>');
  },
  edit(k) { UI.date = k; A.tab('today'); },
  delDay(k) {
    if (!confirm('刪除 ' + k + ' 的所有記錄,並扣回當天獲得的能量和金幣?')) return;
    wipeDay(k); save(); closeModal(); render(); toast('已刪除');
  },
  more() { UI.hn = (UI.hn || 30) + 30; render(); },
  async reset() {
    if (confirm('確定清除全部資料?這無法復原。') && confirm('再確認一次:全部記錄、花園與圖鑑都會消失。')) {
      for (const g of S.gear) { try { await idb.del(g.id); } catch (e) { } }
      localStorage.removeItem(KEY); S = defState(); UI.date = todayK(); UI.sub = null; save(); render(); toast('已重置為全新狀態');
    }
  },
  async persist() { try { const ok = navigator.storage && await navigator.storage.persist(); toast(ok ? '已要求保留資料' : '瀏覽器沒有同意,請定期備份'); } catch (e) { toast('此瀏覽器不支援'); } },
  me2(t) { UI.tab = 'me'; UI.me = t; UI.sub = null; render(); window.scrollTo(0, 0); },
  swim() {
    const m = parseInt($('#swm').value, 10) || 0, t = parseInt($('#swt').value, 10) || 0;
    if (m <= 0 && t <= 0) return toast('請輸入距離或時間');
    if (t < 10 && m < 200) return toast('至少 10 分鐘或 200 公尺才算一次游泳');
    const k = UI.date, d = day(k); d.swim = true; d.swimM = m; d.swimMin = t;
    award(k, 'swim', 25, 15, '游泳');
    if (m >= 500) award(k, 'swim500', 5, 0, '500 公尺');
    if (m >= 1000) award(k, 'swim1000', 10, 10, '1000 公尺!');
    save(); render();
  },
  stride() {
    const v = parseFloat($('#stride').value); if (isNaN(v) || v < 40 || v > 110) return toast('步幅請輸入 40~110 公分');
    S.stride = v; save(); checkRoute(); render(); toast('已更新步幅');
  },
  addWalk() {
    const km = parseFloat($('#wkm').value); if (isNaN(km) || km <= 0) return toast('請輸入距離');
    const mn = parseInt($('#wmin').value, 10);
    S.walks = S.walks || []; S.walks.push({ id: S.nid++, date: UI.date, km, min: isNaN(mn) ? null : mn });
    let msg = '';
    WALK_MS.forEach(m => { if (km >= m[0] && !S.weekly['wk' + m[0]]) { S.weekly['wk' + m[0]] = 1; S.coins += m[1]; S.energy += m[2]; msg += m[0] + ' km '; } });
    save(); render(); toast(msg ? '🎉 達成 ' + msg + '里程碑獎勵!' : '已記錄');
  },
  delWalk(id) { S.walks = (S.walks || []).filter(w => w.id !== id); save(); render(); },
  async update() {
    try { const rs = await navigator.serviceWorker.getRegistrations(); for (const r of rs) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); } catch (e) { }
    location.reload();
  },
  install() { if (A.dp) { A.dp.prompt(); A.dp = null; } }
};

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); A.dp = e; const b = $('#inst'); if (b) b.style.display = 'block'; });
document.addEventListener('DOMContentLoaded', () => {
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
  document.querySelectorAll('#nav button').forEach(b => b.addEventListener('click', () => A.tab(b.dataset.t)));
  window.A = A; UI.date = todayK(); compactOld(); render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => { });
  // 跨日自動更新
  setInterval(() => { if (UI.date < addDays(todayK(), -2)) { UI.date = todayK(); render(); } }, 60000);
});
