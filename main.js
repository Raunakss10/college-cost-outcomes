(() => {
  // ---------- constants + formatting ----------
  const PALETTES = {
    light: { "Public": "#2b6fb0", "Private nonprofit": "#e0702f", "Private for-profit": "#8f8f8f", red: "#c0392b" },
    dark: { "Public": "#5b9bd5", "Private nonprofit": "#f08a4b", "Private for-profit": "#a3a3a3", red: "#e05a4a" }
  };
  const COLORS = { "Public": "", "Private nonprofit": "", "Private for-profit": "" };
  let RED = "";
  const charts = [];
  function currentTheme() {
    const set = document.documentElement.getAttribute("data-theme");
    if (set === "light" || set === "dark") return set;
    return window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function applyPalette() {
    const pal = PALETTES[currentTheme()];
    Object.keys(COLORS).forEach(k => { COLORS[k] = pal[k]; });
    RED = pal.red;
    const dark = currentTheme() === "dark";
    const lbl = document.querySelector("#theme-toggle span"), ic = document.querySelector("#theme-toggle .ic");
    if (lbl) lbl.textContent = dark ? "Light mode" : "Dark mode";
    if (ic) ic.textContent = dark ? "\u2600\uFE0E" : "\u263E\uFE0E";
  }
  applyPalette();
  const TYPE_LABEL = { "Public": "Public", "Private nonprofit": "Private nonprofit", "Private for-profit": "For-profit" };
  const fmtK = v => (v == null || isNaN(v)) ? "n/a" : "$" + d3.format(".1f")(v / 1000) + "K";
  const fmtPay = p => p == null ? "n/a" : p < 1 ? d3.format(".1f")(p * 12) + " mo" : d3.format(".1f")(p) + " yrs";
  const fmtPayLong = p => p == null ? "n/a" : p < 1 ? d3.format(".1f")(p * 12) + " months" : d3.format(".1f")(p) + " years";
  const SHORT = {
    "Massachusetts Institute of Technology": "MIT",
    "Georgia Institute of Technology-Main Campus": "Georgia Tech",
    "University of Southern California": "USC",
    "New York University": "NYU",
    "Ringling College of Art and Design": "Ringling",
    "University of California-San Diego": "UCSD",
    "University of California-Berkeley": "UC Berkeley",
    "University of California-Los Angeles": "UCLA",
    "Stanford University": "Stanford",
    "Princeton University": "Princeton"
  };
  const short = n => SHORT[n] || n.replace("University of California-", "UC ").replace("-Main Campus", "").replace("California State University-", "Cal State ");
  const UCSD = "University of California-San Diego";

  const tip = d3.select("#tooltip");
  const RANK_N = {};
  const RANKS = [
    ["payback", "Value (payback)", d => d.payback, true],
    ["earn", "Earnings", d => d.median_earnings_10yr, false],
    ["afford", "Affordability", d => d.net_price, true],
    ["debt", "Low debt", d => d.median_debt, true]
  ];

  // ---------- shared HTML builders ----------
  function headHTML(d, extra = "") {
    return `<div class="tt-head"><span style="display:flex;gap:8px;align-items:center"><i class="sw" style="background:${COLORS[d.type]}"></i>${d.name}</span>${extra}</div>
      <div class="tt-sub">${d.state} · ${TYPE_LABEL[d.type]}${d.undergrads ? " · " + d3.format(",")(d.undergrads) + " undergrads" : ""}</div>`;
  }
  function statsHTML(d) {
    return `<div class="stats">
      <div><span>Listed price</span><b>${fmtK(d.sticker_cost)}/yr</b></div>
      <div><span>Net price</span><b>${fmtK(d.net_price)}${d.net_price ? "/yr" : ""}</b></div>
      <div><span>Earnings, yr 10</span><b>${fmtK(d.median_earnings_10yr)}</b></div>
      <div><span>Payback</span><b>${fmtPayLong(d.payback)}</b></div>
      <div><span>Median debt</span><b>${fmtK(d.median_debt)}</b></div>
      <div><span>Grad rate</span><b>${d.grad_rate != null ? Math.round(d.grad_rate * 100) + "%" : "n/a"}</b></div>
    </div>`;
  }
  function ranksHTML(d) {
    if (!d.ranks) return `<div class="tt-norank">Not ranked. Ranks cover the ${RANK_N.payback.toLocaleString()} colleges with 1,000+ undergrads and a reported net price.</div>`;
    return `<div class="rk-h">Rank among ${RANK_N.payback.toLocaleString()} colleges</div>` + RANKS.map(([k, label]) => {
      const r = d.ranks[k], n = RANK_N[k];
      if (!r) return `<div class="rk"><span class="rk-l">${label}</span><span class="rk-bar"></span><span class="rk-v">n/a</span></div>`;
      const fromTop = r / n, fromBottom = (n - r + 1) / n;
      const tier = fromTop <= .25 ? "good" : fromTop <= .75 ? "mid" : "bad";
      const tag = fromTop <= .5 ? `Top ${Math.max(1, Math.ceil(fromTop * 100))}%` : `Bottom ${Math.max(1, Math.ceil(fromBottom * 100))}%`;
      return `<div class="rk"><span class="rk-l">${label}</span><span class="rk-bar"><i class="${tier}" style="width:${(100 * fromBottom).toFixed(1)}%"></i></span><span class="rk-v"><b>#${r.toLocaleString()}</b><em>${tag}</em></span></div>`;
    }).join("");
  }
  function showTip(e, d, hint) {
    tip.attr("hidden", null).html(headHTML(d) + statsHTML(d) + ranksHTML(d) + (hint ? `<div class="tt-hint">${hint}</div>` : ""));
    const node = tip.node(), w = node.offsetWidth, h = node.offsetHeight;
    let left = e.clientX + 16, top = e.clientY + 16;
    if (left + w > innerWidth - 8) left = e.clientX - w - 16;
    if (top + h > innerHeight - 8) top = Math.max(8, e.clientY - h - 16);
    tip.style("left", left + "px").style("top", top + "px");
  }
  const hideTip = () => tip.attr("hidden", true);

  // ---------- reusable scatterplot ----------
  function Scatter(sel, data, opts = {}) {
    const W = 900, H = 560, M = { top: 22, right: 26, bottom: 58, left: 74 };
    const byName = new Map(data.map(d => [d.name, d]));
    const svg = d3.select(sel).append("svg").attr("viewBox", `0 0 ${W} ${H}`)
      .attr("role", "img").attr("aria-label", "Scatterplot of college cost versus earnings");
    const uid = "c" + Math.random().toString(36).slice(2, 8);
    const defs = svg.append("defs");
    defs.append("clipPath").attr("id", uid).append("rect")
      .attr("x", M.left).attr("y", M.top).attr("width", W - M.left - M.right).attr("height", H - M.top - M.bottom);
    defs.append("marker").attr("id", "arrow").attr("viewBox", "0 0 10 10").attr("refX", 9).attr("refY", 5)
      .attr("markerWidth", 7).attr("markerHeight", 7).attr("orient", "auto")
      .append("path").attr("class", "arrowhead").attr("d", "M0,0L10,5L0,10z");

    const x0 = d3.scaleLinear().domain([0, d3.max(data, d => d.sticker_cost) * 1.02]).nice().range([M.left, W - M.right]);
    const y0 = d3.scaleLinear().domain([0, d3.max(data, d => d.median_earnings_10yr) * 1.04]).nice().range([H - M.bottom, M.top]);
    let x = x0, y = y0;

    const gGrid = svg.append("g").attr("class", "grid").attr("transform", `translate(${M.left},0)`);
    const plot = svg.append("g").attr("clip-path", `url(#${uid})`);
    const gPay = plot.append("g").attr("class", "payback");
    const gGhost = plot.append("g").attr("class", "ghost");
    const trendPath = plot.append("path").attr("class", "trend").attr("opacity", 0);
    const trendLabel = plot.append("text").attr("class", "trend-label").attr("opacity", 0);
    const gDots = plot.append("g");
    const gMed = svg.append("g");
    const gNotes = svg.append("g");
    const gX = svg.append("g").attr("class", "axis").attr("transform", `translate(0,${H - M.bottom})`);
    const gY = svg.append("g").attr("class", "axis").attr("transform", `translate(${M.left},0)`);
    const xLab = svg.append("text").attr("class", "axis-label").attr("x", (M.left + W - M.right) / 2).attr("y", H - 14).attr("text-anchor", "middle");
    svg.append("text").attr("class", "axis-label").attr("transform", "rotate(-90)")
      .attr("x", -(M.top + H - M.bottom) / 2).attr("y", 20).attr("text-anchor", "middle")
      .text("Median earnings 10 years after enrolling");

    const state = {
      mode: "sticker", types: new Set(Object.keys(COLORS)), highlight: null, hlColor: null,
      pinned: [], trend: false, payback: false, medians: false, notes: [], ghosts: []
    };
    const cost = d => state.mode === "sticker" ? d.sticker_cost : d.net_price;
    const visible = d => state.types.has(d.type) && cost(d) != null;
    const inView = (px, py) => px >= M.left - 1 && px <= W - M.right + 1 && py >= M.top - 1 && py <= H - M.bottom + 1;

    const dots = gDots.selectAll("circle").data(data, d => d.name).join("circle")
      .attr("class", "dot").attr("r", 3.4).attr("fill", d => COLORS[d.type]).attr("opacity", 0)
      .attr("cx", d => x(d.sticker_cost)).attr("cy", d => y(d.median_earnings_10yr))
      .on("mousemove", (e, d) => showTip(e, d, opts.hint))
      .on("mouseleave", hideTip)
      .on("click", (e, d) => { if (opts.onClick) opts.onClick(d); });

    function render(dur = 800) {
      const t = dur ? svg.transition("render").duration(dur).ease(d3.easeCubicInOut) : null;
      const T = s => dur ? s.transition(t) : s;
      if (!dur) svg.selectAll("*").interrupt("render");

      T(gX).call(d3.axisBottom(x).ticks(8).tickFormat(d => "$" + d / 1000 + "K"));
      T(gY).call(d3.axisLeft(y).ticks(8).tickFormat(d => "$" + d / 1000 + "K"));
      T(gGrid).call(d3.axisLeft(y).ticks(8).tickSize(-(W - M.left - M.right)).tickFormat(""));
      xLab.text(state.mode === "sticker" ? "Listed price per year (full cost of attendance)" : "Net price per year (what students pay after aid)");
      if (opts.onTitle) opts.onTitle(state.mode);

      const pinned = new Set(state.pinned);
      const hl = state.highlight;
      dots.style("pointer-events", d => visible(d) ? "auto" : "none").classed("pinned", d => pinned.has(d.name));
      T(dots)
        .attr("cx", d => cost(d) != null ? x(cost(d)) : x(0))
        .attr("cy", d => y(d.median_earnings_10yr))
        .attr("r", d => pinned.has(d.name) ? 7 : (hl && hl.has(d.name) ? 5.2 : 3.4))
        .attr("fill", d => hl && hl.has(d.name) && state.hlColor ? (state.hlColor === "red" ? RED : state.hlColor) : COLORS[d.type])
        .attr("opacity", d => !visible(d) ? 0 : pinned.has(d.name) ? 1 : hl ? (hl.has(d.name) ? .95 : .07) : .6);
      dots.filter(d => (hl && hl.has(d.name)) || pinned.has(d.name)).raise();

      // trend line (least squares on visible points)
      const vis = data.filter(visible);
      if (vis.length > 2) {
        const mx = d3.mean(vis, cost), my = d3.mean(vis, d => d.median_earnings_10yr);
        let sxy = 0, sxx = 0, syy = 0;
        vis.forEach(d => { const dx = cost(d) - mx, dy = d.median_earnings_10yr - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; });
        const b = sxy / sxx, a = my - b * mx, r = sxy / Math.sqrt(sxx * syy);
        const [lo, hi] = d3.extent(vis, cost);
        T(trendPath).attr("d", d3.line()([[x(lo), y(a + b * lo)], [x(hi), y(a + b * hi)]])).attr("opacity", state.trend ? .75 : 0);
        T(trendLabel).attr("x", x(hi) - 6).attr("y", y(a + b * hi) - 10).attr("text-anchor", "end").attr("opacity", state.trend ? 1 : 0);
        trendLabel.text(`r = ${r.toFixed(2)}`);
      }

      // payback guide lines (net price only): earnings = 4 * net / years
      const [, X1] = x.domain(), [, Y1] = y.domain();
      const showPay = state.payback && state.mode === "net";
      const pl = [0.5, 1, 2, 4].map(p => { const xe = Math.min(X1, Y1 * p / 4); return { p, xe, ye: 4 * xe / p, top: Y1 * p / 4 <= X1 }; });
      const pg = gPay.selectAll("g").data(pl, d => d.p).join(enter => { const g = enter.append("g").attr("opacity", 0); g.append("line"); g.append("text"); return g; });
      T(pg).attr("opacity", showPay ? 1 : 0);
      T(pg.select("line")).attr("x1", x(0)).attr("y1", y(0)).attr("x2", d => x(d.xe)).attr("y2", d => y(d.ye));
      T(pg.select("text")).attr("x", d => d.top ? x(d.xe) + 5 : x(d.xe) - 6).attr("y", d => d.top ? y(d.ye) + 14 : y(d.ye) + 16)
        .attr("text-anchor", d => d.top ? "start" : "end");
      pg.select("text").text(d => (d.p < 1 ? "6 months" : d.p === 1 ? "1 year" : d.p + " years") + (d.p === 4 ? " payback" : ""));

      // ghost markers: where a school sat at listed price
      const gd = state.ghosts.map(n => byName.get(n)).filter(Boolean);
      const gh = gGhost.selectAll("g").data(gd, d => d.name).join(enter => {
        const g = enter.append("g").attr("opacity", 0); g.append("line"); g.append("circle").attr("r", 6); g.append("text"); return g;
      });
      const showGhost = state.mode === "net";
      T(gh).attr("opacity", showGhost ? 1 : 0);
      T(gh.select("circle")).attr("cx", d => x(d.sticker_cost)).attr("cy", d => y(d.median_earnings_10yr));
      T(gh.select("line")).attr("x1", d => x(d.sticker_cost) - 8).attr("y1", d => y(d.median_earnings_10yr))
        .attr("x2", d => x(d.net_price) + 10).attr("y2", d => y(d.median_earnings_10yr));
      T(gh.select("text")).attr("x", d => x(d.sticker_cost)).attr("y", d => y(d.median_earnings_10yr) - 12).attr("text-anchor", "middle");
      gh.select("text").text(d => `listed ${fmtK(d.sticker_cost)}`);

      // medians for public vs private nonprofit
      const md = ["Public", "Private nonprofit"].map(tp => {
        const v = data.filter(d => d.type === tp && visible(d));
        return { tp, cx: d3.median(v, cost), cy: d3.median(v, d => d.median_earnings_10yr) };
      });
      const mg = gMed.selectAll("g.med").data(md, d => d.tp).join(enter => {
        const g = enter.append("g").attr("class", "med").attr("opacity", 0);
        g.append("circle").attr("r", 9);
        const tx = g.append("text").attr("text-anchor", d => d.tp === "Public" ? "middle" : "start");
        tx.append("tspan").attr("class", "t"); tx.append("tspan").attr("class", "l2");
        return g;
      });
      mg.select("circle").attr("stroke", d => COLORS[d.tp]);
      T(mg).attr("opacity", state.medians ? 1 : 0).attr("transform", d => `translate(${x(d.cx || 0)},${y(d.cy || 0)})`);
      mg.select("text").attr("x", d => d.tp === "Public" ? 0 : 16).attr("y", d => d.tp === "Public" ? -100 : -62);
      mg.select("tspan.t").attr("x", d => d.tp === "Public" ? 0 : 16).text(d => `${d.tp} median`);
      mg.select("tspan.l2").attr("x", d => d.tp === "Public" ? 0 : 16).attr("dy", 16)
        .text(d => `pays ${fmtK(d.cx)}/yr, earns ${fmtK(d.cy)}`);
      mg.selectAll("line.lead").data(d => [d]).join("line").attr("class", "lead")
        .attr("x1", d => d.tp === "Public" ? 0 : 6).attr("y1", -10).attr("x2", d => d.tp === "Public" ? 0 : 14).attr("y2", d => d.tp === "Public" ? -80 : -42);

      // text annotations (story notes + pinned schools)
      const noteList = state.notes.slice();
      state.pinned.forEach((n, i) => {
        if (!noteList.some(m => m.name === n)) noteList.push({ name: n, text: d => `${short(d.name)} · ${fmtPay(d.payback)}`, dx: 14, dy: -14 - i * 2 });
      });
      const nd = noteList.map(n => ({ ...n, d: byName.get(n.name) })).filter(n => n.d && visible(n.d));
      const pos = n => [x(cost(n.d)), y(n.d.median_earnings_10yr)];
      const ng = gNotes.selectAll("g.note").data(nd, n => n.name).join(enter => {
        const g = enter.append("g").attr("class", "note").attr("opacity", 0)
          .attr("transform", n => `translate(${pos(n)})`);
        g.append("line"); g.append("text"); return g;
      });
      ng.each(function (n) {
        const s = d3.select(this), anchor = n.anchor || "start";
        s.select("text").attr("x", n.dx).attr("y", n.dy).attr("text-anchor", anchor)
          .text(typeof n.text === "function" ? n.text(n.d, state.mode) : n.text);
        s.select("line").attr("x1", 0).attr("y1", 0)
          .attr("x2", anchor === "end" ? n.dx + 3 : anchor === "middle" ? n.dx : n.dx - 3)
          .attr("y2", anchor === "middle" ? n.dy + 3 : n.dy - 4);
      });
      T(ng).attr("transform", n => `translate(${pos(n)})`).attr("opacity", n => inView(...pos(n)) ? 1 : 0);
    }

    // zoom + pan (explore chart only)
    let zoom = null;
    if (opts.zoom) {
      const ext = [[M.left, M.top], [W - M.right, H - M.bottom]];
      zoom = d3.zoom().scaleExtent([1, 14]).extent(ext).translateExtent(ext)
        .filter(e => e.type === "wheel" ? (e.ctrlKey || e.metaKey) : !e.button)
        .on("zoom", e => { x = e.transform.rescaleX(x0); y = e.transform.rescaleY(y0); hideTip(); render(0); });
      svg.call(zoom);
    }

    const api = {
      state, render,
      set(s, dur) { Object.assign(state, s); render(dur); },
      flash(name) { dots.classed("flash", d => d.name === name); if (name) dots.filter(d => d.name === name).raise(); },
      zoomBy(k) { if (zoom) svg.transition("zoom").duration(400).call(zoom.scaleBy, k); },
      zoomReset() { if (zoom) svg.transition("zoom").duration(500).call(zoom.transform, d3.zoomIdentity); }
    };
    charts.push(api);
    return api;
  }

  // ---------- load data ----------
  d3.csv("data.csv", d3.autoType).then(raw => {
    const data = raw.filter(d => d.sticker_cost && d.median_earnings_10yr);
    data.forEach(d => { d.payback = d.net_price ? 4 * d.net_price / d.median_earnings_10yr : null; });

    // ranks among colleges with 1,000+ undergrads and a reported net price
    const U = data.filter(d => d.undergrads >= 1000 && d.net_price != null);
    RANKS.forEach(([k, , acc, asc]) => {
      const v = U.filter(d => acc(d) != null).sort((a, b) => asc ? acc(a) - acc(b) : acc(b) - acc(a));
      v.forEach((d, i) => { d.ranks = d.ranks || {}; d.ranks[k] = i + 1; });
      RANK_N[k] = v.length;
    });

    const worst10 = new Set(U.slice().sort((a, b) => b.payback - a.payback).slice(0, 10).map(d => d.name));
    const stars = ["Princeton University", "Massachusetts Institute of Technology", "Stanford University",
      "Georgia Institute of Technology-Main Campus", UCSD, "New York University", "Ringling College of Art and Design"];

    // ---------- story (scrollytelling) ----------
    const titleEl = d3.select("#story-title");
    const story = Scatter("#story-chart", data, {
      onTitle: m => titleEl.text(m === "sticker" ? "Listed price vs. earnings 10 years after enrolling" : "Net price after aid vs. earnings 10 years after enrolling")
    });
    const BASE = { trend: false, payback: false, medians: false, highlight: null, hlColor: null, notes: [], ghosts: [], pinned: [] };
    const STEPS = [
      { mode: "sticker" },
      { mode: "sticker", trend: true },
      {
        mode: "net", trend: true, ghosts: ["Stanford University"],
        notes: [{ name: "Stanford University", text: "Stanford pays $12.3K", dx: 18, dy: -20 },
                { name: UCSD, text: "UCSD pays $14.8K", dx: 22, dy: 22 }]
      },
      { mode: "net", medians: true },
      {
        mode: "net", highlight: worst10, hlColor: "red",
        notes: [{ name: "Ringling College of Art and Design", text: "Ringling: pays $63.7K, earns $55.1K", dx: -14, dy: -30, anchor: "end" }]
      },
      {
        mode: "net", payback: true, highlight: new Set(stars),
        notes: [
          { name: "Massachusetts Institute of Technology", text: "MIT · 4.7 mo", dx: 26, dy: 4 },
          { name: "Princeton University", text: "Princeton · 2.8 mo", dx: 18, dy: -14 },
          { name: "Stanford University", text: "Stanford · 4.7 mo", dx: 40, dy: 4 },
          { name: "Georgia Institute of Technology-Main Campus", text: "Georgia Tech · 5.0 mo", dx: 60, dy: 6 },
          { name: UCSD, text: "UCSD · 7.4 mo", dx: 40, dy: 6 },
          { name: "New York University", text: "NYU · 18.8 mo", dx: 18, dy: -16 },
          { name: "Ringling College of Art and Design", text: "Ringling · 4.6 yrs", dx: 16, dy: -18 }
        ]
      },
      { mode: "net", payback: true, pinned: [UCSD] }
    ];
    let current = -1;
    function go(i) {
      if (i === current) return;
      current = i;
      d3.selectAll(".step").classed("active", function () { return +this.dataset.step === i; });
      story.set({ ...BASE, ...STEPS[i] }, 900);
    }
    story.set({ ...BASE, ...STEPS[0] }, 0);
    go(0);
    const io = new IntersectionObserver(entries => {
      entries.forEach(en => { if (en.isIntersecting) go(+en.target.dataset.step); });
    }, { rootMargin: "-45% 0px -45% 0px" });
    document.querySelectorAll(".step").forEach(el => io.observe(el));

    // ---------- explore ----------
    const ex = Scatter("#explore-chart", data, { zoom: true, onClick: d => pin(d.name), hint: "Click the dot to add it to Compare." });
    ex.set({ mode: "net", payback: true, pinned: [UCSD] }, 0);

    function pin(name) {
      const p = ex.state.pinned.slice();
      const i = p.indexOf(name);
      if (i >= 0) p.splice(i, 1); else { p.push(name); if (p.length > 3) p.shift(); }
      ex.set({ pinned: p }, 500);
      renderCompare();
    }

    d3.select("#schools").selectAll("option").data(data.map(d => d.name).sort()).join("option").attr("value", d => d);
    d3.select("#ex-search").on("change", function () {
      const n = this.value.trim();
      if (data.some(d => d.name === n)) { if (!ex.state.pinned.includes(n)) pin(n); this.value = ""; }
    });

    d3.selectAll(".toggle button").on("click", function () {
      d3.selectAll(".toggle button").classed("active", false);
      d3.select(this).classed("active", true);
      ex.set({ mode: this.dataset.mode }, 900);
      d3.select(".filters .pb").classed("off", this.dataset.mode === "sticker");
    });
    d3.selectAll(".filters input[value]").on("change", function () {
      this.checked ? ex.state.types.add(this.value) : ex.state.types.delete(this.value);
      ex.render(600); renderBoard();
    });
    d3.select("#pb-toggle").on("change", function () { ex.set({ payback: this.checked }, 500); });
    d3.select("#zin").on("click", () => ex.zoomBy(1.7));
    d3.select("#zout").on("click", () => ex.zoomBy(1 / 1.7));
    d3.select("#zreset").on("click", () => ex.zoomReset());
    d3.select("#clear-pins").on("click", () => { ex.set({ pinned: [] }, 500); renderCompare(); });

    // leaderboard
    const BOARDS = {
      best: (a, b) => a.payback - b.payback,
      worst: (a, b) => b.payback - a.payback,
      earn: (a, b) => b.median_earnings_10yr - a.median_earnings_10yr,
      cheap: (a, b) => a.net_price - b.net_price
    };
    let board = "best";
    d3.selectAll(".tabs button").on("click", function () {
      d3.selectAll(".tabs button").classed("active", false);
      d3.select(this).classed("active", true);
      board = this.dataset.board; renderBoard();
    });
    function renderBoard() {
      const rows = U.filter(d => ex.state.types.has(d.type)).sort(BOARDS[board]).slice(0, 10);
      d3.select(".board thead").html(`<tr><th>#</th><th>College</th><th class="num">Net price</th><th class="num">Earns</th><th class="num">Payback</th></tr>`);
      d3.select(".board tbody").selectAll("tr").data(rows, d => d.name).join("tr")
        .html((d, i) => `<td>${i + 1}</td>
          <td><span class="nm"><i class="sw" style="background:${COLORS[d.type]}"></i><span>${short(d.name)} <small>${d.state}</small></span></span></td>
          <td class="num">${fmtK(d.net_price)}</td><td class="num">${fmtK(d.median_earnings_10yr)}</td><td class="num">${fmtPay(d.payback)}</td>`)
        .on("click", (e, d) => pin(d.name))
        .on("mouseenter", (e, d) => ex.flash(d.name))
        .on("mouseleave", () => ex.flash(null));
    }

    // compare cards
    function renderCompare() {
      const box = d3.select("#compare");
      const items = ex.state.pinned.map(n => data.find(d => d.name === n)).filter(Boolean);
      if (!items.length) { box.html(`<div class="empty">Search a college or click a dot to compare up to three schools.</div>`); return; }
      box.html("");
      items.forEach(d => {
        const c = box.append("div").attr("class", "ccard")
          .html(headHTML(d, `<button class="x" aria-label="Remove ${d.name}">×</button>`) + statsHTML(d) + ranksHTML(d));
        c.select(".x").on("click", () => pin(d.name));
      });
    }

    renderBoard();
    renderCompare();

    // theme toggle
    function rethemed() { applyPalette(); charts.forEach(c => c.render(0)); renderBoard(); renderCompare(); }
    d3.select("#theme-toggle").on("click", () => {
      const next = currentTheme() === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("theme", next); } catch (e) {}
      rethemed();
    });
    if (window.matchMedia) {
      const mq = matchMedia("(prefers-color-scheme: dark)");
      const onSys = () => { if (!document.documentElement.getAttribute("data-theme")) rethemed(); };
      mq.addEventListener ? mq.addEventListener("change", onSys) : mq.addListener(onSys);
    }

    // video embed
    const vid = document.getElementById("video");
    const id = (vid.dataset.youtubeId || "").trim();
    vid.innerHTML = id
      ? `<iframe src="https://www.youtube.com/embed/${id}" title="Demo video" allowfullscreen></iframe>`
      : `<div class="placeholder">Demo video coming soon.</div>`;
  });
})();
