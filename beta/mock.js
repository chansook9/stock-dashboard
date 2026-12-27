/* 모의투자 화면: 대회 만들기, 과거 재생, 주문 기록, 순위. 계산은 contest.js 에 있습니다. 실제 주문 기능은 없습니다. */
"use strict";
let CUT = null;      // 과거 재생 중이면 그 날짜. 차트·지표·확률은 이 날짜까지만 씀
const Mock = (() => {
  const $ = id => document.getElementById(id), KEY = "모의투자.v1", R = Contest.원칙, 이름 = {market: "시장가", limit: "지정가", stop: "손절가"}, 예측 = {up: "오른다", down: "내린다", unsure: "모르겠다"}, 종 = {live: "실전", replay: "과거 재생"};
  const won = v => Math.round(v).toLocaleString("ko-KR") + "원", pct = (v, d = 1) => v == null ? "–" : (v > 0 ? "+" : "") + v.toLocaleString("ko-KR", {minimumFractionDigits: d, maximumFractionDigits: d}) + "%", qty = q => q.toLocaleString("ko-KR", {maximumFractionDigits: 4}), usd = v => "$" + num(v);
  const isDay = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s), isTicker = s => typeof s === "string" && /^[A-Z.]{1,8}$/.test(s), pos = v => Number.isFinite(v) && v > 0 ? v : null, text = (s, n) => typeof s === "string" ? s.slice(0, n) : "";
  let krw = null, asked = false, res = null, side = "buy", 저장됨 = true;
  // 저장본이나 백업 파일에서 아는 항목만 받아들임
  function clean(x) {
    if (!x || !종[x.mode] || !isDay(x.start) || !isTicker(x.main) || !pos(x.capital) || ![1, 3, 6].includes(x.months)) return null; const cfg = {}; for (const k of ["fee", "fxc", "slip"]) cfg[k] = Number.isFinite(x.cfg?.[k]) && x.cfg[k] >= 0 && x.cfg[k] <= 5 ? x.cfg[k] : Contest.기본[k]; cfg.fx = pos(x.cfg?.fx);
    const orders = (Array.isArray(x.orders) ? x.orders : []).filter(o => o && isDay(o.day) && isDay(o.refDay) && isTicker(o.t) && ["buy", "sell", "watch"].includes(o.side) && pos(o.ref)).map((o, i) => ({id: text(o.id, 20) || "o" + i, day: o.day, refDay: o.refDay, ref: o.ref, t: o.t, side: o.side, type: 이름[o.type] ? o.type : "market", krw: pos(o.krw), qty: pos(o.qty), all: o.all === true, price: pos(o.price), stop: pos(o.stop), target: pos(o.target), days: pos(o.days), cancelled: isDay(o.cancelled) ? o.cancelled : null, why: text(o.why, 100), guess: 예측[o.guess] ? o.guess : "unsure", app: Number.isFinite(o.app?.p) ? {p: o.app.p, base: Number.isFinite(o.app.base) ? o.app.base : null} : null, breaks: (Array.isArray(o.breaks) ? o.breaks : []).map(b => text(b, 60)).filter(Boolean)}));
    return {id: text(x.id, 20) || newId(), mode: x.mode, main: x.main, start: x.start, months: x.months, capital: x.capital, cfg, orders, reviews: (Array.isArray(x.reviews) ? x.reviews : []).filter(r => r && isDay(r.day) && Number.isFinite(r.equity)).map(r => ({day: r.day, equity: r.equity, text: text(r.text, 500)})), cut: x.mode === "replay" ? isDay(x.cut) && x.cut >= x.start ? x.cut : x.start : null};
  }
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  let S = {list: [], cur: null, view: false, backup: 0};
  function read() { try { const s = JSON.parse(localStorage.getItem(KEY) || "{}"); S.list = (Array.isArray(s.list) ? s.list : []).map(clean).filter(Boolean); S.cur = S.list.some(c => c.id === s.cur) ? s.cur : S.list[0]?.id ?? null; S.view = s.view === true; S.backup = Number.isFinite(s.backup) ? s.backup : 0; } catch { /* 저장본을 못 읽으면 빈 상태로 시작 */ } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); 저장됨 = true; } catch { 저장됨 = false; } }
  const now = () => S.list.find(c => c.id === S.cur) ?? null, setCut = () => { const c = now(); CUT = c?.mode === "replay" && S.view ? c.cut : null; document.body.classList.toggle("replay", !!CUT); };

  /* ---- 날짜 ---- */
  const bars = t => Forecast.bars(t), hist = () => new Proxy({}, {get: (_, t) => bars(t) ?? undefined});
  // 지금 주문하면 이 날짜보다 뒤의 봉에서 체결됨. 오늘 장이 이미 열렸으면 오늘 시가는 지나간 것으로 봄
  function liveDay() { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone: "America/New_York", hour: "numeric", minute: "numeric", hourCycle: "h23"}).formatToParts(Date.now()).map(q => [q.type, +q.value])), t = Date.now(); return nyDate(p.hour * 60 + p.minute >= 570 ? t : t - (p.hour * 60 + p.minute + 60) * 6e4); }
  const orderDay = c => c.mode === "live" ? liveDay() : c.cut, seen = c => c.mode === "live" ? data.market.lastDone : c.cut, last = c => Contest.addMonths(c.start, c.months), end = c => seen(c) < last(c) ? seen(c) : last(c), over = c => (c.mode === "live" ? data.market.lastDone : c.cut) >= last(c);
  const calc = (c, orders = c.orders) => Contest.run({orders, start: c.start, end: end(c), capital: c.capital, cfg: c.cfg, hist: hist(), krw});
  const ready = () => !!data && Forecast.state === "done" && !!bars("SPY") && asked;
  const lastBar = (t, day) => { const b = bars(t); if (!b) return null; const i = Contest.before(b, day); return i < 0 ? null : {b, i, day: b[i][0], c: b[i][4]}; };
  const stopped = c => { const r = c.reviews.at(-1), low = Math.min(res.equity, ...res.curve.filter(q => !r || q[0] > r.day).map(q => q[1])); return Contest.halted(c.capital, c.reviews, low); };

  async function loadKrw() { try { const r = await load(`${ROOT}hist/KRW.json?v=${data.generatedAt}`); krw = r.bars?.length ? r.bars : null; } catch (e) { console.error(e); } asked = true; update(); }
  let krwFor = null;
  function update() { if (!data) return; if (krwFor !== data.market.lastDone) { krwFor = data.market.lastDone; loadKrw(); } draw(); Desk.draw(); }

  /* ---- 과거 재생 ---- */
  function next(c) { const b = bars("SPY"), i = Contest.before(b, c.cut); return b[i + 1]?.[0] ?? null; }
  function step(n) {
    const c = now(); if (!c || !ready() || c.mode !== "replay") return; const had = res.fills.length; let msg = ""; $("mkDone").textContent = "";
    for (let k = 0; k < n; k++) { const d = next(c); if (!d || over(c)) break; c.cut = d; res = calc(c); if (res.fills.length > had) { msg = res.fills.slice(had).map(f => `${f.t} ${f.side === "buy" ? "매수" : `매도(${f.why})`} 체결 ${usd(f.px)}`).join(", "); break; } }
    save(); setCut(); $("replayMsg").textContent = over(c) ? "대회가 끝났습니다. 모의투자 탭에서 결과를 보세요." : msg; PriceChart.recut(true); draw();
  }
  function view(on) { S.view = on; save(); setCut(); if (CUT && PriceChart.opt.period === "min") document.querySelector("[data-period=day]").click(); $("replayMsg").textContent = ""; PriceChart.recut(false); if (data) { goTab("order"); draw(); } }

  /* ---- 새 대회 ---- */
  function range(t) { const b = bars(t), s = bars("SPY"); if (!b || !s || b.length < 260) return null; const lo = b[200][0], hi = s[s.length - 21][0]; return lo < hi ? [lo, hi] : null; }
  function form() {
    const replay = $("mkMode").value === "replay", t = $("mkMain").value, r = ready() ? range(t) : null; $("mkStartRow").hidden = !replay; if (r) { $("mkStart").min = r[0]; $("mkStart").max = r[1]; }
    $("mkFormNote").textContent = !replay ? "오늘부터 시작합니다. 주문은 다음 개장 시가에 체결되고, 장이 마감된 뒤 화면에 반영됩니다." : r ? `${r[0]} ~ ${r[1]} 사이에서 고르세요. 고른 날 뒤의 가격은 하루씩 넘길 때만 나타납니다.` : `${t}: 과거 재생에 쓸 자료가 부족합니다.`;
  }
  function create(e) {
    e.preventDefault(); if (!ready()) return; const mode = $("mkMode").value, main = $("mkMain").value, n = id => $(id).value.trim() === "" ? NaN : +$(id).value; let start = liveDay(); const bad = t => { $("mkFormNote").textContent = t; };
    if (!(n("mkCapital") >= 1e5 && n("mkCapital") <= 1e10)) return bad("시작 자금은 10만 원부터 100억 원까지 넣을 수 있습니다."); for (const k of ["mkFee", "mkFxc", "mkSlip"]) if (!(n(k) >= 0 && n(k) <= 5)) return bad("비용은 0~5% 사이로 넣어주세요.");
    if ($("mkFx").value.trim() && !(n("mkFx") >= 500 && n("mkFx") <= 5000)) return bad("환율은 500~5,000원 사이로 넣어주세요."); if (!krw && !$("mkFx").value.trim()) return bad("환율 자료를 받지 못했습니다. 비용 설정에서 환율을 직접 넣어주세요.");
    if (mode === "replay") { const r = range(main), d = $("mkStart").value; if (!r) return form(); if (!isDay(d) || d < r[0] || d > r[1]) return bad(`시작일을 ${r[0]} ~ ${r[1]} 사이에서 골라주세요.`); start = lastBar("SPY", d).day; }
    const c = clean({id: newId(), mode, main, start, cut: start, months: +$("mkMonths").value, capital: n("mkCapital"), cfg: {fee: n("mkFee"), fxc: n("mkFxc"), slip: n("mkSlip"), fx: n("mkFx") || null}, orders: [], reviews: []}); S.list.push(c); S.cur = c.id; $("mkForm").hidden = true; pickTicker(main); view(mode === "replay");
  }
  const label = c => `${종[c.mode]} · ${c.main} · ${c.start} · ${c.months}개월`;

  /* ---- 주문 ---- */
  const field = id => { const v = $(id).value.trim(); return v === "" ? null : pos(+v); };
  function compose(c) {        // 입력한 내용 → 주문
    const t = selected, p = lastBar(t, seen(c)); if (!p) return {error: `${t}: 그날 가격 자료가 없습니다.`}; const type = side === "watch" ? "market" : $("mkType").value, fx = Contest.rate(krw, c.cfg, end(c)); if (!fx) return {error: "환율 자료가 없습니다."};
    const amount = field("mkAmount"), unit = $("mkUnit").value, h = res.hold.find(q => q.t === t), o = {id: newId(), day: orderDay(c), refDay: p.day, ref: p.c, fx, t, side, type, krw: null, qty: null, all: false, price: type === "market" ? null : field("mkPrice"), stop: null, target: null, days: null, why: $("mkWhy").value.replace(/\s+/g, " ").trim(), guess: document.querySelector("[name=mkGuess]:checked")?.value ?? null};
    let error = ""; if (side !== "watch" && type !== "market" && !o.price) error = `${side === "sell" && type === "limit" ? "목표가" : 이름[type]}를 넣어주세요.`;
    if (side === "buy") { if (unit === "krw") o.krw = amount; else o.qty = amount; o.stop = field("mkStop"); o.target = field("mkTarget"); o.days = R.기한; const px = o.price ?? o.ref; if (!amount) error ||= "금액이나 수량을 넣어주세요."; else if ((o.krw ?? o.qty * px * fx) > res.cash + 1) error ||= `현금이 부족합니다. 지금 현금은 ${won(res.cash)}입니다.`; else if (o.stop && o.stop >= px) error ||= "손절가는 살 가격보다 낮아야 합니다."; else if (o.target && o.target <= px) error ||= "목표가는 살 가격보다 높아야 합니다."; if (type === "limit" && o.price > o.ref * 1.5) error ||= "지정가가 지금 가격과 너무 다릅니다."; }
    if (side === "sell") { if (!h) error = `${t}: 가진 주식이 없습니다.`; else if (unit === "all" || !amount && unit !== "krw") { o.all = unit === "all"; if (!o.all) error ||= "수량을 넣어주세요."; } else { o.qty = unit === "krw" ? amount / (h.px * fx) : amount; if (o.qty > h.q * 1.0001) error ||= `가진 수량은 ${qty(h.q)}주입니다.`; } if (type === "stop" && o.price >= o.ref) error ||= "손절가는 지금 가격보다 낮아야 합니다."; if (type === "limit" && o.price <= o.ref) error ||= "목표가는 지금 가격보다 높아야 합니다."; }
    if (o.why.length < 5) error ||= "이유를 5자 이상 적어주세요."; if (!o.guess) error ||= "20거래일 뒤 예측을 골라주세요.";
    const s = bars("SPY"), i = Contest.before(s, p.day); return {error, o, breaks: Contest.check(o, {capital: c.capital, result: res, closes: p.b.slice(Math.max(0, p.i - 10), p.i + 1).map(b => b[4]), orders: c.orders, lastDay: s[i - 1]?.[0]})};
  }
  function preview() {
    const c = now(); if (!c || !ready() || !res) return; const t = selected, p = lastBar(t, seen(c)), buy = side === "buy", type = $("mkType").value; document.querySelectorAll("[data-side]").forEach(b => b.setAttribute("aria-pressed", b.dataset.side === side));
    for (const [id, on] of [["mkTypeRow", side !== "watch"], ["mkPriceRow", side !== "watch" && type !== "market"], ["mkAmountRow", side !== "watch"], ["mkExitRow", buy]]) $(id).hidden = !on; $("mkAmount").hidden = $("mkUnit").value === "all"; $("mkPriceName").textContent = type === "stop" ? "손절가 $" : side === "sell" ? "목표가 $" : "지정가 $";
    const h = res.hold.find(q => q.t === t); $("mkNow").textContent = p ? `${t} · ${p.day} 종가 ${usd(p.c)}${h ? ` · 보유 ${qty(h.q)}주` : ""}` : `${t}: 자료 없음`; if (!p) { $("mkSend").disabled = true; return; }
    const low = Math.min(...p.b.slice(Math.max(0, p.i - 19), p.i + 1).map(b => b[3])), px = buy && type === "limit" && field("mkPrice") || p.c, most = Contest.most(c.capital, px, field("mkStop")); $("mkLow").textContent = `최근 20일 최저가 ${usd(low)} (${pct((low / px - 1) * 100)}) 넣기`; $("mkLow").dataset.v = low.toFixed(2); $("mkUp").textContent = `+${R.목표[0]}% ${usd(px * (1 + R.목표[0] / 100))} 넣기`; $("mkUp").dataset.v = (px * (1 + R.목표[0] / 100)).toFixed(2); $("mkMost").hidden = !buy || !most; $("mkMost").textContent = most ? `원칙 안 최대 ${won(Math.min(most, res.cash))} 넣기` : ""; $("mkMost").dataset.v = most ? Math.floor(Math.min(most, res.cash)) : "";
    const {error, breaks, o} = compose(c), stop = stopped(c) && buy, done = over(c); $("mkCheck").replaceChildren(...(error || stop || done ? [make("li", "warn", done ? "대회가 끝나 주문할 수 없습니다." : stop ? "손실 한도에 닿아 새로 살 수 없습니다. 위에 검토를 먼저 적어주세요." : error)] : breaks.length ? breaks.map(b => make("li", "warn", "원칙 위반: " + b)) : [make("li", "ok", buy ? `원칙을 지켰습니다. 손절되면 약 ${won((o.krw ?? o.qty * px * o.fx) * (1 - o.stop / px))} 손실 (비용 제외)` : "기록할 수 있습니다.")]));
    $("mkSend").disabled = !!(error || stop || done); $("mkSend").textContent = side === "watch" ? "예측만 기록" : breaks?.length && !error ? `위반 ${breaks.length}개를 남기고 기록` : `모의 ${buy ? "매수" : "매도"} 기록`; $("mkSend").className = breaks?.length && !error ? "warn" : "";
  }
  function send(e) {
    e.preventDefault(); const c = now(); if (!c || !ready() || c.mode === "replay" && !CUT) return; res = calc(c); const {o, error, breaks} = compose(c); if (error || over(c) || o.side === "buy" && stopped(c)) return preview();
    delete o.fx; o.breaks = breaks; o.app = Forecast.app(o.t, o.refDay); if (o.side === "watch") o.type = "market"; c.orders.push(o); save(); for (const id of ["mkAmount", "mkPrice", "mkStop", "mkTarget", "mkWhy"]) $(id).value = ""; document.querySelectorAll("[name=mkGuess]").forEach(r => { r.checked = false; }); draw();
    $("mkDone").textContent = (o.side === "watch" ? "예측을 기록했습니다." : `기록했습니다. ${c.mode === "live" ? "다음 개장부터 체결되고, 마감 뒤에 반영됩니다." : "차트 위의 '하루 뒤'를 누르면 체결됩니다."}`) + (breaks.length ? " 원칙을 어겼으니 다음 거래일은 쉬는 날입니다." : "");
  }

  /* ---- 화면 ---- */
  // 실제 돈으로 시작할 조건: 실전 대회만 모아서 셈
  function pass() {
    const l = S.list.filter(c => c.mode === "live").map(c => ({c, r: calc(c)})), cyc = l.flatMap(({r}) => r.cycles).sort((a, b) => a.to.localeCompare(b.to)), recent = cyc.slice(-R.횟수), from = recent[0]?.from ?? "", first = l.map(({c}) => c.start).sort()[0], days = first ? Math.max(0, Math.floor((Date.now() - Date.parse(first + "T00:00:00Z")) / 864e5)) : 0, gain = cyc.reduce((a, q) => a + q.gain, 0), avg = cyc.length ? cyc.reduce((a, q) => a + q.ret, 0) / cyc.length : null, spy = cyc.length && cyc.every(q => q.spy != null) ? cyc.reduce((a, q) => a + q.spy, 0) / cyc.length : null, bad = l.flatMap(({c}) => c.orders).filter(o => o.breaks.length && o.day >= (cyc.length > R.횟수 ? from : "")).length;
    return [[cyc.length >= R.횟수, `끝난 매매 ${R.횟수}번 이상`, `${cyc.length}번`], [days >= R.날수, "3개월 이상", `${days}일`], [cyc.length > 0 && gain > 0, "비용을 빼고도 이익", cyc.length ? won(gain) : "아직 없음"], [avg != null && spy != null && avg > spy, "한 번 평균이 같은 기간 SPY보다 나음", avg == null ? "아직 없음" : `${pct(avg)} / SPY ${pct(spy)}`], [cyc.length > 0 && !bad, `최근 ${R.횟수}번 매매 동안 원칙 위반 0번`, `${bad}번`]];
  }
  // 운과 비교: 실전 대회에서 산 것만. 다시 계산할 것이 없으면 앞의 결과를 씀
  let luckKey = "", luckText = "";
  function lucky() {
    const names = Object.keys(data.tickers), l = S.list.filter(c => c.mode === "live").flatMap(c => Contest.entries(calc(c)).map(e => ({e, c, end: end(c)}))), key = JSON.stringify([krwFor, names, l.map(q => [q.e, q.c.cfg, q.end])]);
    if (l.length < R.운) return `운과 비교: 산 것이 ${R.운}번이 되면 나옵니다. 지금 ${l.length}번입니다.`; if (key === luckKey) return luckText;
    const h = hist(), r = Contest.luck(l.map(({e, c, end}) => ({e, alt: Object.fromEntries(names.map(t => [t, Contest.other(e, t, {hist: h, krw, cfg: c.cfg, end})]))})), names); luckKey = key;
    return luckText = r ? `운과 비교: 내 평균 ${pct(r.me)}, 아무 종목이나 샀다면 평균 ${pct(r.avg)}. 무작위로 골라도 나만큼 나올 확률은 약 ${Math.max(1, Math.round(r.p))}%입니다. ${r.p < 10 ? "운만으로는 드문 성적입니다." : "아직 운과 구별되지 않습니다."}` : "운과 비교: 자료가 부족합니다.";
  }
  const records = () => S.list.reduce((a, c) => a + c.orders.length + c.reviews.length, 0);
  function draw() {
    const c = now(), ok = ready(); setCut(); $("replayBar").hidden = !CUT; if (CUT) { $("replayDate").textContent = `${CUT} 까지만 보는 중`; $("replayNext").disabled = $("replayFive").disabled = !ok || over(c) || !next(c); }
    $("mkPick").replaceChildren(...S.list.map(q => new Option(label(q), q.id, false, q.id === S.cur))); $("mkPick").hidden = !S.list.length; const fresh = records() - S.backup; $("mkSaved").textContent = 저장됨 ? fresh >= 5 ? `백업하지 않은 기록이 ${fresh}개 있습니다. 맨 아래 '백업'을 펼쳐 '백업 받기'를 눌러두세요.` : "" : "이 브라우저에 저장하지 못했습니다. 백업 파일을 받아두세요."; if (!$("mkMain").options.length && data) $("mkMain").append(...Object.keys(data.tickers).map(t => new Option(t, t))); 
    $("mkWait").textContent = ok ? S.list.length ? "" : "아직 대회가 없습니다. '새 대회'를 눌러 시작하세요." : data && Forecast.state === "done" && !bars("SPY") ? "SPY 자료를 받지 못해 모의투자를 계산할 수 없습니다." : "자료를 모으는 중입니다."; $("mkNew").disabled = !ok; $("mkBody").hidden = !c || !ok; if (!c || !ok) { marks(); return; }
    res = calc(c); const shut = c.mode === "replay" && !CUT; $("mkOrder").hidden = $("mkPendBox").hidden = shut; $("mkShut").textContent = shut ? "최신 화면에서는 뒤 날짜 가격이 보이므로 주문할 수 없습니다. '재생 화면 열기'를 누르세요." : ""; $("mkView").hidden = c.mode !== "replay"; $("mkView").textContent = S.view ? "최신 화면으로 돌아가기" : "재생 화면 열기";
    $("mkRet").textContent = pct(res.ret, 2); $("mkRet").className = tone(res.ret); $("mkMoney").textContent = `평가 ${won(res.equity)} · 현금 ${won(res.cash)}`; $("mkWhen").textContent = `${c.start} 시작, ${last(c)} 끝 · ${end(c) < c.start ? "첫 거래일 전" : end(c) + "까지 계산"}${over(c) ? " · 끝난 대회" : ""}`;
    $("mkHalt").hidden = !stopped(c) || over(c); $("mkHaltText").textContent = `시작 자금의 ${R.중단}%(${won(c.capital * R.중단 / 100)})를 잃었습니다. 원칙대로 멈추고, 왜 잃었는지와 고칠 원칙을 적어야 다시 살 수 있습니다.`;
    fill2("mkHold", ["보유", "수량", "평균 / 지금", "손익"], res.hold.map(h => [{text: h.t}, {text: qty(h.q)}, {text: `${usd(h.avg)} / ${usd(h.px)}`}, {text: `${pct(h.ret)} (${won(h.gain)})`, cls: tone(h.gain)}]), "가진 주식이 없습니다.");
    const wait = res.orders.filter(o => o.state === "wait"); $("mkPend").replaceChildren(...wait.map(o => { const li = make("li"), b = make("button", "small", "취소"); b.onclick = () => { c.orders.find(q => q.id === o.id).cancelled = orderDay(c); save(); draw(); }; li.append(make("span", "", `${o.day} ${o.t} ${o.side === "buy" ? "매수" : "매도"} ${이름[o.type]}${o.price ? " " + usd(o.price) : ""} ${o.all ? "전부" : o.krw ? won(o.krw) : qty(o.qty) + "주"} `), b); return li; })); $("mkPendBox").hidden = shut || !wait.length;
    const b = bars(c.main), spec = {start: c.start, end: end(c), capital: c.capital, cfg: c.cfg, hist: hist(), krw}, play = (name, orders) => ({name, r: Contest.run({...spec, orders})}), x = Forecast.entry(c.main), row = [{name: "나", r: res, me: true}]; if (x) row.push(play("신호 따라가는 봇", Contest.botOrders(Prob.signals(x), b, c.main, c.start, end(c)))); if (b && c.main !== "SPY") row.push(play(`${c.main} 그냥 보유`, Contest.holdOrders(c.main, c.start))); row.push(play("S&P 500 ETF(SPY) 보유", Contest.holdOrders("SPY", c.start)));
    row.sort((p, q) => q.r.ret - p.r.ret); fill($("mkRank"), ["순위", "수익률", "최대 하락"], row.map((q, i) => [{text: `${i + 1}. ${q.name}`, cls: q.me ? "me" : ""}, {text: pct(q.r.ret), cls: tone(q.r.ret)}, {text: pct(q.r.dd)}]));
    const g = Contest.guesses(c.orders, hist(), end(c)), rate = (a, n) => n ? `${Math.round(a / n * 100)}% (${n}번 중 ${a}번)` : "아직 없음", broke = c.orders.filter(o => o.breaks.length).length;
    $("mkStat").replaceChildren(...[["끝난 매매", res.n + "번"], ["승률", res.win == null ? "–" : Math.round(res.win) + "%"], ["평균 이익 / 평균 손실", `${pct(res.gain)} / ${pct(res.loss)}`], ["한 번 평균 / 같은 기간 SPY", `${pct(res.avg)} / ${pct(res.spy)}`], ["최대 하락", pct(res.dd)], ["낸 비용", won(res.costs)], ["내 예측 적중", rate(g.me, g.meN)], ["앱 예측 적중", rate(g.app, g.appN)], ["채점 기다리는 예측", g.wait + "개"], ["원칙 위반", broke + "번"]].map(([k, v]) => { const tr = make("tr"); tr.append(make("td", "", k), make("td", k === "원칙 위반" && broke ? "warn" : "", v)); return tr; }));
    $("mkPass").replaceChildren(...pass().map(([y, n, v]) => make("li", y ? "ok" : "", `${y ? "✓" : "○"} ${n}: ${v}`))); $("mkLuck").textContent = lucky();
    const done = new Map(res.fills.map(f => [f.id, f])), state = o => o.side === "watch" ? "예측만" : o.state === "wait" ? "기다림" : o.state === "done" ? "체결" : o.state; fill2("mkLog", ["날짜", "주문", "결과", "이유와 예측"], [...c.orders].reverse().map(o => { const q = res.orders.find(z => z.id === o.id) ?? o, f = done.get(o.id); return [{text: o.day}, {text: `${o.t} ${{buy: "매수", sell: "매도", watch: "관망"}[o.side]}`}, {text: f ? `${f.day} ${usd(f.px)}` : state(q)}, {text: `${o.why} · ${예측[o.guess]}${o.app ? ` (앱 ${Math.round(o.app.p)}%)` : ""}${o.breaks.length ? " · 위반: " + o.breaks.join(", ") : ""}`, cls: o.breaks.length ? "warn" : ""}]; }), "아직 기록이 없습니다.");
    fill2("mkExit", ["판 날", "종목", "방법", "손익"], res.fills.filter(f => f.side === "sell").reverse().map(f => [{text: f.day}, {text: f.t}, {text: `${f.why} ${usd(f.px)}`}, {text: won(f.gain), cls: tone(f.gain)}]), "아직 판 기록이 없습니다."); preview(); marks();
  }
  const fill2 = (id, head, rows, none) => { if (rows.length) return fill($(id), head, rows); const tr = make("tr"); tr.append(make("td", "sub", none)); $(id).replaceChildren(tr); };

  /* ---- 차트 표시 ---- */
  let made = false;
  function marks() {
    const chart = PriceChart.chart; if (!chart) return; const common = {totalStep: 2, lock: true, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false}, dark = () => PriceChart.opt.theme === "dark";
    if (!made) { made = true;
      klinecharts.registerOverlay({...common, name: "모의표시", createPointFigures: ({overlay: o, coordinates: [{x, y}], bounding}) => { const p = PriceChart.colors, buy = o.extendData === "buy"; return {type: "딱지", ignoreEvent: true, attrs: {x, y: Math.max(12, Math.min(bounding.height - 12, y + (buy ? 46 : -46))), w: 24, text: buy ? "삼" : "팜"}, styles: {back: p.ink, edge: buy ? p.up : p.down, color: p.panel}}; }});
      klinecharts.registerOverlay({...common, name: "모의선", createPointFigures: ({overlay: o, coordinates: [{y}], bounding}) => { const p = PriceChart.colors, c = o.extendData.kind === "손절" ? p.down : o.extendData.kind === "목표" ? p.up : p.sub; return [{type: "line", ignoreEvent: true, attrs: {coordinates: [{x: 0, y}, {x: bounding.width, y}]}, styles: {color: c, size: 2, style: "dashed", dashedValue: [8, 5]}}, {type: "딱지", ignoreEvent: true, attrs: {x: 32, y, w: 58, text: o.extendData.text}, styles: {back: p.panel, edge: c, color: p.ink}}]; }}); }
    chart.removeOverlay({groupId: "모의"}); const c = now(), k = PriceChart.opt.period, ds = PriceChart.bars.map(b => b[0]); if (!c || !res || !ready() || !ds.length || k !== "day" && k !== "week" || c.mode === "replay" && !CUT) return; const base = {groupId: "모의", paneId: "candle_pane", lock: true, onRightClick: e => e.preventDefault?.()}, out = [];
    for (const f of res.fills) if (f.t === selected) { const i = DrawCore.toIndex(ds, f.day, k); if (i >= 0 && i < ds.length) out.push({...base, name: "모의표시", extendData: f.side, points: [{dataIndex: i, value: PriceChart.bars[i][f.side === "buy" ? 3 : 2]}]}); }
    const h = res.hold.find(q => q.t === selected), at = ds.length - 1; if (h) for (const [kind, l] of [["평균", [h.avg]], ["손절", h.stop], ["목표", h.target]]) for (const v of new Set(l)) out.push({...base, name: "모의선", extendData: {kind, text: "모의 " + kind}, points: [{dataIndex: at, value: v}]}); if (out.length) chart.createOverlay(out);
  }

  /* ---- 파일 ---- */
  function download(name, body, type) { const a = document.createElement("a"), url = URL.createObjectURL(new Blob([body], {type})); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); }
  function csv() {
    const c = now(); if (!c || !res) return ""; const q = v => { let s = String(v ?? ""); if (/^[=+\-@\t]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; }, f = new Map(res.fills.filter(x => x.id).map(x => [x.id, x])), rows = [["모의투자", label(c)], ["구분", "주문한 날", "체결한 날", "종목", "매매", "방식", "수량", "체결가($)", "환율", "원화", "손익(원)", "이유", "내 예측", "앱 확률(%)", "원칙 위반"]];
    for (const o of c.orders) { const x = f.get(o.id); rows.push(["주문", o.day, x?.day, o.t, {buy: "매수", sell: "매도", watch: "관망"}[o.side], o.side === "watch" ? "" : 이름[o.type], x?.q.toFixed(4), x?.px.toFixed(4), x?.fx, x && Math.round(x.won), x?.gain == null ? "" : Math.round(x.gain), o.why, 예측[o.guess], o.app?.p.toFixed(1), o.breaks.join(" / ")]); }
    for (const x of res.fills) if (!x.id) rows.push(["자동", "", x.day, x.t, "매도", x.why, x.q.toFixed(4), x.px.toFixed(4), x.fx, Math.round(x.won), Math.round(x.gain), "", "", "", ""]); for (const r of c.reviews) rows.push(["검토", r.day, "", "", "", "", "", "", "", Math.round(r.equity), "", r.text]); return "\ufeff" + rows.map(r => r.map(q).join(",")).join("\r\n");
  }
  async function restore(file) { if (!file) return; const say = t => { $("mkFileMsg").textContent = t; }; if (file.size > 5e6) return say("파일이 너무 큽니다."); let l; try { const j = JSON.parse(await file.text()); if (j.type !== "stock-dashboard-mock") throw 0; l = j.list.map(clean).filter(Boolean); } catch { return say("모의투자 백업 파일이 아닙니다."); } const add = l.filter(c => !S.list.some(q => q.id === c.id)); S.list.push(...add); S.cur ??= add[0]?.id ?? null; save(); draw(); say(`대회 ${add.length}개를 불러왔습니다. 이미 있는 ${l.length - add.length}개는 그대로 두었습니다.`); }

  function init() {
    read(); setCut(); const on = (id, ev, f) => $(id).addEventListener(ev, f); on("mkNew", "click", () => { $("mkForm").hidden = !$("mkForm").hidden; $("mkMain").value = selected; form(); }); for (const id of ["mkMode", "mkMain"]) on(id, "change", form); on("mkForm", "submit", create);
    on("mkRandom", "click", () => { const r = range($("mkMain").value); if (!r) return form(); const s = bars("SPY").filter(b => b[0] >= r[0] && b[0] <= r[1]); $("mkStart").value = s[Math.floor(Math.random() * s.length)][0]; }); on("mkPick", "change", () => { S.cur = $("mkPick").value; view(now().mode === "replay"); }); on("mkView", "click", () => view(!S.view)); on("replayExit", "click", () => view(false)); on("replayNext", "click", () => step(1)); on("replayFive", "click", () => step(5));
    document.querySelectorAll("[data-side]").forEach(b => { b.onclick = () => { side = b.dataset.side; $("mkType").replaceChildren(new Option("시장가 (다음 날 시가)", "market"), new Option(side === "sell" ? "목표가에 팔기" : "지정가", "limit"), ...(side === "sell" ? [new Option("손절가에 팔기", "stop")] : [])); $("mkUnit").replaceChildren(...(side === "sell" ? [new Option("전부", "all"), new Option("주", "qty"), new Option("원", "krw")] : [new Option("원", "krw"), new Option("주", "qty")])); $("mkDone").textContent = ""; preview(); }; }); document.querySelector("[data-side=buy]").click(); if (CUT) goTab("order");
    on("mkOrder", "input", () => { $("mkDone").textContent = ""; preview(); }); on("mkOrder", "submit", send); for (const [b, i] of [["mkLow", "mkStop"], ["mkUp", "mkTarget"], ["mkMost", "mkAmount"]]) on(b, "click", () => { if (b === "mkMost") $("mkUnit").value = "krw"; $(i).value = $(b).dataset.v; preview(); });
    on("mkReview", "submit", e => { e.preventDefault(); const c = now(), t = $("mkReviewText").value.trim(); if (t.length < 20) { $("mkReviewMsg").textContent = "왜 잃었는지와 고칠 원칙을 20자 이상 적어주세요."; return; } c.reviews.push({day: end(c), equity: res.equity, text: t.slice(0, 500)}); $("mkReviewText").value = $("mkReviewMsg").textContent = ""; save(); draw(); });
    on("mkCsv", "click", () => download(`모의투자-${now().main}-${now().start}.csv`, csv(), "text/csv")); on("mkBackup", "click", () => { download(`모의투자-백업-${nyDate(Date.now())}.json`, JSON.stringify({type: "stock-dashboard-mock", version: 1, list: S.list}), "application/json"); S.backup = records(); save(); draw(); }); on("mkRestore", "click", () => $("mkFile").click()); on("mkFile", "change", e => { restore(e.target.files[0]); e.target.value = ""; });
    on("mkDelete", "click", () => { const c = now(); if (!c || !confirm(`${label(c)} 대회와 기록을 지울까요? 되돌릴 수 없습니다.`)) return; S.list = S.list.filter(q => q !== c); S.cur = S.list[0]?.id ?? null; S.backup = Math.min(S.backup, records()); view(false); });
  }
  return {init, update, preview, marks, step, view, csv, get state() { return S; }, get result() { return res; }, get ready() { return ready(); }};
})();
