// Final project: the revised explorer. State can be set from the URL, e.g.
//   ?measure=ret&surface=Grass&select=Novak%20Djokovic&brush=14,26,45,72&min=100&group=servers&trend=1
(function () {
  const { createStore, Scatter, Profile, BrushSummary, Controls, Insight, Presets, byName } = Aces;
  const q = new URLSearchParams(location.search), init = {};
  if (["ace", "serve", "ret"].includes(q.get("measure"))) init.measure = q.get("measure");
  if (["Hard", "Clay", "Grass"].includes(q.get("surface"))) init.surface = q.get("surface");
  if (["servers", "winners"].includes(q.get("group"))) init.highlight = q.get("group");
  if (isFinite(+q.get("min")) && q.get("min")) init.minMatches = +q.get("min");
  ["color", "labels"].forEach(k => { if (q.get(k) === "0") init[k] = false; });
  if (q.get("trend") === "1") init.trend = true;
  if (q.get("select") && byName.has(q.get("select"))) init.selected = byName.get(q.get("select")).id;
  if (q.get("brush")) { const [x0, x1, y0, y1] = q.get("brush").split(",").map(Number); if ([x0, x1, y0, y1].every(isFinite)) init.brush = { x0, x1, y0, y1 }; }
  if (q.get("brush2") && init.brush) { const [x0, x1, y0, y1] = q.get("brush2").split(",").map(Number); if ([x0, x1, y0, y1].every(isFinite)) { init.brush2 = { x0, x1, y0, y1 }; init.compare = "group2"; } }
  if (q.get("zoom")) { const [x0, x1, y0, y1] = q.get("zoom").split(",").map(Number); if ([x0, x1, y0, y1].every(isFinite)) init.zoom = { x0, x1, y0, y1 }; }
  if (q.get("serve") === "ace") init.serveMode = "ace";
  if (q.get("vs") === "big") init.compare = "big";
  if (q.get("vs") && byName.has(q.get("vs"))) init.compare = byName.get(q.get("vs")).id;
  const store = createStore(init);
  Presets("#presets", store);
  Controls("#controls", store, { id: "explorer", slider: true, only: ["trend"] });   // the trend line is the one optional overlay
  // the Assignment 5 match chart: one match at a time, above the career view; it follows the same court buttons
  const matches = Aces.MatchChart("#match-chart", { surface: store.get().surface });
  function describeMatches() {
    const court = store.get().surface, bins = Aces.DATA.match[court === "All" ? "all" : court];
    const where = court === "All" ? "" : " on " + court.toLowerCase() + " courts", pct = d3.format(".1f");
    d3.select("#match-q").text(`In one match${where}, do more aces go with winning?`);
    d3.select("#match-insight").html(`Yes. The player with 1–2 more aces won <b class="score">${pct(bins[0].pct)}%</b> of the time; ` +
      `with 10 or more extra, <b class="score">${pct(bins[bins.length - 1].pct)}%</b>. Do whole careers show the same? See the dots below.`);
  }
  describeMatches();
  store.on((st, patch, prev) => { if (st.surface !== prev.surface) { matches.update(st.surface); describeMatches(); } });
  Insight("#chart-q", "#insight", store);
  const scatter = Scatter("#chart", store, { cornerNotes: true });
  BrushSummary("#brush", store);
  Profile("#profile", store);
  ServeMap("#serve-map", store, scatter);
  d3.select("#controls .reset").on("click.serve", () => store.set({ compare: null, serveMode: "in", zoom: null }));
  store.on(() => {                                  // keep the URL in step with the view so it can be shared
    const st = store.get(), p = new URLSearchParams();
    if (st.measure !== "ace") p.set("measure", st.measure);
    if (st.surface !== "All") p.set("surface", st.surface);
    if (st.highlight !== "none") p.set("group", st.highlight);
    if (st.minMatches != null) p.set("min", st.minMatches);
    ["color", "labels"].forEach(k => { if (!st[k]) p.set(k, "0"); });
    if (st.trend) p.set("trend", "1");
    if (st.selected != null) p.set("select", Aces.byId.get(st.selected).name);
    if (st.brush) p.set("brush", [st.brush.x0, st.brush.x1, st.brush.y0, st.brush.y1].map(v => v.toFixed(1)).join(","));
    if (st.brush2) p.set("brush2", [st.brush2.x0, st.brush2.x1, st.brush2.y0, st.brush2.y1].map(v => v.toFixed(1)).join(","));
    if (st.zoom) p.set("zoom", [st.zoom.x0, st.zoom.x1, st.zoom.y0, st.zoom.y1].map(v => v.toFixed(1)).join(","));
    if (st.serveMode === "ace") p.set("serve", "ace");
    if (st.compare != null && st.compare !== "group2") p.set("vs", st.compare === "big" ? "big" : Aces.byId.get(st.compare).name);
    history.replaceState(null, "", p.toString() ? "?" + p : location.pathname);
  });
})();
