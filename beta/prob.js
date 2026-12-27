/* 확률과 신호 계산. 어떤 날의 판단에는 그날 종가까지의 자료만 씁니다. 매매는 다음 봉 시가로 계산합니다.
   봉 형식: [날짜, 시가, 고가, 저가, 종가, 거래량] */
const Prob = (() => {
  const C = typeof Calc !== "undefined" ? Calc : require("./calc.js");
  // 기준은 2022년까지의 자료로 정하고, 2023년 이후로 검증했습니다.
  const 기준 = {반경: .5, 최소사례: 30, 차이: 5, 비용: .3, 검증시작: "2023-01-01", 신호창: 5, 신호개수: 3};
  const 봉 = {day: {평균: [20, 50, 200], 앞: [5, 20], 한해: 252, 단위: "거래일"}, week: {평균: [4, 10, 40], 앞: [1, 4], 한해: 52, 단위: "주"}};
  const cut = (x, a = -1, b = 1) => Math.max(a, Math.min(b, x)), sg = x => Math.sign(x);

  // 네 가지 점수 (-1~1): 추세, 과열, 거래량, 변동성. 자료가 부족하면 null
  function scores(b, kind) {
    const k = 봉[kind], c = b.map(x => x[4]), v = b.map(x => x[5]), ma = k.평균.map(n => C.sma(c, n)), macd = C.macd(c), rsi = C.rsi(c), bol = C.boll(c), obv = C.obv(c, v), oa = C.sma(obv, 20), va = C.sma(v, 20);
    const atr = C.atr(b).map((x, i) => x === null ? null : x / c[i] * 100), first = atr.findIndex(x => x !== null), aa = first < 0 ? [] : [...Array(first).fill(null), ...C.sma(atr.slice(first), k.한해)];
    const s = b.map((_, i) => { if (ma[2][i] === null || macd[i].hist == null || rsi[i] === null || bol[i].mid === null || oa[i] === null || !va[i] || aa[i] == null || !v[i]) return null;
      const pos = bol[i].up > bol[i].low ? (c[i] - bol[i].low) / (bol[i].up - bol[i].low) : .5;
      return [(ma.reduce((q, m) => q + sg(c[i] - m[i]), 0) + sg(macd[i].hist)) / 4, (cut((rsi[i] - 50) / 30) + cut(pos * 2 - 1)) / 2, (cut(Math.log2(v[i] / va[i])) + sg(obv[i] - oa[i])) / 2, cut(Math.log2(atr[i] / aa[i]))]; });
    return {s, c, ma, macd, rsi, bol, obv, oa, va, v, atr, aa};
  }
  const quant = (a, q) => { const p = (a.length - 1) * q, l = Math.floor(p); return a[l] + (a[Math.min(l + 1, a.length - 1)] - a[l]) * (p - l); };

  // 여러 종목의 과거를 한데 모음. pool = [{t, b: 봉, x: scores()}]
  const before = (b, day) => { let lo = -1, hi = b.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (b[m][0] <= day) lo = m; else hi = m - 1; } return lo; };   // day 이하인 마지막 봉
  // j 다음 봉 시가에 사서 h봉 뒤 시가까지의 수익과, 그때까지 센 [날 수, 오른 날 수]
  function ahead({b, x}, h) {
    const g = x["앞" + h] ??= b.map((q, j) => j + 1 + h < b.length ? b[j + 1 + h][1] / b[j + 1][1] - 1 : null);
    const cu = x["누적" + h] ??= g.reduce((o, q, j) => { const [n, m] = o.at(-1) ?? [0, 0]; o.push(x.s[j] && q !== null ? [n + 1, m + (q > 0 ? 1 : 0)] : [n, m]); return o; }, []); return {g, cu};
  }
  // now(점수)와 비슷했던 과거로 h봉 뒤 전망. day 까지 결과가 이미 나온 사례만 쓰고, 같은 종목의 사례는 기간이 겹치지 않게 고름
  function at(pool, now, day, h, r = 기준.반경) {
    if (!now) return {n: 0, call: "hold", why: "지표를 계산할 자료가 부족합니다."};
    const got = [], cases = [], rr = r * r; let up = 0, all = 0;
    pool.forEach((d, w) => { let last = Infinity; const {b, x} = d, {g, cu} = ahead(d, h);
      const end = before(b, day) - h - 1; if (end < 0) return; all += cu[end][0]; up += cu[end][1];
      for (let j = end; j >= 0; j--) { const q = x.s[j]; if (!q || last - j <= h) continue; const d = (q[0] - now[0]) ** 2 + (q[1] - now[1]) ** 2 + (q[2] - now[2]) ** 2 + (q[3] - now[3]) ** 2; if (d <= rr) { got.push(g[j] * 100); cases.push([w, j]); last = j; } } });
    if (!all) return {n: 0, call: "hold", why: "지표를 계산할 자료가 부족합니다."};
    const n = got.length, base = up / all * 100, p = n ? got.filter(q => q > 0).length / n * 100 : null; got.sort((a, c) => a - c);
    const out = {n, base, p, cases, mid: n ? quant(got, .5) : null, low: n ? quant(got, .05) : null, high: n ? quant(got, .95) : null, call: "hold", why: ""};
    if (n < 기준.최소사례) out.why = `비슷한 과거가 ${n}번뿐입니다 (기준 ${기준.최소사례}번).`;
    else if (Math.abs(p - base) < 기준.차이) out.why = `평소와 차이가 ${Math.abs(p - base).toFixed(1)}%p로 작습니다 (기준 ${기준.차이}%p).`;
    else if (p > base && p > 50 && out.mid > 기준.비용) out.call = "buy"; else if (p < base && p < 50) out.call = "sell";
    else out.why = p > base ? "평소보다 높지만 오른 폭이 비용보다 작습니다." : "평소보다 낮지만 그래도 오른 경우가 더 많았습니다.";
    return out;
  }

  // 구매 판단일 때만 들고 있고, h봉 뒤 다음 시가에 파는 방식의 성적
  function trade(b, calls, h, from, to = "9999") {
    let i = b.findIndex((q, k) => q[0] >= from && calls[k] !== undefined); const none = {trades: 0}; if (i < 0) return none;
    let end = b.length - 1; while (end > 0 && b[end][0] >= to) end--;
    const start = i, r = [], eq = [1]; let cash = 1, peak = 1, dd = 0;
    for (; i + 1 + h <= end;) { if (calls[i] !== "buy") { i++; continue; }
      const inn = b[i + 1][1]; for (let k = i + 1; k <= i + h; k++) { const e = cash * b[k][4] / inn; peak = Math.max(peak, e); dd = Math.min(dd, e / peak - 1); }
      const q = b[i + 1 + h][1] / inn - 1; r.push(q * 100); cash *= 1 + q - 기준.비용 / 100; peak = Math.max(peak, cash); dd = Math.min(dd, cash / peak - 1); i += h; }
    if (start + 1 >= end) return none;
    let hp = 0, hd = 0; for (let k = start + 1; k <= end; k++) { hp = Math.max(hp, b[k][4]); hd = Math.min(hd, b[k][4] / hp - 1); }
    return {trades: r.length, hit: r.length ? r.filter(q => q > 0).length / r.length * 100 : null, avg: r.length ? r.reduce((a, q) => a + q, 0) / r.length : null, net: (cash - 1) * 100, dd: dd * 100, hold: (b[end][4] / b[start + 1][1] - 1) * 100, holdDD: hd * 100, from: b[start][0], to: b[end][0], held: r.length * h / (end - start) * 100};
  }

  // 보조지표 다섯 가지가 최근 며칠 안에 방향을 바꿨는지 (1 매수, -1 매도, 0 없음)
  const 지표이름 = ["RSI", "MACD", "볼린저밴드", "OBV", "DMI"];
  function votes(b, x, win = 기준.신호창) {
    const d = C.dmi(b), turn = f => { const s = b.map((_, i) => f(i)), out = Array(b.length).fill(0); let v = 0, age = 1e9; for (let i = 1; i < b.length; i++) { age++; if (s[i] && s[i - 1] !== s[i] && s[i - 1] !== null) { v = s[i]; age = 0; } if (s[i] && age < win) out[i] = v; } return out; };
    const side = a => a === null || !Number.isFinite(a) ? null : sg(a);
    return [turn(i => x.rsi[i] === null ? null : side(x.rsi[i] - 50)), turn(i => x.macd[i].hist == null ? null : side(x.macd[i].hist)), turn(i => x.bol[i].mid === null ? null : side(x.c[i] - x.bol[i].mid)),
      turn(i => x.oa[i] === null ? null : side(x.obv[i] - x.oa[i])), turn(i => d[i].plus === null ? null : side(d[i].plus - d[i].minus))];
  }
  function agree(b, x, need = 기준.신호개수, win = 기준.신호창) {
    const v = votes(b, x, win), out = []; let was = 0;   // 같은 신호가 며칠 새 되풀이되면 처음 것만 남김
    for (let i = 1; i < b.length; i++) { const u = v.filter(q => q[i] > 0).length, d = v.filter(q => q[i] < 0).length, now = u >= need && u > d ? 1 : d >= need && d > u ? -1 : 0; if (now && now !== was && !(out.length && out.at(-1).type === (now > 0 ? "buy" : "sell") && i - out.at(-1).i <= win * 2)) out.push({i, type: now > 0 ? "buy" : "sell", names: 지표이름.filter((_, k) => v[k][i] === now)}); was = now; }
    return out;
  }
  // 신호 뒤 h봉 성적 (i 시점까지 결과가 나온 것만)
  function record(b, list, type, h, upto = b.length - 1, from = "") { const r = list.filter(s => s.type === type && s.i + 1 + h <= upto && b[s.i][0] >= from).map(s => (b[s.i + 1 + h][1] / b[s.i + 1][1] - 1) * 100); return {n: r.length, up: r.length ? r.filter(q => q > 0).length / r.length * 100 : null, avg: r.length ? r.reduce((a, q) => a + q, 0) / r.length : null}; }
  // 같은 신호가 나왔던 과거. day 까지 h봉이 다 지난 사례만
  const signals = d => d.x.신호 ??= agree(d.b, d.x);
  function sameSignal(pool, type, day, h) { const out = []; pool.forEach((d, w) => { const end = before(d.b, day) - h; for (const s of signals(d)) if (s.type === type && s.i <= end && d.x.atr[s.i]) out.push([w, s.i]); }); return out; }
  // 전환 신호가 뜻대로 움직인 비율(강세는 상승, 약세는 하락)과 아무 날의 비율. day 까지 결과가 나온 것만
  function turnRate(pool, type, day, h) {
    let n = 0, ok = 0, all = 0, up = 0; for (const d of pool) { const {g, cu} = ahead(d, h), end = before(d.b, day) - h - 1; if (end < 0) continue; all += cu[end][0]; up += cu[end][1]; for (const s of signals(d)) if (s.type === type && s.i <= end) { n++; if (type === "buy" ? g[s.i] > 0 : g[s.i] <= 0) ok++; } }
    return {n, p: n ? ok / n * 100 : null, base: all ? (type === "buy" ? up : all - up) / all * 100 : null};
  }
  // 오래 들고 있었을 때: 월말 종가로 k개월 뒤 오른 비율과 최악. gaps 는 서로 겹치지 않는 구간의 수
  function holding(months, k) { const c = months.map(b => b[4]), r = []; for (let i = 0; i + k < c.length; i++) r.push((c[i + k] / c[i] - 1) * 100); return {n: r.length, gaps: Math.floor(Math.max(0, c.length - 1) / k), up: r.length ? r.filter(q => q > 0).length / r.length * 100 : null, worst: r.length ? Math.min(...r) : null}; }
  // 사례들이 간 길을 모아 가운데와 90% 범위(5~95%)를 만듦. atr 를 주면 종목마다 다른 흔들림의 크기를 지금 종목에 맞춤
  function path(pool, cases, start, h, atr = null, only = 0) {
    const out = {mid: [], low: [], high: []};
    for (let k = only || 1; k <= h; k++) { const g = cases.map(([w, j]) => { const {b, x} = pool[w]; return Math.log(b[j + k][4] / b[j][4]) * (atr && x.atr[j] ? atr / x.atr[j] : 1); }).sort((a, c) => a - c); out.mid.push(start * Math.exp(quant(g, .5))); out.low.push(start * Math.exp(quant(g, .05))); out.high.push(start * Math.exp(quant(g, .95))); }
    return out;
  }
  return {기준, 봉, 지표이름, scores, at, before, trade, votes, agree, signals, sameSignal, turnRate, holding, path, record, quant};
})();
if (typeof module !== "undefined") module.exports = Prob;
