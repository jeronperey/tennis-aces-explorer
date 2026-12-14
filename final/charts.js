// Final project: a copy of shared/charts.js, revised. The originals are untouched.
// Needs d3 (v7), DATA (shared/data.js) and RANGES (final/ranges.js). Every chart reads from one small "store" so that
// selecting or hovering a player in one graphic highlights the same player in the others.
(function () {
  const INK = "#1f2328", MUTED = "#5b626b", GRID = "#d9dde1", ACCENT = "#6d28d9";
  // selected players look like the Step 2 bars: a light tint with a darker edge
  const TINT = { "#6d28d9": "#a78bfa", "#c2410c": "#fdba74" };
  const TIER_COLORS = { "Top 10": "#08306b", "11-50": "#4f86c6", "51+": "#a9c1de" };
  const TIER_LABEL = { "Top 10": "Reached top 10", "11-50": "Best rank 11–50", "51+": "Best rank 51+" };
  const TIER_ORDER = ["Top 10", "11-50", "51+"];
  const SURF_COLORS = { Hard: "#1b3f8b", Clay: "#8b1e1e", Grass: "#2e8b3e" };
  const NOTABLE = ["Ivo Karlovic", "John Isner", "Reilly Opelka", "Milos Raonic", "Novak Djokovic", "Rafael Nadal",
                   "Carlos Alcaraz", "Roger Federer", "Nick Kyrgios", "Kei Nishikori"];
  const MEASURES = {
    ace:   { label: "Ace rate",          axis: "Ace rate (% of service points that are aces)" },
    serve: { label: "Serve points won",  axis: "Serve points won (% of service points)" },
    ret:   { label: "Return points won", axis: "Return points won (% of opponent's service points)" },
    win:   { label: "Match win rate",    axis: "Match win rate (%)" },
  };
  const f1 = d3.format(".1f"), f0 = d3.format(",");
  const REDUCE = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const byId = new Map(DATA.players.map(p => [p.id, p]));
  const byName = new Map(DATA.players.map(p => [p.name, p]));
  const lastName = n => n.split(" ").slice(-1)[0];

  const val = (p, key, surface) => surface === "All" ? p[key] : (p.surf[surface] ? p.surf[surface][key] : null);
  const matchesOn = (p, surface) => surface === "All" ? p.m : (p.surf[surface] ? p.surf[surface].m : 0);
  const baseMin = surface => surface === "All" ? DATA.meta.minMatches : DATA.meta.minMatchesSurface;
  const minFor = st => Math.max(st.minMatches != null ? st.minMatches : 0, baseMin(st.surface));
  // the players currently on the chart: have both measures, and enough matches (the "minimum matches" slider)
  const viewRows = (st, yKey) => DATA.players.map(p => ({ p, x: val(p, st.measure, st.surface), y: val(p, yKey || "win", st.surface), n: matchesOn(p, st.surface) }))
    .filter(d => d.x != null && d.y != null && d.n >= minFor(st));
  const pearson = (a, b) => {
    const n = a.length, ma = d3.mean(a), mb = d3.mean(b);
    let sab = 0, saa = 0, sbb = 0;
    for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
    return sab / Math.sqrt(saa * sbb);
  };
  // uncertainty: Wilson 95% range for a win rate (treats matches as independent, so it is approximate), Fisher-z range for r
  const wilson = (wins, n) => { const z = 1.96, p = wins / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [100 * (c - h) / d, 100 * (c + h) / d]; };
  const winCI = (winPct, n) => wilson(Math.round(winPct / 100 * n), n);
  // 95% range for any measure of one player: [low, high] in %
  const rangeFor = (p, key, surface) => key === "win" ? winCI(val(p, "win", surface), matchesOn(p, surface)) : RANGES[p.id][surface][key];
  // 95% range for the average of a group: mean +/- t * (spread between players / square root of group size)
  const T95 = [12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.20, 2.18, 2.16, 2.14, 2.13, 2.12, 2.11, 2.10, 2.09, 2.09, 2.08, 2.07, 2.07, 2.06, 2.06, 2.06, 2.05, 2.05, 2.05, 2.04];
  const meanCI = values => {
    const n = values.length; if (n < 2) return null;
    const mean = d3.mean(values), half = (T95[n - 2] || 1.98) * d3.deviation(values) / Math.sqrt(n);
    return [Math.max(0, mean - half), Math.min(100, mean + half)];
  };
  const rCI = (r, n) => { const z = Math.atanh(r), se = 1 / Math.sqrt(n - 3); return [Math.tanh(z - 1.96 * se), Math.tanh(z + 1.96 * se)]; };
  const strength = r => Math.abs(r) < 0.2 ? "barely" : Math.abs(r) < 0.4 ? "weakly" : Math.abs(r) < 0.6 ? "moderately" : "strongly";
  const topBy = (key, k) => DATA.players.slice().sort((a, b) => b[key] - a[key]).slice(0, k).map(p => p.id);
  const GROUPS = { servers: new Set(topBy("ace", 8)), winners: new Set(topBy("win", 8)) };

  // ---------- store (tiny publish/subscribe so linked graphics stay in sync) ----------
  function createStore(init) {
    const state = Object.assign({ measure: "ace", surface: "All", color: true, trend: false, labels: true,
      selected: null, hover: null, brush: null, brush2: null, highlight: "none", minMatches: null }, init || {});
    const subs = [];
    return { get: () => state, on: fn => subs.push(fn),
      set(patch) {
        const prev = Object.assign({}, state); Object.assign(state, patch);
        // a second group only lasts while it is being compared with the first
        if (state.brush2 && (!state.brush || state.selected != null || state.compare !== "group2" || ["measure", "surface", "minMatches"].some(k => k in patch))) { state.brush2 = null; patch.brush2 = null; }
        if (state.compare === "group2" && !state.brush2) { state.compare = null; patch.compare = null; }
        subs.forEach(fn => fn(state, patch, prev)); } };
  }

  // ---------- tooltip ----------
  let tipEl = null;
  function tip() { if (!tipEl) { tipEl = d3.select("body").append("div").attr("id", "tooltip"); } return tipEl; }
  function showTip(evt, html) {
    tip().html(html).style("opacity", 1).style("left", Math.min(evt.clientX + 14, innerWidth - 290) + "px").style("top", evt.clientY + 14 + "px");
  }
  const hideTip = () => tip().style("opacity", 0);

  // ======================================================================== scatterplot
  function Scatter(host, store, opts) {
    opts = opts || {};
    const W = opts.width || 760, H = opts.height || 520, m = { l: 70, r: 92, t: 50, b: 80 };
    const yKey = opts.y || "win";
    // zoom like a map: pinch toward the pointer, two fingers to move around; + goes into the drawn box or toward the clicked player
    const zoomBar = d3.select(host).append("div").attr("class", "zoom-bar");
    const zoomButton = (label, name, fn) => zoomBar.append("button").attr("type", "button").attr("class", "chip").attr("aria-label", name).text(label).on("click", fn);
    const middle = () => [(m.l + W - m.r) / 2, (m.t + H - m.b) / 2];
    zoomButton("+", "Zoom in", () => {
      const st = store.get(), b = st.brush, picked = rows.find(d => d.p.id === st.selected);
      if (b) {   // zoom to the drawn box, but never closer than the limit
        const wide = (lo, hi, min) => hi - lo >= min ? [lo, hi] : [(lo + hi - min) / 2, (lo + hi + min) / 2];
        const [x0, x1] = wide(b.x0, b.x1, 1), [y0, y1] = wide(b.y0, b.y1, 3);
        store.set({ zoom: { x0, x1, y0, y1 }, brush: null });
      } else zoomAt(1.6, ...(picked && inView(picked) ? [x(picked.x), y(picked.y)] : middle()));
    });
    const zoomLess = zoomButton("−", "Zoom out", () => zoomAt(1 / 1.6, ...middle()));
    const zoomOut = zoomButton("Reset zoom", "Reset zoom", () => store.set({ zoom: null }));
    const zoomHint = zoomBar.append("span").attr("class", "tiny");
    function zoomButtons() {
      const on = !!store.get().zoom;
      zoomOut.style("display", on ? null : "none"); zoomLess.property("disabled", !on);
      zoomHint.text(on ? "Swipe with two fingers to move around." : "Pinch to zoom.");
    }
    const svg = d3.select(host).append("svg").attr("class", "chart").attr("viewBox", [0, 0, W, H])
      .attr("role", "img").attr("aria-label", "Scatterplot: one dot per ATP player, 2015 to 2024");
    const x = d3.scaleLinear().range([m.l, W - m.r]), y = d3.scaleLinear().range([H - m.b, m.t]);
    const gGrid = svg.append("g"), gx = svg.append("g").attr("transform", `translate(0,${H - m.b})`).attr("class", "axis"),
      gy = svg.append("g").attr("transform", `translate(${m.l},0)`).attr("class", "axis");
    const xTitle = svg.append("text").attr("class", "axis-title").attr("x", (m.l + W - m.r) / 2).attr("y", H - 34).attr("text-anchor", "middle");
    svg.append("text").attr("class", "axis-title").attr("transform", `translate(16,${(m.t + H - m.b) / 2}) rotate(-90)`).attr("text-anchor", "middle").text(MEASURES[yKey].axis);
    const ref = svg.append("g"), notes = svg.append("g").attr("pointer-events", "none");
    const brushG = svg.append("g").attr("class", "brush");
    const clip = "clip-" + Math.random().toString(36).slice(2);   // keeps zoomed-out dots from drawing past the axes
    svg.append("clipPath").attr("id", clip).append("rect").attr("x", m.l - 7).attr("y", m.t - 7).attr("width", W - m.l - m.r + 14).attr("height", H - m.t - m.b + 14);
    brushG.attr("clip-path", `url(#${clip})`);
    const dotsG = svg.append("g").attr("clip-path", `url(#${clip})`), trendG = svg.append("g").attr("pointer-events", "none").attr("clip-path", `url(#${clip})`), labG = svg.append("g").attr("pointer-events", "none");
    const legend = svg.append("g").attr("transform", `translate(${m.l},22)`);
    const readout = svg.append("text").attr("class", "readout").attr("x", W - m.r).attr("y", 22).attr("text-anchor", "end");
    const readout2 = svg.append("text").attr("class", "small").attr("x", W - m.r).attr("y", 40).attr("text-anchor", "end");

    let rows = [];
    const brush = d3.brush().keyModifiers(false).filter(e => !e.ctrlKey && !e.button && !e.shiftKey).extent([[m.l, m.t], [W - m.r, H - m.b]]).on("brush end", e => {
      if (!e.sourceEvent) return;                           // ignore programmatic moves
      if (!e.selection) { if (e.type === "end") store.set({ brush: null, selected: null, ...(typeof store.get().compare === "number" ? { compare: null } : {}) }); return; }   // click on the background clears the brush and the selection
      const [[px0, py0], [px1, py1]] = e.selection;
      store.set({ brush: { x0: x.invert(px0), x1: x.invert(px1), y0: y.invert(py1), y1: y.invert(py0) } });
    });
    brushG.call(brush);
    if (opts.brush === false) brushG.style("display", "none");
    // the second group: Shift-drag another box (orange)
    const rect2 = brushG.append("rect").attr("class", "second").attr("pointer-events", "none").attr("fill", "#c2410c").attr("fill-opacity", 0.07)
      .attr("stroke", "#c2410c").attr("stroke-width", 1.5).attr("stroke-dasharray", "5 3").style("display", "none");
    function drawSecond(px) {
      const b = store.get().brush2, p = px || (b && [[x(b.x0), y(b.y1)], [x(b.x1), y(b.y0)]]);
      rect2.style("display", p ? null : "none");
      if (p) rect2.attr("x", Math.min(p[0][0], p[1][0])).attr("y", Math.min(p[0][1], p[1][1])).attr("width", Math.abs(p[1][0] - p[0][0])).attr("height", Math.abs(p[1][1] - p[0][1]));
    }
    svg.on("mousedown.second", e => {
      if (!e.shiftKey || e.button || opts.brush === false) return;
      const at = ev => { const [px, py] = d3.pointer(ev, svg.node()); return [Math.max(m.l, Math.min(W - m.r, px)), Math.max(m.t, Math.min(H - m.b, py))]; };
      const [sx, sy] = d3.pointer(e, svg.node());
      if (sx < m.l || sx > W - m.r || sy < m.t || sy > H - m.b) return;
      e.preventDefault();
      let drag = null;
      d3.select(window).on("mousemove.second", ev => {
        const to = at(ev);
        if (!drag && Math.hypot(to[0] - sx, to[1] - sy) < 6) return;
        drag = [[sx, sy], to]; hideTip(); drawSecond(drag);
      }).on("mouseup.second", () => {
        d3.select(window).on("mousemove.second mouseup.second", null);
        if (!drag) return;              // no drag: a Shift-click, which the dot handles
        const stop = ev => ev.stopPropagation();      // the drag must not also count as a click on a dot
        window.addEventListener("click", stop, true); setTimeout(() => window.removeEventListener("click", stop, true), 0);
        const [[ax, ay], [bx, by]] = drag;
        const b = { x0: x.invert(Math.min(ax, bx)), x1: x.invert(Math.max(ax, bx)), y0: y.invert(Math.max(ay, by)), y1: y.invert(Math.min(ay, by)) };
        if (store.get().brush) store.set({ brush2: b, compare: "group2", selected: null });
        else { drawSecond(); box(b); store.set({ brush: b }); }      // no first box yet: this one is the first
      });
    });
    let full = null, settle = null;   // the whole view's axis ranges; the timer that saves the zoom once the gesture stops
    function showZoom(z) {
      store.get().zoom = z; hideTip(); render(false);
      clearTimeout(settle); settle = setTimeout(() => store.set({ zoom: store.get().zoom }), 200);   // one update for the URL, not one per scroll tick
    }
    // keep a range of the wanted width inside the full range
    const fit = (lo, span, [a, b]) => { const start = Math.max(a, Math.min(lo, b - span)); return [start, start + span]; };
    function zoomAt(k, px, py) {
      if (!full) return;
      const [x0, x1] = x.domain(), [y0, y1] = y.domain();
      if (k > 1) k = Math.max(1, Math.min(k, (x1 - x0) / 1, (y1 - y0) / 3));   // never closer than this
      const sx = (x1 - x0) / k, sy = (y1 - y0) / k;
      if (sx >= (full.x[1] - full.x[0]) * 0.995 || sy >= (full.y[1] - full.y[0]) * 0.995) { if (store.get().zoom) store.set({ zoom: null }); return; }
      const cx = x.invert(Math.max(m.l, Math.min(W - m.r, px))), cy = y.invert(Math.max(m.t, Math.min(H - m.b, py)));
      const [a0, a1] = fit(cx - (cx - x0) / k, sx, full.x), [b0, b1] = fit(cy - (cy - y0) / k, sy, full.y);
      showZoom({ x0: a0, x1: a1, y0: b0, y1: b1 });
    }
    const unit = () => W / svg.node().getBoundingClientRect().width;   // screen pixels to chart units
    svg.node().addEventListener("wheel", e => {
      if (e.ctrlKey || e.metaKey) {          // a trackpad pinch arrives as Ctrl + scroll
        e.preventDefault();
        zoomAt(Math.exp(-Math.max(-50, Math.min(50, e.deltaY)) * 0.012), ...d3.pointer(e, svg.node()));
      } else if (store.get().zoom) {         // zoomed in: two fingers move the view. Zoomed out: the page scrolls as usual
        e.preventDefault();
        const [x0, x1] = x.domain(), [y0, y1] = y.domain(), step = e.deltaMode === 1 ? 16 : 1;
        const dx = e.deltaX * step * unit() / (W - m.l - m.r) * (x1 - x0), dy = -e.deltaY * step * unit() / (H - m.t - m.b) * (y1 - y0);
        const [a0, a1] = fit(x0 + dx, x1 - x0, full.x), [b0, b1] = fit(y0 + dy, y1 - y0, full.y);
        showZoom({ x0: a0, x1: a1, y0: b0, y1: b1 });
      }
    }, { passive: false });
    let pinch = 1;                           // Safari reports pinches as gesture events instead
    svg.node().addEventListener("gesturestart", e => { e.preventDefault(); pinch = 1; });
    svg.node().addEventListener("gesturechange", e => { e.preventDefault(); zoomAt(e.scale / pinch, ...d3.pointer(e, svg.node())); pinch = e.scale; });
    const inBrush = (d, b) => d.x >= b.x0 && d.x <= b.x1 && d.y >= b.y0 && d.y <= b.y1;

    function render(animate) {
      const st = store.get(), dur = animate && !REDUCE ? (animate === true ? 650 : animate) : 0;
      rows = viewRows(st, yKey);
      if (rows.length) {
        const xs = rows.map(d => d.x), ys = rows.map(d => d.y);
        x.domain([Math.floor(d3.min(xs) - 1), Math.ceil(d3.max(xs) + 1)]).nice();
        y.domain([Math.floor(d3.min(ys) / 5 - 0.2) * 5, Math.ceil(d3.max(ys) / 5 + 0.2) * 5]);
      }
      full = { x: x.domain().slice(), y: y.domain().slice() };
      if (st.zoom) { x.domain([st.zoom.x0, st.zoom.x1]); y.domain([st.zoom.y0, st.zoom.y1]); }
      zoomButtons();
      if (st.brush) brushG.call(brush.move, [[x(st.brush.x0), y(st.brush.y1)], [x(st.brush.x1), y(st.brush.y0)]]);
      gx.transition().duration(dur).call(d3.axisBottom(x).ticks(7).tickFormat(d => d + "%"));
      gy.transition().duration(dur).call(d3.axisLeft(y).ticks(6).tickFormat(d => d + "%"));
      gGrid.selectAll("line").data(y.ticks(6)).join("line").attr("class", "gridline").attr("x1", m.l).attr("x2", W - m.r)
        .transition().duration(dur).attr("y1", d => y(d)).attr("y2", d => y(d));
      xTitle.text(MEASURES[st.measure].axis);
      ref.selectAll("*").remove();
      if (yKey === "win" && y(50) >= m.t && y(50) <= H - m.b) {
        ref.append("line").attr("class", "ref").attr("x1", m.l).attr("x2", W - m.r + 6).attr("y1", y(50)).attr("y2", y(50));
        const lab = ref.append("text").attr("class", "small ref-label").attr("x", W - m.r + 10).attr("y", y(50) - 2);
        lab.append("tspan").attr("x", W - m.r + 10).text("50% line:"); lab.append("tspan").attr("x", W - m.r + 10).attr("dy", 15).text("wins half");
      }
      // corner notes: the two "surprising" corners, named in plain words (annotation, not a paragraph)
      notes.selectAll("*").remove();
      if (opts.cornerNotes && st.labels && yKey === "win" && !st.zoom) {
        const L = MEASURES[st.measure].label.toLowerCase();
        notes.append("text").attr("class", "corner-note").attr("x", m.l + 10).attr("y", m.t + 18).text(`Low ${L}, wins a lot`);
        notes.append("text").attr("class", "corner-note").attr("x", W - m.r - 10).attr("y", H - m.b - 10).attr("text-anchor", "end").text(`High ${L}, wins less`);
      }
      const dots = dotsG.selectAll("circle").data(rows, d => d.p.id);
      dots.exit().remove();
      const enter = dots.enter().append("circle").attr("cx", d => x(d.x)).attr("cy", d => y(d.y)).attr("r", 0)
        .on("mouseenter", (e, d) => {
          showTip(e, tipHtml(d));
          // raising a dot can fire mouseenter again on it; redrawing each time would loop and swallow the click
          if (store.get().hover !== d.p.id) store.set({ hover: d.p.id });
        })
        .on("mousemove", (e, d) => showTip(e, tipHtml(d)))
        .on("mouseleave", () => { store.set({ hover: null }); hideTip(); })
        .on("click", (e, d) => {
          e.stopPropagation();
          const st = store.get(), id = d.p.id;
          if (e.shiftKey && st.selected != null && st.selected !== id) { store.set({ compare: st.compare === id ? null : id }); return; }   // Shift-click adds a second player
          const patch = { selected: st.selected === id ? null : id };
          if (typeof st.compare === "number") patch.compare = null;     // a plain click replaces the selection
          store.set(patch);
        });
      enter.merge(dots).transition("move").duration(dur).attr("cx", d => x(d.x)).attr("cy", d => y(d.y));   // named: restyle() runs its own transition and would cancel this one
      legend.selectAll("*").remove();
      if (st.color) {
        TIER_ORDER.forEach((t, i) => {
          const g = legend.append("g").attr("transform", `translate(${i * 132},0)`);
          g.append("circle").attr("r", 6).attr("cx", 6).attr("cy", -4).attr("fill", TIER_COLORS[t]).attr("stroke", "#4b5563").attr("stroke-width", 0.9);
          g.append("text").attr("x", 17).attr("y", 0).attr("class", "small").text(TIER_LABEL[t]);
        });
      } else legend.append("text").attr("class", "small").text("Each dot is one player");
      renderTrend();
      restyle(dur);
      drawSecond();
    }

    function renderTrend() {
      const st = store.get();
      trendG.selectAll("*").remove();
      const r = rows.length > 2 ? pearson(rows.map(d => d.x), rows.map(d => d.y)) : NaN;
      readout.text(isNaN(r) ? "" : `r = ${r.toFixed(2)} · ${rows.length} players`);
      readout2.text(isNaN(r) || rows.length < 5 ? "" : `95% range ${rCI(r, rows.length)[0].toFixed(2)} to ${rCI(r, rows.length)[1].toFixed(2)}`);
      if (!st.trend || rows.length < 3) return;
      const xs = rows.map(d => d.x), ys = rows.map(d => d.y), mx = d3.mean(xs), my = d3.mean(ys);
      const slope = d3.sum(rows, d => (d.x - mx) * (d.y - my)) / d3.sum(rows, d => (d.x - mx) ** 2), icpt = my - slope * mx;
      const [x0, x1] = d3.extent(xs), pts = { x1: x(x0), x2: x(x1), y1: y(slope * x0 + icpt), y2: y(slope * x1 + icpt) };
      trendG.append("line").attr("class", "trend halo").attr("x1", pts.x1).attr("x2", pts.x2).attr("y1", pts.y1).attr("y2", pts.y2);
      trendG.append("line").attr("class", "trend").attr("x1", pts.x1).attr("x2", pts.x2).attr("y1", pts.y1).attr("y2", pts.y2);
    }

    function tipHtml(d) {
      const st = store.get();
      return `<b>${d.p.name}</b><br>${MEASURES[st.measure].label}: ${f1(d.x)}%<br>${MEASURES[yKey].label}: ${f1(d.y)}%${yKey === "win" ? ` (95% range ${f1(winCI(d.y, d.n)[0])}–${f1(winCI(d.y, d.n)[1])}%)` : ""}<br>` +
             `${f0(d.n)} matches · ${TIER_LABEL[d.p.tier]}` +
             (Object.values(SERVES[d.p.id] || {}).reduce((t, c) => t + c.m, 0) < 5 ? "<br><i>No serve data (too few charted matches)</i>" : "");
    }

    // restyle: opacity, ring and labels depend on selection, hover, brush and highlight group
    function restyle(dur) {
      const st = store.get(), grp = GROUPS[st.highlight], fade = st.selected != null && !st.brush && !grp;
      const inSecond = d => !!st.brush2 && inBrush(d, st.brush2);
      const dim = d => (grp && !grp.has(d.p.id)) || (st.brush && !inBrush(d, st.brush) && !inSecond(d));
      const edge = d => !st.brush2 ? null : inSecond(d) ? "#c2410c" : inBrush(d, st.brush) ? ACCENT : null;   // two groups: ring each dot in its group's colour
      const two = d => d.p.id === st.compare;               // the second player, in the serve view's comparison colour
      dotsG.selectAll("circle").transition("style").duration(dur || 0)
        .attr("r", d => d.p.id === st.selected || two(d) ? 9 : d.p.id === st.hover ? 8 : 5.8)
        .attr("fill", d => d.p.id === st.selected ? TINT[ACCENT] : two(d) ? TINT["#c2410c"] : st.color ? TIER_COLORS[d.p.tier] : "#6b7580")
        .attr("stroke", d => d.p.id === st.selected ? ACCENT : two(d) ? "#c2410c" : d.p.id === st.hover ? INK : edge(d) || "#4b5563")
        .attr("stroke-width", d => d.p.id === st.selected || two(d) ? 2.5 : d.p.id === st.hover || edge(d) ? 2 : 0.9)
        .attr("opacity", d => d.p.id === st.selected || two(d) ? 1 : dim(d) ? 0.15 : fade ? 0.45 : 0.92);
      dotsG.selectAll("circle").filter(d => d.p.id === st.selected || two(d) || d.p.id === st.hover).raise();
      drawLabels();
    }

    const inView = d => { const [a, b] = x.domain(), [c, e] = y.domain(); return d.x >= a && d.x <= b && d.y >= c && d.y <= e; };

    function drawLabels() {
      const st = store.get(), grp = GROUPS[st.highlight];
      const names = new Set();
      (opts.annotate || []).forEach(n => names.add(n));
      if (st.labels && !opts.annotate) NOTABLE.forEach(n => names.add(n));
      if (grp) grp.forEach(id => names.add(byId.get(id).name));
      [st.selected, st.compare, st.hover].forEach(id => { if (id != null && byId.has(id)) names.add(byId.get(id).name); });
      // corner notes count as taken space, so a name never sits on top of one
      const placed = notes.selectAll("text").nodes().map(n => { const b = n.getBBox(); return [b.x, b.y, b.width, b.height]; }), out = [];
      const base = new Set(names); if (st.hover != null && byId.has(st.hover) && !(grp && grp.has(st.hover)) && !NOTABLE.includes(byId.get(st.hover).name)) base.delete(byId.get(st.hover).name);
      const priority = d => (d.p.id === st.selected || d.p.id === st.compare ? 0 : base.has(d.p.name) ? 1 : 2);   // hovering never pushes the other names around
      const cands = [[10, 4, "start"], [-10, 4, "end"], [0, -13, "middle"], [0, 23, "middle"], [9, -10, "start"], [-9, -10, "end"], [9, 19, "start"], [-9, 19, "end"],
        [0, -30, "middle"], [0, 40, "middle"], [18, -26, "start"], [-18, -26, "end"], [18, 36, "start"], [-18, 36, "end"], [0, -47, "middle"], [0, 57, "middle"]];
      rows.filter(d => names.has(d.p.name) && inView(d)).sort((a, b) => priority(a) - priority(b)).forEach(d => {
        // the selected player gets a call-out with their numbers (the takeaway lives in the chart, not only in the side panel)
        const sel = d.p.id === st.selected || d.p.id === st.compare, text = sel ? `${lastName(d.p.name)}: ${f1(d.x)}% · wins ${f1(d.y)}%` : lastName(d.p.name);
        const w = text.length * (sel ? 8 : 7.4) + 6, h = 15, px = x(d.x), py = y(d.y);
        let best = null;
        for (const [dx, dy, anchor] of cands) {
          const bx = anchor === "start" ? px + dx : anchor === "end" ? px + dx - w : px - w / 2, by = py + dy - 12;
          const outside = bx < m.l || bx + w > W - m.r + 40 || by < m.t - 8 || by + h > H - m.b + 4;
          const overlap = placed.reduce((sum, r) => sum + Math.max(0, Math.min(bx + w, r[0] + r[2]) - Math.max(bx, r[0])) * Math.max(0, Math.min(by + h, r[1] + r[3]) - Math.max(by, r[1])), 0);
          const cost = overlap + (outside ? 1e6 : 0);
          if (!best || cost < best.cost) best = { cost, box: [bx, by, w, h], x: px + dx, y: py + dy, anchor };
          if (cost === 0) break;
        }
        placed.push(best.box); out.push({ d, text, x: best.x, y: best.y, anchor: best.anchor });
      });
      labG.selectAll("text").data(out, o => o.d.p.id).join("text").attr("class", "dot-label")
        .attr("x", o => o.x).attr("y", o => o.y).attr("text-anchor", o => o.anchor)
        .attr("fill", o => o.d.p.id === store.get().selected ? ACCENT : o.d.p.id === store.get().compare ? "#c2410c" : INK)
        .attr("font-weight", o => o.d.p.id === store.get().selected || o.d.p.id === store.get().compare ? 800 : 600).text(o => o.text);
    }

    store.on((st, patch) => {
      if ("measure" in patch || "surface" in patch || "minMatches" in patch) {
        if (st.brush) { st.brush = null; brushG.call(brush.move, null); }
        st.zoom = null;
        render("minMatches" in patch ? 250 : true);
      } else if ("zoom" in patch || (st.zoom && "highlight" in patch)) {
        if (!("zoom" in patch)) st.zoom = null;
        if (!st.brush) brushG.call(brush.move, null);
        render(true);
      } else if (st.zoom && ("selected" in patch || "compare" in patch) && rows.some(d => (d.p.id === st.selected || d.p.id === st.compare) && !inView(d))) {
        store.set({ zoom: null });      // a player picked from search or a shortcut is outside the zoomed area
      } else if ("color" in patch || "labels" in patch) render(false);
      else if ("trend" in patch) renderTrend();
      else if ("brush" in patch && !st.brush) { brushG.call(brush.move, null); restyle(0); }
      else restyle(0);
      drawSecond();
      zoomButtons();
    });
    render(false);
    if (store.get().brush) {           // restore a brush from the URL, in data coordinates
      const b = store.get().brush;
      brushG.call(brush.move, [[x(b.x0), y(b.y1)], [x(b.x1), y(b.y0)]]);
    }
    // draw (or remove) the drag box from a button, the same way a drag would
    const box = b => brushG.call(brush.move, b ? [[x(b.x0), y(b.y1)], [x(b.x1), y(b.y0)]] : null);
    return { rows: () => rows, x, y, box };
  }

  // ======================================================================== match-level bars (Assignment 2 result)
  function MatchChart(host, opts) {
    opts = opts || {};
    const W = 760, H = 392, m = { l: 112, r: 40, t: 34, b: 56 }, GAP = 48, ACC = "#6d28d9";   // GAP: room under the bars for the gap bracket
    const svg = d3.select(host).append("svg").attr("class", "chart").attr("viewBox", [0, 0, W, H]).attr("role", "img")
      .attr("aria-label", "Bar chart: share of matches won by the player who hit more aces, by size of the ace gap");
    const x = d3.scaleLinear([0, 100], [m.l, W - m.r]), barsBottom = H - m.b - GAP, by = barsBottom + GAP / 2;
    const band = d3.scaleBand(DATA.match.all.map(d => d.bin), [m.t, barsBottom]).padding(0.28);
    svg.append("g").attr("transform", `translate(0,${H - m.b})`).attr("class", "axis").call(d3.axisBottom(x).ticks(5).tickFormat(d => d + "%"));
    svg.append("text").attr("class", "axis-title").attr("x", (m.l + W - m.r) / 2).attr("y", H - 14).attr("text-anchor", "middle").text("Share of matches won by the player who hit more aces (%)");
    svg.append("text").attr("class", "small bold").attr("x", 14).attr("y", m.t - 14).text("Extra aces hit");
    const rowsG = svg.append("g");
    svg.append("line").attr("class", "ref halo").attr("x1", x(50)).attr("x2", x(50)).attr("y1", m.t - 8).attr("y2", barsBottom);
    svg.append("line").attr("class", "ref").attr("x1", x(50)).attr("x2", x(50)).attr("y1", m.t - 8).attr("y2", barsBottom);
    svg.append("text").attr("class", "small").attr("x", x(50)).attr("y", m.t - 14).attr("text-anchor", "middle").text("50% = coin flip");
    // the takeaway drawn in the chart: a guide from the first bar down to a bracket that spans the gap to the last bar
    const gap = svg.append("g").attr("pointer-events", "none");
    const guideHalo = gap.append("line").attr("class", "halo-line"), guide = gap.append("line").attr("stroke", ACC).attr("stroke-width", 2.5).attr("stroke-dasharray", "8 4");
    const bracket = gap.append("path").attr("stroke", ACC).attr("stroke-width", 3).attr("fill", "none");
    const gapLabel = gap.append("text").attr("font-size", 17).attr("font-weight", 800).attr("fill", ACC).attr("y", by + 6);
    let first = true;
    function update(surface) {
      const dur = first || REDUCE ? 0 : 500; first = false;
      const tr = sel => dur ? sel.transition().duration(dur) : sel;
      const data = DATA.match[surface === "All" ? "all" : surface], color = "#6b7580";   // one neutral color: court hues would clash with the ranking blues used elsewhere
      const g = rowsG.selectAll("g.row").data(data, d => d.bin).join(en => {
        const e = en.append("g").attr("class", "row");
        e.append("text").attr("class", "row-label");
        e.append("text").attr("class", "row-n small");
        e.append("rect").attr("class", "bar").attr("height", band.bandwidth()).attr("rx", 3).attr("x", x(0)).attr("width", 0);
        e.append("text").attr("class", "bar-val");
        return e;
      });
      g.attr("transform", d => `translate(0,${band(d.bin)})`)
        .on("mousemove", (e, d) => showTip(e, `<b>${d.bin} more aces</b><br>${f1(d.pct)}% won<br>${f0(d.won)} of ${f0(d.n)} matches`)).on("mouseleave", hideTip);
      g.select(".row-label").attr("x", 14).attr("y", band.bandwidth() / 2 - 2).text(d => d.bin + " aces");
      g.select(".row-n").attr("x", 14).attr("y", band.bandwidth() / 2 + 15).text(d => "n = " + f0(d.n));
      tr(g.select(".bar")).attr("width", d => x(d.pct) - x(0)).attr("fill", color);
      g.select(".bar-val").attr("y", band.bandwidth() / 2 + 7).each(function (d) {
        const node = this, from = +node.__v || d.pct; node.__v = d.pct;
        d3.select(node).transition().duration(dur).attr("x", x(d.pct) + 10).tween("text", () => { const i = d3.interpolateNumber(from, d.pct); return t => { node.textContent = f1(i(t)) + "%"; }; });
        if (!dur) { d3.select(node).interrupt().attr("x", x(d.pct) + 10); node.textContent = f1(d.pct) + "%"; }
      });
      const lo = data[0].pct, hi = data[data.length - 1].pct;
      [guideHalo, guide].forEach(l => tr(l).attr("x1", x(lo)).attr("x2", x(lo)).attr("y1", m.t - 6).attr("y2", by));
      guideHalo.attr("stroke", "#fff").attr("stroke-width", 6).attr("opacity", 0.9);
      tr(bracket).attr("d", `M${x(lo)},${by - 7}V${by + 7}M${x(lo)},${by}H${x(hi)}M${x(hi)},${by - 7}V${by + 7}`);
      tr(gapLabel).attr("x", x(hi) + 14);
      gapLabel.text(`+${f1(hi - lo)} pts: ${data[data.length - 1].bin} vs ${data[0].bin}`);
    }
    update(opts.surface || "All");
    return { update };
  }

  // ======================================================================== dumbbell: serve vs return points won
  function Dumbbell(host, store, opts) {
    opts = opts || {};
    const W = 760, rowH = 40, m = { l: 190, r: 40, t: 52, b: 50 };
    const COL = { serve: "#0f766e", ret: "#c2410c" };
    let ids = (opts.names || []).map(n => byName.get(n).id);
    const svg = d3.select(host).append("svg").attr("class", "chart").attr("role", "img")
      .attr("aria-label", "Dot plot: share of service points won and return points won for selected players");
    const x = d3.scaleLinear([20, 85], [m.l, W - m.r]);
    const medServe = d3.median(DATA.players, p => p.serve), medRet = d3.median(DATA.players, p => p.ret);
    function render() {
      const rows = ids.map(id => byId.get(id)).sort((a, b) => a.ace - b.ace), H = m.t + m.b + rowH * rows.length;
      svg.attr("viewBox", [0, 0, W, H]); svg.selectAll("*").remove();
      svg.append("g").attr("transform", `translate(0,${H - m.b + 6})`).attr("class", "axis").call(d3.axisBottom(x).ticks(6).tickFormat(d => d + "%"));
      svg.append("text").attr("class", "axis-title").attr("x", (m.l + W - m.r) / 2).attr("y", H - 12).attr("text-anchor", "middle").text("Share of points won (%)");
      [["serve", "Points won on their own serve", 0], ["ret", "Points won when returning", 250]].forEach(([k, t, dx]) => {
        svg.append("circle").attr("cx", m.l + dx).attr("cy", 18).attr("r", 6).attr("fill", COL[k]);
        svg.append("text").attr("class", "small bold").attr("x", m.l + dx + 12).attr("y", 22).text(t);
      });
      [[medServe, COL.serve], [medRet, COL.ret]].forEach(([v, c]) => svg.append("line").attr("x1", x(v)).attr("x2", x(v)).attr("y1", m.t - 6).attr("y2", H - m.b)
        .attr("stroke", c).attr("stroke-dasharray", "6 4").attr("stroke-width", 2.2).attr("opacity", 0.95));
      svg.append("text").attr("class", "small").attr("x", x(medRet)).attr("y", m.t - 10).attr("text-anchor", "middle").attr("fill", COL.ret).text("typical player");
      svg.append("text").attr("class", "small").attr("x", x(medServe)).attr("y", m.t - 10).attr("text-anchor", "middle").attr("fill", COL.serve).text("typical player");
      const g = svg.selectAll("g.drow").data(rows, d => d.id).join("g").attr("class", "drow").attr("transform", (d, i) => `translate(0,${m.t + i * rowH})`)
        .attr("cursor", "pointer")
        .on("mouseenter", (e, d) => store.set({ hover: d.id })).on("mouseleave", () => { store.set({ hover: null }); hideTip(); })
        .on("mousemove", (e, d) => showTip(e, `<b>${d.name}</b><br>Serve points won: ${f1(d.serve)}%<br>Return points won: ${f1(d.ret)}%<br>Ace rate: ${f1(d.ace)}% · Match wins: ${f1(d.win)}%`))
        .on("click", (e, d) => store.set({ selected: store.get().selected === d.id ? null : d.id }));
      g.append("rect").attr("class", "hit").attr("x", 0).attr("y", 0).attr("width", W).attr("height", rowH).attr("fill", "transparent");
      g.append("text").attr("class", "row-label").attr("x", 14).attr("y", rowH / 2 - 2).text(d => d.name);
      g.append("text").attr("class", "small").attr("x", 14).attr("y", rowH / 2 + 14).text(d => `${f1(d.ace)}% aces · wins ${f1(d.win)}%`);
      g.append("line").attr("x1", d => x(Math.min(d.serve, d.ret))).attr("x2", d => x(Math.max(d.serve, d.ret))).attr("y1", rowH / 2).attr("y2", rowH / 2).attr("stroke", "#9aa3ad").attr("stroke-width", 3);
      g.append("circle").attr("cx", d => x(d.serve)).attr("cy", rowH / 2).attr("r", 7).attr("fill", COL.serve);
      g.append("circle").attr("cx", d => x(d.ret)).attr("cy", rowH / 2).attr("r", 7).attr("fill", COL.ret);
      g.append("text").attr("class", "small bold").attr("x", d => x(d.serve) + (d.serve > d.ret ? 12 : -12)).attr("y", rowH / 2 + 4).attr("text-anchor", d => d.serve > d.ret ? "start" : "end").text(d => f1(d.serve) + "%");
      g.append("text").attr("class", "small bold").attr("x", d => x(d.ret) + (d.ret > d.serve ? 12 : -12)).attr("y", rowH / 2 + 4).attr("text-anchor", d => d.ret > d.serve ? "start" : "end").text(d => f1(d.ret) + "%");
      styleRows();
    }
    function styleRows() {
      const st = store.get();
      svg.selectAll("g.drow").select(".hit").attr("fill", d => d.id === st.selected ? "#efe9fb" : d.id === st.hover ? "#f2f4f6" : "transparent");
    }
    store.on((st, patch) => { if ("selected" in patch || "hover" in patch) styleRows(); });
    render();
    return { add(id) { if (!ids.includes(id)) { ids.push(id); render(); } }, ids: () => ids.slice() };
  }

  // one way of drawing "value and its 95% range", used by both side panels
  function rangeMark(g, sx, r, value, cy, color = ACCENT) {
    if (r) {   // see-through band so the grey ticks still show, with a solid cap at each end
      g.append("rect").attr("class", "range").attr("x", sx(r[0])).attr("width", sx(r[1]) - sx(r[0])).attr("y", cy - 5).attr("height", 10)
        .attr("fill", color).attr("fill-opacity", 0.25);
      r.forEach(e => g.append("line").attr("x1", sx(e)).attr("x2", sx(e)).attr("y1", cy - 8).attr("y2", cy + 8).attr("stroke", color).attr("stroke-width", 2));
    }
    g.append("circle").attr("cx", sx(value)).attr("cy", cy).attr("r", 3).attr("fill", color);
  }

  // ======================================================================== player profile (detail on demand)
  function Profile(host, store) {
    const root = d3.select(host).classed("profile", true);
    const KEYS = [["ace", "Ace rate"], ["serve", "Serve points won"], ["ret", "Return points won"], ["win", "Match win rate"]];
    // two players (Shift-click): the same strips, one mark each, so every number sits next to the other player's
    function renderTwo(ps, court) {
      const who = [[ps[0], ACCENT, "Purple"], [ps[1], "#c2410c", "Orange"]];
      root.append("h3").selectAll("span").data(who).join("span").style("color", d => d[1]).style("display", "block").text(d => d[0].name);
      root.append("p").attr("class", "tiny").text(court === "All" ? "All courts" : court + " courts");
      root.append("button").attr("type", "button").attr("class", "chip").text("Stop comparing").on("click", () => store.set({ compare: null }));
      const W = 330, sh = 86, svg = root.append("svg").attr("class", "chart").attr("viewBox", [0, 0, W, sh * 4 + 4]);
      KEYS.forEach(([k, label], i) => {
        const all = DATA.players.map(d => val(d, k, court)).filter(v => v != null);
        const two = who.map(([p, color]) => { const v = val(p, k, court); return { p, color, v, r: v == null ? null : rangeFor(p, k, court) }; });
        const sx = d3.scaleLinear(d3.extent(all.concat(...two.map(t => t.r || []))), [8, W - 8]), g = svg.append("g").attr("transform", `translate(0,${i * sh + 4})`);
        g.append("text").attr("class", "small bold").attr("x", 8).attr("y", 12).text(label);
        g.selectAll("line.t").data(all).join("line").attr("class", "t").attr("x1", sx).attr("x2", sx).attr("y1", 20).attr("y2", 46).attr("stroke", "#8a939c").attr("opacity", 0.3);
        g.append("line").attr("x1", sx(d3.median(all))).attr("x2", sx(d3.median(all))).attr("y1", 17).attr("y2", 49).attr("stroke", INK).attr("stroke-width", 1.5);
        two.forEach((t, j) => {
          g.append("line").attr("x1", 8).attr("x2", W - 8).attr("y1", 25 + j * 16).attr("y2", 25 + j * 16).attr("stroke", GRID);
          if (t.v != null) rangeMark(g, sx, t.r, t.v, 25 + j * 16, t.color);
          g.append("text").attr("class", "small").attr("x", 8).attr("y", 62 + j * 16).style("fill", t.color)
            .text(t.v == null ? `${t.p.name}: too few matches` : `${f1(t.v)}%, likely ${f1(t.r[0])}–${f1(t.r[1])}%`);
        });
      });
      root.append("p").attr("class", "tiny").text("Grey ticks: all players · black line: typical player · colored dot and bar: each player and their 95% range");
      root.append("h4").text("In their own matches (all courts)");
      const t = root.append("table").attr("class", "mini");
      t.append("tr").selectAll("th").data(who).join("th").style("color", d => d[1]).text(d => d[0].name);
      t.select("tr").insert("th", "th");
      [["Wins when out-acing", "wo", "no"], ["Wins when out-aced", "wd", "nd"]].forEach(([label, v, n]) => {
        const tr = t.append("tr");
        tr.append("td").text(label);
        who.forEach(([p]) => tr.append("td").text(p[v] == null ? "–" : `${f1(p[v])}% of ${f0(p[n])}`));
      });
    }
    function render() {
      const st = store.get(), id = st.selected, court = st.surface; root.selectAll("*").remove();
      if (id != null && typeof st.compare === "number" && st.compare !== id && byId.has(st.compare)) { renderTwo([byId.get(id), byId.get(st.compare)], court); return; }
      if (id == null) {
        root.append("h3").attr("class", "q").text("Who is this player?");
        root.append("p").attr("class", "hint").text("Click a dot to see that player.");
        return;
      }
      const p = byId.get(id), where = court === "All" ? "All courts" : court + " courts";
      root.append("h3").text(p.name);
      root.append("p").attr("class", "meta").text([p.hand === "R" ? "Right-handed" : p.hand === "L" ? "Left-handed" : null, p.ht ? p.ht + " cm" : null,
        p.best ? "best ranking #" + p.best : null, f0(p.m) + " matches, " + DATA.meta.years].filter(Boolean).join(" · "));
      if (val(p, "win", court) == null) root.append("p").attr("class", "hint").text(`Too few matches on ${court.toLowerCase()} courts to show numbers.`);
      else {
        root.append("p").attr("class", "tiny").text(`${where} · ${f0(matchesOn(p, court))} matches`);
        const W = 330, sh = 58, svg = root.append("svg").attr("class", "chart").attr("viewBox", [0, 0, W, sh * 4 + 4]);
        KEYS.forEach(([k, label], i) => {
          const all = DATA.players.map(d => val(d, k, court)).filter(v => v != null), v = val(p, k, court), r = rangeFor(p, k, court);
          const sx = d3.scaleLinear(d3.extent(all.concat(r)), [8, W - 8]), g = svg.append("g").attr("transform", `translate(0,${i * sh + 4})`);
          g.append("text").attr("class", "small bold").attr("x", 8).attr("y", 12).text(label);
          g.append("text").attr("class", "small bold").attr("x", W - 8).attr("y", 12).attr("text-anchor", "end").text(f1(v) + "%");
          g.append("line").attr("x1", 8).attr("x2", W - 8).attr("y1", 28).attr("y2", 28).attr("stroke", GRID);
          g.selectAll("line.t").data(all).join("line").attr("class", "t").attr("x1", sx).attr("x2", sx).attr("y1", 22).attr("y2", 34).attr("stroke", "#8a939c").attr("opacity", 0.45);
          g.append("line").attr("x1", sx(d3.median(all))).attr("x2", sx(d3.median(all))).attr("y1", 19).attr("y2", 37).attr("stroke", INK).attr("stroke-width", 1.5);
          rangeMark(g, sx, r, v, 28);
          g.append("text").attr("class", "small").attr("x", 8).attr("y", 50).text(`likely between ${f1(r[0])}% and ${f1(r[1])}%`);
        });
        root.append("p").attr("class", "tiny").text("Grey ticks: all players · black line: typical player · purple dot and bar: this player and their 95% range");
      }
      root.append("h4").text(court === "All" ? "In their own matches" : "In their own matches (all courts)");
      [["Wins when they out-ace the opponent", p.wo, p.no, ACCENT], ["Wins when the opponent out-aces them", p.wd, p.nd, ACCENT]].forEach(([t, v, n, c]) => {
        const row = root.append("div").attr("class", "bar-row");
        row.append("div").attr("class", "bar-text").html(`${t} <span class="tiny">(${f0(n)} matches${n < 20 ? ", small sample" : ""})</span>`);
        const track = row.append("div").attr("class", "track");
        track.append("div").attr("class", "fill").style("width", (v || 0) + "%").style("background", TINT[c]).style("border", "1.5px solid " + c);
        track.append("span").attr("class", "val").text(v == null ? "–" : f1(v) + "%");
        if (v != null) { const r = winCI(v, n); row.append("div").attr("class", "tiny").text(`likely between ${f1(r[0])}% and ${f1(r[1])}%`); }
      });
      root.append("p").attr("class", "tiny").text(`They out-ace the opponent in ${f1(p.share)}% of matches.`);
      root.append("h4").text("By court");
      const t = root.append("table").attr("class", "mini");
      t.append("tr").selectAll("th").data(["", "Matches", "Win", "Ace", "Return"]).join("th").text(d => d);
      ["Hard", "Clay", "Grass"].forEach(s => {
        const r = p.surf[s], tr = t.append("tr");
        tr.append("td").text(s);
        [r ? f0(r.m) : "–", r ? f1(r.win) + "%" : "–", r ? f1(r.ace) + "%" : "–", r ? f1(r.ret) + "%" : "–"].forEach(v => tr.append("td").text(v));
      });
    }
    store.on((st, patch) => { if ("selected" in patch || "surface" in patch || "compare" in patch) render(); });
    render();
  }

  // ======================================================================== brush summary: selected group vs everyone
  function BrushSummary(host, store) {
    const root = d3.select(host).classed("brush-summary", true);
    function render() {
      const st = store.get(); root.selectAll("*").remove();
      root.append("h3").attr("class", "q").text(st.brush2 ? "Two groups" : "Who is in this group?");
      if (!st.brush) { root.append("p").attr("class", "hint").text("Drag a box on the chart to see a group. Then Shift-drag a second box to compare two."); return; }
      if (st.brush2) { renderTwoGroups(st); return; }
      const all = viewRows(st), b = st.brush, sel = all.filter(d => d.x >= b.x0 && d.x <= b.x1 && d.y >= b.y0 && d.y <= b.y1);
      if (!sel.length) { root.append("p").attr("class", "hint").text("No players in that box."); return; }
      root.append("p").html(`<b>${sel.length} player${sel.length > 1 ? "s" : ""}</b> selected out of ${all.length}.`);
      root.append("p").attr("class", "tiny").text("Hold Shift and drag a second box to compare two groups.");
      const W = 330, rh = 64, svg = root.append("svg").attr("class", "chart").attr("viewBox", [0, 0, W, rh * 4 + 4]);
      [["ace", "Ace rate"], ["serve", "Serve points won"], ["ret", "Return points won"], ["win", "Match win rate"]].forEach(([k, label], i) => {
        const vals = all.map(d => val(d.p, k, st.surface)), picked = sel.map(d => val(d.p, k, st.surface));
        const mAll = d3.mean(vals), mSel = d3.mean(picked), r = meanCI(picked);
        const sx = d3.scaleLinear(d3.extent(vals), [8, W - 8]).clamp(true), g = svg.append("g").attr("transform", `translate(0,${i * rh + 4})`);
        g.append("text").attr("class", "small bold").attr("x", 8).attr("y", 12).text(label);
        g.append("text").attr("class", "small bold").attr("x", W - 8).attr("y", 12).attr("text-anchor", "end").text(`${f1(mSel)}% (everyone ${f1(mAll)}%)`);
        g.append("line").attr("x1", 8).attr("x2", W - 8).attr("y1", 28).attr("y2", 28).attr("stroke", GRID);
        g.selectAll("line.t").data(vals).join("line").attr("class", "t").attr("x1", sx).attr("x2", sx).attr("y1", 22).attr("y2", 34).attr("stroke", "#8a939c").attr("opacity", 0.35);
        g.append("line").attr("x1", sx(mAll)).attr("x2", sx(mAll)).attr("y1", 19).attr("y2", 37).attr("stroke", INK).attr("stroke-width", 2);
        rangeMark(g, sx, r, mSel, 28);
        g.append("text").attr("class", "small").attr("x", 8).attr("y", 50).text(r ? `average likely between ${f1(r[0])}% and ${f1(r[1])}%` : "one player: click their name for their range");
      });
      root.append("p").attr("class", "tiny").text("Grey ticks: all players · black line: everyone's average · purple dot and bar: group average and its 95% range (wider when players differ more or are few)");
      const list = root.append("ul").attr("class", "plist");
      sel.sort((a, c) => c.y - a.y).slice(0, 6).forEach(d =>
        list.append("li").append("button").attr("class", "link").text(`${d.p.name} (${f1(d.y)}%)`).on("click", () => store.set({ selected: d.p.id })));
      if (sel.length > 6) root.append("p").attr("class", "tiny").text(`and ${sel.length - 6} more`);
    }
    // two boxes: the same strips, one mark for each group's average
    function renderTwoGroups(st) {
      const all = viewRows(st), inside = b => all.filter(d => d.x >= b.x0 && d.x <= b.x1 && d.y >= b.y0 && d.y <= b.y1);
      const who = [[inside(st.brush), ACCENT, "Purple group"], [inside(st.brush2), "#c2410c", "Orange group"]];
      const both = who[0][0].filter(d => who[1][0].some(e => e.p.id === d.p.id)).length;
      root.append("p").selectAll("span").data(who).join("span").style("color", d => d[1]).style("display", "block").style("font-weight", 700)
        .text(([sel, , name]) => `${name}: ${sel.length} player${sel.length === 1 ? "" : "s"}`);
      if (both) root.append("p").attr("class", "tiny").text(`${both} player${both === 1 ? " is" : "s are"} in both boxes.`);
      root.append("button").attr("type", "button").attr("class", "chip").text("Stop comparing").on("click", () => store.set({ compare: null }));
      const W = 330, sh = 86, svg = root.append("svg").attr("class", "chart").attr("viewBox", [0, 0, W, sh * 4 + 4]);
      [["ace", "Ace rate"], ["serve", "Serve points won"], ["ret", "Return points won"], ["win", "Match win rate"]].forEach(([k, label], i) => {
        const vals = all.map(d => val(d.p, k, st.surface));
        const two = who.map(([sel, color, name]) => { const v = sel.map(d => val(d.p, k, st.surface)); return { name, color, v: v.length ? d3.mean(v) : null, r: v.length ? meanCI(v) : null }; });
        const sx = d3.scaleLinear(d3.extent(vals), [8, W - 8]).clamp(true), g = svg.append("g").attr("transform", `translate(0,${i * sh + 4})`);
        g.append("text").attr("class", "small bold").attr("x", 8).attr("y", 12).text(label);
        g.selectAll("line.t").data(vals).join("line").attr("class", "t").attr("x1", sx).attr("x2", sx).attr("y1", 20).attr("y2", 46).attr("stroke", "#8a939c").attr("opacity", 0.3);
        g.append("line").attr("x1", sx(d3.mean(vals))).attr("x2", sx(d3.mean(vals))).attr("y1", 17).attr("y2", 49).attr("stroke", INK).attr("stroke-width", 1.5);
        two.forEach((t, j) => {
          g.append("line").attr("x1", 8).attr("x2", W - 8).attr("y1", 25 + j * 16).attr("y2", 25 + j * 16).attr("stroke", GRID);
          if (t.v != null) rangeMark(g, sx, t.r, t.v, 25 + j * 16, t.color);
          g.append("text").attr("class", "small").attr("x", 8).attr("y", 62 + j * 16).style("fill", t.color)
            .text(t.v == null ? `${t.name}: no players` : t.r ? `average ${f1(t.v)}%, likely ${f1(t.r[0])}–${f1(t.r[1])}%` : `one player: ${f1(t.v)}%`);
        });
      });
      root.append("p").attr("class", "tiny").text("Grey ticks: all players · black line: everyone's average · colored dot and bar: each group's average and its 95% range");
    }
    store.on((st, patch) => { if ("brush" in patch || "brush2" in patch || "measure" in patch || "surface" in patch || "minMatches" in patch) render(); });
    render();
  }

  // ======================================================================== insight: the takeaway for the current view
  function Insight(qHost, tHost, store) {
    const q = d3.select(qHost), t = d3.select(tHost);
    function render() {
      const st = store.get(), rows = viewRows(st), L = MEASURES[st.measure].label.toLowerCase();
      q.text(`Does ${L} go with winning${st.surface === "All" ? "" : " on " + st.surface.toLowerCase() + " courts"}?`);
      if (rows.length < 12) { t.html("Too few players meet the minimum number of matches. Lower the minimum to see more."); return; }
      const r = pearson(rows.map(d => d.x), rows.map(d => d.y)), rc = rCI(r, rows.length), k = Math.min(5, Math.floor(rows.length / 4));
      const sorted = rows.slice().sort((a, b) => b.x - a.x), top = d3.mean(sorted.slice(0, k), d => d.y), bot = d3.mean(sorted.slice(-k), d => d.y);
      t.html(`${MEASURES[st.measure].label} goes <b>${r < -0.2 ? "against" : strength(r)}</b> with winning (<i>r</i> = ${r.toFixed(2)}). ` +
        `The ${k} players with the highest ${L} win <b class="score">${f1(top)}%</b> of their matches on average; the ${k} with the lowest, <b class="score">${f1(bot)}%</b>.`);
    }
    store.on((st, patch) => { if ("measure" in patch || "surface" in patch || "minMatches" in patch) render(); });
    render();
  }

  // ======================================================================== guided starting views
  function Presets(host, store) {
    const root = d3.select(host).classed("presets", true);
    root.append("span").attr("class", "ctl-label").text("Start here");
    const items = [["Do big servers win?", { measure: "ace", surface: "All", highlight: "servers", brush: null }],
                   ["Who wins without aces?", { measure: "ace", surface: "All", highlight: "winners", brush: null }],
                   ["What goes with winning?", { measure: "serve", surface: "All", highlight: "none", brush: null }]];
    // a button is "on" while its highlight is showing (or, for the third, while its view is showing); clicking it again turns it off
    const isOn = p => { const st = store.get(); return p.highlight !== "none" ? st.highlight === p.highlight : st.highlight === "none" && st.measure === p.measure && st.surface === p.surface; };
    const btns = items.map(([text, patch]) => root.append("button").attr("type", "button").attr("class", "chip").text(text)
      .on("click", () => store.set(isOn(patch) ? (patch.highlight !== "none" ? { highlight: "none" } : { measure: "ace" }) : { ...patch })));
    const sync = () => btns.forEach((b, i) => b.classed("on", isOn(items[i][1])).attr("aria-pressed", isOn(items[i][1])));
    store.on(sync); sync();
  }

  // ======================================================================== controls
  function segmented(host, label, options, get, set) {
    const wrap = d3.select(host).append("div").attr("class", "ctl");
    wrap.append("span").attr("class", "ctl-label").text(label);
    const grp = wrap.append("div").attr("class", "seg").attr("role", "group").attr("aria-label", label);
    const btns = grp.selectAll("button").data(options).join("button").attr("type", "button").text(d => d[1]).on("click", (e, d) => { set(d[0]); sync(); });
    const sync = () => btns.classed("on", d => d[0] === get()).attr("aria-pressed", d => d[0] === get());
    sync();
    return sync;
  }
  function Controls(host, store, opts) {
    opts = opts || {};
    const root = d3.select(host).classed("controls", true), syncs = [];
    if (opts.measure !== false) syncs.push(segmented(root.node(), "Show on the x-axis", Object.keys(MEASURES).filter(k => k !== "win").map(k => [k, MEASURES[k].label]), () => store.get().measure, v => store.set({ measure: v })));
    if (opts.surface !== false) syncs.push(segmented(root.node(), "Court", [["All", "All"], ["Hard", "Hard"], ["Clay", "Clay"], ["Grass", "Grass"]], () => store.get().surface, v => store.set({ surface: v })));
    if (opts.slider) {
      const wrap = root.append("div").attr("class", "ctl");
      const lab = wrap.append("span").attr("class", "ctl-label");
      const input = wrap.append("input").attr("type", "range").attr("class", "slider").attr("min", 30).attr("max", 300).attr("step", 10).attr("aria-label", "Minimum matches per player")
        .on("input", function () { store.set({ minMatches: +this.value }); });
      const syncSlider = () => { const v = minFor(store.get()); input.property("value", v); lab.text(`Minimum matches: ${v}`); };
      store.on((st, patch) => { if ("minMatches" in patch || "surface" in patch) syncSlider(); });
      syncSlider(); syncs.push(syncSlider);
    }
    if (opts.toggles !== false) {
      const row = root.append("div").attr("class", "ctl toggles");
      [["color", "Color by best ranking"], ["trend", "Trend line"], ["labels", "Label notable players"]].filter(([k]) => !opts.only || opts.only.includes(k)).forEach(([k, t]) => {
        const lab = row.append("label").attr("class", "chk");
        lab.append("input").attr("type", "checkbox").attr("data-key", k).property("checked", store.get()[k]).on("change", function () { store.set({ [k]: this.checked }); });
        lab.append("span").text(t);
      });
      const dl = root.append("datalist").attr("id", "names-" + (opts.id || "x"));
      dl.selectAll("option").data(DATA.players.map(p => p.name).sort()).join("option").attr("value", d => d);
      row.append("input").attr("type", "search").attr("class", "search").attr("placeholder", "Find a player…").attr("aria-label", "Find a player").attr("list", "names-" + (opts.id || "x"))
        .on("input change", function () { const p = findPlayer(this.value); if (p) { store.set({ selected: p.id }); this.value = ""; } });
      row.append("button").attr("class", "chip reset").attr("type", "button").text("Reset").on("click", () => {
        store.set({ measure: "ace", surface: "All", color: true, trend: false, labels: true, selected: null, brush: null, highlight: "none", minMatches: null });
        root.selectAll("input[type=checkbox]").property("checked", function () { return store.get()[this.dataset.key]; }); syncs.forEach(f => f());
      });
    }
    store.on((st, patch) => { if ("measure" in patch || "surface" in patch) syncs.forEach(f => f()); });   // buttons follow changes made elsewhere
    return { sync: () => syncs.forEach(f => f()) };
  }

  // search that forgives capitals and accents, and accepts a last name when only one player has it
  function findPlayer(text) {
    const k = s => s.normalize("NFKD").replace(/[^a-zA-Z]/g, "").toLowerCase(), q = k(text);
    if (q.length < 4) return null;
    const full = DATA.players.filter(p => k(p.name) === q), last = DATA.players.filter(p => k(lastName(p.name)) === q);
    return full[0] || (last.length === 1 ? last[0] : null);
  }

  window.Aces = { findPlayer, DATA, createStore, Scatter, MatchChart, Dumbbell, Profile, BrushSummary, Insight, Presets, Controls, viewRows, byName, byId, MEASURES, GROUPS, SURF_COLORS };
})();
