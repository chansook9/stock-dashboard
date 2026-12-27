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
  function weekClosed(bars) { const w = Calc.weekly(bars), last = w.at(-1)?.[0], today = nyDate(data.generatedAt * 1000); if (last && wday(last) !== 4 && wday(today) < 5 && monday(today) === monday(last)) w.pop(); return w; }
  const pack = (t, bars) => { const d = closed(bars), w = weekClosed(d); return {day: {t, b: d, x: Prob.scores(d, "day")}, week: {t, b: w, x: Prob.scores(w, "week")}}; };
  const rest = () => new Promise(r => setTimeout(r, 0));
  async function load_() {
    if (!data || state === "busy" || loadedFor === data.market.lastDone) return; state = "busy"; const day = data.market.lastDone, names = Object.keys(data.tickers), got = {}; let done = 0; missing = [];
    const work = async () => { for (let t; (t = names.shift());) { try { const r = await load(`${ROOT}hist/${t}.json?v=${data.generatedAt}`); if (!r.bars?.length) throw new Error("빈 자료"); got[t] = pack(t, r.bars); } catch (e) { console.error(e); missing.push(t); } done++; if (!pool.day.length) $("probDate").textContent = `과거 자료를 모으는 중입니다. (${done}/${Object.keys(data.tickers).length})`; await rest(); } };
    await Promise.all([work(), work(), work(), work()]);
    const list = Object.keys(data.tickers).filter(t => got[t]).map(t => got[t]); state = "done"; loadedFor = missing.length > 5 ? null : day;     // 많이 빠졌으면 다음 확인 때 다시 시도
    if (list.length) { pool = {day: list.map(x => x.day), week: list.map(x => x.week)}; cache.clear(); tests.clear(); } draw(); test();
  }
  function show(t, bars) {
    const same = t === ticker && mine && bars && mine.last === closed(bars).at(-1)?.[0]; ticker = t; if (!same) { mine = bars ? {...pack(t, bars), last: closed(bars).at(-1)?.[0]} : null; cache.clear(); votesCache = {}; focusAt = null; }
    line = null; if (chart) chart.removeOverlay({groupId: "예측"}); draw(); if (!same) test();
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
  function chip(kind, r) {
    const box = make("span"), k = kind === "day" ? "일봉" : "주봉", a = r?.at[1]; box.append(`${k} `); if (!a) { box.append(state === "done" ? "판단할 자료 없음" : "계산 중"); return box; }
    box.append(make("b", 색[a.call], `${아이콘[a.call]} ${판단[a.call].slice(0, 2)}`), a.p === null ? " · 비슷한 과거 없음" : ` ${kind === "day" ? "20일 뒤" : "4주 뒤"} 오를 확률 ${p0(a.p)} (평소 ${p0(a.base)})`); return box;
  }
  function draw() {
    const date = focusDate(), d = judge("day", date), w = judge("week", date), kind = host?.opt.period === "week" ? "week" : "day", r = kind === "week" ? w : d;
    const head = d || w ? make("span", "sub", `${date ? "커서" : "최근 마감"}\n${date ?? d?.day ?? w?.day ?? ""}`) : null; $("verdict").replaceChildren(...[head, chip("day", d), chip("week", w)].filter(Boolean));
    if (!mine) { $("probDate").textContent = "데이터 없음"; for (const k of ["probTable", "probWhy", "probVote", "probTest"]) $(k).replaceChildren(); return; }
    if (d || w) $("probDate").textContent = `${ticker} · 일봉 ${d?.day ?? "–"}, 주봉 ${w?.day ?? "–"} 마감 기준${date ? " (커서 위치. 그날까지의 자료만 사용)" : ""}${missing.length ? ` · 못 받은 종목: ${missing.join(", ")}` : ""}`; else if (state === "done") $("probDate").textContent = "비슷한 과거를 찾을 자료를 받지 못했습니다.";
    const rows = []; for (const [k, q] of [["day", d], ["week", w]]) q?.at.forEach((a, n) => rows.push([{text: 뜻[k][n]}, {text: `${아이콘[a.call]} ${판단[a.call]}`, cls: 색[a.call]}, {text: a.p == null ? "–" : `${p0(a.p)} (${p0(a.base)})`}, {text: a.n + "번"}, {text: a.mid == null ? "–" : `${pct(a.mid)} (${pct(a.low, 0)}~${pct(a.high, 0)})`}]));
    if (rows.length) fill($("probTable"), ["언제", "판단", "오를 확률 (평소)", "비슷한 과거", "가운데 수익 (10~90%)"], rows); else $("probTable").replaceChildren();
    const why = r?.at[1]?.why; $("probWhy").replaceChildren(...(r ? [...reasons(kind, r.i).map(t => li(t)), ...(why ? [li("보류한 이유: " + why, "warn")] : [])] : []));
    const i = r?.i ?? mine[kind].b.length - 1, v = votes(kind).v; $("probVote").replaceChildren(...Prob.지표이름.map((n, k) => li(`${n}: ${v[k][i] > 0 ? "▲ 최근 매수 쪽으로 바뀜" : v[k][i] < 0 ? "▼ 최근 매도 쪽으로 바뀜" : "– 최근 5봉 안에 바뀌지 않음"}`, v[k][i] > 0 ? "up" : v[k][i] < 0 ? "down" : "")));
    const f = data.insider[ticker]; $("probIns").textContent = !f ? "해당 없음: ETF이거나 회사 번호가 등록되지 않은 종목입니다." : `최근 45일 ${f.filings.reduce((a, q) => a + q.count, 0)}건. 차트 아래쪽의 '내' 표시를 누르면 원문으로 연결됩니다. 이 자료에는 매수·매도 구분이 없어 판단 점수에는 넣지 않습니다.`;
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
    return list.map(s => ({...s, at: DrawCore.toIndex(dates, b[s.i][0], kind)})).filter(s => s.at >= 0 && s.at < dates.length).map(s => ({...s, text: () => { const e = make("span"); e.append(make("b", 색[s.type], `${b[s.i][0]} ${s.type === "buy" ? "매수" : "매도"} 신호`), ` ${s.names.join(", ")}: 5봉 안에 ${s.type === "buy" ? "매수" : "매도"} 쪽으로 바뀜. ${past(kind, list, s, s.i)}`); return e; }}));
  }
  function cross(s) {
    const e = make("span"), b = mine.day.b, i = Prob.before(b, s.date), list = analyse(ticker, {bars: b}).list.filter(q => q.type === "buy" || q.type === "sell"); e.append(make("b", 색[s.type], `${s.date} ${s.type === "buy" ? "매수" : "매도"} (5·20일선)`), ` ${s.reason}. ${past("day", list, s, i)}`); return e;
  }

  /* ---- 커서 위치의 예측선 ---- */
  const room = k => k === "day" ? 21 : k === "week" ? 5 : 0;
  function path(kind, r) {
    const a = r.at[1], h = Prob.봉[kind].앞[1]; if (a.n < Prob.기준.최소사례) return null; if (r.path) return r.path; const c0 = mine[kind].b[r.i][4], out = {mid: [], low: [], high: []};
    for (let k = 1; k <= h; k++) { const g = a.cases.map(([w, j]) => { const b = pool[kind][w].b; return b[j + k][4] / b[j][4]; }).sort((x, y) => x - y); out.mid.push(c0 * Prob.quant(g, .5)); out.low.push(c0 * Prob.quant(g, .1)); out.high.push(c0 * Prob.quant(g, .9)); } return r.path = out;
  }
  let frame = 0;
  function focus(i) { if (i === focusAt) return; focusAt = i; cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { draw(); forecast(); }); }
  function forecast() {
    if (!chart) return; const kind = host.opt.period, hide = () => { if (line) { chart.removeOverlay({groupId: "예측"}); line = null; } };
    if (focusAt === null || !host.opt.fore || !room(kind) || Drawing.active()) return hide(); const r = judge(kind, focusDate()), p = r && path(kind, r); if (!p) return hide();
    const at = DrawCore.toIndex(host.bars.map(b => b[0]), r.day, kind), pt = (v, k) => ({dataIndex: at + k, value: v}), a = r.at[1];
    const points = [pt(mine[kind].b[r.i][4], 0), ...p.mid.map((v, k) => pt(v, k + 1)), ...p.high.map((v, k) => pt(v, k + 1)), ...p.low.map((v, k) => pt(v, k + 1))], extendData = {call: a.call, n: p.mid.length, text: `${뜻[kind][1]} 가운데 ${pct((p.mid.at(-1) / points[0].value - 1) * 100)}`};
    if (line === points.length) chart.overrideOverlay({id: "예측선", points, extendData}); else { hide(); chart.createOverlay({name: "예측", id: "예측선", groupId: "예측", paneId: "candle_pane", lock: true, zLevel: -1, points, extendData, onRightClick: e => e.preventDefault?.()}); line = points.length; }
  }
  function register(h) {
    host = h;
    klinecharts.registerOverlay({name: "예측", totalStep: 99, lock: true, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false, createPointFigures: ({overlay: o, coordinates: c, bounding}) => {
      const {call, n, text} = o.extendData, p = host.colors, col = call === "buy" ? p.up : call === "sell" ? p.down : p.ink, mid = c.slice(0, n + 1), hi = c.slice(n + 1, 2 * n + 1), lo = c.slice(2 * n + 1), dead = {ignoreEvent: true}; if (lo.length !== n) return [];
      return [{type: "polygon", ...dead, attrs: {coordinates: [c[0], ...hi, ...[...lo].reverse()]}, styles: {style: "fill", color: col + "26"}}, {type: "긋기", ...dead, attrs: {coordinates: mid}, styles: {color: p.panel, size: 7}}, {type: "긋기", ...dead, attrs: {coordinates: mid}, styles: {color: col, size: 4}},
        {type: "글상자", ...dead, attrs: {x: mid.at(-1).x - 60, y: Math.max(24, Math.min(...hi.map(q => q.y)) - 4), text, max: bounding.width}, styles: {color: p.ink, back: p.panel, size: 1, edge: col, bold: true}}]; }});
  }
  function ready(c) { chart = c; }

  /* ---- 이 종목 검증: 화면이 멈추지 않게 나눠서 계산 ---- */
  async function test() {
    const run = ++testRun; if (!mine || !pool.day.length) { $("probTest").replaceChildren(); $("probTestNote").textContent = state === "done" ? "자료를 받지 못해 검증하지 못했습니다." : ""; return; }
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
  $("verdict").onclick = () => { goTab("prob"); $("side").scrollIntoView({block: "nearest", behavior: "smooth"}); };
  return {register, ready, load: load_, show, focus, room, agreed, cross, judge, get state() { return state; }, get line() { return line; }, get missing() { return missing; }};
})();
