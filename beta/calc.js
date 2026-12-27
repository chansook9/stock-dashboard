/* 지표 계산. 모두 그날까지의 값만 사용합니다. 계산할 수 없는 앞부분은 null 입니다.
   봉 하나: [날짜, 시가, 고가, 저가, 종가, 거래량] */
const Calc = (() => {
  const sma = (a, n) => { let s = 0; return a.map((v, i) => { s += v; if (i >= n) s -= a[i - n]; return i >= n - 1 ? s / n : null; }); };
  // 첫 값은 n일 단순평균, 이후 지수평균
  const smooth = (a, n, k) => { let e = null, s = 0, c = 0; return a.map(v => { if (v === null) return null; if (e === null) { s += v; if (++c === n) e = s / n; return e; } return e += (v - e) * k; }); };
  const ema = (a, n) => smooth(a, n, 2 / (n + 1));
  const wilder = (a, n) => smooth(a, n, 1 / n);

  function rsi(close, n = 14) {
    const up = wilder(close.map((c, i) => i ? Math.max(c - close[i - 1], 0) : null), n), dn = wilder(close.map((c, i) => i ? Math.max(close[i - 1] - c, 0) : null), n);
    return up.map((u, i) => u === null ? null : u + dn[i] === 0 ? 50 : 100 * u / (u + dn[i]));
  }
  function macd(close, f = 12, s = 26, g = 9) {
    const a = ema(close, f), b = ema(close, s), line = a.map((v, i) => b[i] === null ? null : v - b[i]), signal = ema(line, g);
    return line.map((v, i) => ({macd: v, signal: signal[i], hist: signal[i] === null ? null : v - signal[i]}));
  }
  function boll(close, n = 20, k = 2) {
    const m = sma(close, n);
    return m.map((v, i) => { if (v === null) return {mid: null, up: null, low: null}; let q = 0; for (let j = i - n + 1; j <= i; j++) q += (close[j] - v) ** 2; const d = Math.sqrt(q / n) * k; return {mid: v, up: v + d, low: v - d}; });
  }
  const obv = (close, vol) => { let o = 0; return close.map((c, i) => i ? o += Math.sign(c - close[i - 1]) * vol[i] : 0); };
  const trueRange = b => b.map((x, i) => i ? Math.max(x[2], b[i - 1][4]) - Math.min(x[3], b[i - 1][4]) : null);
  const atr = (b, n = 14) => wilder(trueRange(b), n);
  function dmi(b, n = 14) {
    const move = (i, up) => { if (!i) return null; const u = b[i][2] - b[i - 1][2], d = b[i - 1][3] - b[i][3]; return up ? (u > d && u > 0 ? u : 0) : (d > u && d > 0 ? d : 0); };
    const t = wilder(trueRange(b), n), p = wilder(b.map((_, i) => move(i, true)), n), m = wilder(b.map((_, i) => move(i, false)), n);
    const plus = p.map((v, i) => v === null ? null : t[i] ? 100 * v / t[i] : 0), minus = m.map((v, i) => v === null ? null : t[i] ? 100 * v / t[i] : 0);
    const adx = wilder(plus.map((v, i) => v === null ? null : v + minus[i] ? 100 * Math.abs(v - minus[i]) / (v + minus[i]) : 0), n);
    return plus.map((v, i) => ({plus: v, minus: minus[i], adx: adx[i]}));
  }
  // 주봉·월봉·년봉: 같은 주(월요일 기준)·달·해끼리 묶고, 날짜는 그 기간의 마지막 거래일
  function group(b, kind) {
    const out = []; let key = null;
    for (const x of b) {
      const d = new Date(x[0].slice(0, 10) + "T00:00:00Z"), k = kind === "month" ? x[0].slice(0, 7) : kind === "year" ? x[0].slice(0, 4) : d.getTime() - (d.getUTCDay() + 6) % 7 * 864e5;
      if (k !== key) { key = k; out.push([...x]); }
      else { const w = out.at(-1); w[0] = x[0]; w[2] = Math.max(w[2], x[2]); w[3] = Math.min(w[3], x[3]); w[4] = x[4]; w[5] += x[5]; }
    }
    return out;
  }
  const weekly = b => group(b, "week");
  // 10년보다 오래된 달은 따로 받은 월봉(old)으로 채움. 겹치는 달의 종가가 다르면(주식 분할 등) old 를 쓰지 않음
  function monthly(b, old) {
    const m = group(b, "month"), first = b[0][0].slice(0, 7), same = m[1] && old?.find(x => x[0].slice(0, 7) === m[1][0].slice(0, 7));
    if (!same || Math.abs(same[4] / m[1][4] - 1) > .01) return m;
    const past = old.filter(x => x[0].slice(0, 7) <= first); return past.length ? [...past, ...m.filter(x => x[0].slice(0, 7) > first)] : m;
  }
  return {sma, ema, wilder, rsi, macd, boll, obv, atr, dmi, group, weekly, monthly};
})();
if (typeof module !== "undefined") module.exports = Calc;
