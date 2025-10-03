(() => {
  const canvas = document.getElementById("graph");
  const ctx = canvas.getContext("2d");

  const nodesEl = document.getElementById("nodes");
  const densityEl = document.getElementById("density");
  const modeEl = document.getElementById("mode");
  const sourceEl = document.getElementById("source");
  const targetEl = document.getElementById("target");
  const speedEl = document.getElementById("speed");

  const nodesVal = document.getElementById("nodesVal");
  const densityVal = document.getElementById("densityVal");
  const statsEl = document.getElementById("stats");

  let nodes = [];
  let edges = [];
  let adj = [];

  let steps = [];
  let stepIndex = 0;
  let timer = null;
  let running = false;

  const state = {
    visited: new Set(),
    relaxed: new Set(),
    selected: new Set(),
    distances: new Map(),
    totalWeight: 0,
    solved: false,
    mode: "path"
  };

  function edgeKey(a, b) {
    return a < b ? `${a}-${b}` : `${b}-${a}`;
  }

  function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function populateNodeSelectors(count) {
    const options = Array.from({ length: count }, (_, i) => `<option value="${i}">N${i}</option>`).join("");
    sourceEl.innerHTML = options;
    targetEl.innerHTML = options;
    sourceEl.value = "0";
    targetEl.value = String(Math.max(1, count - 1));
  }

  function generateGraph() {
    const n = Number(nodesEl.value);
    const density = Number(densityEl.value) / 100;

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const radius = Math.min(canvas.width, canvas.height) * 0.38;

    nodes = Array.from({ length: n }, (_, i) => {
      const angle = (i / n) * Math.PI * 2 + Math.random() * 0.12;
      const r = radius * (0.72 + Math.random() * 0.28);
      return {
        id: i,
        x: cx + Math.cos(angle) * r,
        y: cy + Math.sin(angle) * r
      };
    });

    const map = new Map();

    function addEdge(a, b, w) {
      const k = edgeKey(a, b);
      if (map.has(k)) return;
      map.set(k, { a, b, w });
    }

    for (let i = 0; i < n - 1; i++) {
      addEdge(i, i + 1, randInt(1, 16));
    }

    for (let i = 0; i < n; i++) {
      for (let j = i + 2; j < n; j++) {
        if (Math.random() < density) addEdge(i, j, randInt(1, 16));
      }
    }

    edges = [...map.values()];
    adj = Array.from({ length: n }, () => []);
    for (const e of edges) {
      adj[e.a].push({ to: e.b, w: e.w });
      adj[e.b].push({ to: e.a, w: e.w });
    }

    populateNodeSelectors(n);
    resetSolverState();
    render();
  }

  function resetSolverState() {
    steps = [];
    stepIndex = 0;
    state.visited.clear();
    state.relaxed.clear();
    state.selected.clear();
    state.distances.clear();
    state.totalWeight = 0;
    state.solved = false;
    state.mode = modeEl.value;
    running = false;
    if (timer) clearInterval(timer);
    timer = null;
    document.getElementById("toggle").textContent = "Run";
  }

  function buildPathSteps() {
    resetSolverState();
    state.mode = "path";

    const n = nodes.length;
    const src = Number(sourceEl.value);
    const tgt = Number(targetEl.value);

    const dist = Array(n).fill(Infinity);
    const prev = Array(n).fill(-1);
    const visited = new Set();

    dist[src] = 0;

    while (visited.size < n) {
      let best = -1;
      let bestDist = Infinity;
      for (let i = 0; i < n; i++) {
        if (!visited.has(i) && dist[i] < bestDist) {
          bestDist = dist[i];
          best = i;
        }
      }

      if (best === -1) break;
      visited.add(best);
      steps.push({ type: "visit", node: best, dist: dist[best] });

      if (best === tgt) break;

      for (const { to, w } of adj[best]) {
        steps.push({ type: "relax", a: best, b: to, w, updated: false });
        if (visited.has(to)) continue;
        const alt = dist[best] + w;
        if (alt < dist[to]) {
          dist[to] = alt;
          prev[to] = best;
          steps[steps.length - 1].updated = true;
          steps.push({ type: "dist", node: to, dist: alt });
        }
      }
    }

    if (dist[tgt] < Infinity) {
      const pathNodes = [];
      let cur = tgt;
      while (cur !== -1) {
        pathNodes.push(cur);
        cur = prev[cur];
      }
      pathNodes.reverse();

      let total = 0;
      for (let i = 0; i < pathNodes.length - 1; i++) {
        const a = pathNodes[i];
        const b = pathNodes[i + 1];
        const e = edges.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
        total += e ? e.w : 0;
      }

      steps.push({ type: "finalPath", path: pathNodes, total });
    }
  }

  function buildMstSteps() {
    resetSolverState();
    state.mode = "mst";

    const n = nodes.length;
    const start = Number(sourceEl.value);

    const inMst = new Set([start]);
    steps.push({ type: "visit", node: start, dist: 0 });

    while (inMst.size < n) {
      let best = null;

      for (const e of edges) {
        const aIn = inMst.has(e.a);
        const bIn = inMst.has(e.b);
        if (aIn === bIn) continue;
        if (!best || e.w < best.w) best = e;
      }

      if (!best) break;

      const next = inMst.has(best.a) ? best.b : best.a;
      inMst.add(next);

      steps.push({ type: "relax", a: best.a, b: best.b, w: best.w, updated: true });
      steps.push({ type: "visit", node: next, dist: best.w });
      steps.push({ type: "mstEdge", a: best.a, b: best.b, w: best.w });
    }
  }

  function applyStep(s) {
    if (!s) return;
    if (s.type === "visit") {
      state.visited.add(s.node);
      state.distances.set(s.node, s.dist);
      return;
    }
    if (s.type === "relax") {
      if (s.updated) state.relaxed.add(edgeKey(s.a, s.b));
      return;
    }
    if (s.type === "dist") {
      state.distances.set(s.node, s.dist);
      return;
    }
    if (s.type === "mstEdge") {
      state.selected.add(edgeKey(s.a, s.b));
      state.totalWeight += s.w;
      return;
    }
    if (s.type === "finalPath") {
      state.selected.clear();
      for (let i = 0; i < s.path.length - 1; i++) {
        state.selected.add(edgeKey(s.path[i], s.path[i + 1]));
      }
      state.totalWeight = s.total;
      state.solved = true;
    }
  }

  function stepOne() {
    if (stepIndex >= steps.length) {
      running = false;
      if (timer) clearInterval(timer);
      timer = null;
      document.getElementById("toggle").textContent = "Run";
      state.solved = true;
      render();
      return;
    }
    applyStep(steps[stepIndex]);
    stepIndex += 1;
    if (stepIndex >= steps.length) state.solved = true;
    render();
  }

  function startRun() {
    if (timer) clearInterval(timer);
    timer = setInterval(stepOne, Math.max(20, 1000 / Number(speedEl.value)));
  }

  function solve() {
    if (modeEl.value === "path") buildPathSteps();
    else buildMstSteps();
    render();
  }

  function stat(name, value) {
    return `<div class="stat"><span>${name}</span><strong>${value}</strong></div>`;
  }

  function renderStats() {
    const src = sourceEl.value;
    const tgt = targetEl.value;
    const selectedEdges = state.selected.size;
    const distTarget = state.distances.get(Number(tgt));

    statsEl.innerHTML = [
      stat("Mode", state.mode === "path" ? "Shortest Path" : "MST"),
      stat("Visited", state.visited.size),
      stat("Edges", edges.length),
      stat("Selected edges", selectedEdges),
      stat("Source", `N${src}`),
      stat("Target", state.mode === "path" ? `N${tgt}` : "-"),
      stat("Path dist", state.mode === "path" && Number.isFinite(distTarget) ? distTarget : "-"),
      stat("Total weight", state.totalWeight.toFixed(0))
    ].join("");
  }

  function render() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const e of edges) {
      const a = nodes[e.a];
      const b = nodes[e.b];
      const k = edgeKey(e.a, e.b);

      let color = "rgba(125, 155, 190, 0.28)";
      let width = 1.5;
      if (state.relaxed.has(k)) {
        color = "rgba(120, 210, 255, 0.65)";
        width = 2;
      }
      if (state.selected.has(k)) {
        color = "rgba(110, 240, 190, 0.92)";
        width = 4;
      }

      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ctx.fillStyle = "rgba(170, 190, 215, 0.9)";
      ctx.font = "11px ui-sans-serif";
      ctx.fillText(String(e.w), mx + 2, my - 2);
    }

    const src = Number(sourceEl.value);
    const tgt = Number(targetEl.value);

    for (const n of nodes) {
      let fill = "#88a8ca";
      if (state.visited.has(n.id)) fill = "#7cc7ff";
      if (n.id === src) fill = "#ffd776";
      if (modeEl.value === "path" && n.id === tgt) fill = "#ff8ec4";

      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(n.x, n.y, 18, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#06111d";
      ctx.font = "12px ui-sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`N${n.id}`, n.x, n.y + 4);
      ctx.textAlign = "left";

      const d = state.distances.get(n.id);
      if (Number.isFinite(d)) {
        ctx.fillStyle = "#9fb8d8";
        ctx.fillText(String(Math.round(d)), n.x - 9, n.y + 32);
      }
    }

    renderStats();
  }

  function updateLabels() {
    nodesVal.textContent = `${nodesEl.value}`;
    densityVal.textContent = `${densityEl.value}%`;
  }

  document.getElementById("regen").addEventListener("click", () => {
    updateLabels();
    generateGraph();
  });

  document.getElementById("solve").addEventListener("click", solve);

  document.getElementById("step").addEventListener("click", () => {
    if (!steps.length) solve();
    stepOne();
  });

  document.getElementById("toggle").addEventListener("click", (e) => {
    if (!steps.length) solve();
    running = !running;
    e.target.textContent = running ? "Pause" : "Run";
    if (running) startRun();
    else if (timer) {
      clearInterval(timer);
      timer = null;
    }
  });

  modeEl.addEventListener("change", () => {
    targetEl.disabled = modeEl.value !== "path";
    solve();
  });

  sourceEl.addEventListener("change", solve);
  targetEl.addEventListener("change", solve);

  updateLabels();
  generateGraph();
  solve();
})();
