// Assignment 5: the article. Four figures share a selection: click or hover a player in any of them and the others respond.
(function () {
  const { createStore, Scatter, MatchChart, Dumbbell, Profile, BrushSummary, Controls, byName, byId } = Aces;
  const q = new URLSearchParams(location.search);
  function button(host, text, onClick, cls) { return d3.select(host).append("button").attr("type", "button").attr("class", "chip " + (cls || "")).text(text).on("click", onClick); }

  // figure 1: match-level chart with a court toggle
  const m1 = MatchChart("#fig1-chart", { surface: ["Hard", "Clay", "Grass"].includes(q.get("court")) ? q.get("court") : "All" });
  d3.select("#fig1-controls").append("span").attr("class", "ctl-label").text("Court");
  const courtBtns = ["All", "Hard", "Clay", "Grass"].map(c => button("#fig1-controls", c, () => { m1.update(c); courtBtns.forEach(b => b.classed("on", b.text() === c)); }));
  courtBtns.forEach(b => b.classed("on", b.text() === (["Hard", "Clay", "Grass"].includes(q.get("court")) ? q.get("court") : "All")));

  // one store per figure; selection and hover are shared between them
  const mk = init => createStore(Object.assign({ labels: false, trend: true, color: false, uncert: false }, init));
  const s2 = mk({ labels: true, color: true, highlight: ["servers", "winners"].includes(q.get("group")) ? q.get("group") : "none" });
  const s3 = mk({}), s4 = mk({ labels: true, color: true, uncert: true });
  function link(a, b) {
    [[a, b], [b, a]].forEach(([from, to]) => from.on((st, patch) => {
      const p = {}; ["selected", "hover"].forEach(k => { if (k in patch && to.get()[k] !== st[k]) p[k] = st[k]; });
      if (Object.keys(p).length) to.set(p);
    }));
  }
  link(s2, s3); link(s3, s4); link(s2, s4);
  if (q.get("select") && byName.has(q.get("select"))) s2.set({ selected: byName.get(q.get("select")).id });

  // figure 2: all players, ace rate vs win rate, with three guided views
  Scatter("#fig2-chart", s2, { annotate: null });
  d3.select("#fig2-controls").append("span").attr("class", "ctl-label").text("Highlight");
  const hl = { servers: "The biggest servers", winners: "The best winners" };      // click the active one again to show everyone
  const syncHl = () => hlBtns.forEach((b, i) => b.classed("on", Object.keys(hl)[i] === s2.get().highlight));
  const hlBtns = Object.keys(hl).map(k => button("#fig2-controls", hl[k], () => { s2.set({ highlight: s2.get().highlight === k ? "none" : k }); syncHl(); }));
  syncHl();

  // figure 3: serve vs return points won for a few players, plus an "add a player" control
  const dumb = Dumbbell("#fig3-chart", s3, { names: ["Ivo Karlovic", "John Isner", "Reilly Opelka", "Milos Raonic", "Roger Federer", "Novak Djokovic", "Rafael Nadal", "Carlos Alcaraz"] });
  d3.select("#fig3-controls").append("span").attr("class", "ctl-label").text("Add a player");
  const sel = d3.select("#fig3-controls").append("select").attr("class", "pick").on("change", function () { if (this.value) { dumb.add(byName.get(this.value).id); this.value = ""; } });
  sel.append("option").attr("value", "").text("Choose…");
  sel.selectAll("option.p").data(DATA.players.map(p => p.name).sort()).join("option").attr("class", "p").attr("value", d => d).text(d => d);
  const k = byName.get("Ivo Karlovic"), dj = byName.get("Novak Djokovic");
  const corr = (() => { const a = DATA.players.map(p => p.ace), b = DATA.players.map(p => p.ret), ma = d3.mean(a), mb = d3.mean(b);
    return d3.sum(a, (v, i) => (v - ma) * (b[i] - mb)) / Math.sqrt(d3.sum(a, v => (v - ma) ** 2) * d3.sum(b, v => (v - mb) ** 2)); })();
  const nm = n => `<span class="pname" data-p="${n}" tabindex="0" role="button">${n}</span>`;
  d3.select("#fig3-callout").html(`<b>The trade.</b> ${nm("Ivo Karlovic")} wins ${k.serve}% of his serve points but only ${k.ret}% on return. ${nm("Novak Djokovic")} wins ${dj.serve}% and ${dj.ret}%. Across players, a higher ace rate goes with fewer return points won (<i>r</i>&nbsp;=&nbsp;${corr.toFixed(2).replace("-", "−")}).`);

  // figure 4: the full explorer, reusing the same components
  Controls("#fig4-controls", s4, { id: "story", only: ["uncert"] });
  Scatter("#fig4-chart", s4, {});
  BrushSummary("#fig4-brush", s4);
  Profile("#fig4-profile", s4);
  // a selected player appears in step 3 even if they were not in the starting list
  s3.on((st, patch) => { if ("selected" in patch && st.selected != null) dumb.add(st.selected); });
  // names in the prose are linked to the charts (text and chart point at each other)
  document.querySelectorAll(".pname").forEach(el => {
    const id = byName.get(el.dataset.p).id, pick = () => s2.set({ selected: s2.get().selected === id ? null : id });
    el.addEventListener("mouseenter", () => s2.set({ hover: id })); el.addEventListener("mouseleave", () => s2.set({ hover: null }));
    el.addEventListener("click", pick); el.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
  });
  // "Following ..." pill: makes the linked selection visible, and gives one place to clear it
  const follow = d3.select("#follow");
  const showFollow = () => { const id = s2.get().selected; follow.attr("hidden", id == null ? "" : null); if (id != null) d3.select("#follow-name").text(byId.get(id).name); };
  s2.on((st, patch) => { if ("selected" in patch) showFollow(); }); showFollow();
  d3.select("#follow-x").on("click", () => s2.set({ selected: null }));
  // ?rects=1 writes each figure's position into the page; scripts/capture.py uses it to crop screenshots
  if (q.get("rects")) {
    const out = {}; ["fig1", "fig2", "fig3", "fig4"].forEach(id => { const r = document.getElementById(id).getBoundingClientRect(); out[id] = [r.left, r.top + scrollY, r.width, r.height]; });
    d3.select("body").append("pre").attr("id", "rects").text(JSON.stringify(out));
  }
})();
