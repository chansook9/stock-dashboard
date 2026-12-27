/* 판단 화면: 확률 표시, 커서 위치의 예측선, 지표 3개 신호, 검증표. 계산은 prob.js 에 있습니다. */
const Forecast = (() => {
  const $ = id => document.getElementById(id), 판단 = {buy: "구매 우세", sell: "판매 우세", hold: "보류"}, 아이콘 = {buy: "▲", sell: "▼", hold: "■"}, 색 = {buy: "up", sell: "down", hold: ""};
  const 뜻 = {day: ["5거래일 뒤", "20거래일 뒤"], week: ["1주 뒤", "4주 뒤"]};
  // 2026-12-27 에 한 번 계산한 19개 종목 검증 (2023-01-01 ~ 2026-12-24)
  const 전체검증 = [["일봉 5일", 844, 57.5, 55.8, 1.2, .7, 0], ["일봉 20일", 3603, 62.3, 60.6, 3.0, 2.8, 1], ["주봉 1주", 708, 56.8, 55.8, 1.1, .7, 1], ["주봉 4주", 471, 53.9, 61.0, 1.4, 2.7, 0]];
  let host = null, chart = null, ticker = null, mine = null, pool = {day: [], week: []}, state = "wait", loadedFor = null, missing = [], cache = new Map(), focusAt = null, line = null, testRun = 0, tests = new Map();
  const pct = (v, d = 1) => (v > 0 ? "+" : "") + v.toLocaleString("ko-KR", {minimumFractionDigits: d, maximumFractionDigits: d}) + "%", p0 = v => Math.round(v) + "%", li = (t, c) => make("li", c || "", t);

  /* ---- 자료 준비: 마감된 봉만 사용 ---- */
  const wday = d => (new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7, monday = d => Date.parse(d + "T00:00:00Z") - wday(d) * 864e5;
  function closed(bars) { return bars.filter(b => b[0] <= data.market.lastDone); }
  function weekClosed(bars) { const w = Calc.weekly(bars), last = w.at(-1)?.[0], today = CUT ?? nyDate(data.generatedAt * 1000); if (last && wday(last) !== 4 && wday(today) < 5 && monday(today) === monday(last)) w.pop(); return w; }
  const pack = (t, bars) => { const d = closed(bars), w = weekClosed(d); return {day: {t, b: d, x: Prob.scores(d, "day")}, week: {t, b: w, x: Prob.scores(w, "week")}}; };
  const rest = () => new Promise(r => setTimeout(r, 0));
  async function load_() {
    if (!data || state === "busy" || loadedFor === data.market.lastDone) return; state = "busy"; const day = data.market.lastDone, names = Object.keys(data.tickers), got = {}; let done = 0; missing = [];
    const work = async () => { for (let t; (t = names.shift());) { try { const r = await load(`${ROOT}hist/${t}.json?v=${data.generatedAt}`); if (!r.bars?.length) throw new Error("빈 자료"); got[t] = pack(t, r.bars); } catch (e) { console.error(e); missing.push(t); } done++; if (!pool.day.length) $("probDate").textContent = `과거 자료를 모으는 중입니다. (${done}/${Object.keys(data.tickers).length})`; await rest(); } };
    loadLedger(); await Promise.all([work(), work(), work(), work()]);
    const list = Object.keys(data.tickers).filter(t => got[t]).map(t => got[t]); state = "done"; loadedFor = missing.length > 5 ? null : day;     // 많이 빠졌으면 다음 확인 때 다시 시도
    if (list.length) { pool = {day: list.map(x => x.day), week: list.map(x => x.week)}; cache.clear(); tests.clear(); } draw(); test(); loadMonths("SPY"); if (ticker) loadMonths(ticker); Mock.update();
  }
  function show(t, bars) {
    const same = t === ticker && mine && bars && mine.last === closed(bars).at(-1)?.[0]; ticker = t; if (!same) { mine = bars ? {...pack(t, bars), last: closed(bars).at(-1)?.[0]} : null; cache.clear(); votesCache = {}; focusAt = null; if (bars) loadMonths(t); }
    unpin(); line = null; if (chart) chart.removeOverlay({groupId: "예측"}); draw(); if (!same) test();
  }

  /* ---- 판단 ---- */
  function judge(kind, date) {         // date 까지 마감된 마지막 봉의 판단
    const m = mine?.[kind]; if (!m || !m.b.length || !pool[kind].length) return null; const i = date ? Prob.before(m.b, date) : m.b.length - 1; if (i < 0) return null;
    const key = kind + i; if (!cache.has(key)) { if (cache.size > 400) cache.clear(); cache.set(key, {i, day: m.b[i][0], at: Prob.봉[kind].앞.map(h => Prob.at(pool[kind], m.x.s[i], m.b[i][0], h))}); } return cache.get(key);
  }
  const focusDate = () => focusAt === null ? null : host.bars[focusAt]?.[0].slice(0, 10) ?? null;
  function reasons(kind, i) {
    const x = mine[kind].x, s = x.s[i]; if (!s) return ["지표를 계산할 자료가 부족합니다."]; const u = kind === "week" ? "주" : "일", n = Prob.봉[kind].평균, up = x.ma.filter(m => x.c[i] > m[i]).length;
    const all = [[s[0], `추세 ${word(s[0], "강함", "약함")}: ${n.join("·")}${u}선 3개 중 ${up}개 위, MACD ${x.macd[i].hist > 0 ? "상승" : "하락"} 쪽`],
      [s[1], `과열 정도 ${word(s[1], "높음", "낮음")}: RSI ${x.rsi[i].toFixed(0)}, 볼린저밴드 ${x.c[i] > x.bol[i].up ? "위로 벗어남" : x.c[i] < x.bol[i].low ? "아래로 벗어남" : x.c[i] > x.bol[i].mid ? "위쪽 절반" : "아래쪽 절반"}`],
      [s[2], `거래량 ${word(s[2], "들어오는 쪽", "빠지는 쪽")}: 20${u} 평균의 ${(x.v[i] / x.va[i]).toFixed(1)}배, OBV는 평균 ${x.obv[i] > x.oa[i] ? "위" : "아래"}`],
      [s[3], `변동성 ${word(s[3], "큼", "작음")}: 하루 폭(ATR) ${x.atr[i].toFixed(1)}%, 1년 평균 ${x.aa[i].toFixed(1)}%`.replace("하루 폭", kind === "week" ? "한 주 폭" : "하루 폭")]];
    return all.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])).slice(0, 3).map(a => a[1]);
  }
  const word = (v, a, b) => v > .25 ? a : v < -.25 ? b : "보통";

  /* ---- 화면 ---- */
  const tile = (k, v, d, cls = "", bar = null, long = false) => { const t = make("span", "tile"), V = make("span", "v" + (long ? " long" : "") + " " + cls); V.append(...[v].flat()); t.append(make("span", "k", k), V); if (bar) t.append(bar); t.append(make("span", "d", d)); return t; };
  function gauge(p, base, cls) { const g = make("span", "gauge " + cls), i = make("i"), u = make("u"); i.style.width = p + "%"; g.append(i); if (base != null) { u.style.left = base + "%"; g.append(u); } return g; }
  function chance(kind, r) {          // 오를 확률 막대. 노란 눈금은 평소
    const a = r?.at[1], k = `${kind === "day" ? "일봉 · 20일 뒤" : "주봉 · 4주 뒤"} 오를 확률`; if (!a || a.p == null) return tile(k, "–", !a ? state === "done" ? "판단할 자료 없음" : "계산 중" : "비슷한 과거 없음");
    return tile(k, [p0(a.p), make("small", "", `${아이콘[a.call]} ${판단[a.call].slice(0, 2)}`)], `평소 ${p0(a.base)} · 과거 ${a.n}번`, 색[a.call], gauge(a.p, a.base, 색[a.call]));
  }
  function range(r) {
    const k = "20일 뒤 90% 범위", p = r && path("day", r); if (!p) return tile(k, "–", r ? "비슷한 과거가 부족함" : state === "done" ? "판단할 자료 없음" : "계산 중"); const c = mine.day.b[r.i][4], lo = p.low.at(-1), hi = p.high.at(-1);
    return tile(k, `${pct((lo / c - 1) * 100)} ~ ${pct((hi / c - 1) * 100)}`, `$${num(lo)} ~ $${num(hi)}`, "", null, true);
  }
  const 최소구간 = 10; let months = new Map();
  async function loadMonths(t) { if (months.has(t)) return; months.set(t, null); try { const r = await load(`${ROOT}hist/${t}.1mo.json?v=${data.generatedAt}`); months.set(t, r.bars ?? []); } catch (e) { console.error(e); months.set(t, []); } draw(); }
  const hold = (t, k) => { const d = t === ticker ? mine?.day.b : pool.day.find(q => q.t === t)?.b.filter(q => !CUT || q[0] <= CUT), old = months.get(t); return d?.length && old ? Prob.holding(Calc.monthly(d, old).slice(0, -1), k) : null; };
  function year() {
    const k = "1년 들고 있었다면", h = hold(ticker, 12); if (!h) return tile(k, "–", "계산 중"); if (h.gaps < 최소구간) return tile(k, "자료 부족", `상장 뒤 ${h.gaps}년치뿐`, "", null, true);
    return tile(k, [p0(h.up), make("small", "", "올랐음")], `최악 ${pct(h.worst, 0)} · ${h.gaps}년치`, "", gauge(h.up, null, ""));
  }
  // 2026-12-27 계산: 신호마다 그때까지의 자료로 20거래일을 예측해 실제와 비교 (2023년 이후)
  const 예측검증 = [["약세 전환", 766, 90.5, 58.9, 8.1], ["강세 전환", 759, 88.0, 58.9, 8.7], ["커서 일봉", 3690, 92.1, 58.8, 8.5], ["커서 주봉", 3777, 92.3, 60.4, 8.2]];
  function draw() {
    if (!$("probPath").rows.length) fill($("probPath"), ["신호", "횟수", "범위 안 (목표 90%)", "방향 적중", "가운데와의 차이"], 예측검증.map(([a, n, c, d, e]) => [{text: a}, {text: n.toLocaleString("ko-KR") + "번"}, {text: c.toFixed(1) + "%"}, {text: d + "%"}, {text: `평균 ${e}%p`}]));
    const date = focusDate(), d = judge("day", date), w = judge("week", date), kind = host?.opt.period === "week" ? "week" : "day", r = kind === "week" ? w : d;
    $("verdict").replaceChildren(make("span", "when sub", date ? `커서 ${date} 기준 (그날까지의 자료만 사용)` : `최근 마감 ${d?.day ?? w?.day ?? "–"} 기준`), chance("day", d), chance("week", w), range(d), year());
    if (!mine) { $("probDate").textContent = "데이터 없음"; for (const k of ["probTable", "probWhy", "probVote", "probTest", "probLong"]) $(k).replaceChildren(); return; }
    if (d || w) $("probDate").textContent = `${ticker} · 일봉 ${d?.day ?? "–"}, 주봉 ${w?.day ?? "–"} 마감 기준${date ? " (커서 위치. 그날까지의 자료만 사용)" : ""}${missing.length ? ` · 못 받은 종목: ${missing.join(", ")}` : ""}`; else if (state === "done") $("probDate").textContent = "비슷한 과거를 찾을 자료를 받지 못했습니다.";
    const spread = (k, q, n) => { const a = q.at[n]; if (a.n < Prob.기준.최소사례) return "–"; const h = Prob.봉[k].앞[n], p = Prob.path(pool[k], a.cases, 1, h, scale(k, q.i), h), f = v => (v[0] - 1) * 100; return `${pct(f(p.mid))} (${pct(f(p.low), 0)}~${pct(f(p.high), 0)})`; };
    const rows = []; for (const [k, q] of [["day", d], ["week", w]]) q?.at.forEach((a, n) => rows.push([{text: 뜻[k][n]}, {text: `${아이콘[a.call]} ${판단[a.call]}`, cls: 색[a.call]}, {text: a.p == null ? "–" : `${p0(a.p)} (${p0(a.base)})`}, {text: a.n + "번"}, {text: spread(k, q, n)}]));
    if (rows.length) fill($("probTable"), ["언제", "판단", "오를 확률 (평소)", "비슷한 과거", "가운데 (90% 범위)"], rows); else $("probTable").replaceChildren();
    const cell = h => !h ? "–" : h.gaps < 최소구간 ? "자료 부족" : `${p0(h.up)} (최악 ${pct(h.worst, 0)})`; fill($("probLong"), ["들고 있은 기간", ticker + " 오른 비율", "SPY 오른 비율"], [[1, "1개월"], [3, "3개월"], [12, "1년"], [36, "3년"]].map(([k, n]) => [{text: n}, {text: cell(hold(ticker, k))}, {text: cell(hold("SPY", k))}]));
    $("probLongNote").textContent = "상장 뒤 월말 가격으로 셌고 배당은 넣지 않았습니다. 겹치지 않는 구간이 10개보다 적으면 비율을 보여주지 않습니다. 과거에 많이 올랐다고 앞으로도 같다는 뜻은 아닙니다.";
    const why = r?.at[1]?.why; $("probWhy").replaceChildren(...(r ? [...reasons(kind, r.i).map(t => li(t)), ...(why ? [li("보류한 이유: " + why, "warn")] : [])] : []));
    const i = r?.i ?? mine[kind].b.length - 1, v = votes(kind).v; $("probVote").replaceChildren(...Prob.지표이름.map((n, k) => li(`${n}: ${v[k][i] > 0 ? "▲ 최근 강세로 바뀜" : v[k][i] < 0 ? "▼ 최근 약세로 바뀜" : "– 최근 5봉 안에 바뀌지 않음"}`, v[k][i] > 0 ? "up" : v[k][i] < 0 ? "down" : "")));
    const f = data.insider[ticker]; $("probIns").textContent = CUT ? "과거 재생 중에는 표시하지 않습니다." : !f ? "해당 없음: ETF이거나 회사 번호가 등록되지 않은 종목입니다." : `최근 45일 ${f.filings.reduce((a, q) => a + q.count, 0)}건. 차트 아래쪽의 '내' 표시를 누르면 원문으로 연결됩니다. 이 자료에는 매수·매도 구분이 없어 판단 점수에는 넣지 않습니다.`;
  }
  let votesCache = {};
  function votes(kind) { return votesCache[kind] ??= {v: Prob.votes(mine[kind].b, mine[kind].x), list: Prob.agree(mine[kind].b, mine[kind].x)}; }

  // 신호를 눌렀을 때: 이유와, 그 신호가 나온 날까지의 과거 성적
  function past(kind, list, s, i) {
    const b = mine[kind].b, x = mine[kind].x, h = Prob.봉[kind].앞[1], r = Prob.record(b, list, s.type, h, i), any = Prob.record(b, b.map((_, j) => ({i: j, type: "x"})).filter(q => x.s[q.i]), "x", h, i);
    return `이 종목에서 그 전까지 같은 신호 ${r.n}번${r.n ? `: ${뜻[kind][1]} 오른 비율 ${p0(r.up)}, 평균 ${pct(r.avg)}` : ""}${any.n ? ` (아무 날이나 ${p0(any.up)}, ${pct(any.avg)})` : ""}.${r.n < 30 ? " 횟수가 적어 믿기 어렵습니다." : ""}`;
  }
  function agreed(kind, dates) {
    if (!mine) return []; const {list} = votes(kind), b = mine[kind].b;
    return list.map(s => ({...s, at: DrawCore.toIndex(dates, b[s.i][0], kind)})).filter(s => s.at >= 0 && s.at < dates.length).map(s => ({...s, text: () => { const e = make("div"); const q = pool[kind].length ? Prob.turnRate(pool[kind], s.type, b[s.i][0], Prob.봉[kind].앞[1]) : null, name = s.type === "buy" ? "강세" : "약세";
      const top = make("div"); top.append(make("b", 색[s.type], `${b[s.i][0]} ${name} 전환`)); if (q?.n >= Prob.기준.최소사례) { const v = make("b", "", ` · ${뜻[kind][1]} 뜻대로 ${s.type === "buy" ? "오른" : "내린"} 비율 ${p0(q.p)} (아무 날 ${p0(q.base)})`); v.style.color = "var(--ink)"; top.append(v); } top.style.fontSize = "16px";
      e.append(top, `${s.names.join(", ")}: 5봉 안에 ${name}로 바뀜. ${past(kind, list, s, s.i)}`); if (pool[kind].length) e.append(play(kind, s)); return e; }}));
  }
  function cross(s) {
    const e = make("span"), b = mine.day.b, i = Prob.before(b, s.date), list = analyse(ticker, {bars: b}).list.filter(q => q.type === "buy" || q.type === "sell"); e.append(make("b", 색[s.type], `${s.date} ${s.type === "buy" ? "강세 전환" : "약세 전환"} (5·20일선)`), ` ${s.reason}. ${past("day", list, s, i)}`); return e;
  }

  /* ---- 커서 위치의 예측선 ---- */
  const room = k => k === "day" ? 21 : k === "week" ? 5 : 0;
  const scale = (kind, i) => mine[kind].x.atr[i];
  function path(kind, r) { const a = r.at[1]; if (a.n < Prob.기준.최소사례) return null; return r.path ??= Prob.path(pool[kind], a.cases, mine[kind].b[r.i][4], Prob.봉[kind].앞[1], scale(kind, r.i)); }
  let frame = 0;
  function focus(i) { if (i === focusAt) return; focusAt = i; cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { draw(); forecast(); }); }
  const hide = () => { if (line) { chart.removeOverlay({groupId: "예측"}); line = null; } };
  function put(kind, i, p, call, name) {     // i번째 봉에서 시작하는 예측선
    const m = mine[kind].b, at = DrawCore.toIndex(host.bars.map(b => b[0]), m[i][0], kind), pt = (v, k) => ({dataIndex: at + k, value: v});
    const points = [pt(m[i][4], 0), ...p.mid.map((v, k) => pt(v, k + 1)), ...p.high.map((v, k) => pt(v, k + 1)), ...p.low.map((v, k) => pt(v, k + 1))], extendData = {call, n: p.mid.length, text: `${name} ${pct((p.mid.at(-1) / m[i][4] - 1) * 100)}`};
    if (line === points.length) chart.overrideOverlay({id: "예측선", points, extendData}); else { hide(); chart.createOverlay({name: "예측", id: "예측선", groupId: "예측", paneId: "candle_pane", lock: true, zLevel: -1, points, extendData, onRightClick: e => e.preventDefault?.()}); line = points.length; }
  }
  function forecast() {
    if (!chart || pinned) return; const kind = host.opt.period;
    if (focusAt === null || !host.opt.fore || !room(kind) || Drawing.active()) return hide(); const r = judge(kind, focusDate()), p = r && path(kind, r); if (!p) return hide();
    put(kind, r.i, p, r.at[1].call, `${뜻[kind][1]} 가운데`);
  }

  /* ---- 강세·약세 전환 표시를 눌렀을 때: 같은 신호의 과거로 예측하고, 실제가 어떻게 갔는지 하루씩 따라가며 비교 ---- */
  let pinned = null, timer = 0;
  function unpin() { clearInterval(timer); if (!pinned) return; pinned = null; if (chart) { chart.removeOverlay({groupId: "실제"}); hide(); } }
  function play(kind, s) {
    unpin(); const {b} = mine[kind], h = Prob.봉[kind].앞[1], u = kind === "week" ? "주" : "거래일", box = make("div", "", ""), cases = Prob.sameSignal(pool[kind], s.type, b[s.i][0], h); box.style.marginTop = "6px";
    if (cases.length < Prob.기준.최소사례) { box.textContent = `비교할 같은 신호가 ${cases.length}번뿐이라 예측선을 그리지 않습니다.`; return box; }
    const p = Prob.path(pool[kind], cases, b[s.i][4], h, scale(kind, s.i)), real = b.slice(s.i, s.i + h + 1).map(q => q[4]), n = real.length - 1, me = pinned = {}; put(kind, s.i, p, s.type, "예측");
    const at = DrawCore.toIndex(host.bars.map(q => q[0]), b[s.i][0], kind), text = make("span"), again = make("button", "small", "다시 보기"), close = make("button", "small", "닫기"), row = make("div", "bar"); row.append(again, close); box.append(text, row);
    const word = k => { const go = (real[k] / real[0] - 1) * 100, guess = (p.mid[k - 1] / real[0] - 1) * 100, inn = real[k] >= p.low[k - 1] && real[k] <= p.high[k - 1]; return `${k}${u} 뒤: 예측 ${pct(guess)}, 실제 ${pct(go)}, 예측 범위 ${inn ? "안" : "밖"}.`; };
    const frame_ = k => { if (pinned !== me) return clearInterval(timer); chart.removeOverlay({groupId: "실제"}); chart.createOverlay({name: "실제", id: "실제선", groupId: "실제", paneId: "candle_pane", lock: true, zLevel: 1, extendData: `실제 ${pct((real[k] / real[0] - 1) * 100)}`, points: real.slice(0, k + 1).map((v, j) => ({dataIndex: at + j, value: v})), onRightClick: e => e.preventDefault?.()});
      text.textContent = `같은 신호 ${cases.length.toLocaleString("ko-KR")}번(19개 종목, 그날까지)으로 그렸습니다. ${word(k)}${k === n ? (n < h ? ` 아직 ${n}${u}만 지났습니다.` : "") + tally(kind, s.type) : ""}`; };
    const run = () => { clearInterval(timer); if (!n) { text.textContent = `같은 신호 ${cases.length.toLocaleString("ko-KR")}번(19개 종목, 그날까지)으로 그렸습니다. 방금 나온 신호라 비교할 실제 가격이 아직 없습니다.${tally(kind, s.type)}`; again.hidden = true; return; }
      if (matchMedia("(prefers-reduced-motion:reduce)").matches) return frame_(n); let k = 1; frame_(k); timer = setInterval(() => { if (k >= n) return clearInterval(timer); frame_(++k); }, kind === "week" ? 500 : 160); };
    again.onclick = run; close.onclick = () => { unpin(); $("sigNote").textContent = "차트의 표시를 누르면 이유와 과거 성적이 나옵니다."; }; run(); return box;
  }
  // 이 종목의 같은 신호마다 그때까지의 자료로 예측했을 때, 실제가 범위 안에 든 비율
  function tally(kind, type) {
    const key = "맞음" + type, m = mine[kind], h = Prob.봉[kind].앞[1]; if (!m[key]) { let n = 0, inn = 0; for (const s of Prob.signals(m)) { if (s.type !== type || s.i + h >= m.b.length) continue; const c = Prob.sameSignal(pool[kind], type, m.b[s.i][0], h); if (c.length < Prob.기준.최소사례) continue; const p = Prob.path(pool[kind], c, m.b[s.i][4], h, scale(kind, s.i), h), v = m.b[s.i + h][4]; n++; if (v >= p.low[0] && v <= p.high[0]) inn++; } m[key] = {n, inn}; }
    const {n, inn} = m[key]; return n ? ` 이 종목에서 지금까지 ${n}번 중 ${inn}번(${p0(inn / n * 100)})이 범위 안에서 끝났습니다. 목표는 90%입니다.` : "";
  }
  function register(h) {
    host = h;
    klinecharts.registerOverlay({name: "실제", totalStep: 99, lock: true, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false, createPointFigures: ({overlay: o, coordinates: c, bounding}) => {
      const p = host.colors, col = host.opt.theme === "dark" ? "#fbb315" : "#8a5a00", dead = {ignoreEvent: true}, e = c.at(-1); return [{type: "긋기", ...dead, attrs: {coordinates: c}, styles: {color: p.panel, size: 7}}, {type: "긋기", ...dead, attrs: {coordinates: c}, styles: {color: col, size: 4}}, {type: "circle", ...dead, attrs: {x: e.x, y: e.y, r: 6}, styles: {style: "stroke_fill", color: col, borderColor: p.panel, borderSize: 2}},
        {type: "글상자", ...dead, attrs: {x: e.x + 8, y: Math.min(bounding.height - 4, e.y + 34), text: o.extendData, max: bounding.width}, styles: {color: p.ink, back: p.panel, size: 1, edge: col, bold: true}}]; }});
    klinecharts.registerOverlay({name: "예측", totalStep: 99, lock: true, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false, createPointFigures: ({overlay: o, coordinates: c, bounding}) => {
      const {call, n, text} = o.extendData, p = host.colors, col = call === "buy" ? p.up : call === "sell" ? p.down : p.ink, mid = c.slice(0, n + 1), hi = c.slice(n + 1, 2 * n + 1), lo = c.slice(2 * n + 1), dead = {ignoreEvent: true}; if (lo.length !== n) return [];
      return [{type: "polygon", ...dead, attrs: {coordinates: [c[0], ...hi, ...[...lo].reverse()]}, styles: {style: "fill", color: col + "26"}}, {type: "긋기", ...dead, attrs: {coordinates: mid}, styles: {color: p.panel, size: 7}}, {type: "긋기", ...dead, attrs: {coordinates: mid}, styles: {color: col, size: 4}},
        {type: "글상자", ...dead, attrs: {x: mid.at(-1).x - 60, y: Math.max(24, Math.min(...hi.map(q => q.y)) - 4), text, max: bounding.width}, styles: {color: p.ink, back: p.panel, size: 1, edge: col, bold: true}}]; }});
  }
  function ready(c) { chart = c; }

  /* ---- 예측 장부: ledger.cjs 가 마감 뒤 저장하고 20거래일 뒤 채점한 결과 ---- */
  async function loadLedger() {
    let l; try { l = await load(`${ROOT}ledger.json?v=${data.generatedAt}`); } catch (e) { console.error(e); $("ledger").textContent = "장부를 불러오지 못했습니다."; return; }
    const n = l.scored, f = v => p0(v / n * 100); $("ledger").textContent = `${l.first}부터 ${l.days}일, 예측 ${l.count.toLocaleString("ko-KR")}개를 저장했습니다. ` + (n ? `채점한 ${n.toLocaleString("ko-KR")}개 중 90% 범위 안 ${f(l.inside)}, 방향 적중 ${f(l.hit)} (늘 평소대로 답하면 ${f(l.baseHit)}).${l.scoredDays < 20 ? " 아직 채점한 날이 적어 우연일 수 있습니다." : ""}` : `첫 채점은 ${l.due} 마감 뒤쯤입니다.`);
    if (l.recent.length) fill($("ledgerTable"), ["예측한 날", "종목", "90% 범위", "실제", "결과"], l.recent.map(r => [{text: r.date}, {text: r.ticker}, {text: `${pct(r.low, 0)}~${pct(r.high, 0)}`}, {text: pct(r.real), cls: tone(r.real)}, {text: r.inside ? "범위 안" : "벗어남", cls: r.inside ? "ok" : "warn"}]));
  }

  /* ---- 이 종목 검증: 화면이 멈추지 않게 나눠서 계산 ---- */
  async function test() {
    const run = ++testRun; if (CUT) return; if (!mine || !pool.day.length) { $("probTest").replaceChildren(); $("probTestNote").textContent = state === "done" ? "자료를 받지 못해 검증하지 못했습니다." : ""; return; }
    fill($("probAll"), ["기준", "구매 판단", "오른 비율 (아무 날)", "평균 (아무 날)", "보유를 이긴 종목"], 전체검증.map(([a, n, u, b, m, q, w]) => [{text: a}, {text: n.toLocaleString("ko-KR") + "번"}, {text: `${u}% (${b}%)`}, {text: `${pct(m)} (${pct(q)})`}, {text: `${w}/19`}]));
    const key = ticker + loadedFor; if (!tests.has(key)) {
      $("probTestNote").textContent = "검증을 계산하는 중입니다."; $("probTest").replaceChildren(); const m = mine, P = pool, out = []; await new Promise(r => setTimeout(r, 400));
      for (const kind of ["day", "week"]) { const {b, x} = m[kind], hs = Prob.봉[kind].앞, calls = hs.map(() => []); let t = performance.now();
        for (let i = 0; i < b.length; i++) { if (b[i][0] < Prob.기준.검증시작 || !x.s[i]) continue; hs.forEach((h, k) => { calls[k][i] = Prob.at(P[kind], x.s[i], b[i][0], h).call; }); if (performance.now() - t > 12) { await rest(); if (run !== testRun) return; t = performance.now(); } }
        hs.forEach((h, k) => out.push([`${kind === "day" ? "일봉" : "주봉"} ${뜻[kind][k].replace("거래일 뒤", "일").replace(" 뒤", "")}`, Prob.trade(b, calls[k], h, Prob.기준.검증시작)])); }
      if (run !== testRun) return; tests.set(key, out); }
    const out = tests.get(key), f = (v, s = pct) => v == null ? "–" : s(v), one = out.find(([, r]) => r.from)?.[1];
    fill($("probTest"), ["기준", "거래", "적중률", "평균", "비용 뺀 합계", "그냥 보유", "최대 하락 (보유)"], out.map(([a, r]) => [{text: a}, {text: r.trades + "번"}, {text: f(r.hit, p0)}, {text: f(r.avg)}, {text: f(r.net, v => pct(v, 0)), cls: r.net > r.hold ? "ok" : ""}, {text: f(r.hold, v => pct(v, 0))}, {text: r.hold == null ? "–" : `${pct(r.dd, 0)} (${pct(r.holdDD, 0)})`}]));
    const win = out.filter(([, r]) => r.net > r.hold).length; $("probTestNote").textContent = one ? `${one.from} ~ ${one.to}. '구매 우세'일 때만 사서 정한 기간 뒤에 판 결과입니다. ${win ? `4가지 중 ${win}가지가 그냥 보유보다 나았습니다.` : "4가지 모두 그냥 보유보다 못했습니다."}` : "검증할 만큼 자료가 쌓이지 않았습니다.";
  }
  $("verdict").onclick = () => { goTab("prob"); if (innerWidth <= 1180) $("tabs").scrollIntoView({block: "start", behavior: "smooth"}); };
  // 모의투자가 쓰는 자료: 마감된 일봉 전체, 그날의 20거래일 예측
  const entry = t => pool.day.find(q => q.t === t) ?? null, bars_ = t => entry(t)?.b ?? null;
  function app(t, day) { const d = entry(t); if (!d) return null; const i = Prob.before(d.b, day); if (i < 0 || !d.x.s[i]) return null; const a = Prob.at(pool.day, d.x.s[i], day, 20); return a.n >= Prob.기준.최소사례 ? {p: a.p, base: a.base} : null; }
  // 마지막 마감 기준 20거래일 확률과 90% 범위 (레드팀 근거)
  function outlook(t) { const d = entry(t); if (!d) return null; const i = d.b.length - 1, s = d.x.s[i]; if (!s) return null; const at = Prob.at(pool.day, s, d.b[i][0], 20); if (at.n < Prob.기준.최소사례) return null; const p = Prob.path(pool.day, at.cases, 1, 20, d.x.atr[i], 20); return {at, range: {low: (p.low[0] - 1) * 100, high: (p.high[0] - 1) * 100}}; }
  return {entry, bars: bars_, app, outlook, register, ready, load: load_, show, focus, room, agreed, cross, judge, get state() { return state; }, unpin, get pinned() { return !!pinned; }, get line() { return line; }, get missing() { return missing; }};
})();
