/* 그리기 계산: 날짜와 봉 번호 바꾸기, 저장 자료 검사, 되돌리기 기록. 화면과 무관해서 따로 시험할 수 있습니다.
   그림의 점은 {d: "날짜", v: 가격, f: 하루 안의 위치(브러시만)} 로 저장합니다. */
const DrawCore = (() => {
  const DAY = 864e5, ms = d => Date.parse(d + "T00:00:00Z"), iso = t => new Date(t).toISOString().slice(0, 10);
  const wday = d => (new Date(ms(d)).getUTCDay() + 6) % 7, monday = d => ms(d) - wday(d) * DAY;   // 월=0 … 일=6
  const 도구 = {trend: 2, hline: 1, vline: 1, channel: 3, fibo: 2, brush: 2, memo: 1};              // 필요한 점의 수
  const 색꼴 = /^#[0-9a-f]{6}$/i, 종목꼴 = /^[A-Z][A-Z.\-]{0,9}$/;

  // 평일만 세어 이동 (앞으로의 휴장일은 알 수 없어 평일로 가정)
  function addDays(d, n) { let t = ms(d); const s = Math.sign(n); for (let k = Math.abs(n); k > 0;) { t += s * DAY; if (new Date(t).getUTCDay() % 6) k--; } return iso(t); }
  const serial = d => monday(d) / DAY / 7 * 5 + Math.min(wday(d), 5);                              // 평일 번호

  const month = d => +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1, 묶음 = {day: ms, week: d => monday(d) / DAY / 7, month, year: d => +d.slice(0, 4)};
  // 날짜 → 봉 번호. dates 는 화면에 있는 봉의 날짜들, kind 는 day·week·month·year
  function toIndex(dates, d, kind) {
    const n = dates.length, key = 묶음[kind], k = key(d);
    if (k > key(dates[n - 1])) return n - 1 + (kind !== "day" ? Math.round(k - key(dates[n - 1])) : Math.max(1, Math.floor(serial(d) - serial(dates[n - 1]))));
    if (k < key(dates[0])) return kind !== "day" ? Math.round(k - key(dates[0])) : Math.min(-1, Math.floor(serial(d) - serial(dates[0])));
    let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (key(dates[m]) <= k) lo = m; else hi = m - 1; }
    return lo;
  }
  function toDate(dates, i, kind) {
    const n = dates.length; if (i >= 0 && i < n) return dates[i];
    const [base, k] = i < 0 ? [dates[0], i] : [dates[n - 1], i - n + 1];
    if (kind === "month") { const m = month(base) + k; return `${Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, "0")}-28`; }
    if (kind === "year") return `${+base.slice(0, 4) + k}-12-28`;
    return kind === "week" ? iso(ms(base) + k * 7 * DAY) : addDays(base, k);
  }
  // 브러시는 봉 사이의 위치까지 저장. 봉 가운데가 정수, 주봉에서는 월~금을 한 봉 너비로 폄
  const 처음 = (d, kind) => kind === "month" ? ms(d.slice(0, 7) + "-01") : ms(d.slice(0, 4) + "-01-01"), 길이 = (d, kind) => { const y = +d.slice(0, 4); return ((kind === "month" ? Date.UTC(y, +d.slice(5, 7), 1) : Date.UTC(y + 1, 0, 1)) - 처음(d, kind)) / DAY; };
  function brushIndex(dates, p, kind) { const i = toIndex(dates, p.d, kind); if (kind === "month" || kind === "year") return i + ((ms(p.d) - 처음(p.d, kind)) / DAY + (p.f || 0)) / 길이(p.d, kind) - .5; return kind === "week" ? i + (Math.min(wday(p.d), 4) + (p.f || 0) - 2) / 5 : i + (p.f || 0); }
  function brushPoint(dates, x, v, kind) {
    const i = Math.round(x), r = q => Math.round(q * 100) / 100; if (kind === "day") return {d: toDate(dates, i, kind), f: r(x - i), v};
    if (kind !== "week") { const d = toDate(dates, i, kind), len = 길이(d, kind), q = (x - i + .5) * len, n = Math.max(0, Math.min(len - 1, Math.floor(q))); return {d: iso(처음(d, kind) + n * DAY), f: r(q - n), v}; }
    const q = 2 + 5 * (x - i), day = Math.max(0, Math.min(4, Math.round(q))); return {d: iso(monday(toDate(dates, i, kind)) + day * DAY), f: r(q - day), v};
  }

  // 손으로 그은 선의 점 줄이기 (e 픽셀 안에서 모양 유지)
  function simplify(pts, e = 1) {
    const keep = new Set([0, pts.length - 1]), todo = [[0, pts.length - 1]];
    while (todo.length) { const [a, b] = todo.pop(), A = pts[a], dx = pts[b].x - A.x, dy = pts[b].y - A.y, len = Math.hypot(dx, dy); let far = e, at = -1;
      for (let i = a + 1; i < b; i++) { const p = pts[i], q = len ? Math.abs(dy * (p.x - A.x) - dx * (p.y - A.y)) / len : Math.hypot(p.x - A.x, p.y - A.y); if (q > far) { far = q; at = i; } }
      if (at > 0) { keep.add(at); todo.push([a, at], [at, b]); } }
    return [...keep].sort((a, b) => a - b);
  }

  // 저장본이나 불러온 파일 검사: 형식에 맞는 그림만 남김
  const okDate = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(ms(d)) && iso(ms(d)) === d && d >= "1950" && d < "2100";
  function clean(list) {
    if (!Array.isArray(list)) return [];
    const seen = new Set(), out = [];
    for (const x of list.slice(0, 500)) {
      if (!x || typeof x !== "object" || !Object.hasOwn(도구, x.tool) || !Array.isArray(x.points)) continue;
      const need = 도구[x.tool], n = x.points.length; if (x.tool === "brush" ? n < 2 || n > 3000 : n !== need) continue;
      if (!x.points.every(p => p && okDate(p.d) && Number.isFinite(p.v) && Math.abs(p.v) < 1e9)) continue;
      const id = typeof x.id === "string" && /^[\w-]{1,40}$/.test(x.id) ? x.id : ""; if (!id || seen.has(id)) continue; seen.add(id);
      const text = typeof x.text === "string" ? x.text.replace(/\s+/g, " ").trim().slice(0, 60) : ""; if (x.tool === "memo" && !text) continue;
      out.push({id, tool: x.tool, points: x.points.map(p => x.tool === "brush" ? {d: p.d, f: Number.isFinite(p.f) && Math.abs(p.f) <= 1 ? p.f : 0, v: p.v} : {d: p.d, v: p.v}),
        color: 색꼴.test(x.color) ? x.color : "#d6409f", width: [1, 2, 3, 4].includes(x.width) ? x.width : 2, lock: x.lock === true, hide: x.hide === true, ...(x.tool === "memo" ? {text} : {})});
    }
    return out;
  }
  function parseFile(text) {
    let j; try { j = JSON.parse(text); } catch { throw new Error("JSON 파일이 아닙니다."); }
    if (j?.type !== "stock-dashboard-drawings" || !j.drawings || typeof j.drawings !== "object") throw new Error("이 화면에서 내보낸 그림 파일이 아닙니다.");
    const out = {}; let ok = 0, bad = 0;
    for (const [t, l] of Object.entries(j.drawings)) { const c = 종목꼴.test(t) ? clean(l) : []; ok += c.length; bad += (Array.isArray(l) ? l.length : 1) - c.length; if (c.length) out[t] = c; }
    return {drawings: out, ok, bad};
  }
  const merge = (old, add) => { const m = new Map(old.map(x => [x.id, x])); add.forEach(x => m.set(x.id, x)); return [...m.values()]; };

  // 되돌리기 기록: 바뀐 뒤의 모습을 차례로 저장
  function history(first, max = 100) {
    let list = [JSON.stringify(first)], at = 0;
    return {push(s) { const j = JSON.stringify(s); if (j === list[at]) return false; list = [...list.slice(0, at + 1), j].slice(-max - 1); at = list.length - 1; return true; },
      undo: () => at > 0 ? JSON.parse(list[--at]) : null, redo: () => at < list.length - 1 ? JSON.parse(list[++at]) : null,
      get canUndo() { return at > 0; }, get canRedo() { return at < list.length - 1; }};
  }
  return {도구, 종목꼴, addDays, toIndex, toDate, brushIndex, brushPoint, simplify, clean, parseFile, merge, history};
})();
if (typeof module !== "undefined") module.exports = DrawCore;
