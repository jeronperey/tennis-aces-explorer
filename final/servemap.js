// The serve map: where a player (or a boxed group) sends their serves and aces, drawn on the service boxes.
// Data: SERVES (serves.js). State lives in the explorer's store, so it follows the selected dot,
// the drag box and the court buttons.
(function () {
  const { byId, byName, viewRows, DATA } = Aces;
  const MIN_MATCHES = 5, FEW_ACES = 20;
  const MAIN = "#6d28d9", OTHER = "#c2410c", INK = "#1f2328", MUTED = "#5b626b";
  const FILL = { All: "#f4f5f6", Hard: "#e6edf8", Clay: "#f8e9e3", Grass: "#e8f4e6" };   // the court button picks the court colour
  // Bars are a light tint with a dark edge, so the black 95% lines stay easy to see on top of them
  const BAR = { main: ["#a78bfa", MAIN], other: ["#fdba74", OTHER], typical: ["#c5cad1", "#6b7280"] };
  const DIRS = ["wide", "body", "T"], SIDES = ["deuce", "ad"];
  const WORDS = { wide: "out wide", body: "into the body", T: "down the T" };
  const pct = v => Math.round(v) + "%";
  const still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;   // no animation for people who turn it off
  const ms = d => still ? 0 : d;

  // ---------- numbers ----------
  function counts(id, court, mode) {          // six zones: deuce wide/body/T, then ad wide/body/T
    const c = SERVES[id] || {}, z = [0, 0, 0, 0, 0, 0]; let m = 0;
    Object.keys(c).filter(s => court === "All" || s === court).forEach(s => { m += c[s].m; c[s][mode].forEach((v, i) => z[i] += v); });
    return { z, m };
  }
  const sideTotal = (z, i) => i < 3 ? z[0] + z[1] + z[2] : z[3] + z[4] + z[5];
  const wilson = (k, n) => { const q = 1.96, p = k / n, d = 1 + q * q / n, c = p + q * q / (2 * n), h = q * Math.sqrt(p * (1 - p) / n + q * q / (4 * n * n)); return [100 * (c - h) / d, 100 * (c + h) / d]; };
  function onePlayer(id, court, mode) {
    const { z, m } = counts(id, court, mode);
    return { m, n: d3.sum(z), name: byId.get(id).name,
      zones: z.map((k, i) => { const n = sideTotal(z, i); return n ? { v: 100 * k / n, lo: wilson(k, n)[0], hi: wilson(k, n)[1], k, n } : null; }) };
  }
  function manyPlayers(ids, court, mode, name) {   // every player counts once, however often they were charted
    const each = ids.map(id => counts(id, court, mode)).filter(c => c.m >= MIN_MATCHES);
    return { m: d3.sum(each, c => c.m), players: each.length, name,
      zones: d3.range(6).map(i => {
        const v = each.filter(c => sideTotal(c.z, i) >= 10).map(c => 100 * c.z[i] / sideTotal(c.z, i));
        if (!v.length) return null;
        const mean = d3.mean(v), h = v.length > 1 ? 1.96 * d3.deviation(v) / Math.sqrt(v.length) : 0;
        return { v: mean, lo: mean - h, hi: mean + h };
      }) };
  }
  const everyone = DATA.players.map(p => p.id);
  const bigServers = DATA.players.filter(p => p.ace >= 10).map(p => p.id);   // ace rate of 10% or more

  function ServeMap(host, store, scatter) {
    const root = d3.select(host);
    root.append("p").attr("class", "step").text("Step 2 · Their serve placement");
    root.append("h2").attr("class", "chart-q").text("How do they serve? Do players who win without aces aim differently?");
    const take = root.append("p").attr("class", "insight").attr("aria-live", "polite");
    const bar = root.append("div").attr("class", "serve-controls");
    bar.append("span").attr("class", "serve-label").text("Show");
    const modes = bar.append("div").attr("class", "segmented").attr("role", "group").attr("aria-label", "Which serves");
    [["in", "All serves"], ["ace", "Aces only"]].forEach(([k, label]) =>
      modes.append("button").attr("type", "button").attr("data-k", k).text(label).on("click", () => store.set({ serveMode: k })));
    const vs = bar.append("input").attr("type", "search").attr("class", "search").attr("placeholder", "Compare with a player…").attr("aria-label", "Compare with a player").attr("list", "names-explorer")
      .on("input change", function () { const p = Aces.findPlayer(this.value); if (p) { store.set({ compare: p.id }); this.value = ""; } });
    bar.append("span").attr("class", "serve-label").text("Try");
    // the two shortcuts click on and off, like the "Start here" buttons at the top
    const groupOn = st => st.compare === "big" && st.selected == null && !!st.brush && st.brush.x0 === 1 && st.brush.x1 === 6 && st.brush.y0 === 55 && st.brush.y1 === 89;
    const pairOn = st => st.selected === byName.get("John Isner").id && st.compare === byName.get("Roberto Bautista Agut").id;
    const groupBtn = bar.append("button").attr("type", "button").attr("class", "chip").text("Low-ace winners vs. big servers")
      .on("click", () => {
        if (groupOn(store.get())) { scatter.box(null); store.set({ brush: null, compare: null }); return; }
        if (store.get().measure !== "ace") store.set({ measure: "ace" });
        const b = { x0: 1, x1: 6, y0: 55, y1: 89 };                  // ace rate under 6% and wins over 55%
        if (store.get().zoom) store.set({ zoom: null });
        scatter.box(b);
        store.set({ brush: b, selected: null, compare: "big", serveMode: "in" });
      });
    const pairBtn = bar.append("button").attr("type", "button").attr("class", "chip").text("Isner vs. Bautista Agut")
      .on("click", () => {
        if (pairOn(store.get())) { store.set({ selected: null, compare: null }); return; }
        if (store.get().brush) scatter.box(null);
        store.set({ brush: null, serveMode: "in", selected: byName.get("John Isner").id, compare: byName.get("Roberto Bautista Agut").id });
      });
    const clear = bar.append("button").attr("type", "button").attr("class", "chip").text("Stop comparing").on("click", () => store.set({ compare: null }));
    const legend = root.append("p").attr("class", "serve-legend");

    // A half court seen from the server's end: the two service boxes share the center line, the net is the bars' baseline
    const W = 860, H = 450, top = 92, net = 342, boxW = 400, x0 = [46, 448];
    const y = d3.scaleLinear([0, 100], [net, top + 6]);
    const svg = root.append("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("class", "serve-svg").attr("role", "img");
    // wide is on the outside of each box, the T is next to the center line, the body is between them (where the returner is)
    const ORDER = [[0, 1, 2], [2, 1, 0]];
    const HINT = ["toward the sideline", "at the returner", "down the middle"];
    const cells = [];
    SIDES.forEach((side, s) => {
      const g = svg.append("g").attr("transform", `translate(${x0[s]},0)`);
      g.append("rect").attr("class", "box").attr("y", top).attr("width", boxW).attr("height", net - top);
      y.ticks(5).filter(v => v).forEach(v => g.append("line").attr("x2", boxW).attr("y1", y(v)).attr("y2", y(v)).attr("stroke", "#d3d8de"));   // gridlines
      g.append("text").attr("x", boxW / 2).attr("y", 18).attr("text-anchor", "middle").attr("font-weight", 700).attr("font-size", 15).attr("fill", INK)
        .text(side === "deuce" ? "Served from the right (deuce side)" : "Served from the left (ad side)");
      const who = g.append("g").attr("transform", `translate(${boxW / 2},${top - 44})`).attr("fill", "#8b929a");   // the returner
      who.append("circle").attr("cy", 6).attr("r", 7);
      who.append("path").attr("d", "M-12,34 C-12,14 12,14 12,34 Z");
      who.append("text").attr("x", 20).attr("y", 24).attr("font-size", 12).attr("fill", MUTED).text("returner");
      ORDER[s].forEach((dir, col) => {
        const w = boxW / 3, cell = g.append("g").attr("transform", `translate(${col * w},0)`);
        cell.append("rect").attr("class", "glow").attr("x", 2).attr("y", top + 2).attr("width", w - 4).attr("height", net - top - 2);
        if (col) cell.append("line").attr("y1", top).attr("y2", net).attr("stroke", "#c3c8ce");   // solid, so dashes only ever mean "typical player"
        cells.push({ zone: s * 3 + dir, side, dir: DIRS[dir], w, g: cell, x: x0[s] + col * w, at: x0[s] + col * w + w / 2, s });
      });
    });
    // court lines: service line, both sidelines, the shared center line, then the net
    svg.append("path").attr("fill", "none").attr("stroke", "#6b7280").attr("stroke-width", 2.5).attr("d", `M${x0[0]},${net}V${top}H${x0[1] + boxW}V${net}M${x0[1]},${top}V${net}`);
    svg.append("rect").attr("x", 10).attr("y", net).attr("width", W - 20).attr("height", 5).attr("fill", INK);
    svg.append("text").attr("x", 10).attr("y", net + 18).attr("font-size", 12).attr("fill", MUTED).text("net");
    // the y-axis: what the bar heights mean
    y.ticks(5).forEach(v => svg.append("text").attr("x", x0[0] - 6).attr("y", v ? y(v) + 4 : net - 3).attr("text-anchor", "end").attr("font-size", 12).attr("fill", MUTED).text(v + "%"));
    svg.append("text").attr("x", 4).attr("y", top - 10).attr("font-size", 12).attr("fill", MUTED).text("% of serves");
    // where the server stands: across the net, on the opposite side from the box they aim at
    const HOME = [[590, H - 26], [270, H - 26]];
    HOME.forEach(([hx, hy], s) => {
      svg.append("circle").attr("cx", hx).attr("cy", hy).attr("r", 7).attr("fill", "#d4e04f").attr("stroke", INK);
      svg.append("text").attr("x", hx + (s ? -13 : 13)).attr("y", hy + 4).attr("text-anchor", s ? "end" : "start").attr("font-size", 12).attr("fill", MUTED).text(s ? "server on the left" : "server on the right");
    });
    svg.append("text").attr("x", W / 2).attr("y", H - 4).attr("text-anchor", "middle").attr("fill", MUTED).attr("font-size", 12)
      .text("Each box adds up to 100% · point at a lane to see that serve");
    svg.append("defs").append("marker").attr("id", "serve-tip").attr("viewBox", "0 0 10 10").attr("refX", 8).attr("refY", 5).attr("markerWidth", 7).attr("markerHeight", 7).attr("orient", "auto")
      .append("path").attr("d", "M0,0L10,5L0,10Z").attr("fill", INK);
    // the path from the server to the lane you point at, drawn behind the bars and words
    const route = (s, tx) => { const [hx, hy] = HOME[s]; return `M${hx},${hy - 9}Q${(hx + tx) / 2},${net - 40} ${tx},${top + 14}`; };
    const path = svg.append("path").attr("class", "serve-path").attr("fill", "none").attr("stroke", INK).attr("stroke-width", 2.5).attr("marker-end", "url(#serve-tip)").style("display", "none");
    cells.forEach(c => {
      c.top = svg.append("g").attr("transform", `translate(${c.x},0)`).attr("pointer-events", "none");
      const word = (dy, size, fill, weight, text) => c.top.append("text").attr("x", c.w / 2).attr("y", net + dy).attr("text-anchor", "middle").attr("font-size", size).attr("font-weight", weight)
        .attr("fill", fill).attr("paint-order", "stroke").attr("stroke", "#fff").attr("stroke-width", 6).text(text);
      word(26, 16, INK, 700, c.dir === "T" ? "T" : c.dir === "body" ? "Body" : "Wide");
      word(43, 12, MUTED, 400, HINT[DIRS.indexOf(c.dir)]);
      c.typ = c.top.append("path").attr("fill", INK);   // the typical player: a small pointer beside the bars, never across them
      c.bars = [0, 1].map(k => {
        const g = c.top.append("g");
        return { g, rect: g.append("rect").attr("y", net).attr("height", 0).attr("stroke-width", 1.5),
          err: g.append("path").attr("fill", "none").attr("stroke", INK).attr("stroke-width", 2),
          val: g.append("text").attr("text-anchor", "middle").attr("font-weight", 700).attr("font-size", 15).attr("fill", INK).attr("paint-order", "stroke").attr("stroke", "#fff").attr("stroke-width", 3) };
      });
    });
    // light one lane and draw the serve that goes there (details on demand)
    const light = zone => {
      cells.forEach(c => c.g.classed("lit", c.zone === zone));
      const c = cells.find(d => d.zone === zone);
      if (!c) { path.style("display", "none"); return; }
      path.style("display", null).attr("d", route(c.s, c.at));
    };
    cells.forEach(c => c.g.append("rect").attr("width", c.w).attr("y", top).attr("height", net - top + 50).attr("fill", "transparent").attr("tabindex", 0)
      .attr("aria-label", `${c.side} side, ${WORDS[c.dir]}`)
      .on("mousemove", evt => { light(c.zone); tip(evt, c); }).on("focus", () => light(c.zone))
      .on("mouseleave blur", () => { light(null); d3.select("#tooltip").style("opacity", 0); }));

    let shown = [];
    function tip(evt, c) {
      const t = d3.select("#tooltip").empty() ? d3.select("body").append("div").attr("id", "tooltip") : d3.select("#tooltip");
      const rows = shown.filter(s => s && s.zones[c.zone]).map(s => { const z = s.zones[c.zone];
        return `<b>${s.name}</b>: ${pct(z.v)}` + (z.n ? ` (${d3.format(",")(z.k)} of ${d3.format(",")(z.n)})` : "") + `, likely ${pct(z.lo)}–${pct(z.hi)}`; });
      t.html(`${c.side === "deuce" ? "Deuce" : "Ad"} side, ${WORDS[c.dir]}<br>` + (rows.join("<br>") || "No data"))
        .style("opacity", 1).style("left", (evt.pageX + 14) + "px").style("top", (evt.pageY - 10) + "px");
    }

    const inBox = (st, b) => viewRows(st).filter(d => d.x >= b.x0 && d.x <= b.x1 && d.y >= b.y0 && d.y <= b.y1).map(d => d.p.id);

    function subject(st, mode) {
      if (st.selected != null) return onePlayer(st.selected, st.surface, mode);
      if (st.brush) return manyPlayers(inBox(st, st.brush), st.surface, mode, st.brush2 ? "Purple group" : "Boxed group");
      return null;
    }

    function render() {
      const st = store.get(), mode = st.serveMode || "in", what = mode === "ace" ? "aces" : "serves";
      modes.selectAll("button").attr("aria-pressed", function () { return this.dataset.k === mode; }).classed("on", function () { return this.dataset.k === mode; });
      [[groupBtn, groupOn(st)], [pairBtn, pairOn(st)]].forEach(([b, on]) => b.classed("on", on).attr("aria-pressed", on));
      const typical = manyPlayers(everyone, st.surface, mode, "Typical player");
      let main = subject(st, mode), other = st.compare == null ? null
        : st.compare === "big" ? manyPlayers(bigServers, st.surface, mode, "Big servers (10%+ aces)")
        : st.compare === "group2" ? manyPlayers(inBox(st, st.brush2), st.surface, mode, "Orange group") : onePlayer(st.compare, st.surface, mode);
      const enough = s => s && (s.players != null ? s.players > 0 : s.m >= MIN_MATCHES);
      const notes = [];
      const missing = main && !enough(main) ? main : null;   // picked, but not charted enough to draw
      [main, other].forEach(s => { if (s && s !== missing && !enough(s)) notes.push(`${s.name} has ${s.m} charted match${s.m === 1 ? "" : "es"} here, too few to draw.`);
        else if (s && mode === "ace" && s.players == null && s.n < FEW_ACES) notes.push(`Only ${s.n} charted aces for ${s.name}, so read with care.`); });
      if (!enough(main)) main = null;
      if (!enough(other)) other = null;
      clear.style("display", st.compare != null ? null : "none");
      const first = main || typical;
      shown = [first, other, main ? typical : null];
      svg.selectAll("rect.box").transition().duration(ms(300)).attr("fill", FILL[st.surface]);
      svg.attr("aria-label", `Share of ${what} by direction for ${first.name}` + (other ? ` and ${other.name}` : ""));
      cells.forEach(c => {
        const t = typical.zones[c.zone];
        c.typ.attr("d", t ? `M3,${y(t.v) - 7}L16,${y(t.v)}L3,${y(t.v) + 7}Z` : null).style("display", t && main ? null : "none");
        [first, other].forEach((s, k) => {
          const b = c.bars[k], z = s && s.zones[c.zone], bw = other ? 44 : 64, cx = other ? c.w / 2 + (k ? 25 : -25) : c.w / 2;
          b.g.style("display", z ? null : "none");
          if (!z) return;
          const [fill, edge] = k ? BAR.other : main ? BAR.main : BAR.typical;
          b.rect.attr("fill", fill).attr("stroke", edge).transition().duration(ms(450)).attr("x", cx - bw / 2).attr("width", bw).attr("y", y(z.v)).attr("height", net - y(z.v));
          const lo = y(Math.max(0, z.lo)), hi = y(Math.min(100, z.hi));
          b.err.attr("d", `M${cx},${lo}V${hi}M${cx - 8},${lo}h16M${cx - 8},${hi}h16`);
          b.val.attr("x", cx).attr("y", Math.min(net - 4, hi - 6)).text(pct(z.v));
        });
      });
      const key = ([fill, edge], s) => `<span><i style="background:${fill};border:2px solid ${edge}"></i>${s.name} <small>${s.players != null ? s.players + " players" : s.m + " charted matches"}${mode === "ace" && s.n != null ? ", " + s.n + " aces" : ""}</small></span>`;
      legend.html(key(main ? BAR.main : BAR.typical, first) + (other ? key(BAR.other, other) : "") + (main ? `<span><i class="point"></i>Typical player</span>` : "") + `<span>Black line: 95% range</span>`);
      take.html(sentence(st, main, other, typical, what, missing) + (notes.length ? ` <em>${notes.join(" ")}</em>` : ""));
    }

    // the takeaway: the biggest gap, and only when the ranges say it is more than chance
    function sentence(st, main, other, typical, what, missing) {
      const where = st.surface === "All" ? "" : ` on ${st.surface.toLowerCase()} courts`;
      if (missing) return `<b>No serve data for ${missing.players != null ? "this group" : missing.name}${where}.</b> ` +
        (missing.players != null ? "None of these players has 5 charted matches." : `Volunteers charted ${missing.m} of their matches, and 5 are needed.`) +
        " Grey bars show the typical player.";
      if (!main) return `Click a dot, or drag a box around a group, to see where their ${what} go${where}. Grey bars show the typical player.`;
      const ref = other || typical;
      const gaps = d3.range(6).map(i => { const a = main.zones[i], b = ref.zones[i];
        return a && b ? { i, a, b, gap: a.v - b.v, clear: a.lo > b.hi || a.hi < b.lo } : null; }).filter(d => d && d.clear);
      const who = !other ? "the typical player" : st.compare === "big" ? "big servers" : other.name;
      if (!gaps.length) return `<b>${main.name}</b> and ${who} aim their ${what}${where} about the same way: no gap is bigger than the uncertainty.`;
      const g = d3.greatest(gaps, d => Math.abs(d.gap));
      const num = v => `<b class="score" data-zone="${g.i}" tabindex="0">${pct(v)}</b>`;   // hover it to find it on the court
      return `Biggest difference${where}: on the ${SIDES[g.i < 3 ? 0 : 1]} side, <b>${main.name}</b> sends ${num(g.a.v)} of ${what} ${WORDS[DIRS[g.i % 3]]}; ` +
        `${who}, ${num(g.b.v)}.`;
    }

    take.on("mouseover focusin", e => { const z = e.target.dataset.zone; if (z != null) light(+z); })
      .on("mouseout focusout", () => light(null));

    store.on(render);
    render();
  }
  window.ServeMap = ServeMap;
})();
