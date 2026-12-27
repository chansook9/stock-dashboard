/* 가격 차트 (klinecharts 10.1.1). 자료가 없으면 빈 화면 대신 안내 문구를 보여줍니다. */
const PriceChart = (() => {
  const $ = id => document.getElementById(id), KEY = "차트설정.v1";
  const 기본 = {theme: "dark", colors: "kr", ma: {5: false, 20: true, 50: false, 200: true}, boll: false, sub: [], sig: false, range: innerWidth <= 520 ? "3개월" : "6개월", period: "day"};
  let opt = {...기본}; try { const s = JSON.parse(localStorage.getItem(KEY) || "{}"); opt = {...기본, ...s, ma: {...기본.ma, ...s.ma}}; } catch { /* 저장된 설정이 깨졌으면 기본값 */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch { /* 저장이 막힌 브라우저 */ } };
  const 아래지표 = {RSI: "RSI", MACD: "MACD", OBV: "OBV", DMI: "DMI"}, 기간 = {"1개월": 21, "3개월": 63, "6개월": 126, "1년": 252, "전체": Infinity};
  const 색 = {dark: {5: "#00a888", 20: "#d28e05", 50: "#9887ef", 200: "#f2f4f7", ink: "#f2f4f7", sub: "#a5afbd", line: "#2a323f", panel: "#141922", chip: "#3a4556"},
    light: {5: "#00957a", 20: "#b87700", 50: "#6a4ce2", 200: "#191d24", ink: "#191d24", sub: "#56606e", line: "#dfe3e9", panel: "#ffffff", chip: "#3a4556"}};
  const 방향 = {kr: {dark: ["#ff6b6b", "#5aa9ff"], light: ["#d42a2a", "#1c66d1"]}, us: {dark: ["#3fbf5a", "#ff6b6b"], light: ["#0b7a2b", "#d42a2a"]}};
  const FONT = 'system-ui,"Malgun Gothic","Apple SD Gothic Neo",sans-serif';
  const pal = () => ({...색[opt.theme], up: 방향[opt.colors][opt.theme][0], down: 방향[opt.colors][opt.theme][1]});
  const n2 = (x, d = 2) => x.toLocaleString("ko-KR", {minimumFractionDigits: d, maximumFractionDigits: d});
  const 큰수 = v => { const a = Math.abs(v); return a >= 1e8 ? n2(v / 1e8, a >= 1e10 ? 0 : 1) + "억" : a >= 1e4 ? Math.round(v / 1e4).toLocaleString("ko-KR") + "만" : Math.round(v).toLocaleString("ko-KR"); };
  const ms = day => Date.parse(day + "T00:00:00Z"), day = t => new Date(t).toISOString().slice(0, 10);

  let chart = null, ticker = null, daily = null, bars = [], calc = {}, push = null, asked = 0, focus = null, fallback = false;

  /* ---- 지표 등록: 계산은 calc.js 를 씀 ---- */
  function register() {
    const closes = l => l.map(k => k.close), arr = l => l.map(k => [0, k.open, k.high, k.low, k.close, k.volume]);
    const line = (key, title) => ({key, title, type: "line"});
    klinecharts.registerIndicator({name: "이평", shortName: "이평", series: "price", precision: 2, calcParams: [20], shouldOhlc: false,
      createTooltipDataSource: () => ({name: "", calcParamsText: "", features: [], legends: []}),   // 값은 위쪽 단추에 표시
      figures: [], regenerateFigures: p => p.map(n => line("m" + n, "")),
      calc: (l, ind) => { const c = closes(l), m = ind.calcParams.map(n => Calc.sma(c, n)); return l.map((_, i) => Object.fromEntries(ind.calcParams.map((n, k) => ["m" + n, m[k][i] ?? undefined]))); }});
    klinecharts.registerIndicator({name: "볼린저", shortName: "볼린저밴드", series: "price", precision: 2, shouldOhlc: false, figures: [line("up", ""), line("mid", ""), line("low", "")],
      calc: l => Calc.boll(closes(l)).map(b => b.mid === null ? {} : b)});
    klinecharts.registerIndicator({name: "거래량칸", shortName: "거래량", series: "volume", precision: 0, shouldFormatBigNumber: true, minValue: 0,
      figures: [{key: "v", title: "거래량 ", type: "bar", baseValue: 0, styles: ({data}) => { const k = data.current, p = pal(); return {color: k && k.up ? p.up : p.down}; }}],
      calc: l => l.map(k => ({v: k.volume, up: k.close >= k.open}))});
    klinecharts.registerIndicator({name: "RSI", shortName: "RSI 14", precision: 1, minValue: 0, maxValue: 100, figures: [line("rsi", "RSI ")], calc: l => Calc.rsi(closes(l)).map(v => v === null ? {} : {rsi: v}),
      draw: ({ctx, bounding, yAxis}) => { ctx.save(); ctx.strokeStyle = pal().sub; ctx.setLineDash([4, 4]); ctx.lineWidth = 1; for (const v of [30, 70]) { const y = Math.round(yAxis.convertToPixel(v)) + .5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(bounding.width, y); ctx.stroke(); } ctx.restore(); return false; }});
    klinecharts.registerIndicator({name: "MACD", shortName: "MACD 12·26·9", precision: 2, figures: [
      {key: "hist", title: "차이 ", type: "bar", baseValue: 0, styles: ({data}) => { const p = pal(); return {color: (data.current?.hist ?? 0) >= 0 ? p.up : p.down}; }}, line("macd", "MACD "), line("signal", "시그널 ")],
      calc: l => Calc.macd(closes(l)).map(m => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== null)))});
    klinecharts.registerIndicator({name: "OBV", shortName: "OBV", precision: 0, shouldFormatBigNumber: true, figures: [line("obv", "OBV ")], calc: l => Calc.obv(closes(l), l.map(k => k.volume)).map(obv => ({obv}))});
    klinecharts.registerIndicator({name: "DMI", shortName: "DMI 14", precision: 1, figures: [line("plus", "+DI "), line("minus", "-DI "), line("adx", "ADX ")],
      calc: l => Calc.dmi(arr(l)).map(d => Object.fromEntries(Object.entries(d).filter(([, v]) => v !== null)))});
    klinecharts.registerOverlay({name: "신호표시", totalStep: 2, lock: true, needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
      createPointFigures: ({overlay, coordinates}) => { const {x, y} = coordinates[0], buy = overlay.extendData === "buy", p = pal(), s = buy ? 1 : -1;
        return {type: "polygon", ignoreEvent: true, attrs: {coordinates: [{x, y: y + 6 * s}, {x: x + 7, y: y + 18 * s}, {x: x - 7, y: y + 18 * s}]}, styles: {style: "stroke_fill", color: buy ? p.up : p.down, borderColor: p.panel, borderSize: 1}}; }});
  }

  function styles() {
    const p = pal(), text = {size: 13, family: FONT, color: p.sub}, dir = {upColor: p.up, downColor: p.down, noChangeColor: p.sub};
    const cross = {line: {color: p.sub, style: "dashed", dashedValue: [4, 3]}, text: {size: 13, family: FONT, color: "#fff", backgroundColor: p.chip, borderColor: p.chip}};
    const mark = {color: p.sub, textSize: 13, textFamily: FONT};
    return {grid: {horizontal: {color: p.line, style: "solid"}, vertical: {show: false}},
      candle: {bar: {...dir, compareRule: "current_open", upBorderColor: p.up, downBorderColor: p.down, noChangeBorderColor: p.sub, upWickColor: p.up, downWickColor: p.down, noChangeWickColor: p.sub},
        tooltip: {showRule: "none"}, priceMark: {high: mark, low: mark, last: {...dir, compareRule: "previous_close", line: {style: "dashed"}, text: {size: 13, family: FONT, weight: "bold", color: opt.theme === "dark" ? "#0b0e13" : "#fff"}}}},
      indicator: {lines: [p[20], p[50], p[5]].map(color => ({color, size: 2, style: "solid", smooth: false, dashedValue: [2, 2]})), lastValueMark: {show: false},
        tooltip: {showRule: "always", title: {show: true, showName: true, showParams: false, ...text}, legend: {...text}}},
      xAxis: {axisLine: {color: p.line}, tickLine: {color: p.line}, tickText: text}, yAxis: {axisLine: {color: p.line}, tickLine: {color: p.line}, tickText: text},
      separator: {color: p.line, activeBackgroundColor: p.line}, crosshair: {horizontal: cross, vertical: cross}};
  }

  /* ---- 지표 켜고 끄기 ---- */
  function indicators() {
    const p = pal(), on = Object.keys(opt.ma).map(Number).filter(n => opt.ma[n]);
    chart.removeIndicator({paneId: "candle_pane"});
    const none = {tooltip: {showRule: "none"}}, line = (color, size = 2) => ({color, size, style: "solid", smooth: false, dashedValue: [2, 2]});
    if (on.length) chart.createIndicator({name: "이평", paneId: "candle_pane", calcParams: on, styles: {...none, lines: on.map(n => line(p[n]))}}, true);
    if (opt.boll) chart.createIndicator({name: "볼린저", paneId: "candle_pane", styles: {...none, lines: [line(p.sub, 1), {...line(p.sub, 1), style: "dashed", dashedValue: [4, 4]}, line(p.sub, 1)]}}, true);
    if (!chart.getIndicators({name: "거래량칸"}).length) chart.createIndicator({name: "거래량칸", paneId: "vol"});
    for (const k in 아래지표) {
      const has = chart.getIndicators({name: k}).length;
      if (has && !opt.sub.includes(k)) chart.removeIndicator({name: k});
      if (!has && opt.sub.includes(k)) chart.createIndicator({name: k, paneId: "sub_" + k});
    }
    size();
  }
  function size() {
    const small = innerWidth <= 860, main = small ? Math.max(300, Math.min(440, innerHeight * .5)) : 430, sub = small ? 84 : 100;
    $("kline").style.height = main + sub * (1 + opt.sub.length) + 26 + "px";
    chart.resize();
    for (const id of ["vol", ...opt.sub.map(k => "sub_" + k)]) chart.setPaneOptions({id, height: sub, minHeight: 60});
  }
  function fit() {
    if (!bars.length) return;
    const w = chart.getSize("candle_pane", "main")?.width; if (!w) return;
    const want = 기간[opt.range] / (opt.period === "week" ? 5 : 1), n = Math.max(5, Math.min(bars.length, Math.ceil(want)));
    chart.setOffsetRightDistance(12); chart.setBarSpace(Math.max(.1, Math.min(60, (w - 12) / n))); chart.scrollToRealTime();
  }

  /* ---- 자료 ---- */
  const toK = b => ({timestamp: ms(b[0]), open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5]});
  function prepare() {
    bars = opt.period === "week" ? Calc.weekly(daily) : daily;
    const c = bars.map(b => b[4]); calc = Object.fromEntries([5, 20, 50, 200].map(n => [n, Calc.sma(c, n)]));
  }
  async function fetchBars(t) {
    try { const r = await load(`${ROOT}hist/${t}.json?v=${data.generatedAt}`); if (!r.bars?.length) throw new Error("빈 자료"); fallback = r.stale ? "stale" : false; return r.bars; }
    catch (e) { console.error(e); fallback = "short"; return data.tickers[t]?.bars ?? null; }
  }
  async function show(t) {          // 종목 바꾸기
    const my = ++asked; ticker = t; $("pick").value = t; message("불러오는 중입니다."); Drawing.leave();
    const got = await fetchBars(t); if (my !== asked) return;
    daily = got; focus = null;
    if (!daily) { bars = []; note(); head(); table(); return message(`${t}: 데이터 없음. 시세를 받지 못했습니다.`); }
    message(""); prepare(); chart.setSymbol({ticker: t, pricePrecision: 2, volumePrecision: 0}); chart.resetData(); after(true);
  }
  async function refresh() {        // 새 자료: 보고 있는 위치는 그대로 둠
    if (!ticker) return;
    if (!daily) return show(ticker);
    const my = asked, old = bars, got = await fetchBars(ticker); if (my !== asked || !got || fallback === "short") return note();
    daily = got; prepare();
    const same = old.length > 1 && bars.length >= old.length && old.slice(0, -1).every((b, i) => b[0] === bars[i][0] && b[4] === bars[i][4]);
    if (same && push && old.at(-1)[0] === bars[old.length - 1][0]) for (const b of bars.slice(old.length - 1)) push(toK(b)); else { chart.resetData(); fit(); }
    after(false);
  }
  function after(refit) { indicators(); if (refit) fit(); marks(); Drawing.show(ticker); head(); note(); table(); }

  function marks() {
    chart.removeOverlay({groupId: "신호"});
    $("sigNote").textContent = opt.sig ? opt.period === "week" ? "매수·매도 표시는 일봉에서만 보입니다." : "▲ 매수, ▼ 매도: 5일선과 20일선이 만난 날입니다. 추세 참고용이며 수익을 높인다는 근거는 없습니다." : "";
    if (!opt.sig || opt.period === "week" || !daily) return;
    chart.createOverlay(analyse(ticker, {bars: daily}).list.filter(s => s.type === "buy" || s.type === "sell").map(s => ({name: "신호표시", groupId: "신호", lock: true, extendData: s.type,
      points: [{timestamp: ms(s.date), value: daily[s.i][s.type === "buy" ? 3 : 2]}]})));
  }

  /* ---- 글자 표시 ---- */
  function head(i = focus) {
    const j = i === null || i < 0 || i >= bars.length ? bars.length - 1 : i, b = bars[j], box = $("ohlc"), p = bars[j - 1];
    for (const n of [5, 20, 50, 200]) { const v = calc[n]?.[j]; $("ma" + n).lastChild.textContent = b && opt.ma[n] ? (v == null ? " 자료 부족" : " " + n2(v)) : ""; }
    if (!b) { box.textContent = "데이터 없음"; return; }
    const pct = p ? (b[4] / p[4] - 1) * 100 : null, short = innerWidth <= 520, d = v => n2(v, short && v >= 1000 ? 0 : 2), cls = tone(pct);
    const part = (k, v, c = "") => { const s = make("span", c); if (k) s.append(make("i", "", k)); s.append(v); return s; };
    box.replaceChildren(part("", short ? b[0].slice(5).replace("-", "/") : b[0] + (opt.period === "week" ? " 주" : "")), part(short ? "시" : "시가 ", d(b[1])), part(short ? "고" : "고가 ", d(b[2])), part(short ? "저" : "저가 ", d(b[3])), part(short ? "종" : "종가 ", d(b[4])),
      part("", pct === null ? "–" : `${arrow(pct)}${n2(Math.abs(pct), short ? 1 : 2)}%`, cls), part(short ? "" : "거래량 ", short ? 큰수(b[5]) : b[5].toLocaleString("ko-KR")));
  }
  function note() {
    const last = daily?.at(-1)?.[0], el = $("dataNote"), late = $("market").textContent === "지연";
    const extra = fallback === "short" ? " · 긴 자료를 받지 못해 최근 약 2년만 표시" : fallback === "stale" ? " · 이번에 새 시세를 받지 못함" : "";
    set(el, last ? `마지막 자료 ${last}${live(last) ? " 장중" : " 종가"} · ${late ? "지연됨" : "지연 없음"}${extra} · ${daily[0][0]}부터` : "마지막 자료: 없음", late || extra ? "sub warn" : "sub");
  }
  function message(t) { $("chartMsg").textContent = t; $("chartMsg").hidden = !t; }
  function table() {
    if (!bars.length) return $("table").replaceChildren();
    const w = opt.period === "week" ? "주선" : "일선", from = Math.max(0, bars.length - 20);
    fill($("table"), ["날짜", "시가", "고가", "저가", "종가", "거래량", "20" + w, "200" + w], bars.slice(from).map((b, i) => [{text: b[0]}, ...b.slice(1, 5).map(v => ({text: n2(v)})), {text: b[5].toLocaleString("ko-KR")},
      ...[20, 200].map(n => ({text: calc[n][from + i] === null ? "–" : n2(calc[n][from + i])}))]).reverse());
  }

  /* ---- 단추 ---- */
  function buttons() {
    const press = (b, on) => b.setAttribute("aria-pressed", on), row = (id, list, make_) => list.forEach(k => { const b = make("button", "small"); make_(b, k); $(id).append(b); });
    const paint = () => {
      document.documentElement.dataset.theme = opt.theme; const p = pal();
      document.documentElement.style.setProperty("--up", p.up); document.documentElement.style.setProperty("--down", p.down);
      const u = opt.period === "week" ? "주선" : "일선";
      for (const n of [5, 20, 50, 200]) { const b = $("ma" + n); press(b, opt.ma[n]); b.children[0].style.background = p[n]; b.children[1].textContent = n + u; }
      document.querySelectorAll("[data-sub]").forEach(b => press(b, opt.sub.includes(b.dataset.sub)));
      document.querySelectorAll("[data-range]").forEach(b => press(b, b.dataset.range === opt.range)); document.querySelectorAll("[data-period]").forEach(b => press(b, b.dataset.period === opt.period));
      press($("boll"), opt.boll); press($("sig"), opt.sig); $("theme").value = opt.theme; $("colors").value = opt.colors; save();
    };
    row("ranges", Object.keys(기간), (b, k) => { b.textContent = k; b.dataset.range = k; b.onclick = () => { opt.range = k; paint(); fit(); }; });
    row("periods", ["day", "week"], (b, k) => { b.textContent = k === "day" ? "일봉" : "주봉"; b.dataset.period = k; b.onclick = () => { if (opt.period === k) return; opt.period = k; focus = null; paint(); if (daily) { prepare(); chart.setPeriod({type: k, span: 1}); after(true); } }; });
    row("indis", [5, 20, 50, 200], (b, n) => { b.id = "ma" + n; b.append(make("i", "key"), make("span"), make("span", "val")); b.onclick = () => { opt.ma[n] = !opt.ma[n]; paint(); indicators(); head(); }; });
    row("indis", ["볼린저밴드"], (b, k) => { b.id = "boll"; b.textContent = k; b.onclick = () => { opt.boll = !opt.boll; paint(); indicators(); }; });
    row("indis", Object.keys(아래지표), (b, k) => { b.textContent = k; b.dataset.sub = k; b.onclick = () => {
      if (opt.sub.includes(k)) opt.sub = opt.sub.filter(x => x !== k); else if (opt.sub.length >= 2) { $("limit").textContent = "아래쪽 지표는 2개까지 켤 수 있습니다. 하나를 먼저 꺼주세요."; return; } else opt.sub = [...opt.sub, k];
      $("limit").textContent = ""; paint(); indicators(); }; });
    row("indis", ["매수·매도 표시"], (b, k) => { b.id = "sig"; b.textContent = k; b.onclick = () => { opt.sig = !opt.sig; paint(); marks(); }; });
    const restyle = () => { paint(); chart?.setStyles(styles()); if (chart && daily) { indicators(); marks(); Drawing.show(ticker); } };
    $("theme").onchange = e => { opt.theme = e.target.value; restyle(); }; $("colors").onchange = e => { opt.colors = e.target.value; restyle(); };
    $("zoomIn").onclick = () => chart?.zoomAtCoordinate(1.25); $("zoomOut").onclick = () => chart?.zoomAtCoordinate(.8); $("latest").onclick = () => chart?.scrollToRealTime();
    paint();
  }

  function init() {
    buttons();
    if (typeof klinecharts === "undefined") { message("차트 프로그램을 불러오지 못했습니다. 새로고침해 주세요. 가격과 신호는 아래에서 볼 수 있습니다."); Drawing.init(self); return false; }
    register(); Drawing.register();
    chart = klinecharts.init("kline", {timezone: "Etc/UTC", styles: styles(), layout: {barSpaceLimit: {min: .1, max: 60}},
      formatter: {formatBigNumber: v => 큰수(+v), formatDate: ({timestamp, type}) => type === "xAxis" ? day(timestamp).slice(2, 7).replace("-", ".") : day(timestamp)}});
    if (!chart) { message("이 브라우저에서는 차트를 그릴 수 없습니다."); return false; }
    // x축: 화면에 보이는 봉 수에 맞춰 월 또는 연 단위로만 글자를 표시
    chart.overrideXAxis({createTicks: ({range, bounding}) => {
      const out = [], from = Math.max(0, Math.floor(range.from)), to = Math.min(bars.length, Math.ceil(range.to)), shown = Math.max(1, to - from); let last = -1e9;
      const near = opt.period === "day" && shown <= 45, bw = bounding.width / Math.max(1, range.to - range.from);
      for (let i = Math.max(1, from); i < to; i++) {
        const a = bars[i - 1][0], b = bars[i][0], month = a.slice(0, 7) !== b.slice(0, 7), week = near && new Date(b + "T00:00:00Z").getUTCDay() < new Date(a + "T00:00:00Z").getUTCDay();
        const x = (chart.convertToPixel({dataIndex: i}, {paneId: "candle_pane"})?.x) ?? (i - range.from) * bw;
        if ((month || week) && x - last >= 62 && x > 24 && x < bounding.width - 24) { last = x; out.push({coord: x, value: ms(b), text: near ? `${+b.slice(5, 7)}/${+b.slice(8)}` : `${b.slice(2, 4)}.${b.slice(5, 7)}`}); }
      }
      return out; }});
    chart.setDataLoader({getBars: ({type, callback}) => callback(type === "init" ? bars.map(toK) : [], false), subscribeBar: ({callback}) => { push = callback; }, unsubscribeBar: () => { push = null; }});
    chart.setPeriod({type: opt.period, span: 1}); Drawing.init(self);
    chart.subscribeAction("onCrosshairChange", c => { const i = typeof c?.x === "number" ? chart.convertFromPixel([{x: c.x}], {paneId: "candle_pane"})[0]?.dataIndex : null; focus = i == null ? null : Math.max(0, Math.min(bars.length - 1, i)); head(); });
    $("kline").addEventListener("pointerleave", e => { if (e.pointerType === "mouse") { focus = null; head(); } });
    $("kline").onkeydown = e => { const m = {ArrowLeft: -1, ArrowRight: 1}[e.key]; if (m && bars.length) { e.preventDefault(); focus = Math.max(0, Math.min(bars.length - 1, (focus ?? bars.length - 1) + m)); head(); } };
    // 휴대폰: 차트 위에서 위아래로 밀면 페이지를 넘김 (살짝 눌러 날짜를 고른 상태에서는 십자선을 옮김)
    let touch = null;
    $("kline").addEventListener("touchstart", e => { touch = e.touches.length === 1 && focus === null ? {x: e.touches[0].clientX, y: e.touches[0].clientY, page: null} : null; }, {passive: true, capture: true});
    window.addEventListener("touchmove", e => {
      if (!touch) return; if (Drawing.busy()) { touch = null; return; } if (e.touches.length !== 1) { touch = null; return; }
      const {clientX: x, clientY: y} = e.touches[0], dy = y - touch.y;
      if (touch.page === null && Math.hypot(x - touch.x, dy) > 6) touch.page = Math.abs(dy) > Math.abs(x - touch.x) * 1.2;
      if (touch.page) { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); window.scrollBy(0, -dy); touch.y = y; }
    }, {passive: false, capture: true});
    for (const n of ["touchend", "touchcancel"]) window.addEventListener(n, () => { touch = null; }, {passive: true, capture: true});
    let w = 0; new ResizeObserver(() => { const now = $("kline").clientWidth; if (now && now !== w) { w = now; size(); if (daily) { fit(); head(); } } }).observe($("kline"));
    return true;
  }
  const self = {init, show: t => chart && show(t), refresh: () => chart && refresh(), note, get chart() { return chart; }, get bars() { return bars; }, get opt() { return opt; }, get colors() { return pal(); }};
  return self;
})();
