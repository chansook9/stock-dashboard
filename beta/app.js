/* 시세 확인, 신호 계산, 보고서, 연금저축 표. 차트는 chart.js 에 있습니다. */
"use strict";
const ROOT = location.pathname.includes("/beta/") ? "../" : "";
const $ = id => document.getElementById(id);
const 종류 = {
  buy: {이름: "강세 전환", 표시: "▲ 강세 전환", cls: "up"},
  sell: {이름: "약세 전환", 표시: "▼ 약세 전환", cls: "down"},
  volume: {이름: "거래량 급증", 표시: "◆ 거래량 급증", cls: "warn"},
  insider: {이름: "내부자 공시", 표시: "● 내부자 공시", cls: ""},
  plan: {이름: "1차·2차 매수 기준", 표시: "★ 매수 기준 충족", cls: "up"}
};
let data = null, signals = [], known = null, selected = null, sound = false, audio = null, busy = false, lastError = "";

/* ---------- 계산 ---------- */
const avg = (a, end, n) => { if (end + 1 < n) return null; let s = 0; for (let i = end + 1 - n; i <= end; i++) s += a[i]; return s / n; };
const nyDate = ms => new Intl.DateTimeFormat("en-CA", {timeZone: "America/New_York"}).format(ms);
const live = day => data.market.open && day === nyDate(data.generatedAt * 1000);   // 아직 마감되지 않은 날
function session() {          // 지금이 장전·정규장·장후·닫힘 중 무엇인지
  const m = data.market, t = Date.now() / 1000; if (m.preStart === undefined) return m.open && t < m.end ? "open" : "closed";
  return t < m.preStart || t >= m.postEnd ? "closed" : t < m.start ? "pre" : t < m.end ? "open" : "post";
}
const 장외 = {pre: "장전", post: "장후"};
const 한국시각 = ny => { const u = Date.parse(ny.replace(" ", "T") + ":00Z"), p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23"}).formatToParts(u).map(q => [q.type, +q.value])); return kst((u + (u - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute))) / 1000); };
function outside(x) {         // 장전·장후 가격 한 줄. 마지막 정규장 종가와 비교
  const e = CUT ? null : x?.ext; if (!e || !장외[e.kind]) return null; const d = e.price / x.bars.at(-1)[4] - 1;
  return {text: `${장외[e.kind]} $${num(e.price)} ${arrow(d)}${num(Math.abs(d) * 100)}%`, time: 한국시각(e.time), cls: tone(d)};
}
const num = (x, d = 2) => x.toLocaleString("ko-KR", {minimumFractionDigits: d, maximumFractionDigits: d});
const kst = sec => new Intl.DateTimeFormat("ko-KR", {timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).format(sec * 1000);

function analyse(ticker, x) {
  const bars = x.bars, close = bars.map(b => b[4]), vol = bars.map(b => b[5]);
  const ma5 = close.map((_, i) => avg(close, i, 설정.짧은평균)), ma20 = close.map((_, i) => avg(close, i, 설정.긴평균));
  const list = [], surge = new Set();
  for (let i = 1; i < bars.length; i++) {
    const day = bars[i][0], add = (type, reason) => list.push({id: `${ticker}|${type}|${day}`, ticker, type, date: day, i, reason, live: live(day)});
    if (ma20[i - 1] !== null) {
      const now = ma5[i] - ma20[i], before = ma5[i - 1] - ma20[i - 1];
      const detail = `(${num(ma5[i])} / ${num(ma20[i])})`;
      if (before <= 0 && now > 0) add("buy", `${설정.짧은평균}일선이 ${설정.긴평균}일선 위로 올라감 ${detail}`);
      if (before >= 0 && now < 0) add("sell", `${설정.짧은평균}일선이 ${설정.긴평균}일선 아래로 내려감 ${detail}`);
    }
    const base = avg(vol, i - 1, 설정.거래량평균일수);
    if (base && vol[i] >= 설정.거래량배수 * base) { surge.add(i); add("volume", `거래량이 ${설정.거래량평균일수}일 평균의 ${num(vol[i] / base, 1)}배`); }
  }
  return {ma5, ma20, surge, list};
}

function rules() {
  return Object.entries(data.etf).map(([t, e]) => {
    const x = data.tickers[t], vix = data.vix?.value ?? null, wide = data.breadth?.value ?? null;
    const close = x ? x.bars.map(b => b[4]).slice(-251) : null;
    const drop = close ? (1 - close.at(-1) / Math.max(...close)) * 100 : null, rank = e?.rank ?? null;
    // 자료가 없으면 null(판단 불가). 하나라도 충분하면 true
    const ge = (v, n) => v === null ? null : v >= n;
    const or = (a, b) => a || b ? true : a === null || b === null ? null : false;
    const and = (a, b) => a === false || b === false ? false : a === null || b === null ? null : true;
    const first = and(ge(vix, 설정.VIX_1차), or(ge(rank, 설정.배당률위치), ge(drop, 설정.고점대비하락)));
    const second = and(first, or(ge(vix, 설정.VIX_2차), wide === null ? null : wide <= 설정.시장폭));
    return {t, vix, rank, yield: e?.yield ?? null, drop, wide, first, second};
  });
}

function build() {
  const out = [], since = nyDate(Date.now() - 설정.신호기간_일 * 864e5);
  for (const [t, x] of Object.entries(data.tickers)) {
    if (!x) continue;
    x.a = analyse(t, x);
    out.push(...x.a.list.filter(s => s.date >= since));
  }
  for (const [t, x] of Object.entries(data.insider))
    for (const f of x.filings) out.push({id: `${t}|insider|${f.date}|${f.count}`, ticker: t, type: "insider", date: f.date,
      reason: `지분 변동 공시 ${f.count}건 제출. 매수·매도 여부는 원문에서 확인`, url: f.url});
  for (const r of rules()) for (const [k, on] of [["1차", r.first], ["2차", r.second]])
    if (on) out.push({id: `${r.t}|plan|${k}`, ticker: r.t, type: "plan", date: data.tickers[r.t].bars.at(-1)[0], reason: `${k} 매수 기준 충족 (위 표 참고)`});
  const order = ["plan", "buy", "sell", "volume", "insider"];
  return out.sort((a, b) => b.date.localeCompare(a.date) || order.indexOf(a.type) - order.indexOf(b.type) || a.ticker.localeCompare(b.ticker));
}

/* ---------- 화면 ---------- */
const set = (el, text, cls) => { if (el.textContent !== text) el.textContent = text; if (cls !== undefined && el.className !== cls) el.className = cls; };
const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const change = x => { const c = x.bars.at(-1)[4], p = x.bars.at(-2)[4]; return {c, diff: c - p, pct: (c / p - 1) * 100}; };
const arrow = v => v > 0 ? "▲" : v < 0 ? "▼" : "–";
const tone = v => v > 0 ? "up" : v < 0 ? "down" : "";

function drawCards(fresh) {
  const type = $("sType").value;
  for (const [t, x] of Object.entries(data.tickers)) {
    let card = $("card-" + t);
    if (!card) {
      card = make("button", "card"); card.id = "card-" + t;
      for (const c of ["t", "n sub", "p", "c", "e", "v sub", "s sub"]) card.append(make("span", c));
      card.onclick = () => pickTicker(t);
      $("cards").append(card);
      $("fTicker").append(new Option(t, t)); $("pick").append(new Option(t, t));
    }
    const [a, n, p, c, e, v, s] = card.children;
    set(a, t);
    card.setAttribute("aria-pressed", t === selected);
    card.hidden = !!(type && !signals.some(k => k.ticker === t && k.type === type));
    if (!x) { set(p, "데이터 없음"); continue; }
    const d = change(x), last = x.a.list.findLast(k => k.type === "buy" || k.type === "sell");
    const late = x.stale || (data.market.open && data.generatedAt - x.time > 설정.장중지연_분 * 60);
    set(n, x.name); set(p, "$" + num(d.c));
    set(c, `${arrow(d.diff)} ${num(Math.abs(d.pct))}%`, "c " + tone(d.diff));
    const o = outside(x); set(e, o ? o.text : "", "e " + (o?.cls ?? "")); e.hidden = !o;
    set(v, "거래량 " + x.bars.at(-1)[5].toLocaleString("ko-KR") + (late ? " · 이전 자료" : ""), "v sub" + (late ? " warn" : ""));
    set(s, last ? `${종류[last.type].표시} ${last.date.slice(5).replace("-", "/")}${last.live ? " 장중" : ""}` : "신호 없음", "s " + (last ? 종류[last.type].cls : "sub"));
    if (fresh?.has(t)) { card.classList.add("flash"); setTimeout(() => card.classList.remove("flash"), 설정.강조시간_초 * 1000); }
  }
}

function drawFeed() {
  const t = $("fTicker").value, type = $("fType").value, box = $("feed");
  const show = signals.filter(s => (!t || s.ticker === t) && (!type || s.type === type));
  const old = new Map([...box.children].map(li => [li.dataset.id, li])), keep = new Set(show.map(s => s.id));
  for (const [id, li] of old) if (!keep.has(id)) li.remove();
  show.forEach((s, i) => {
    let li = old.get(s.id);
    if (!li) {
      li = make("li"); li.dataset.id = s.id;
      const head = make("div", "row"); head.append(make("b", "", s.ticker), make("b", 종류[s.type].cls, 종류[s.type].표시), make("span", "sub"));
      li.append(head, make("div", "sub"));
      if (s.url?.startsWith("https://www.sec.gov/")) { const a = make("a", "", "원문 보기"); a.href = s.url; a.target = "_blank"; a.rel = "noopener"; const w = make("div", "sub"); w.append(a); li.append(w); }
    }
    set(li.firstChild.lastChild, s.date + (s.live ? " 장중, 마감 전 바뀔 수 있음" : s.type === "insider" ? " 제출" : s.type === "plan" ? "" : " 종가"));
    set(li.children[1], s.reason);
    if (box.children[i] !== li) box.insertBefore(li, box.children[i] || null);
  });
  set($("feedNote"), show.length ? `최근 ${설정.신호기간_일}일, ${show.length}건 (미국 날짜)` : `최근 ${설정.신호기간_일}일 안에 해당 신호가 없습니다.`);
}

function drawRules() {
  const f = (v, text, on) => ({text: v === null ? "데이터 없음" : text, on});
  const verdict = r => r === null ? "판단 불가" : r ? "★ 충족" : "아직 아님";
  const rows = rules().map(r => [{text: r.t}, {text: verdict(r.first), on: r.first}, {text: verdict(r.second), on: r.second}, f(r.vix, r.vix !== null && num(r.vix, 1), r.vix >= 설정.VIX_1차),
    f(r.rank, r.rank !== null && `${num(r.yield)}% (${num(r.rank, 0)}점)`, r.rank >= 설정.배당률위치),
    f(r.drop, r.drop !== null && `-${num(r.drop, 1)}%`, r.drop >= 설정.고점대비하락),
    f(r.wide, r.wide !== null && `${num(r.wide, 0)}%`, r.wide !== null && r.wide <= 설정.시장폭)]);
  fill($("rules"), ["ETF", "1차", "2차", "공포지수 VIX", "배당률 (5년 중 위치)", "1년 고점 대비", "시장 폭"], rows);
  set($("ruleText"), `1차: VIX ${설정.VIX_1차} 이상이면서, 배당률 위치 ${설정.배당률위치}점 이상 또는 고점 대비 -${설정.고점대비하락}% 이하. ` +
    `2차: 1차를 충족하면서, VIX ${설정.VIX_2차} 이상 또는 시장 폭 ${설정.시장폭}% 이하. 시장 폭은 대형주 40개 중 200일 평균 위에 있는 비율입니다.` +
    (data.breadth ? ` (${data.breadth.date} 종가)` : ""));
}

function fill(table, head, rows) {
  const tr = make("tr"); head.forEach(h => tr.append(make("th", "", h)));
  table.replaceChildren(tr, ...rows.map(r => { const l = make("tr"); r.forEach(c => l.append(make("td", c.on ? "up" : c.cls || "", c.text))); return l; }));
}

/* ---------- 단타 보고서 ---------- */
const 규칙 = [
  {id: "dip", 이름: "눌림 매수", 뜻: "2일 RSI 10 미만, 200일선 위", 관심: .23, 대형: -.22},
  {id: "down3", 이름: "3일 연속 하락", 뜻: "3일 연속 하락, 200일선 위", 관심: .33, 대형: -.26},
  {id: "breakout", 이름: "20일 고가 돌파", 뜻: "거래량 1.5배, 200일선 위", 관심: -.13, 대형: -.07}
];
function tradeTest(bars) {     // 신호 다음 날 시가에 사고, 매도 조건 다음 날 시가에 팜
  const n = bars.length, o = bars.map(b => b[1]), h = bars.map(b => b[2]), c = bars.map(b => b[4]), v = bars.map(b => b[5]), rsi = [50];
  let u = 0, d = 0;
  for (let i = 1; i < n; i++) { const g = c[i] - c[i - 1]; u = (u + Math.max(g, 0)) / 2; d = (d + Math.max(-g, 0)) / 2; rsi[i] = u + d ? 100 * u / (u + d) : 50; }
  const above = i => c[i] > avg(c, i, 200);
  const enter = {dip: i => rsi[i] < 10 && above(i), down3: i => c[i] < c[i - 1] && c[i - 1] < c[i - 2] && c[i - 2] < c[i - 3] && above(i),
    breakout: i => c[i] > Math.max(...h.slice(i - 20, i)) && v[i] > 1.5 * avg(v, i - 1, 20) && above(i)};
  const leave = {dip: j => c[j] > avg(c, j, 5), down3: j => c[j] > avg(c, j, 5), breakout: j => c[j] < avg(c, j, 5)};
  const out = {};
  for (const k in enter) {
    const got = []; let busy = 0;
    for (let i = 200; i < n - 2; i++) if (i >= busy && enter[k](i)) {
      let j = i + 1;
      while (j < Math.min(i + 설정.최대보유일, n - 1) && !leave[k](j)) j++;
      if (j + 1 < n) got.push((o[j + 1] / o[i + 1] - 1) * 100 - 설정.왕복비용);
      busy = j + 1 < n ? j : n;
    }
    out[k] = {got, now: n > 200 && enter[k](n - 1)};
  }
  let tr = 0; for (let i = n - 14; i < n; i++) tr += Math.max(bars[i][2], c[i - 1]) - Math.min(bars[i][3], c[i - 1]);
  return {out, atr: tr / 14 / c[n - 1] * 100};
}
function split(bars, spy) {    // 최근 5일 하락을 시장 몫과 종목 몫으로 나눔
  const m = new Map(spy.map(b => [b[0], b[4]])), a = bars.filter(b => m.has(b[0])).slice(-126).map(b => [b[4], m.get(b[0])]);
  if (a.length < 100) return null;
  const x = [], y = []; for (let i = 1; i < a.length; i++) { y.push(a[i][0] / a[i - 1][0] - 1); x.push(a[i][1] / a[i - 1][1] - 1); }
  const mx = avg(x, x.length - 1, x.length), my = avg(y, y.length - 1, y.length);
  let sxy = 0, sxx = 0; x.forEach((q, i) => { sxy += (q - mx) * (y[i] - my); sxx += (q - mx) ** 2; });
  const z = a.length - 1, own = (a[z][0] / a[z - 5][0] - 1) * 100, market = sxy / sxx * (a[z][1] / a[z - 5][1] - 1) * 100;
  return {total: own, market, rest: own - market};
}
const sign = v => (v > 0 ? "+" : "") + num(v) + "%";
const items = (el, list) => el.replaceChildren(...list.map(t => make("li", "", t)));
function drawReport() {
  const done = x => x.bars.filter(b => !live(b[0])), stocks = Object.entries(data.tickers).filter(([, x]) => x?.type === "EQUITY");
  const spy = data.tickers.SPY ? done(data.tickers.SPY) : null, res = stocks.map(([t, x]) => ({t, x, bars: done(x)})).filter(s => s.bars.length > 20).map(s => ({...s, ...tradeTest(s.bars)}));
  set($("repDate"), `${data.market.lastDone} 종가 기준 (미국 날짜). 장이 끝날 때마다 자동으로 바뀝니다.`);
  // 1. 위험도
  const vix = data.vix?.value ?? null, wide = data.breadth?.value ?? null, sc = spy?.map(b => b[4]);
  const below = sc && sc.length >= 200 ? sc.at(-1) < avg(sc, sc.length - 1, 200) : null;
  const flags = [below, vix === null ? null : vix >= 25, wide === null ? null : wide < 40], bad = flags.filter(Boolean).length;
  items($("repMood"), [flags.includes(null) ? "위험도: 자료가 부족해 판단하지 않음" : `위험도: ${["낮음", "보통", "높음", "높음"][bad]} (경고 3개 중 ${bad}개)`,
    `SPY 200일선: ${below === null ? "데이터 없음" : below ? "아래 (경고)" : "위"}`, `VIX: ${vix === null ? "데이터 없음" : num(vix, 1) + (vix >= 25 ? " (경고)" : "")}, 경고 기준 25 이상`,
    `시장 폭: ${wide === null ? "데이터 없음" : num(wide, 0) + "%" + (wide < 40 ? " (경고)" : "")}, 경고 기준 40% 미만`]);
  // 2. 후보
  const picks = res.flatMap(s => 규칙.filter(k => s.out[k.id].now).map(k => `${s.t}: ${k.이름}. 하루 평균 변동 ${num(s.atr, 1)}%, 손절 폭 ${num(s.atr * 2, 1)}%, 최대 투입 단타 자금의 ${num(Math.min(100, 설정.한번손실한도 / (s.atr * 2) * 100), 0)}%`));
  items($("repPick"), picks.length ? picks : ["오늘은 조건에 맞는 종목이 없습니다."]);
  set($("repHow"), `모의 방법: 다음 날 시가에 산 것으로 적고, 5일선을 넘어 마감하면(돌파는 5일선 아래로 마감하면) 그다음 날 팝니다. 최대 ${설정.최대보유일}거래일입니다. 손절 폭은 하루 변동의 2배, 투입 한도는 손절해도 단타 자금의 ${설정.한번손실한도}%만 잃는 크기입니다. 아래 성적에는 손절을 넣지 않았습니다.`);
  // 3. 성적
  const now = 규칙.map(k => { const g = res.flatMap(s => s.out[k.id].got); return {...k, n: g.length, m: g.length ? avg(g, g.length - 1, g.length) : null}; });
  fill($("repRules"), ["규칙", "관심 15개", "대형주 36개", "최근 1년"], [...now.map(k => [{text: k.이름}, {text: sign(k.관심), cls: tone(k.관심)}, {text: sign(k.대형), cls: tone(k.대형)}, {text: k.m === null ? "거래 없음" : `${sign(k.m)} (${k.n}번)`, cls: tone(k.m)}]),
    [{text: "당일 매매*"}, {text: "-0.27%", cls: "down"}, {text: "-0.28%", cls: "down"}, {text: "–"}]]);
  [...$("repRules").rows].slice(1, 4).forEach((l, i) => l.cells[0].append(make("div", "sub", 규칙[i].뜻))); $("repRules").rows[4].cells[0].append(make("div", "sub", "*아무 날 시가에 사서 종가에 팖"));
  [...$("repRules").rows].forEach(l => l.cells[0].style.whiteSpace = "normal"); set($("repCost"), 설정.왕복비용 + "%");
  // 4. 하락 이유
  const falls = spy ? res.map(s => ({t: s.t, r: split(s.bars, spy)})).filter(s => s.r && s.r.total < 0).sort((a, b) => a.r.total - b.r.total).slice(0, 3) : [];
  items($("repFall"), falls.length ? falls.map(({t, r}) => `${t}: 5거래일 ${sign(r.total)} = 시장 몫 ${sign(r.market)}, 종목 몫 ${sign(r.rest)}. ${r.rest < 0 && r.rest <= r.market ? "회사 소식을 먼저 확인" : r.market < 0 ? "시장 영향이 더 큼" : "뚜렷한 원인 없음"}`) : [spy ? "최근 5거래일 동안 떨어진 종목이 없습니다." : "데이터 없음"]);
  // 5. 점검
  const fix = now.filter(k => k.n < 30).map(k => `${k.이름}: 최근 거래가 ${k.n}번뿐이라 성적을 믿기 어렵습니다.`);
  for (const k of now) if (k.n >= 30) fix.push(k.m > 0 ? `${k.이름}: 최근에는 이익이지만 대형주 시험에서 손실이라 계속 모의로만 봅니다.` : `${k.이름}: 최근에도 손실입니다. 쓰지 않습니다.`);
  fix.push("1분 단위 시세와 뉴스가 없어 장중 단타는 평가하지 못합니다.");
  items($("repFix"), fix);
}

/* ---------- 연금저축 ---------- */
function drawPension() {
  const a = 설정.연금_해마다, w = 설정.연금_SP500비중 / 100, won = v => Math.round(v).toLocaleString("ko-KR") + "만";
  set($("penAmount"), a.toLocaleString("ko-KR") + "만 원");
  fill($("penList"), ["ETF (종목코드)", "해마다", "비중", "역할", "미국 원본 ETF 연 수익률 (2012~2026)", "가장 나쁜 해"], [
    [{text: "TIGER 미국S&P500 (360750)"}, {text: won(a * w)}, {text: num(w * 100, 0) + "%"}, {text: "중심. 미국 대기업 500곳"}, {text: "15.2%"}, {text: "-14.2%"}],
    [{text: "TIGER 미국배당다우존스 (458730)"}, {text: won(a * (1 - w))}, {text: num(100 - w * 100, 0) + "%"}, {text: "배당, 하락 완화"}, {text: "13.7%"}, {text: "-2.0%"}],
    [{text: "TIGER 미국나스닥100 (133690)"}, {text: "0만"}, {text: "0%"}, {text: "기술주 쏠림이 커서 제외"}, {text: "20.1%"}, {text: "-28.6%"}]]);
  const grow = (n, r) => { let v = 0; for (let i = 0; i < n; i++) v = v * (1 + r) + a; return v; };
  fill($("penPlan"), ["연도", "S&P500", "배당다우존스", "낸 돈 합계", "그해 세금 환급", "연 4% 가정", "연 7% 가정"], Array.from({length: 설정.연금_햇수}, (_, i) =>
    [{text: `${설정.연금_시작연도 + i}년`}, {text: won(a * w)}, {text: won(a * (1 - w))}, {text: won(a * (i + 1))}, {text: `${num(Math.min(a, 600) * .132, 1)}~${num(Math.min(a, 600) * .165, 1)}만`}, {text: won(grow(i + 1, .04))}, {text: won(grow(i + 1, .07))}]));
  const past = [[[3.4,620],[2.4,614],[0.1,601],[4.6,628]],[[27.8,1560],[28.0,1555],[28.6,1544],[32.6,1628]],[[19.6,2582],[19.0,2563],[17.5,2520],[26.3,2813]],[[8.9,3464],[8.4,3429],[7.3,3346],[18.0,4027]],[[16.6,4739],[17.9,4750],[20.9,4772],[12.3,5197]],[[6.5,5685],[6.5,5696],[6.4,5718],[16.0,6723]],[[-1.6,6183],[-1.7,6186],[-2.0,6192],[1.8,7456]],[[33.7,9066],[32.6,8996],[30.0,8828],[41.1,11370]],[[10.9,10721],[10.2,10574],[8.5,10230],[38.3,16556]],[[43.2,16206],[43.6,16041],[44.5,15651],[41.8,24323]],[[-14.2,14428],[-9.6,15036],[0.9,16391],[-28.6,17788]],[[25.6,18878],[19.0,18606],[3.6,17594],[55.0,28505]],[[42.3,27726],[37.2,26347],[25.1,22767],[45.4,42324]],[[13.9,32257],[10.2,29687],[1.5,23718],[16.3,49934]],[[1.4,33319],[7.0,32405],[20.0,29190],[3.3,52209]]];
  fill($("penPast"), ["연도", "낸 돈", "S&P500만", "70 : 30", "배당만", "나스닥만"], past.map((p, i) => [{text: 2012 + i + "년"}, {text: won(600 * (i + 1))}, ...p.map(([r, v]) => ({text: `${won(v)} (${r > 0 ? "+" : ""}${num(r, 1)}%)`}))]));
}

/* ---------- 상태 표시 ---------- */
function drawStatus() {
  const warn = [];
  if (lastError) warn.push(data ? `새 자료를 확인하지 못했습니다. 마지막으로 받은 자료를 보여드립니다. (${lastError})` : `자료를 불러오지 못했습니다. (${lastError})` + (location.protocol === "file:" ? " 이 파일은 GitHub Pages 주소로 열어야 합니다." : ""));
  set($("conn"), lastError ? "● 연결 오류" : data ? "● 연결됨" : "● 연결 중", lastError ? "warn" : data ? "ok" : "");
  if (data) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone: "America/New_York", weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23"}).formatToParts(new Date()).map(q => [q.type, q.value]));
    const min = +p.hour * 60 + +p.minute, window_ = !["Sat", "Sun"].includes(p.weekday) && min >= 300 && min < 1200;
    const age = Date.now() / 1000 - data.generatedAt, late = age > (window_ ? 설정.장중지연_분 * 60 : 설정.마감후지연_일 * 86400);
    const now = session();
    set($("market"), late ? "지연" : {pre: "장전 거래 중", open: "미국장 열림", post: "장후 거래 중", closed: "미국장 닫힘"}[now], late ? "warn" : "");
    if (late) warn.push(`자료가 ${age > 172800 ? Math.floor(age / 86400) + "일" : Math.floor(age / 60) + "분"} 전에 모은 것입니다. 지금 가격과 다를 수 있습니다.`);
    const missing = Object.entries(data.tickers).filter(([, x]) => !x || x.stale).map(([t]) => t);
    if (missing.length) warn.push(`이번에 시세를 받지 못한 종목: ${missing.join(", ")}`);
    const times = Object.values(data.tickers).filter(Boolean).map(x => x.time);
    set($("stamp"), `시세 ${kst(Math.max(...times))} · 수집 ${kst(data.generatedAt)}`);
    const ins = Object.entries(data.insider), bad = ins.filter(([, x]) => !x.ok).map(([t]) => t);
    set($("insiderState"), !ins.length || bad.length === ins.length ? "데이터 없음: 이번에 받지 못함" : `회사 ${ins.length - bad.length}곳 확인. 제출 사실만 표시하고 매수·매도 구분은 없음` + (bad.length ? ` (실패: ${bad.join(", ")})` : ""));
  }
  $("notice").hidden = !warn.length; set($("notice"), warn.join(" ")); if (data) PriceChart.note();
}

/* ---------- 새 자료 확인 ---------- */
async function load(path) {
  const r = await fetch(path, {cache: "no-store", signal: AbortSignal.timeout(15000)});
  if (!r.ok) throw new Error("응답 " + r.status);
  return r.json();
}
async function check() {
  if (busy) return; busy = true;
  try {
    const s = await load(ROOT + "status.json?t=" + Date.now());
    if (!data || s.generatedAt > data.generatedAt) {
      const next = await load(ROOT + "data.json?v=" + s.generatedAt);
      if (!data || next.generatedAt > data.generatedAt) apply(next);
    }
    lastError = "";
    set($("checked"), "마지막 확인 " + new Date().toLocaleTimeString("ko-KR", {timeZone: "Asia/Seoul", hourCycle: "h23"}));
  } catch (e) { console.error(e); lastError = e.name === "TimeoutError" ? "응답이 늦음" : e.message.startsWith("응답") ? e.message : "인터넷 또는 주소 확인 필요"; }
  finally { busy = false; drawStatus(); }
}
function apply(next) {
  const before = data, first = !data;
  data = next;
  try { signals = build(); } catch (e) { data = before; if (before) signals = build(); throw e; }
  const fresh = known ? signals.filter(s => !known.has(s.id)) : [];
  known = new Set([...(known || []), ...signals.map(s => s.id)]);
  selected ??= Object.keys(data.tickers)[0];
  drawCards(new Set(fresh.map(s => s.ticker))); drawFeed(); drawRules(); drawReport(); if (first) PriceChart.show(selected); else PriceChart.refresh(); Forecast.load(); Mock.update(); Dividend.update();
  if (fresh.length && !CUT) { set($("live"), "새 신호: " + fresh.map(s => s.ticker + " " + 종류[s.type].이름).join(", ")); if (sound) beep(); }
}
function beep() {
  audio ??= new AudioContext(); audio.resume();
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.frequency.value = 880; g.gain.setValueAtTime(.15, t); g.gain.exponentialRampToValueAtTime(.001, t + .4);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .4);
}

/* ---------- 단추 ---------- */
$("sound").onclick = () => { sound = !sound; $("sound").setAttribute("aria-pressed", sound); set($("sound"), sound ? "소리 켜짐" : "소리 꺼짐"); if (sound) beep(); };
for (const k in 종류) { $("fType").append(new Option(종류[k].이름, k)); $("sType").append(new Option(종류[k].이름, k)); }
$("fTicker").onchange = $("fType").onchange = () => { if (data) drawFeed(); };
$("sType").onchange = () => { if (data) drawCards(); };
$("pick").onchange = () => pickTicker($("pick").value);
function pickTicker(t) { selected = t; drawCards(); PriceChart.show(t); if (innerWidth <= 860) $("chartPanel").scrollIntoView({block: "start"}); }
// 탭: 넓은 화면에서는 오른쪽 칸만, 좁은 화면에서는 아래 전체를 바꿈
const wide = matchMedia("(min-width: 1181px)");
let tab = "desk";
function drawTabs() {
  if (wide.matches && !$("side").querySelector(`[data-tab="${tab}"]`)) tab = "desk";
  document.querySelectorAll("[data-tab]").forEach(p => p.classList.toggle("on", p.dataset.tab === tab));
  document.querySelectorAll("#tabs button").forEach(b => { b.setAttribute("aria-selected", b.dataset.go === tab); b.tabIndex = b.dataset.go === tab ? 0 : -1; });
}
document.querySelectorAll("#tabs button").forEach(b => { b.onclick = () => { tab = b.dataset.go; drawTabs(); }; });
function goTab(k) { tab = k; drawTabs(); }
$("tabs").onkeydown = e => { const m = {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (!m) return; const l = [...document.querySelectorAll("#tabs button")].filter(b => b.offsetParent), i = l.findIndex(b => b.dataset.go === tab), n = l[(i + m + l.length) % l.length]; n.click(); n.focus(); };
wide.addEventListener("change", drawTabs); drawTabs();
Dividend.init(); Mock.init(); Desk.init(); PriceChart.init();
document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
drawPension(); check(); setInterval(check, 설정.확인주기_초 * 1000);
