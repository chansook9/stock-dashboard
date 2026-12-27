/* 비서 화면: 오늘 할 일, 충동 멈춤, 보유 종목 브리핑, 레드팀, 비상금. 규칙으로만 판단하며 AI를 부르지 않습니다. */
"use strict";
const Desk = (() => {
  const $ = id => document.getElementById(id), KEY = "비서.v1", R = Contest.원칙, won = v => Math.round(v).toLocaleString("ko-KR") + "원", pct = v => (v > 0 ? "+" : "") + v.toFixed(1) + "%", pos = v => Number.isFinite(v) && v > 0 ? v : null;
  let S = {hold: [], fund: {}}, red = null, mood = null;
  function read() { try { const s = JSON.parse(localStorage.getItem(KEY) || "{}"); S.hold = (Array.isArray(s.hold) ? s.hold : []).filter(h => h && /^[A-Z.]{1,8}$/.test(h.t) && pos(h.q) && pos(h.avg)).map(h => ({t: h.t, q: h.q, avg: h.avg, kind: h.kind === "div" ? "div" : "trade"})); for (const k of ["cost", "have", "month"]) if (Number.isFinite(s.fund?.[k]) && s.fund[k] >= 0) S.fund[k] = s.fund[k]; } catch { /* 빈 상태로 시작 */ } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); $("dkSaved").textContent = ""; } catch { $("dkSaved").textContent = "이 브라우저에 저장하지 못했습니다."; } }
  const bars = t => Forecast.bars(t) ?? data?.tickers?.[t]?.bars ?? null;

  /* ---- 맨 위 한 줄과 오늘 할 일 ---- */
  function state() {
    const s = session(), t = Date.now() / 1000, m = data.market;
    if (s === "open") return t < m.start + 300 ? ["개장 직후 5분은 주문하지 않습니다.", `${kst(m.start + 300)} 이후에 계획한 것만 확인하세요.`] : ["계획에 적어둔 것만 합니다.", "손절 주문을 확인했으면 차트를 닫고 주무세요."];
    if (s === "pre") return ["아직 정규장 전입니다.", `장전 가격은 거래가 적어 크게 흔들립니다. ${kst(m.start + 300)} 이후에 확인하세요.`];
    return ["지금은 차트를 닫고 본업에 집중할 때입니다.", s === "post" ? "정규장이 끝났습니다. 장후 가격을 보고 결정하지 않습니다." : "미국장이 닫혀 있어 지금 할 주문이 없습니다."];
  }
  const rows = () => S.hold.map(h => { const x = bars(h.t); if (!x?.length || !data.fx?.value) return {h, none: true}; const px = x.at(-1)[4], v = h.q * px * data.fx.value, ret = (v / (h.q * h.avg) - 1) * 100; return {h, px, v, ret, gain: v - h.q * h.avg, day: x.at(-1)[0], st: Facts.held(h.kind, ret, Facts.chasing(x))}; });
  function today(l) {
    const out = l.filter(r => !r.none && ["물타기 금지", "익절 검토"].includes(r.st.s)).map(r => [r.st.cls, `${r.h.t}: ${r.st.s}. ${r.st.why}`]), hot = Object.keys(data.tickers).filter(t => { const b = bars(t); return b && Facts.chasing(b); });
    if (hot.length) out.push(["warn", `추격매수 금지: ${hot.join(", ")} (${R.추격일}거래일 새 +${R.추격}% 이상)`]); if (!out.length) out.push(["ok", "원칙에 걸린 것이 없습니다. 오늘 할 일도 없습니다."]); return out;
  }

  /* ---- 화면 ---- */
  function draw() {
    if (!data) return; const [a, b] = state(); $("deskBar").replaceChildren(make("b", "", a), make("span", "sub", b)); $("deskBar").hidden = !!CUT; if (CUT) return; const l = rows();
    $("dkToday").replaceChildren(...today(l).map(([c, t]) => make("li", c, t))); if (!$("dkT").options.length) $("dkT").append(...Object.keys(data.tickers).map(t => new Option(t, t)));
    $("dkHold").replaceChildren(...l.map(r => { const li = make("li"), top = make("div", "row between"), x = make("button", "small", "지우기"); x.setAttribute("aria-label", r.h.t + " 지우기"); x.onclick = () => { S.hold = S.hold.filter(q => q !== r.h); save(); draw(); }; const n = make("span"); n.append(make("b", "", r.h.t), " ", make("b", r.none ? "sub" : r.st.cls, r.none ? "확인 불가: 시세 없음" : r.st.s)); top.append(n, x); li.append(top); if (!r.none) li.append(make("div", "", `${won(r.v)} · 손익 ${pct(r.ret)} (${won(r.gain)})`), make("div", "sub", r.st.why)); return li; }));
    $("dkSum").textContent = l.some(r => !r.none) ? `합계 ${won(l.reduce((s, r) => s + (r.v ?? 0), 0))} · 환율 ${num(data.fx.value)}원 · 가격은 마지막 정규장 자료` : ""; $("dkCopyBrief").hidden = !l.length;
    $("dkNow").textContent = selected; if (red && red.t !== selected) { red = null; $("dkRed").hidden = true; } brake(); drawFund();
  }
  const 답 = {
    hot: ["warn", "원칙 위반: 추격매수 금지", "많이 올랐다는 것은 살 이유가 아닙니다. 지금은 차트를 닫고 본업에 집중할 때입니다."],
    dip: ["warn", "원칙 위반: 물타기 금지", "개별 종목은 떨어졌다고 더 사지 않습니다. 정한 날에 배당 ETF를 사는 것은 괜찮습니다."],
    back: ["warn", "원칙 위반: 만회 매매 금지", "잃은 돈을 되찾으려고 금액을 키우는 것이 가장 위험합니다. 오늘은 쉬세요."],
    plan: ["ok", "계획이 있다면 기록부터", "이유, 손절가, 목표가를 모의투자 탭에 먼저 적으세요. 못 적으면 계획이 아닙니다."]
  };
  function brake() {
    document.querySelectorAll("[data-mood]").forEach(b => b.setAttribute("aria-pressed", b.dataset.mood === mood)); if (!mood) return $("dkBrake").replaceChildren(); const b = bars(selected), g = b && Facts.go(b, R.추격일); let [c, h, t] = 답[mood]; if (mood === "plan" && b && Facts.chasing(b)) [c, h, t] = ["warn", "원칙 위반: 추격매수 금지", "계획이었더라도 이미 많이 올랐습니다. 오늘은 사지 않습니다."];
    $("dkBrake").replaceChildren(make("b", c, h), make("p", "", t), make("p", "sub", g == null ? `${selected}: 최근 가격 확인 불가` : `${selected} 최근 ${R.추격일}거래일 ${pct(g)}`));
  }
  function drawFund() {
    for (const [i, k] of [["dkCost", "cost"], ["dkHave", "have"], ["dkMonth", "month"]]) if (document.activeElement !== $(i)) $(i).value = S.fund[k] ?? ""; const f = Facts.fund(S.fund.cost ?? 0, S.fund.have ?? 0, S.fund.month ?? 0);
    $("dkBar").hidden = !f.goal; $("dkBar").firstChild.style.width = f.pct + "%"; $("dkFund").textContent = !f.goal ? "한 달 생활비를 넣으면 3개월분 목표를 계산합니다." : f.left === 0 ? `목표 ${won(f.goal)}을 다 모았습니다. 이제 이 돈도 배당용으로 돌릴 수 있습니다.` : `목표 ${won(f.goal)} 중 ${Math.floor(f.pct)}%. ${won(f.left)} 남음${f.months === null ? "" : ` · 앞으로 ${f.months}번 넣으면 다 모입니다`}.`;
  }

  /* ---- 레드팀 ---- */
  function challenge(e) {
    e.preventDefault(); const t = selected, text = $("dkIdea").value.replace(/\s+/g, " ").trim(), say = m => { $("dkIdeaMsg").textContent = m; }; if (text.length < 10) return say("먼저 내 생각을 10자 이상 적어주세요. 반론은 그다음에 보여드립니다."); const b = Forecast.bars(t); if (!b || b.length < 21) return say(Forecast.state === "done" ? `${t}: 과거 자료가 없어 확인 불가입니다.` : "과거 자료를 모으는 중입니다. 잠시 뒤 다시 눌러주세요."); say("");
    const o = Forecast.outlook(t), r = Facts.red(t, b, Forecast.bars("SPY"), o?.at, o?.range), w = r.worst, q = [`이 생각이 틀렸다고 인정할 가격은 얼마인가요? 한 달 최대 하락이 ${pct(w.month.v)}였던 종목입니다.`, "반대 근거를 모두 알고도 살 건가요, 아니면 이미 사고 싶어서 이유를 찾고 있나요?"], bad = [`20거래일 만에 ${pct(w.month.v)} (${w.month.day ?? "–"}까지)`, `하룻밤 사이 ${pct(w.gap.v)} 낮게 열림 (${w.gap.day ?? "–"}). 이런 날은 손절가보다 훨씬 낮게 팔립니다.`, w.dd.v < 0 ? `고점에서 ${pct(w.dd.v)} (${w.dd.from} → ${w.dd.to})` : ""].filter(Boolean);
    red = {t, text, r, q, bad}; const ul = (id, l) => $(id).replaceChildren(...l.map(x => make("li", "", x))); const some = l => l.length < 3 ? [...l, `가격 자료에서 찾은 근거는 ${l.length}개뿐입니다.`] : l; ul("dkPro", some(r.pro)); ul("dkCon", some(r.con)); ul("dkWorst", bad); ul("dkAsk", q); $("dkRedDate").textContent = `${t} · ${r.from} ~ ${r.to} 가격으로 계산. 실적, 뉴스, 기업 가치는 이 화면에 자료가 없어 확인 불가입니다.`;
    const etf = !(t in data.insider), link = (n, u) => { const a = make("a", "", n); a.href = u; a.target = "_blank"; a.rel = "noopener"; return a; }; $("dkLinks").replaceChildren(link("뉴스 찾기", `https://finance.yahoo.com/quote/${t}/news/`), ...(etf ? [] : [link("분기 보고서 (SEC 원문)", `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${t}&type=10-Q`)])); $("dkRed").hidden = false; $("dkCopied").textContent = "";
  }
  const 규칙 = "내 의견에 맞춰주지 말고 사실만 말해줘. 수치, 실적, 뉴스는 웹에서 찾아 출처 링크와 날짜를 붙이고, 확인하지 못한 것은 '확인 불가'라고 적어줘.";
  const redPrompt = () => `너는 투자 위원회의 레드팀이야. 아래 가설을 누가 세웠는지와 상관없이 검증해줘.\n${규칙}\n\n종목: ${red.t}\n가설: ${red.text}\n\n이미 계산한 가격 자료 (${red.r.from} ~ ${red.r.to}, Yahoo Finance 비공식 자료):\n찬성\n${red.r.pro.map(x => "- " + x).join("\n")}\n반대\n${red.r.con.map(x => "- " + x).join("\n")}\n최악의 경우\n${red.bad.map(x => "- " + x).join("\n")}\n\n답하는 순서\n1. 가설의 핵심 전제와 놓친 위험\n2. 찬성 근거 3가지와 반대 근거 3가지 (같은 깊이, 위 가격 자료 말고 실적·뉴스·기업 가치에서)\n3. 가설이 완전히 틀렸을 때의 최악의 시나리오\n4. 결정 전에 내가 답해야 할 질문 2가지`;
  const briefPrompt = () => `너는 내 투자 원칙을 지키게 돕는 비서야. 종목을 추천하지 말고 아래 원칙과 비교해서만 말해줘.\n${규칙}\n\n원칙\n- 배당 ETF는 정한 날에 계속 산다.\n- 개별 종목은 손절 -${R.손절폭}% 이내, 목표 +${R.목표.join("~")}%, 최대 ${R.기한}거래일.\n- 물타기, 추격매수, 만회하려고 금액 키우기 금지.\n\n보유 종목\n${rows().map(r => r.none ? `- ${r.h.t}: 시세 확인 불가` : `- ${r.h.t} (${r.h.kind === "div" ? "배당용" : "개별 종목"}): ${r.h.q}주, 평균 ${won(r.h.avg)}, 손익 ${pct(r.ret)} (${r.day} 종가 $${num(r.px)}, 환율 ${num(data.fx.value)}원), 규칙 판정 ${r.st.s}`).join("\n")}\n\n종목마다 이 형식으로 답해줘\n- 종목 / 상태: 보유 유지, 익절 검토, 추격매수 금지, 물타기 금지 중 하나\n- 원칙과의 차이와 근거 (최근 뉴스와 공시 포함)\n- 지금 할 행동 한 줄`;
  async function copy(text, id) { const box = $("dkCopyBox"); try { await navigator.clipboard.writeText(text); box.hidden = true; $(id).textContent = "복사했습니다. Claude 대화창에 붙여 넣으세요."; } catch { box.hidden = false; box.value = text; $(id).after(box); box.focus(); box.select(); $(id).textContent = "자동 복사가 막혀 있습니다. 아래 글을 직접 복사하세요."; } }

  function init() {
    read(); const on = (id, ev, f) => $(id).addEventListener(ev, f); document.querySelectorAll("[data-mood]").forEach(b => { b.onclick = () => { mood = mood === b.dataset.mood ? null : b.dataset.mood; brake(); }; });
    on("dkForm", "submit", e => { e.preventDefault(); const q = pos(+$("dkQ").value), avg = pos(+$("dkAvg").value), t = $("dkT").value; if (!q || !avg || !t) { $("dkSaved").textContent = "수량과 평균 매수가를 0보다 크게 넣어주세요."; return; } S.hold = [...S.hold.filter(h => h.t !== t), {t, q, avg, kind: $("dkKind").value}]; $("dkQ").value = $("dkAvg").value = ""; save(); draw(); });
    for (const [i, k] of [["dkCost", "cost"], ["dkHave", "have"], ["dkMonth", "month"]]) on(i, "input", () => { const v = $(i).value.trim(); if (v === "" || !(+v >= 0)) delete S.fund[k]; else S.fund[k] = +v; save(); drawFund(); });
    on("dkIdeaForm", "submit", challenge); on("dkCopyRed", "click", () => copy(redPrompt(), "dkCopied")); on("dkCopyBrief", "click", () => copy(briefPrompt(), "dkBriefMsg")); on("dkToMock", "click", () => goTab("order")); setInterval(draw, 60000);
  }
  return {init, draw, redPrompt, briefPrompt, state, get state_() { return S; }};
})();
