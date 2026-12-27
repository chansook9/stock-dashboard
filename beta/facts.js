/* 비서 화면의 계산: 레드팀 근거와 종목 상태. 가격 자료만 쓰고, 없는 자료는 만들지 않습니다.
   봉 형식: [날짜, 시가, 고가, 저가, 종가, 거래량] */
const Facts = (() => {
  const C = typeof Calc !== "undefined" ? Calc : require("./calc.js"), T = typeof Contest !== "undefined" ? Contest : require("./contest.js"), R = T.원칙;
  const go = (b, n) => b.length > n ? (b.at(-1)[4] / b.at(-1 - n)[4] - 1) * 100 : null, p1 = v => (v > 0 ? "+" : "") + v.toFixed(1) + "%", p0 = v => Math.round(v) + "%";
  const chasing = b => { const g = go(b, R.추격일); return g !== null && g >= R.추격; };
  // 아무 날 다음 봉 시가에 샀을 때: 60거래일 안에 +20%와 -10% 중 무엇에 먼저 닿았나 (같은 날이면 손절 먼저)
  function race(b, up = R.목표[0], down = R.손절폭, h = R.기한) {
    let n = 0, win = 0, lose = 0, rise = 0; for (let i = 1; i + h <= b.length; i++) { const e = b[i][1]; n++; if (b[i + h - 1][4] > e) rise++; for (let j = i; j < i + h; j++) { if (b[j][3] <= e * (1 - down / 100)) { lose++; break; } if (b[j][2] >= e * (1 + up / 100)) { win++; break; } } }
    return n < 250 ? null : {n, win: win / n * 100, lose: lose / n * 100, rise: rise / n * 100};
  }
  function worst(b) {
    let peak = b[0][4], pd = b[0][0], dd = {v: 0}, gap = {v: 0}, m = {v: 0}, up = {v: 0}; b.forEach((q, i) => { if (q[4] > peak) { peak = q[4]; pd = q[0]; } const d = (q[4] / peak - 1) * 100; if (d < dd.v) dd = {v: d, from: pd, to: q[0]}; if (i) { const g = (q[1] / b[i - 1][4] - 1) * 100; if (g < gap.v) gap = {v: g, day: q[0]}; } if (i >= 20) { const r = (q[4] / b[i - 20][4] - 1) * 100; if (r < m.v) m = {v: r, day: q[0]}; if (r > up.v) up = {v: r, day: q[0]}; } });
    return {dd, gap, month: m, best: up};
  }
  // at = 20거래일 확률 {p, base, n}, range = {low, high} 퍼센트
  function red(t, b, spy, at, range) {
    const c = b.at(-1)[4], ma = C.sma(b.map(q => q[4]), 200).at(-1), r = race(b), w = worst(b), y = go(b, 252), s = spy && t !== "SPY" ? go(spy, 252) : null, g5 = go(b, R.추격일), pro = [], con = [], add = (l, k, x) => l.push([k, x]);
    if (at && at.n >= 30) { const d = at.p - at.base, x = `비슷했던 과거 ${at.n}번 중 ${p0(at.p)}가 20거래일 뒤 올랐습니다 (평소 ${p0(at.base)}).`; if (d >= 5) add(pro, 3, x); else if (d <= -5) add(con, 3, x); else add(con, 1.5, `오를 확률이 ${p0(at.p)}로 평소 ${p0(at.base)}와 거의 같습니다. 지금이어야 할 통계 근거가 없습니다.`); }
    if (ma != null) add(c >= ma ? pro : con, 2, `200일 평균보다 ${Math.abs((c / ma - 1) * 100).toFixed(1)}% ${c >= ma ? "위" : "아래"}에 있습니다.`);
    if (y !== null && s != null) add(y >= s ? pro : con, 2, `최근 1년 ${p1(y)}로 SPY ${p1(s)}보다 ${y >= s ? "더 올랐습니다" : "못했습니다"}.`);
    if (g5 !== null && g5 >= R.추격) add(con, 4, `최근 ${R.추격일}거래일에 이미 ${p1(g5)} 올랐습니다. 원칙의 추격매수에 해당합니다.`);
    if (r) { add(r.rise > 50 ? pro : con, 1, `과거 아무 날에 사서 60거래일 들고 있었을 때 ${p0(r.rise)}가 올랐습니다.`); add(con, r.lose > r.win ? 1.8 : .4, `60거래일 안에 -${R.손절폭}%에 먼저 닿은 경우가 ${p0(r.lose)}, +${R.목표[0]}%에 먼저 닿은 경우는 ${p0(r.win)}였습니다.`); if (r.win >= r.lose) add(pro, 1.8, `60거래일 안에 +${R.목표[0]}%에 먼저 닿은 경우가 ${p0(r.win)}로, -${R.손절폭}%에 먼저 닿은 ${p0(r.lose)}보다 적지 않았습니다.`); }
    if (range) { add(pro, .5, `20거래일 뒤 90% 범위의 위쪽 끝은 ${p1(range.high)}입니다.`); add(con, .5, `20거래일 뒤 90% 범위의 아래쪽 끝은 ${p1(range.low)}입니다.`); }
    if (w.dd.v < 0) add(con, 1.2, `고점에서 ${p1(w.dd.v)}까지 떨어진 적이 있습니다 (${w.dd.from} → ${w.dd.to}).`);
    if (w.best.v > 0) add(pro, .3, `지금까지 가장 크게 오른 20거래일은 ${p1(w.best.v)}였습니다 (${w.best.day}까지).`);
    const top = l => l.sort((a, q) => q[0] - a[0]).slice(0, 3).map(q => q[1]); return {pro: top(pro), con: top(con), worst: w, from: b[0][0], to: b.at(-1)[0]};
  }
  // 보유 종목 상태. ret = 원화 손익률
  function held(kind, ret, chase) {
    if (kind === "div") return {s: "보유 유지", why: "계획한 날에 계속 삽니다.", cls: "ok"};
    if (ret <= -R.손절폭) return {s: "물타기 금지", why: `손절 기준 -${R.손절폭}%를 넘었습니다. 더 사지 말고 매도 계획을 확인하세요.`, cls: "warn"};
    if (ret >= R.목표[0]) return {s: "익절 검토", why: `목표 +${R.목표[0]}%에 닿았습니다. 원칙은 모두 파는 것입니다.`, cls: "up"};
    return chase ? {s: "추격매수 금지", why: `${R.추격일}거래일 새 ${R.추격}% 넘게 올랐습니다. 더 사지 마세요.`, cls: "warn"} : {s: "보유 유지", why: "손절과 목표 사이입니다. 할 일이 없습니다.", cls: ""};
  }
  function fund(cost, have, month) { const goal = cost * 3, left = Math.max(0, goal - have); return {goal, left, pct: goal > 0 ? Math.min(100, have / goal * 100) : 0, months: left === 0 ? 0 : month > 0 ? Math.ceil(left / month) : null}; }
  return {go, chasing, race, worst, red, held, fund};
})();
if (typeof module !== "undefined") module.exports = Facts;
