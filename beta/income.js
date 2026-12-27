/* 배당 계산. 화면과 저장은 dividend.js 에 있습니다. x 는 dividends.json 의 한 종목입니다. */
const Income = (() => {
  const 기준 = {감소: 20, 주의: 5, 급증: 50, 위치: 80, 배당세: {USD: 15, KRW: 15.4}, 최대년: 60};      // 퍼센트, 년. 감소·주의·위치는 직접 정한 초안
  // 최근 1년 배당이 그 전 1년보다 얼마나 달라졌나 (%)
  const change = x => x.sums.length > 1 ? Math.round((x.sums[0] / x.sums[1] - 1) * 1e4) / 100 : null;
  // 1년 전보다 배당이 늘어난 횟수 (최근 5번 비교)
  function raises(x) { let up = 0, n = 0; for (let i = 0; i < Math.min(5, x.sums.length - 1); i++) { n++; if (x.sums[i] > x.sums[i + 1]) up++; } return {up, n}; }
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  // 배당 상태: 매도 검토 / 주의 / 유지 / 확인 불가. 가격이 내린 것은 이유로 쓰지 않음
  function state(x, today) {
    if (!x) return {s: "확인 불가", cls: "warn", why: "배당 자료가 없습니다. 증권사 앱에서 상장폐지나 이름 변경이 있었는지 확인하세요."};
    if (x.stale && days(x.day, today) > 7) return {s: "확인 불가", cls: "warn", why: `${x.day} 뒤로 자료를 받지 못했습니다. 증권사 앱에서 확인하세요.`};
    const c = change(x), late = days(x.paid.at(-1)[0], today) - x.gap;
    if (late > 45) return {s: "확인 필요", cls: "warn", why: `다음 배당이 나올 때가 ${Math.round(late)}일 지났는데 기록이 없습니다.`};
    if (c !== null && c <= -기준.감소) return {s: "매도 검토", cls: "warn", why: `최근 1년 배당이 그 전 1년보다 ${Math.abs(c).toFixed(0)}% 줄었습니다. 줄인 이유를 먼저 확인하세요.`};
    if (c !== null && c <= -기준.주의) return {s: "지켜보기", cls: "warn", why: `최근 1년 배당이 ${Math.abs(c).toFixed(0)}% 줄었습니다. 아직 매도 기준(${기준.감소}%)은 아닙니다.`};
    if (c !== null && c >= 기준.급증) return {s: "계속 보유", cls: "ok", jump: true, why: `최근 1년 배당이 ${c.toFixed(0)}% 늘었습니다. 한 번 크게 준 배당이 섞였을 수 있어, 내년에도 이만큼 나온다고 보면 안 됩니다.`};
    return {s: "계속 보유", cls: "ok", why: c === null ? "비교할 전년 배당이 없습니다." : `최근 1년 배당이 그 전 1년보다 ${c >= 0 ? `${c.toFixed(0)}% 늘었습니다` : `${Math.abs(c).toFixed(0)}% 줄었습니다`}.`};
  }
  // 금액은 모두 원화. fx 는 달러 환율이고 국내 종목에는 곱하지 않음
  const unit = (x, fx) => x.cur === "KRW" ? 1 : fx, price = (x, fx) => x.price * unit(x, fx);
  const yearly = (hold, items, fx) => Object.entries(hold).reduce((a, [t, q]) => a + (items[t] ? q * items[t].sums[0] * unit(items[t], fx) : 0), 0);      // 1년 배당 (세전)
  // 세금을 뺀 1년 배당 (미국 15%, 국내 15.4%)
  const after = (hold, items, fx) => Object.entries(hold).reduce((a, [t, q]) => a + (items[t] ? q * items[t].sums[0] * unit(items[t], fx) * (1 - 기준.배당세[items[t].cur ?? "USD"] / 100) : 0), 0);
  // 다음 달부터 12달: 지난 1년과 같은 달에 같은 금액이 나온다고 가정
  function calendar(hold, items, today, fx) {
    const y = +today.slice(0, 4), m = +today.slice(5, 7), out = Array.from({length: 12}, (_, i) => { const k = m + 1 + i; return {key: `${y + Math.floor((k - 1) / 12)}-${String((k - 1) % 12 + 1).padStart(2, "0")}`, won: 0, list: []}; });
    for (const [t, q] of Object.entries(hold)) for (const [d, a] of items[t]?.paid ?? []) { const b = out.find(o => o.key.slice(5) === d.slice(5, 7)); const v = q * a * unit(items[t], fx); b.won += v; b.list.push({t, day: d, won: v}); }
    return out;
  }
  // 이번 달 살 수량. 비중대로 나누고 정수로 내림. 남는 돈은 비중에 모자란 것부터 한 주씩
  function buys(plan, won, items, fx) {
    const l = Object.entries(plan).filter(([t, w]) => items[t] && w > 0), sum = l.reduce((a, [, w]) => a + w, 0); if (!sum || !(fx > 0) || !(won > 0)) return {list: [], left: won};
    const list = l.map(([t, w]) => { const one = price(items[t], fx), want = won * w / sum; return {t, one, want, q: Math.floor(want / one)}; }); let left = won - list.reduce((a, b) => a + b.q * b.one, 0);
    for (;;) { const c = list.filter(b => b.one <= left).sort((a, b) => (b.want - b.q * b.one) / b.want - (a.want - a.q * a.one) / a.want)[0]; if (!c) break; c.q++; left -= c.one; }
    return {list, left};
  }
  // 목표까지 걸리는 달. start: 지금 평가금액, add: 매달, rate: 배당률 %, grow: 주가 상승 연 % (배당도 같이 늘어 배당률은 그대로라고 가정). 받은 배당은 세금(tax %)을 빼고 다시 투자
  function until({start, add, rate, grow, goal, tax = 15}) {
    let v = start; const g = Math.pow(1 + grow / 100, 1 / 12) - 1, d = rate / 100 / 12, net = 1 - tax / 100, path = [v * d];
    for (let n = 0; n <= 기준.최대년 * 12; n++) { if (v * d >= goal) return {months: n, value: v, path}; v = v * (1 + g + d * net) + add; if ((n + 1) % 12 === 0) path.push(v * d); }
    return {months: null, value: null, path};
  }
  // 사는 날 안내. day: 매달 사는 날, bought: 이번 달에 샀는지
  function due(today, day, bought) {
    const [y, m, d] = today.split("-").map(Number), last = (a, b) => new Date(Date.UTC(a, b, 0)).getUTCDate(), at = Math.min(day, last(y, m)); if (bought || d < at) { const [a, b] = bought ? m === 12 ? [y + 1, 1] : [y, m + 1] : [y, m], next = `${a}-${String(b).padStart(2, "0")}-${String(Math.min(day, last(a, b))).padStart(2, "0")}`; return {now: false, next, left: days(today, next)}; }
    return {now: true, late: d - at};
  }
  return {기준, change, raises, state, unit, price, yearly, after, calendar, buys, until, due};
})();
if (typeof module !== "undefined") module.exports = Income;
