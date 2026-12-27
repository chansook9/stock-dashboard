/* 예측 장부: 마감된 날의 20거래일 예측을 history/forecast.csv 에 저장하고, 결과가 나온 예측을 채점해 site/ledger.json 을 만듭니다.
   이미 적은 줄은 고치지 않고, 놓친 날은 나중에 채워 넣지 않습니다. */
const fs = require("fs"), Prob = require("./beta/prob.js"), Core = require("./beta/draw-core.js");
const FILE = "history/forecast.csv", H = 20, HEAD = "date,ticker,call,p,base,n,low,mid,high,turn";

const parse = text => text.trim().split(/\r?\n/).slice(1).filter(Boolean).map(l => { const [date, ticker, call, p, base, n, low, mid, high, turn] = l.split(","); return {date, ticker, call, p: +p, base: +base, n: +n, low: +low, mid: +mid, high: +high, turn: turn || ""}; });
function predict(hist, day) {        // hist = {종목: 일봉}. day 까지의 자료만 씀
  const pool = Object.entries(hist).map(([t, bars]) => { const b = bars.filter(q => q[0] <= day); return {t, b, x: Prob.scores(b, "day")}; }), out = [];
  for (const {t, b, x} of pool) { const i = b.length - 1; if (i < 0 || b[i][0] !== day || !x.s[i]) continue; const a = Prob.at(pool, x.s[i], day, H); if (a.n < Prob.기준.최소사례) continue;
    const p = Prob.path(pool, a.cases, 1, H, x.atr[i], H), f = v => ((v[0] - 1) * 100).toFixed(2), s = Prob.agree(b, x).at(-1);
    out.push([day, t, a.call, a.p.toFixed(1), a.base.toFixed(1), a.n, f(p.low), f(p.mid), f(p.high), s && s.i === i ? s.type : ""].join(",")); }
  return out;
}
function score(rows, hist, day) {
  const done = []; for (const r of rows) { const b = hist[r.ticker]; if (!b) continue; const i = b.findIndex(q => q[0] === r.date); if (i < 0 || i + H >= b.length || b[i + H][0] > day) continue; const real = (b[i + H][4] / b[i][4] - 1) * 100; done.push({...r, real, inside: real >= r.low && real <= r.high, hit: (r.p > 50) === (real > 0), baseHit: (r.base > 50) === (real > 0)}); }
  const c = k => done.filter(r => r[k]).length, days = new Set(rows.map(r => r.date)), first = rows[0]?.date ?? null;
  return {first, days: days.size, count: rows.length, due: first ? Core.addDays(first, H) : null, scored: done.length, scoredDays: new Set(done.map(r => r.date)).size, inside: c("inside"), hit: c("hit"), baseHit: c("baseHit"),
    recent: done.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10).map(({date, ticker, low, high, real, inside}) => ({date, ticker, low, high, real: +real.toFixed(2), inside}))};
}
function main() {
  const data = JSON.parse(fs.readFileSync("site/data.json", "utf8")), day = data.market.lastDone, hist = {};
  for (const t of Object.keys(data.tickers)) { try { hist[t] = JSON.parse(fs.readFileSync(`site/hist/${t}.json`, "utf8")).bars; } catch { console.log("자료 없음", t); } }
  let text = fs.existsSync(FILE) ? fs.readFileSync(FILE, "utf8") : HEAD + "\n"; const has = parse(text).some(r => r.date === day);
  if (!has) { const add = predict(hist, day); if (add.length) { text = text.trimEnd() + "\n" + add.join("\n") + "\n"; fs.mkdirSync("history", {recursive: true}); fs.writeFileSync(FILE, text); } console.log(day, "예측", add.length, "개 저장"); }
  const s = score(parse(text), hist, day); if (s.count) fs.writeFileSync("site/ledger.json", JSON.stringify(s)); console.log("장부", s.count, "개, 채점", s.scored, "개");
}
module.exports = {parse, predict, score}; if (require.main === module) main();
