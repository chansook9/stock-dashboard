/* 직접 그리기: 도구, 옮기기, 자석, 저장, 되돌리기. 원본은 list 이고 차트의 그림은 list 를 보고 다시 그립니다. */
const Drawing = (() => {
  const $ = id => document.getElementById(id), GROUP = "그림", 저장이름 = t => "그림.v1." + t, KEY = "그림설정.v1";
  const 이름 = {trend: "추세선", hline: "수평선", vline: "수직선", channel: "평행 채널", fibo: "피보나치", brush: "브러시", memo: "메모"};
  const 안내 = {trend: "시작점을 누르고, 끝점을 누르세요.", hline: "선을 그을 가격을 누르세요.", vline: "선을 그을 날짜를 누르세요.", channel: "시작점, 끝점, 반대쪽 선의 위치를 차례로 누르세요.",
    fibo: "움직임의 시작점(예: 저점)을 누르고, 끝점(예: 고점)을 누르세요.", brush: "누른 채로 그으세요.", memo: "메모를 붙일 곳을 누르세요."};
  const 비율 = [0, .236, .382, .5, .618, .786, 1], FONT = 'system-ui,"Malgun Gothic","Apple SD Gothic Neo",sans-serif';
  let host = null, chart = null, ticker = null, list = [], tool = null, drawing = null, selected = null, pressing = false, later = false, memoFor = null, touch = matchMedia("(pointer:coarse)").matches;
  const past = new Map();
  let set_ = {magnet: false, color: "#d6409f", width: 3}; try { const s = JSON.parse(localStorage.getItem(KEY) || "{}"); set_ = {magnet: s.magnet === true, color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : set_.color, width: [1, 2, 3, 4].includes(s.width) ? s.width : 3}; } catch { /* 기본값 */ }
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(set_)); } catch { /* 저장이 막힌 브라우저 */ } };
  const find = id => list.find(x => x.id === id), say = (t, warn) => { $("drawHint").textContent = t; $("drawHint").className = warn ? "warn" : "sub"; };
  const dates = () => host.bars.map(b => b[0]), kind = () => host.opt.period, price = v => v.toLocaleString("ko-KR", {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const newId = () => "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  /* ---- 저장 ---- */
  function read(t) { try { return DrawCore.clean(JSON.parse(localStorage.getItem(저장이름(t)) || "[]")); } catch { return []; } }
  function write(t, l) { try { l.length ? localStorage.setItem(저장이름(t), JSON.stringify(l)) : localStorage.removeItem(저장이름(t)); return true; } catch { say("이 브라우저에 저장하지 못했습니다. 저장 공간이 없거나 막혀 있습니다. '파일로 내보내기'로 보관하세요.", true); return false; } }
  const log = (t = ticker) => { if (!past.has(t)) past.set(t, DrawCore.history(t === ticker ? list : read(t))); return past.get(t); };
  function commit() { $("memoBox").dataset.fresh = ""; log().push(list); const ok = write(ticker, list); render(); return ok; }

  /* ---- 차트에 그리기 ---- */
  function place(x) {     // 저장한 날짜 → 지금 봉 번호
    if (kind() === "min") return [{dataIndex: 0, value: x.points[0].v}];
    const ds = dates(); return x.points.map(p => ({dataIndex: x.tool === "brush" ? DrawCore.brushIndex(ds, p, kind()) : DrawCore.toIndex(ds, p.d, kind()), value: p.v}));
  }
  const hooks = id => ({
    onDrawEnd: e => finish(e.overlay), onRightClick: e => { e.preventDefault?.(); if (drawing) cancel(); },
    onSelected: () => pick(id), onClick: () => pick(id), onDeselected: () => { if (selected === id) pick(null); },
    onPressedMoveStart: () => { pressing = true; }, onPressedMoveEnd: e => { pressing = false; moved(id, e.overlay); }
  });
  function render() {
    if (!chart) return;
    if (drawing || pressing) { later = true; return; }
    later = false; chart.removeOverlay({groupId: GROUP});
    const min = kind() === "min", shown = min ? list.filter(x => x.tool === "hline") : list;   // 분봉에는 수평선만
    if (host.bars.length && shown.length) chart.createOverlay(shown.map(x => ({name: "그림_" + x.tool, id: x.id, groupId: GROUP, paneId: "candle_pane", points: place(x), lock: x.lock || min, visible: !x.hide, extendData: x, styles: handles(x.color), ...hooks(x.id)})));
    panel();
  }
  const handles = color => ({point: {color: "#fff", borderColor: color, borderSize: 2, radius: touch ? 8 : 5, activeColor: "#fff", activeBorderColor: color, activeBorderSize: 3, activeRadius: touch ? 10 : 6}});
  function start(k) {
    if (!chart || !host.bars.length) return say("차트 자료가 없어 그릴 수 없습니다.", true);
    if (kind() === "min") return say("1분봉에서는 새로 그릴 수 없습니다. 일봉에서 그린 수평선은 그대로 보입니다.", true);
    const again = tool === k; cancel(); if (again) return;
    pick(null); closeMemo(); tool = k; drawing = newId();
    chart.createOverlay({name: "그림_" + k, id: drawing, groupId: GROUP, extendData: {id: drawing, tool: k, color: set_.color, width: set_.width, text: "메모"}, styles: handles(set_.color), ...hooks(drawing)});
    say(`${이름[k]}: ${안내[k]} (취소: 같은 단추${touch ? "" : " 또는 Esc"})`); panel();
  }
  function cancel(text = "") { if (drawing) { const id = drawing; drawing = null; tool = null; chart.removeOverlay({id}); if (later) render(); } tool = null; say(text); panel(); }
  function finish(o) {
    const k = tool, id = drawing, ds = dates(), w = kind(); if (!k || o.id !== id) return;
    let pts = o.points.filter(p => Number.isFinite(p.dataIndex) && Number.isFinite(p.value)); const need = DrawCore.도구[k], pane = o.paneId;
    if (pane !== "candle_pane") return drop("위쪽 가격 차트 위에 그려주세요.");
    if (k === "brush") {
      if (pts.length > 2) { const px = chart.convertToPixel(pts.map(p => ({dataIndex: p.dataIndex, value: p.value})), {paneId: "candle_pane"}); pts = DrawCore.simplify(px).map(i => pts[i]); }
      if (pts.length < 2) return drop("너무 짧습니다. 누른 채로 그어 주세요.");
    }
    else if (pts.length < need || need > 1 && pts[0].dataIndex === pts[1].dataIndex && pts[0].value === pts[1].value) return drop("점이 겹쳐 그리지 못했습니다. 다른 위치를 눌러 주세요.");
    const x = {id, tool: k, points: pts.slice(0, k === "brush" ? 3000 : need).map(p => k === "brush" ? DrawCore.brushPoint(ds, p.dataIndex - .5, round(p.value), w) : {d: DrawCore.toDate(ds, p.dataIndex, w), v: round(p.value)}),
      color: set_.color, width: set_.width, lock: false, hide: false, ...(k === "memo" ? {text: "메모"} : {})};
    drawing = null; tool = null;
    if (list.length >= 500) { chart.removeOverlay({id}); return say("한 종목에 500개까지 그릴 수 있습니다. 안 쓰는 그림을 지워주세요.", true); }
    list = [...list, x]; selected = id;
    if (k === "memo") { render(); openMemo(id, true); say("내용을 쓰고 '저장'을 누르세요."); }
    else if (commit()) say(`${이름[k]}${k === "fibo" || k === "brush" ? "를" : "을"} 그렸습니다. 끌어서 옮길 수 있고 자동 저장됩니다.`);
  }
  function drop(text) { cancel(); say(text, true); }
  const round = v => Math.round(v * 1e4) / 1e4;
  function moved(id, o) {
    const x = find(id); if (!x) return render();
    const before = place(x), ds = dates(), w = kind(); let changed = false;
    const points = o.points.map((p, i) => { const v = Math.abs(p.value - before[i].value) < 1e-9 ? x.points[i].v : round(p.value), same = Math.abs(p.dataIndex - before[i].dataIndex) < 1e-6; if (!same || v !== x.points[i].v) changed = true;
      return same ? {...x.points[i], v} : x.tool === "brush" ? DrawCore.brushPoint(ds, p.dataIndex, v, w) : {d: DrawCore.toDate(ds, p.dataIndex, w), v}; });
    if (!changed) { if (later) render(); return; }
    list = list.map(q => q.id === id ? {...q, points} : q); selected = id; if (commit()) say("옮긴 위치를 저장했습니다.");
  }
  // 자석: 가까운 고가나 저가에 붙음 (화면에서 40픽셀 안)
  function magnet({performPoint: p}) {
    if (!set_.magnet || !(drawing || pressing) || !Number.isFinite(p.dataIndex)) return;
    const b = host.bars[p.dataIndex]; if (!b) return;
    const y = v => chart.convertToPixel({value: v}, {paneId: "candle_pane"}).y, at = y(p.value), [v, d] = [b[2], b[3]].map(v => [v, Math.abs(y(v) - at)]).sort((a, c) => a[1] - c[1])[0];
    if (d <= 40) p.value = v;
  }

  function register() {
    const hit = () => touch ? 14 : 6;
    const near = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
    klinecharts.registerFigure({name: "긋기",       // 선보다 넓은 범위를 눌러도 잡히는 선
      draw: (ctx, {coordinates: c}, s) => { if (c.length < 2) return; ctx.save(); ctx.strokeStyle = s.color; ctx.lineWidth = s.size; ctx.lineJoin = ctx.lineCap = "round"; if (s.dash) ctx.setLineDash(s.dash); ctx.beginPath(); c.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke(); ctx.restore(); },
      checkEventOn: (p, {coordinates: c}) => c.some((q, i) => i && near(p, c[i - 1], q) <= hit())});
    klinecharts.registerFigure({name: "글상자", draw: (ctx, a, s) => { ctx.save(); ctx.font = `${s.bold ? "bold " : ""}14px ${FONT}`; const w = ctx.measureText(a.text).width + 12; a.w = w; a.left = Math.max(2, Math.min(a.x, a.max - w - 2)); ctx.globalAlpha = .75; ctx.fillStyle = s.back; ctx.fillRect(a.left, a.y - 22, w, 20); ctx.globalAlpha = 1; if (s.edge) { ctx.strokeStyle = s.edge; ctx.lineWidth = s.size; ctx.strokeRect(a.left, a.y - 22, w, 20); } ctx.fillStyle = s.color; ctx.textBaseline = "middle"; ctx.fillText(a.text, a.left + 6, a.y - 12); ctx.restore(); },
      checkEventOn: (p, a) => a.w > 0 && p.x >= a.left - 4 && p.x <= a.left + a.w + 4 && p.y >= a.y - 28 && p.y <= a.y + 4});
    // 휴대폰에서는 먼저 눌러 고른 그림만 끌 수 있음 (화면을 밀다가 선이 움직이는 것을 막음)
    const guard = x => touch && selected !== x.id && drawing !== x.id ? ["onPressedMoveStart", "onPressedMoving", "onPressedMoveEnd"] : false;
    const line = (x, a, extra = {}) => ({type: "긋기", attrs: {coordinates: a}, styles: {color: x.color, size: x.width, ...extra}, ignoreEvent: guard(x)});
    const label = (x, X, Y, text, max, extra = {}, dead = true) => { const p = host.colors; return {type: "글상자", attrs: {x: X, y: Y, text, max}, styles: {color: p.ink, back: p.panel, size: 1, ...extra}, ignoreEvent: dead || guard(x)}; };
    const chosen = (x, c) => selected === x.id && !x.lock ? c.map(({x: X, y}) => ({type: "circle", ignoreEvent: true, attrs: {x: X, y, r: touch ? 8 : 5}, styles: {style: "stroke_fill", color: "#fff", borderColor: x.color, borderSize: 2}})) : [];
    const 그림 = {
      trend: (x, c) => c.length > 1 ? [line(x, c)] : [],
      hline: (x, [a], b, o) => [line(x, [{x: 0, y: a.y}, {x: b.width, y: a.y}]), label(x, 4, a.y, price(o.points[0].value ?? 0), b.width)],
      vline: (x, [a], b, o) => { const i = o.points[0].dataIndex; return [line(x, [{x: a.x, y: 0}, {x: a.x, y: b.height}]), ...(Number.isFinite(i) ? [label(x, a.x + 4, b.height - 2, x.points && !pressing ? x.points[0].d : DrawCore.toDate(dates(), i, kind()), b.width)] : [])]; },
      channel: (x, c) => { if (c.length < 2) return []; const [a, b, d] = c, main = line(x, [a, b]); if (!d) return [main];
        const flat = a.x === b.x, dx = flat ? d.x - a.x : 0, dy = flat ? 0 : d.y - (a.y + (b.y - a.y) * (d.x - a.x) / (b.x - a.x)), go = k => [a, b].map(p => ({x: p.x + dx * k, y: p.y + dy * k})), [p, q] = go(1);
        return [{type: "polygon", ignoreEvent: true, attrs: {coordinates: [a, b, q, p]}, styles: {style: "fill", color: x.color + "22"}}, main, line(x, go(1)), {...line(x, go(.5), {size: 1, dash: [5, 5]}), ignoreEvent: true}]; },
      fibo: (x, c, b, o) => { if (c.length < 2) return []; const [p, q] = o.points, left = Math.min(c[0].x, c[1].x);
        return [{...line(x, c, {size: 1, dash: [4, 4]})}, ...비율.flatMap(r => { const y = c[1].y + (c[0].y - c[1].y) * r, v = q.value + (p.value - q.value) * r; return [line(x, [{x: left, y}, {x: b.width, y}], {size: r === 0 || r === 1 ? x.width : Math.max(1, x.width - 1)}), label(x, left + 4, y + 1, `${+(r * 100).toFixed(1)}%  ${price(v)}`, b.width)]; })]; },
      brush: (x, c, b, o) => { const s = o.currentStep !== -1 ? chart.getBarSpace().bar / 2 : 0; return c.length > 1 ? [line(x, s ? c.map(p => ({x: p.x - s, y: p.y})) : c)] : []; },   // 긋는 동안 라이브러리가 반 봉 밀어 그리는 것을 바로잡음
      memo: (x, [a], b) => [{type: "circle", ignoreEvent: true, attrs: {x: a.x, y: a.y, r: 4}, styles: {style: "fill", color: x.color}}, label(x, a.x + 6, a.y - 4, x.text, b.width, {edge: x.color, size: x.width, bold: true}, false)]
    };
    for (const k in 그림) klinecharts.registerOverlay({name: "그림_" + k, totalStep: k === "brush" ? 2 : DrawCore.도구[k] + 1, drawingMode: k === "brush" ? "continuous" : "step", needDefaultPointFigure: k !== "brush", needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
      performEventMoveForDrawing: magnet, performEventPressedMove: magnet,
      createPointFigures: ({overlay: o, coordinates: c, bounding: b}) => c.length ? [...그림[k](o.extendData, c, b, o), ...(k === "brush" ? [] : chosen(o.extendData, c))] : []});
  }

  /* ---- 고른 그림 바꾸기 ---- */
  function pick(id) { if (selected === id) return; selected = id; if (memoFor && memoFor !== id) closeMemo(); redraw(); panel(); }
  const redraw = () => { if (chart && list.length && !drawing && !pressing) chart.overrideOverlay({groupId: GROUP, styles: {}}); };
  function edit(id, change, text) { if (!find(id)) return; list = list.map(x => x.id === id ? {...x, ...change} : x); if (commit()) say(text || ""); }
  function remove(id) { const x = find(id); if (!x) return; if (x.lock) return say("잠긴 그림입니다. 먼저 잠금을 풀어주세요.", true); list = list.filter(q => q.id !== id); if (selected === id) selected = null; if (memoFor === id) closeMemo(); if (commit()) say(`${이름[x.tool]} 하나를 지웠습니다. '되돌리기'로 살릴 수 있습니다.`); }
  function removeAll() { if (!list.length) return say("지울 그림이 없습니다."); if (!confirm(`${ticker}에 그린 ${list.length}개를 모두 지울까요? 잠긴 그림도 지워집니다.`)) return; cancel(); list = []; selected = null; closeMemo(); if (commit()) say("모두 지웠습니다. 화면을 닫기 전에는 '되돌리기'로 살릴 수 있습니다."); }
  function step(back) {
    if (drawing) return cancel("그리기를 취소했습니다."); if (!ticker || pressing) return; closeMemo();
    const s = back ? log().undo() : log().redo(); if (!s) return say(back ? "되돌릴 것이 없습니다." : "다시 할 것이 없습니다.");
    list = s; if (!find(selected)) selected = null; const ok = write(ticker, list); render(); if (ok) say(back ? "되돌렸습니다." : "다시 했습니다.");
  }
  function openMemo(id, fresh) { memoFor = id; $("memoBox").hidden = false; $("memoText").value = fresh ? "" : find(id).text; $("memoBox").dataset.fresh = fresh ? "1" : ""; $("memoText").focus({preventScroll: !touch}); panel(); }
  function closeMemo() { if (!memoFor) return; const id = memoFor, fresh = $("memoBox").dataset.fresh; memoFor = null; $("memoBox").hidden = true; if (fresh) { list = list.filter(x => x.id !== id); if (selected === id) selected = null; render(); } }
  function saveMemo() { const text = $("memoText").value.replace(/\s+/g, " ").trim().slice(0, 60); if (!text) return say("메모 내용을 써 주세요.", true); const id = memoFor; memoFor = null; $("memoBox").hidden = true; edit(id, {text}, "메모를 저장했습니다."); }

  /* ---- 파일 ---- */
  function exportFile() {
    if (memoFor) closeMemo(); const drawings = {}; let n = 0;
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith("그림.v1.") && !k.startsWith("그림.v1.재생.")) { const t = k.slice(6), l = read(t); if (l.length) { drawings[t] = l; n += l.length; } } } } catch { /* 저장이 막힌 브라우저 */ }
    if (ticker && list.length && !drawings[ticker]) { drawings[ticker] = list; n += list.length; }
    if (!n) return say("내보낼 그림이 없습니다.");
    const a = document.createElement("a"), now = new Date(), url = URL.createObjectURL(new Blob([JSON.stringify({type: "stock-dashboard-drawings", version: 1, savedAt: now.toISOString(), drawings})], {type: "application/json"}));
    a.href = url; a.download = `차트그림-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); say(`모든 종목의 그림 ${n}개를 파일로 내보냈습니다.`);
  }
  async function importFile(file) {
    if (!file) return; if (file.size > 2e7) return say("파일이 너무 큽니다.", true);
    let r; try { r = DrawCore.parseFile(await file.text()); } catch (e) { return say("불러오지 못했습니다. " + e.message, true); }
    if (!r.ok) return say("파일 안에 쓸 수 있는 그림이 없습니다.", true);
    cancel(); closeMemo(); let saved = true;
    for (const [t, l] of Object.entries(r.drawings)) { const mine = t === ticker, now = DrawCore.merge(mine ? list : read(t), l).slice(0, 500); log(t).push(now); if (mine) list = now; saved = write(t, now) && saved; }
    render(); if (saved) say(`그림 ${r.ok}개를 불러왔습니다 (${Object.keys(r.drawings).join(", ")}). 기존 그림은 그대로 둡니다.${r.bad ? ` 형식이 맞지 않는 ${r.bad}개는 뺐습니다.` : ""}`);
  }

  /* ---- 화면 ---- */
  function panel() {
    const x = find(selected), h = ticker ? log() : null; document.querySelectorAll("[data-draw]").forEach(b => b.setAttribute("aria-pressed", b.dataset.draw === tool));
    $("magnet").setAttribute("aria-pressed", set_.magnet); $("undo").disabled = !drawing && !h?.canUndo; $("redo").disabled = !h?.canRedo; $("clearAll").disabled = !list.length;
    $("drawEdit").hidden = !x; $("kline").classList.toggle("drawing", !!drawing);
    if (x) { $("drawName").textContent = 이름[x.tool]; $("drawColor").value = x.color; $("drawWidth").value = x.width; $("drawLock").textContent = x.lock ? "잠금 풀기" : "잠금"; $("drawHide").textContent = x.hide ? "보이기" : "숨기기"; $("drawText").hidden = x.tool !== "memo"; $("drawDel").disabled = x.lock; $("drawColor").disabled = $("drawWidth").disabled = $("drawText").disabled = x.lock; }
    $("drawCount").textContent = `그린 것 ${list.length}개`;
    $("drawList").replaceChildren(...list.map(q => { const li = make("li", "row between"), a = make("button", "small", `${이름[q.tool]}${q.text ? `: ${q.text}` : ""} · ${q.points[0].d}`), b = make("span", "bar"), s = make("button", "small", q.hide ? "보이기" : "숨기기"), l = make("button", "small", q.lock ? "잠금 풀기" : "잠금"), d = make("button", "small", "지우기");
      a.setAttribute("aria-pressed", q.id === selected); a.onclick = () => pick(q.id); s.onclick = () => edit(q.id, {hide: !q.hide}); l.onclick = () => edit(q.id, {lock: !q.lock}); d.disabled = q.lock; d.onclick = () => remove(q.id); b.append(s, l, d); b.style.margin = 0; li.append(a, b); return li; }));
  }
  function wire() {
    document.querySelectorAll("[data-draw]").forEach(b => b.onclick = () => start(b.dataset.draw));
    $("magnet").onclick = () => { set_.magnet = !set_.magnet; keep(); say(set_.magnet ? "자석 켬: 점이 가까운 고가나 저가에 붙습니다." : "자석 끔"); panel(); };
    $("undo").onclick = () => step(true); $("redo").onclick = () => step(false); $("clearAll").onclick = removeAll;
    $("drawColor").onchange = e => { set_.color = e.target.value; keep(); edit(selected, {color: e.target.value}); }; $("drawWidth").onchange = e => { set_.width = +e.target.value; keep(); edit(selected, {width: +e.target.value}); };
    $("drawLock").onclick = () => { const x = find(selected); edit(x.id, {lock: !x.lock}, x.lock ? "잠금을 풀었습니다." : "잠갔습니다. 옮기거나 지울 수 없습니다."); }; $("drawHide").onclick = () => { const x = find(selected); edit(x.id, {hide: !x.hide}, x.hide ? "" : "숨겼습니다. 아래 '그린 것' 목록에서 다시 보이게 할 수 있습니다."); };
    $("drawDel").onclick = () => remove(selected); $("drawText").onclick = () => openMemo(selected, false);
    $("memoBox").onsubmit = e => { e.preventDefault(); saveMemo(); }; $("memoCancel").onclick = () => { closeMemo(); say(""); panel(); };
    $("drawExport").onclick = exportFile; $("drawImport").onclick = () => $("drawFile").click(); $("drawFile").onchange = async e => { await importFile(e.target.files[0]); e.target.value = ""; };
    addEventListener("keydown", e => {
      if (e.target.closest?.("input,select,textarea")) { if (e.key === "Escape" && memoFor) { closeMemo(); say(""); panel(); } return; }
      const k = e.key.toLowerCase(), c = (e.ctrlKey || e.metaKey) && !e.altKey;
      if (c && (e.code === "KeyZ" || k === "z")) { e.preventDefault(); step(!e.shiftKey); } else if (c && (e.code === "KeyY" || k === "y")) { e.preventDefault(); step(false); }
      else if (e.key === "Delete" && selected && !pressing) { e.preventDefault(); remove(selected); } else if (e.key === "Escape") { if (drawing) cancel("그리기를 취소했습니다."); else pick(null); }
    });
    addEventListener("pointerdown", e => { const t = e.pointerType !== "mouse"; if (t !== touch) { touch = t; } }, {capture: true, passive: true});
    addEventListener("storage", e => { if (e.key === 저장이름(ticker) && !drawing && !pressing) { closeMemo(); list = read(ticker); past.delete(ticker); if (!find(selected)) selected = null; render(); say("다른 창에서 바꾼 그림을 반영했습니다."); } });
    // 넓은 화면에서는 왼쪽 막대, 좁은 화면에서는 차트 위 칸
    const wide = matchMedia("(min-width:1181px)"), move = () => { (wide.matches ? $("rail") : $("drawSlot")).append($("tools")); }; wide.addEventListener("change", move); move();
    $("drawOpen").onclick = () => { const s = $("drawSlot"); s.hidden = !s.hidden; $("drawOpen").setAttribute("aria-pressed", !s.hidden); if (s.hidden && drawing) cancel(); };
  }
  return {
    init(h) { host = h; wire(); if (h.chart) { chart = h.chart; } panel(); }, register,
    leave() { if (!chart) return; pressing = false; cancel(); closeMemo(); chart.removeOverlay({groupId: GROUP}); },          // 종목을 바꾸기 직전
    show(t) { if (t !== ticker) { ticker = t; selected = null; list = read(t); log(); } render(); },
    active: () => !!drawing, busy: () => pressing || tool === "brush", get list() { return list; }, get selected() { return selected; }
  };
})();
