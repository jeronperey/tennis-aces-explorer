// Assignment 4: the explorer. State can be set from the URL (handy for sharing a view or taking screenshots), e.g.
//   ?measure=ret&surface=Grass&select=Novak%20Djokovic&brush=25,45,60,90&min=100&group=servers
(function () {
  const { createStore, Scatter, Profile, BrushSummary, Controls, Insight, Presets, byName } = Aces;
  const q = new URLSearchParams(location.search), init = {};
  if (["ace", "serve", "ret"].includes(q.get("measure"))) init.measure = q.get("measure");
  if (["Hard", "Clay", "Grass"].includes(q.get("surface"))) init.surface = q.get("surface");
  if (["servers", "winners"].includes(q.get("group"))) init.highlight = q.get("group");
  if (isFinite(+q.get("min")) && q.get("min")) init.minMatches = +q.get("min");
  ["color", "trend", "labels"].forEach(k => { if (q.get(k) === "0") init[k] = false; });
  if (q.get("unc") === "0") init.uncert = false;
  if (q.get("select") && byName.has(q.get("select"))) init.selected = byName.get(q.get("select")).id;
  if (q.get("brush")) { const [x0, x1, y0, y1] = q.get("brush").split(",").map(Number); if ([x0, x1, y0, y1].every(isFinite)) init.brush = { x0, x1, y0, y1 }; }
  const store = createStore(init);
  Presets("#presets", store);
  Controls("#controls", store, { id: "explorer", slider: true, only: ["uncert"] });   // fewer overlay toggles: ranking color, trend line and labels are always on
  Insight("#chart-q", "#insight", store);
  Scatter("#chart", store, { cornerNotes: true });
  BrushSummary("#brush", store);
  Profile("#profile", store);
  store.on(() => {                                  // keep the URL in step with the view so it can be shared
    const st = store.get(), p = new URLSearchParams();
    if (st.measure !== "ace") p.set("measure", st.measure);
    if (st.surface !== "All") p.set("surface", st.surface);
    if (st.highlight !== "none") p.set("group", st.highlight);
    if (st.minMatches != null) p.set("min", st.minMatches);
    ["color", "trend", "labels"].forEach(k => { if (!st[k]) p.set(k, "0"); });
    if (!st.uncert) p.set("unc", "0");
    if (st.selected != null) p.set("select", Aces.byId.get(st.selected).name);
    if (st.brush) p.set("brush", [st.brush.x0, st.brush.x1, st.brush.y0, st.brush.y1].map(v => v.toFixed(1)).join(","));
    history.replaceState(null, "", p.toString() ? "?" + p : location.pathname);
  });
})();
