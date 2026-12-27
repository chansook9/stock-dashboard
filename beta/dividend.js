/* 첫 화면(홈)과 배당 화면. 보유 수량과 목표는 이 브라우저에만 저장합니다. 계산은 income.js 에 있습니다. */
"use strict";
const Dividend = (() => {
  const $ = id => document.getElementById(id), KEY = "배당.v1", I = Income, VIEWS = ["home", "div", "trade"];
  const 같은지수 = ["SCHD", "458730.KS", "446720.KS", "402970.KS", "489250.KS"];      // 모두 다우존스 미국 배당 100 지수를 따름
  const 종류말 = {분산: "분산 ETF", 해외: "해외 분산 ETF", 업종: "한 업종 ETF", 옵션: "옵션 ETF", 개별: "개별 주식"}, 살수있음 = ["분산", "해외"];
  const 주의말 = {업종: "한 업종에 몰려 있어 원칙의 '여러 곳에 나눈 ETF'가 아닙니다.", 옵션: "옵션을 팔아 분배금을 만듭니다. 분배금이 달마다 크게 바뀌고, 주가가 오를 때 덜 오릅니다.", 개별: "회사 하나입니다. 원칙상 사지 않고 지켜보기만 합니다."};
  const won = v => Math.round(v).toLocaleString("ko-KR") + "원", man = v => v >= 1e8 ? `${(v / 1e8).toLocaleString("ko-KR", {maximumFractionDigits: 1})}억 원` : v >= 1e5 ? `${Math.round(v / 1e4).toLocaleString("ko-KR")}만 원` : won(v), n1 = v => v.toLocaleString("ko-KR", {maximumFractionDigits: 1}), sg = v => v == null ? "자료 부족" : (v > 0 ? "+" : "") + n1(v) + "%", qty = q => q.toLocaleString("ko-KR", {maximumFractionDigits: 4});
  const pos = v => Number.isFinite(v) && v > 0, isT = t => typeof t === "string" && /^(?:[A-Z.]{1,8}|[0-9A-Z]{6}\.KS)$/.test(t), today = () => new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Seoul"}).format(Date.now());
  const 처음 = () => ({hold: {}, plan: {SCHD: 50, DGRO: 50}, goal: 3e6, month: 1e6, day: 10, bought: {}, mine: false});
  let S = 처음(), D = null, state = "load", loadedFor = null, pick = null, saved = true;

  /* ---- 저장 ---- */
  function clean(x) {
    const s = 처음(); if (!x || typeof x !== "object") return s; const map = (o, ok) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([t, v]) => isT(t) && ok(v)));
    s.hold = map(x.hold, pos); if (x.plan) s.plan = map(x.plan, v => pos(v) && v <= 100); if (pos(x.goal) && x.goal <= 1e9) s.goal = x.goal; if (pos(x.month) && x.month <= 1e9) s.month = x.month; if (Number.isInteger(x.day) && x.day >= 1 && x.day <= 31) s.day = x.day; s.mine = x.mine === true;
    for (const [k, v] of Object.entries(x.bought && typeof x.bought === "object" ? x.bought : {})) if (/^\d{4}-\d{2}$/.test(k)) s.bought[k] = map(v, pos); return s;
  }
  function read() { try { const t = localStorage.getItem(KEY); S = clean(JSON.parse(t || "null")); if (!t) { const d = JSON.parse(localStorage.getItem("비서.v1") || "{}"); for (const h of Array.isArray(d.hold) ? d.hold : []) if (h?.kind === "div" && isT(h.t) && pos(h.q)) S.hold[h.t] = h.q; } } catch { S = 처음(); } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); saved = true; } catch { saved = false; } }

  async function fetchData() { try { const j = await load(`${ROOT}dividends.json?v=${data.generatedAt}`); if (!j?.items || !Object.keys(j.items).length) throw new Error("빈 자료"); D = j; state = "ok"; } catch (e) { console.error(e); state = D ? "ok" : "none"; loadedFor = null; } draw(); }
  function update() { if (!data) return; if (loadedFor !== data.market.lastDone || !D) { loadedFor = data.market.lastDone; fetchData(); } draw(); }
  const fx = () => data?.fx?.value ?? null, items = () => D?.items ?? {}, ready = () => !!D && !!fx();
  const local = t => t.endsWith(".KS"), nm = t => local(t) ? items()[t]?.name ?? t : t, cost = x => x.cur === "KRW" ? won(x.price) : `$${num(x.price)}`;
  const income = () => I.yearly(S.hold, items(), fx()) / 12, value = (h = S.hold) => Object.entries(h).reduce((a, [t, q]) => a + (items()[t] ? q * I.price(items()[t], fx()) : 0), 0);
  const rateOf = h => { const v = value(h); return v ? I.yearly(h, items(), fx()) / v * 100 : 0; };
  const buy = () => I.buys(S.plan, S.month, items(), fx()), planHold = () => Object.fromEntries(buy().list.filter(b => b.q > 0).map(b => [b.t, b.q]));

  /* ---- 오늘 할 일 ---- */
  function todo() {
    const d = today(), k = d.slice(0, 7), w = I.due(d, S.day, !!S.bought[k]), out = [], bad = Object.keys(S.hold).map(t => ({t, r: I.state(items()[t], d)})).filter(q => q.r.s !== "계속 보유");
    for (const {t, r} of bad) out.push(["warn", `${nm(t)}: ${r.s}`, r.why]); const pl = Object.keys(S.plan), names = pl.map(nm).join(", "), when = !pl.some(local) ? "미국장이 열리는 평일 밤에" : pl.every(local) ? "국내장이 열리는 평일 낮에" : "국내 종목은 평일 낮, 미국 종목은 평일 밤에";
    if (!names) out.push(["warn", "이번 달 살 ETF를 골라주세요", "배당 화면의 '배당 ETF 찾기'에서 고를 수 있습니다."]);
    else if (w.now) out.push(["buy", w.late ? "이번 달 배당 ETF를 아직 안 샀습니다" : "오늘은 배당 ETF를 사는 날입니다", `${names} · ${man(S.month)} (사는 날: 매달 ${S.day}일). 가격이 내렸거나 올랐어도 계획대로 삽니다. ${when} 증권사 앱에서 직접 주문하세요.`]);
    else out.push(["ok", bad.length ? "그 밖에 오늘 할 일은 없습니다" : "오늘은 할 일이 없습니다", `다음 배당 ETF 사는 날은 ${w.next.slice(5).replace("-", "월 ")}일, ${w.left}일 남았습니다.`]); return out;
  }
  const lines = () => todo().map(([c, h, t]) => { const li = make("li", c === "buy" ? "act" : c); li.append(make("b", "", h), make("span", "sub", t)); return li; });

  /* ---- 화면 ---- */
  function goalText(m) { const p = Math.min(100, m / S.goal * 100); return {p, text: `월 ${man(S.goal)} 중 ${n1(p)}%`}; }
  function draw() {
    const wait = !data ? "자료를 모으는 중입니다." : !fx() ? "환율 자료가 없어 원화로 계산하지 못했습니다." : state === "none" ? "배당 자료를 받지 못했습니다. 잠시 뒤 새로고침해 주세요." : !D ? "배당 자료를 모으는 중입니다." : "";
    $("hmWait").textContent = $("dvWait").textContent = wait; $("hmBody").hidden = $("dvBody").hidden = !!wait; if (wait) return;
    const m = income(), g = goalText(m), any = Object.keys(S.hold).length > 0; $("hmTodo").replaceChildren(...lines()); $("dvTodo").replaceChildren(...lines());
    for (const p of ["hm", "dv"]) { $(p + "Now").textContent = any ? man(m) : "0원"; $(p + "Goal").textContent = g.text; $(p + "Bar").firstElementChild.style.width = Math.max(any ? 1 : 0, g.p) + "%"; $(p + "Bar").setAttribute("aria-valuenow", g.p.toFixed(1)); }
    $("hmHint").textContent = any ? "지금 가진 배당 ETF가 1년 동안 주는 배당을 12로 나눈 값입니다. 세금을 내기 전 금액입니다." : "아직 넣은 배당 ETF가 없습니다. 배당 화면에서 수량을 넣거나 이번 달 살 것부터 시작하세요.";
    $("dvSaved").textContent = saved ? "" : "이 브라우저에 저장하지 못했습니다. 백업 파일을 받아두세요."; drawPlan(); drawHold(); drawCal(); drawWhen(); drawFind();
    $("dvDate").textContent = `배당 자료: 미국 ${D.day}, 국내 ${D.korea ?? "없음"} 마감까지 · 환율 ${num(fx())}원`;
  }
  function drawPlan() {
    const b = buy(), k = today().slice(0, 7), done = S.bought[k]; for (const [id, v] of [["dvMonth", S.month], ["dvDay", S.day], ["dvGoalIn", S.goal]]) if (document.activeElement !== $(id)) $(id).value = v;
    const sum = Object.values(S.plan).reduce((a, v) => a + v, 0); $("dvExample").hidden = S.mine;
    $("dvPlan").replaceChildren(...Object.entries(S.plan).map(([t, w]) => { const x = items()[t], q = b.list.find(l => l.t === t), li = make("li"), top = make("div", "row between"), left = make("span"), right = make("span", "row"), inp = make("input"), del = make("button", "small", "빼기"); inp.type = "number"; inp.min = 1; inp.max = 100; inp.value = w; inp.setAttribute("aria-label", t + " 비중"); inp.onchange = () => { const v = +inp.value; if (v > 0 && v <= 100) { S.plan[t] = v; S.mine = true; save(); } draw(); }; del.setAttribute("aria-label", t + " 계획에서 빼기"); del.onclick = () => { delete S.plan[t]; S.mine = true; save(); draw(); };
      left.append(make("b", "", nm(t)), " ", make("b", "big", !x ? "자료 없음" : q ? `${q.q}주` : "–")); right.append(inp, "%", del); top.append(left, right); li.append(top); if (x && q) li.append(make("div", "sub", `한 주 ${x.cur === "KRW" ? won(x.price) : `$${num(x.price)} (${won(q.one)})`} · 약 ${won(q.q * q.one)}${q.q === 0 ? ` · 한 주 값이 배정 금액보다 큽니다. ${local(t) ? "금액을 늘리거나 비중을 높이세요" : `소수점 매수라면 ${(q.want / q.one).toFixed(2)}주`}` : ""}`)); if (x && !살수있음.includes(x.kind)) li.append(make("div", "warn", "원칙과 다름: " + 주의말[x.kind])); return li; }));
    const same = Object.keys(S.plan).filter(t => 같은지수.includes(t)); $("dvSame").textContent = same.length > 1 ? `${same.map(nm).join(", ")}는 같은 지수를 따릅니다. 나눠 사도 분산되지 않습니다.` : "";
    $("dvLeft").textContent = b.list.length ? `합계 약 ${won(S.month - b.left)}, 남는 돈 ${won(b.left)}.${Math.abs(sum - 100) > .01 ? ` 비중 합이 ${n1(sum)}%라서 비율대로 나눴습니다.` : ""} 주문할 때 가격과 환율에 따라 달라집니다.` : "";
    $("dvDone").hidden = !!done || !b.list.some(l => l.q); $("dvUndo").hidden = !done; $("dvDoneMsg").textContent = done ? `이번 달 기록: ${Object.entries(done).map(([t, q]) => `${nm(t)} ${qty(q)}주`).join(", ") || "없음"}` : "";
  }
  function drawHold() {
    const d = today(), l = Object.entries(S.hold); $("dvHold").replaceChildren(...l.map(([t, q]) => { const x = items()[t], r = I.state(x, d), li = make("li"), top = make("div", "row between"), left = make("span"), del = make("button", "small", "지우기"); del.setAttribute("aria-label", t + " 지우기"); del.onclick = () => { delete S.hold[t]; save(); draw(); }; left.append(make("b", "", `${nm(t)} ${qty(q)}주`), " ", make("b", r.cls, r.s)); top.append(left, del); li.append(top); if (x) li.append(make("div", "", `평가 ${won(q * I.price(x, fx()))} · 한 달 배당 약 ${won(q * x.sums[0] * I.unit(x, fx()) / 12)}`)); li.append(make("div", "sub", r.why)); return li; }));
    $("dvNoHold").hidden = l.length > 0; if (!$("dvT").options.length) $("dvT").append(...Object.entries(items()).map(([t, x]) => new Option(`${nm(t)} · ${종류말[x.kind]}`, t)));
  }
  function drawCal() {
    const real = Object.keys(S.hold).some(t => items()[t]), h = real ? S.hold : planHold(), c = I.calendar(h, items(), today(), fx()), top = Math.max(...c.map(b => b.won)); $("dvCalNote").textContent = real ? "지금 가진 수량 기준" : "아직 가진 것이 없어, 이번 달 계획만큼 한 번 샀을 때를 보여줍니다"; $("dvCal").hidden = !top; if (!top) { $("dvCalMore").replaceChildren(); return; }
    pick = c.some(b => b.key === pick) ? pick : c.find(b => b.won)?.key; $("dvCal").replaceChildren(...c.map(b => { const e = make("button"), i = make("i"); i.style.height = b.won / top * 108 + "px"; e.append(i, make("span", "", +b.key.slice(5) + "월")); e.setAttribute("aria-pressed", b.key === pick); e.setAttribute("aria-label", `${b.key} 예상 배당 ${won(b.won)}`); e.title = won(b.won); e.onclick = () => { pick = b.key; drawCal(); $("dvCal").querySelector("[aria-pressed=true]")?.focus(); }; return e; }));
    const s = c.find(b => b.key === pick), sum = c.reduce((a, b) => a + b.won, 0); $("dvCalMore").replaceChildren(make("b", "", `${s.key.replace("-", "년 ")}월 약 ${won(s.won)}`), ...s.list.sort((a, b) => a.day.slice(5).localeCompare(b.day.slice(5))).map(q => make("div", "", `${+q.day.slice(5, 7)}월 ${+q.day.slice(8)}일쯤 ${nm(q.t)} · ${won(q.won)}`)), make("div", "sub", `열두 달 합계 약 ${won(sum)}, 세금(미국 15%, 국내 15.4%)을 빼면 약 ${won(I.after(h, items(), fx()))}`));
  }
  function drawWhen() {
    const v = value(), mix = Object.fromEntries(Object.keys(S.plan).filter(t => items()[t]).map(t => [t, S.plan[t] / I.price(items()[t], fx())])), r = rateOf(mix), tax = r ? (1 - I.after(mix, items(), fx()) / I.yearly(mix, items(), fx())) * 100 : 0, y = m => m === null ? `${I.기준.최대년}년 넘게` : m === 0 ? "이미 도달" : `${Math.floor(m / 12)}년 ${m % 12}개월`; if (!(r > 0)) { $("dvWhen").replaceChildren(); $("dvWhenNote").textContent = "살 ETF를 고르면 계산합니다."; return; }
    const run = (add, grow) => I.until({start: v, add, rate: r, grow, goal: S.goal, tax}), more = S.month + 5e5; fill($("dvWhen"), ["주가와 배당이 해마다", `매달 ${man(S.month)}`, `매달 ${man(more)}`, "10년 뒤 월 배당"], [[0, "그대로"], [3, "3%씩 늘면"], [6, "6%씩 늘면"]].map(([g, t]) => { const a = run(S.month, g); return [{text: t}, {text: y(a.months)}, {text: y(run(more, g).months)}, {text: a.path[10] === undefined ? "목표 도달" : man(a.path[10])}]; }));
    $("dvWhenNote").textContent = `필요한 돈은 약 ${man(S.goal * 12 / (r / 100))}입니다 (이번 달 계획의 배당률 ${n1(r)}% 기준). 받은 배당은 세금 ${n1(tax)}%를 빼고 모두 다시 투자한다고 가정했습니다. 예측이 아니라 계산 예시이며, 물가와 수수료는 넣지 않았습니다.${S.goal * 12 > 2e7 ? ` 목표를 이루면 1년 배당이 ${man(S.goal * 12)}입니다. 이자와 배당이 1년에 2천만 원을 넘으면 세금이 더 나올 수 있어 실제 받는 돈은 줄어듭니다.` : ""}`;
  }

  /* ---- 찾기 ---- */
  function drawFind() {
    const place = $("dvPlace").value, kind = $("dvKind").value, sort = $("dvSort").value, min = +$("dvMin").value, key = {yield: x => x.yield, total: x => x.total ?? -99, raise: x => { const r = I.raises(x); return r.up * 100 + (I.change(x) ?? 0) / 100; }, dd: x => x.dd, rank: x => x.rank ?? -1}[sort];
    const l = Object.entries(items()).filter(([, x]) => (!place || (x.cur ?? "USD") === place) && (kind === "ok" ? 살수있음.includes(x.kind) : !kind || x.kind === kind) && x.yield >= min).sort((a, b) => key(b[1]) - key(a[1])); $("dvCount").textContent = `${l.length}개`;
    $("dvFind").replaceChildren(...l.map(([t, x]) => { const c = I.raises(x), ok = 살수있음.includes(x.kind), st = I.state(x, today()), li = make("li"), top = make("div", "row between"), name = make("span"), b = make("button", "small", t in S.plan ? "계획에 있음" : ok ? "계획에 넣기" : "관찰용"); b.disabled = t in S.plan || !ok; b.onclick = () => { S.plan[t] = Object.keys(S.plan).length ? 20 : 100; S.mine = true; save(); draw(); $("dvMsg").textContent = `이번 달 계획에 넣음: ${nm(t)}. 위에서 비중을 고치세요.`; }; name.append(make("b", "", nm(t)), " ", make("span", "tag", `${x.cur === "KRW" ? "국내" : "미국"} · ${종류말[x.kind]}`)); top.append(name, b); const grid = make("div", "nums");
      for (const [k, v] of [["배당률", n1(x.yield) + "%"], [x.years >= 4.9 ? "5년 총수익(연)" : `${n1(x.years)}년 총수익(연)`, sg(x.total)], ["배당 늘어난 해", c.n ? `${c.n}번 중 ${c.up}번` : "자료 부족"], ["가장 크게 떨어짐", n1(x.dd) + "%"]]) { const e = make("span"); e.append(make("span", "sub", k), make("b", "", v)); grid.append(e); }
      li.append(top, make("div", "sub nm", local(t) ? `종목코드 ${t.slice(0, 6)} · ${cost(x)}` : `${x.name} · ${cost(x)}`), grid); const info = [`${x.paid.length >= 10 ? "매달" : x.paid.length >= 6 ? "1년에 " + x.paid.length + "번" : x.paid.length >= 3 ? "석 달마다" : "1년에 " + x.paid.length + "번"} 배당`]; if (x.rank !== null) info.push(x.rank >= I.기준.위치 ? `배당률이 최근 5년 중 높은 편(${x.rank}%)` : x.rank <= 20 ? `배당률이 최근 5년 중 낮은 편(${x.rank}%)` : `배당률이 최근 5년 중 ${x.rank}% 위치`); info.push(`1년 최고가보다 ${n1(x.high)}%`); li.append(make("div", "sub", info.join(" · "))); if (st.s !== "계속 보유" || st.jump) li.append(make("div", "warn", st.jump ? `배당률 주의: ${st.why}` : `${st.s}: ${st.why}`)); if (주의말[x.kind]) li.append(make("div", "warn", 주의말[x.kind])); return li; }));
  }

  /* ---- 화면 바꾸기 ---- */
  function show(v, push = true) { if (!VIEWS.includes(v)) v = "home"; document.body.dataset.view = v; document.querySelectorAll("[data-view-go]").forEach(b => { if (b.closest("#views")) b.setAttribute("aria-pressed", b.dataset.viewGo === v); }); if (push && location.hash !== "#" + v) location.hash = v; }
  function download() { const a = document.createElement("a"), url = URL.createObjectURL(new Blob([JSON.stringify({type: "stock-dashboard-dividend", version: 1, data: S})], {type: "application/json"})); a.href = url; a.download = `배당-백업-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); }
  async function restore(f) { if (!f) return; const say = t => { $("dvFileMsg").textContent = t; }; if (f.size > 1e6) return say("파일이 너무 큽니다."); try { const j = JSON.parse(await f.text()); if (j.type !== "stock-dashboard-dividend") throw 0; if (Object.keys(S.hold).length && !confirm("지금 이 브라우저에 있는 배당 기록을 백업 파일 내용으로 바꿀까요?")) return; S = clean(j.data); save(); draw(); say("불러왔습니다."); } catch { say("배당 백업 파일이 아닙니다."); } }
  function init() {
    read(); const on = (id, ev, f) => $(id).addEventListener(ev, f); document.querySelectorAll("[data-view-go]").forEach(b => { b.onclick = () => { show(b.dataset.viewGo); scrollTo(0, 0); if (b.dataset.tabGo) goTab(b.dataset.tabGo); }; }); addEventListener("hashchange", () => show(location.hash.slice(1), false)); show(location.hash.slice(1), false);
    for (const [id, k, ok] of [["dvMonth", "month", v => v >= 1e4 && v <= 1e9], ["dvDay", "day", v => Number.isInteger(v) && v >= 1 && v <= 31], ["dvGoalIn", "goal", v => v >= 1e4 && v <= 1e9]]) on(id, "change", () => { const v = +$(id).value; $("dvSetMsg").textContent = ok(v) ? "" : "숫자를 다시 확인해 주세요. 이전 값을 그대로 씁니다."; if (ok(v)) { S[k] = v; save(); } document.activeElement?.blur?.(); draw(); });
    on("dvDone", "click", () => { const h = planHold(), k = today().slice(0, 7); if (!Object.keys(h).length || S.bought[k]) return; for (const [t, q] of Object.entries(h)) S.hold[t] = (S.hold[t] ?? 0) + q; S.bought[k] = h; save(); draw(); });
    on("dvUndo", "click", () => { const k = today().slice(0, 7); for (const [t, q] of Object.entries(S.bought[k] ?? {})) { const v = (S.hold[t] ?? 0) - q; if (v > 1e-6) S.hold[t] = v; else delete S.hold[t]; } delete S.bought[k]; save(); draw(); });
    on("dvForm", "submit", e => { e.preventDefault(); const q = +$("dvQ").value; if (!pos(q)) { $("dvHoldMsg").textContent = "수량을 0보다 크게 넣어주세요."; return; } $("dvHoldMsg").textContent = ""; S.hold[$("dvT").value] = q; $("dvQ").value = ""; save(); draw(); });
    for (const id of ["dvPlace", "dvKind", "dvSort", "dvMin"]) on(id, "change", drawFind); on("dvBackup", "click", download); on("dvRestore", "click", () => $("dvFile").click()); on("dvFile", "change", e => { restore(e.target.files[0]); e.target.value = ""; }); setInterval(draw, 60000 * 5); draw();
  }
  return {init, update, show, draw, get data() { return D; }, get state() { return S; }};
})();
