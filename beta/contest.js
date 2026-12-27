/* 모의투자 계산. 화면과 저장은 mock.js 에 있습니다. 실제 주문 기능은 없습니다.
   주문 목록과 일봉만 있으면 처음부터 다시 계산하므로 결과가 늘 같습니다. 주문한 날보다 뒤의 봉에서만 체결합니다.
   봉 형식: [날짜, 시가, 고가, 저가, 종가, 거래량] */
const Contest = (() => {
  const 기본 = {fee: .1, fxc: .1, slip: .05, fx: null};                         // 퍼센트. 모두 예시 값
  const 원칙 = {위험: 2, 중단: 10, 손절폭: 10, 목표: [20, 30], 기한: 60, 추격일: 5, 추격: 10, 횟수: 30, 날수: 90, 운: 10};
  const cut4 = q => Math.floor(q * 1e4 + 1e-6) / 1e4;
  const before = (b, day) => { let lo = -1, hi = b.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (b[m][0] <= day) lo = m; else hi = m - 1; } return lo; };   // day 이하인 마지막 봉
  // 그날 거래에는 전날까지의 환율을 씀 (그날 환율은 아직 모르므로)
  function rate(krw, cfg, day) { if (cfg.fx > 0) return cfg.fx; if (!krw?.length) return null; let i = before(krw, day); if (i >= 0 && krw[i][0] === day) i--; return i >= 0 ? krw[i][4] : null; }

  /* 주문: {id, day, refDay, ref, t, side: buy|sell|watch, type: market|limit|stop, krw|qty|all, price, stop, target, days, cancelled} */
  function run({orders, start, end, capital, cfg, hist, krw}) {
    const c = {...기본, ...cfg}, F = c.fee / 100, X = c.fxc / 100, S = c.slip / 100, cost = (1 + F) * (1 + X), keep = (1 - F) * (1 - X);
    const live = orders.filter(o => o.side !== "watch").map(o => {            // 주식 분할로 과거 가격이 바뀌었으면 주문도 맞춤
      const b = hist[o.t] ?? [], i = before(b, o.refDay ?? o.day), r = i >= 0 && o.ref ? b[i][4] / o.ref : 1, k = Math.abs(r - 1) > .02 ? r : 1, m = v => v == null ? null : v * k;
      return {...o, qty: o.qty == null ? null : o.qty / k, price: m(o.price), stop: m(o.stop), target: m(o.target), state: "wait"}; });
    const names = [...new Set(live.map(o => o.t))], at = {}, days = new Set(); for (const t of names) { at[t] = new Map(); (hist[t] ?? []).forEach((b, i) => { if (b[0] > start && b[0] <= end) { at[t].set(b[0], i); days.add(b[0]); } }); }
    for (const b of hist.SPY ?? []) if (b[0] > start && b[0] <= end) days.add(b[0]);
    let cash = capital, costs = 0, peak = capital, dd = 0; const pos = {}, fills = [], cycles = [], curve = [];
    const buy = (o, px, d, slip) => {
      const fx = rate(krw, c, d); if (!fx) { o.state = "환율 자료 없음"; return false; } const p = px * (1 + slip), unit = p * fx * cost, q = o.qty != null ? o.qty : cut4(Math.min(o.krw ?? cash, cash) / unit);
      if (!(q > 0) || q * unit > cash + 1) { o.state = "현금 부족"; return false; } const won = q * unit; cash = Math.max(0, cash - won); costs += won - q * px * fx; const h = pos[o.t] ??= {q: 0, cost: 0, usd: 0, groups: [], from: d, spent: 0, got: 0, firstFx: fx};
      h.q += q; h.cost += won; h.usd += q * p; h.spent += won; const g = {q, stop: o.stop ?? null, target: o.target ?? null, days: o.days ?? null, i: at[o.t].get(d), fresh: null}; h.groups.push(g); o.state = "done"; fills.push({day: d, t: o.t, side: "buy", q, px: p, fx, won, why: "매수", id: o.id}); return g; };
    const sell = (t, want, px, d, slip, why, id = null) => {
      const h = pos[t], fx = rate(krw, c, d); if (!h || !fx) return false; let q = Math.min(want, h.q); if (h.q - q < 1e-4) q = h.q; const p = px * (1 - slip), won = q * p * fx * keep, part = q / h.q, base = h.cost * part; cash += won; costs += q * px * fx - won; h.got += won;
      h.usd -= h.usd * part; h.cost -= base; h.q -= q; let left = q; for (const g of h.groups) { const n = Math.min(g.q, left); g.q -= n; left -= n; } h.groups = h.groups.filter(g => g.q > 1e-6); fills.push({day: d, t, side: "sell", q, px: p, fx, won, gain: won - base, why, id});
      if (h.q <= 0) { cycles.push({t, from: h.from, to: d, spent: h.spent, gain: h.got - h.spent, ret: (h.got / h.spent - 1) * 100, spy: spyRet(h.from, d), why}); delete pos[t]; for (const o of live) if (o.t === t && o.side === "sell" && o.state === "wait" && o.day < d) o.state = "가진 주식 없음"; } return true; };
    // 같은 날 S&P 500 ETF를 사서 같은 날 팔았다면 (비용과 환율 포함)
    const spyRet = (a, b) => { const s = hist.SPY; if (!s) return null; const i = before(s, a), j = before(s, b), f = rate(krw, c, a), g = rate(krw, c, b); return i < 0 || !f || !g ? null : (s[j][4] * (1 - S) * g * keep / (s[i][1] * (1 + S) * f * cost) - 1) * 100; };
    const lot = (t, g, px, d, slip, why) => { const h = pos[t], k = h.groups.indexOf(g); if (k > 0) { h.groups.splice(k, 1); h.groups.unshift(g); } return sell(t, g.q, px, d, slip, why); };
    for (const d of [...days].sort()) {
      const due = (side, type) => live.filter(o => o.state === "wait" && o.side === side && (!type || o.type === type) && d > o.day && !(o.cancelled && d > o.cancelled) && at[o.t].has(d)), bar = t => hist[t][at[t].get(d)], held = f => { for (const t of Object.keys(pos)) if (at[t]?.has(d)) for (const g of [...pos[t].groups]) if (pos[t]?.groups.includes(g)) f(t, g, bar(t)); };
      const out = (o, px, slip, why) => { if (!pos[o.t]) { if (o.type === "market") o.state = "가진 주식 없음"; return; } if (sell(o.t, o.all ? Infinity : o.qty, px, d, slip, why, o.id)) o.state = "done"; };
      // 1. 시가에 파는 것: 시장가, 기한, 밤사이 손절가나 목표가를 넘어 열린 것
      for (const o of due("sell", "market")) out(o, bar(o.t)[1], S, "직접 매도");
      held((t, g, b) => { if (g.stop && b[1] <= g.stop) lot(t, g, b[1], d, S, "손절"); else if (g.target && b[1] >= g.target) lot(t, g, b[1], d, 0, "목표"); else if (g.days && at[t].get(d) - g.i >= g.days) lot(t, g, b[1], d, S, "기한"); });
      for (const o of due("sell", "stop")) if (bar(o.t)[1] <= o.price) out(o, bar(o.t)[1], S, "손절");
      for (const o of due("sell", "limit")) if (bar(o.t)[1] >= o.price) out(o, bar(o.t)[1], 0, "목표");
      // 2. 시가에 사는 것   3. 장중에 지정가로 사는 것 (그날 고가가 사기 전일 수 있어 목표가는 다음 날부터)
      for (const o of due("buy")) { const b = bar(o.t); if (o.type === "market") buy(o, b[1], d, S); else if (b[1] <= o.price) buy(o, b[1], d, 0); }
      for (const o of due("buy", "limit")) if (bar(o.t)[3] <= o.price) { const g = buy(o, o.price, d, 0); if (g) g.fresh = d; }
      // 4. 장중 손절 먼저, 그다음 목표
      held((t, g, b) => { if (g.stop && b[3] <= g.stop) lot(t, g, Math.min(b[1], g.stop), d, S, "손절"); });
      for (const o of due("sell", "stop")) if (bar(o.t)[3] <= o.price) out(o, o.price, S, "손절");
      held((t, g, b) => { if (g.target && g.fresh !== d && b[2] >= g.target) lot(t, g, g.target, d, 0, "목표"); });
      for (const o of due("sell", "limit")) if (bar(o.t)[2] >= o.price) out(o, o.price, 0, "목표");
      const fx = rate(krw, c, d); let v = cash; for (const t in pos) v += pos[t].q * hist[t][before(hist[t], d)][4] * fx; peak = Math.max(peak, v); dd = Math.min(dd, v / peak - 1); curve.push([d, v]);
    }
    for (const o of live) if (o.state === "wait" && o.cancelled) o.state = "취소";
    const fx = rate(krw, c, end) ?? 0, hold = Object.entries(pos).map(([t, h]) => { const px = hist[t][before(hist[t], end)][4], won = h.q * px * fx; return {t, q: h.q, avg: h.usd / h.q, px, won, gain: won - h.cost, ret: (won / h.cost - 1) * 100, stop: h.groups.map(g => g.stop).filter(Boolean), target: h.groups.map(g => g.target).filter(Boolean), from: h.from}; });
    const equity = curve.at(-1)?.[1] ?? capital, win = cycles.filter(q => q.ret > 0), lose = cycles.filter(q => q.ret <= 0), mean = (l, k) => l.length ? l.reduce((a, q) => a + q[k], 0) / l.length : null;
    return {cash, equity, ret: (equity / capital - 1) * 100, dd: dd * 100, costs, hold, fills, cycles, curve, orders: live, n: cycles.length, win: cycles.length ? win.length / cycles.length * 100 : null, gain: mean(win, "ret"), loss: mean(lose, "ret"), avg: mean(cycles, "ret"), spy: cycles.length && cycles.every(q => q.spy != null) ? mean(cycles, "spy") : null};
  }

  // 사기 전 점검: 승인한 원칙에 어긋난 것
  function check(o, {capital, result, closes, orders, lastDay}) {
    if (o.side !== "buy") return []; const out = [], px = o.type === "limit" ? o.price : o.ref, won = o.krw ?? o.qty * px * o.fx, gap = o.stop ? (1 - o.stop / px) * 100 : null, up = o.target ? (o.target / px - 1) * 100 : null, h = result.hold.find(q => q.t === o.t), last = result.cycles.at(-1), was = closes.at(-1 - 원칙.추격일);
    if (gap === null || gap <= 0) out.push("손절가 없음"); else { if (gap > 원칙.손절폭 + .05) out.push(`손절가가 ${원칙.손절폭}%보다 멂`); if (won * gap / 100 > capital * 원칙.위험 / 100 * 1.005) out.push(`한 번에 잃을 돈이 시작 자금의 ${원칙.위험}%를 넘음`); }
    if (up === null || up < 원칙.목표[0] - .05 || up > 원칙.목표[1] + .05) out.push(`목표가가 +${원칙.목표.join("~")}% 밖`);
    if (h && px < h.avg) out.push("물타기"); if (was && o.ref / was - 1 >= 원칙.추격 / 100) out.push(`추격매수 (${원칙.추격일}거래일 새 +${원칙.추격}% 이상)`);
    if (last && last.ret < 0 && won > last.spent * 1.1) out.push("손실 뒤 금액 키우기"); if (lastDay && orders.some(q => q.breaks?.length && (q.refDay ?? q.day) === lastDay)) out.push("쉬는 날 매매");
    return out;
  }
  const most = (capital, px, stop) => stop > 0 && stop < px ? Math.floor(capital * 원칙.위험 / 100 / (1 - stop / px) / 1000) * 1000 : null;     // 원칙 안에서 살 수 있는 최대 금액
  // 원칙 8: 시작 자금(또는 마지막 검토 때의 금액)에서 10%를 잃으면 멈춤
  function halted(capital, reviews, equity) { const base = reviews.at(-1)?.equity ?? capital; return equity <= base - capital * 원칙.중단 / 100 + .5; }

  // 예측 채점: 20거래일 뒤 종가가 올랐는지. end 까지 결과가 나온 것만
  function guesses(orders, hist, end, h = 20) {
    const r = {n: 0, me: 0, meN: 0, app: 0, appN: 0, wait: 0};
    for (const o of orders) { if (!o.guess) continue; const b = hist[o.t] ?? [], i = before(b, o.refDay ?? o.day), up = i >= 0 && b[i + h] && b[i + h][0] <= end ? b[i + h][4] > b[i][4] : null; if (up === null) { r.wait++; continue; } r.n++; if (o.guess !== "unsure") { r.meN++; if ((o.guess === "up") === up) r.me++; } if (o.app?.p != null) { r.appN++; if ((o.app.p > 50) === up) r.app++; } }
    return r;
  }
  // 운과 비교: 내가 산 날마다 같은 손절·목표 폭과 기한으로 종목만 무작위로 골랐다면 어땠나. 아직 안 판 것은 지금 가격으로 셈
  function entries({fills, orders, cycles, hold}) {
    const own = [...cycles, ...hold], seen = new Set(), out = [];
    for (const f of fills) { if (f.side !== "buy") continue; const h = own.find(q => q.t === f.t && q.from <= f.day && (!q.to || f.day <= q.to)), k = h && h.t + h.from; if (!h || seen.has(k)) continue; seen.add(k); const o = orders.find(q => q.id === f.id); out.push({t: f.t, from: f.day, ret: h.ret, stop: o?.stop ? o.stop / f.px : null, target: o?.target ? o.target / f.px : null, days: o?.days ?? null}); }
    return out;
  }
  function other(e, t, {hist, krw, cfg, end}) {
    const b = hist[t] ?? [], i = before(b, e.from); if (i < 1 || b[i][0] !== e.from) return null; const day = b[i - 1][0], px = b[i][1];
    const r = run({orders: [{id: "x", day, t, side: "buy", type: "market", krw: 1e6, stop: e.stop && px * e.stop, target: e.target && px * e.target, days: e.days}], start: day, end, capital: 1e8, cfg, hist: {[t]: b.slice(i - 1)}, krw}); return (r.cycles[0] ?? r.hold[0])?.ret ?? null;
  }
  // list: [{e, alt: {종목: 수익률}}]. 같은 종목을 여러 번 샀으면 무작위 쪽도 한 종목을 여러 번 삼
  function luck(list, names, n = 2000) {
    if (!list.length) return null; let s = 7, hit = 0, sum = 0; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, avg = l => l.reduce((a, v) => a + v, 0) / l.length, me = avg(list.map(q => q.e.ret)), mine = [...new Set(list.map(q => q.e.t))]; let m = 0;
    for (let k = 0; k < n; k++) { const pick = [...names]; for (let i = 0; i < Math.min(mine.length, pick.length); i++) { const j = i + Math.floor(rnd() * (pick.length - i)); [pick[i], pick[j]] = [pick[j], pick[i]]; } const l = list.map(q => q.alt[pick[mine.indexOf(q.e.t) % pick.length]]).filter(v => v != null); if (!l.length) continue; const v = avg(l); m++; sum += v; if (v >= me) hit++; }
    return m ? {n: list.length, me, avg: sum / m, p: (hit + 1) / (m + 1) * 100} : null;
  }
  // 순위표의 다른 참가자가 낼 주문
  const holdOrders = (t, day) => [{id: "h", day, t, side: "buy", type: "market"}];
  const botOrders = (list, b, t, start, end) => list.filter(s => b[s.i][0] >= start && b[s.i][0] <= end).map(s => ({id: "b" + s.i, day: b[s.i][0], t, side: s.type, type: "market", all: s.type === "sell"}));
  const addMonths = (d, n) => { const q = new Date(d + "T00:00:00Z"), k = q.getUTCDate(); q.setUTCDate(1); q.setUTCMonth(q.getUTCMonth() + n); q.setUTCDate(Math.min(k, new Date(Date.UTC(q.getUTCFullYear(), q.getUTCMonth() + 1, 0)).getUTCDate())); return q.toISOString().slice(0, 10); };
  return {기본, 원칙, before, rate, run, check, most, halted, guesses, entries, other, luck, holdOrders, botOrders, addMonths};
})();
if (typeof module !== "undefined") module.exports = Contest;
