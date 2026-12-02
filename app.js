const $ = (s) => document.querySelector(s);
const state = { rows: [], issues: {}, days: 30, service: "all", search: "" };
const COLORS = [
  "#318e69",
  "#5688ca",
  "#d08a42",
  "#8a71bf",
  "#dc6c60",
  "#4d9da1",
  "#7c9a57",
  "#bd718f",
];
const serviceName = (s) =>
  s
    .split("-")
    .map((p) =>
      p === "api" ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1),
    )
    .join(" ");
const compact = (n) =>
  Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
const currency = (n) =>
  "$" + Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
const pct = (n) => `${n.toFixed(2)}%`;
function dateObj(d) {
  return new Date(`${d}T00:00:00Z`);
}
function dayDelta(a, b) {
  return Math.round((dateObj(b) - dateObj(a)) / 86400000);
}
function getBaseRows() {
  return state.rows
    .filter((r) => state.service === "all" || r.service === state.service)
    .filter(
      (r) =>
        !state.search ||
        `${r.service} ${serviceName(r.service).toLowerCase()} ${r.region}`.includes(
          state.search.toLowerCase(),
        ),
    );
}
function periodRows(rows) {
  if (!rows.length) return { current: [], previous: [], from: "", to: "" };
  const allDates = [...new Set(state.rows.map((r) => r.date))].sort();
  let from = $("#date-from").value,
    to = $("#date-to").value;
  if (!from || !to) {
    to = allDates.at(-1);
    from = allDates[Math.max(0, allDates.length - state.days)];
  }
  if (from > to) [from, to] = [to, from];
  const span = Math.max(1, dayDelta(from, to) + 1),
    prevTo = new Date(dateObj(from).getTime() - 86400000)
      .toISOString()
      .slice(0, 10),
    prevFrom = new Date(dateObj(prevTo).getTime() - (span - 1) * 86400000)
      .toISOString()
      .slice(0, 10);
  return {
    current: rows.filter((r) => r.date >= from && r.date <= to),
    previous: rows.filter((r) => r.date >= prevFrom && r.date <= prevTo),
    from,
    to,
    prevFrom,
    prevTo,
  };
}
function total(rows) {
  const requests = rows.reduce((a, r) => a + r.requests, 0),
    errors = rows.reduce((a, r) => a + r.errors, 0),
    cost = rows.reduce((a, r) => a + (r.cost_usd ?? 0), 0),
    lat = rows.filter((r) => r.p95_ms != null),
    latency = lat.length
      ? lat.reduce((a, r) => a + r.p95_ms, 0) / lat.length
      : 0;
  return {
    requests,
    errors,
    cost,
    latency,
    errorRate: requests ? (errors / requests) * 100 : 0,
  };
}
function change(cur, prev, key, lowerGood = false) {
  if (!prev) return { text: "No baseline", cls: "neutral" };
  let c = key === "errorRate" ? cur.errorRate : cur[key],
    p = key === "errorRate" ? prev.errorRate : prev[key];
  if (!p) return { text: "NO BASELINE", cls: "neutral" };
  const d = ((c - p) / p) * 100;
  return {
    text: `${d > 0 ? "↑" : d < 0 ? "↓" : "→"} ${Math.abs(d).toFixed(1)}%`,
    cls: d === 0 ? "neutral" : d < 0 === lowerGood ? "good" : "bad",
  };
}
function setChange(id, a, b, key, lowerGood) {
  const v = change(a, b, key, lowerGood);
  const e = $(id);
  e.textContent = v.text;
  e.className = `trend ${v.cls}`;
}
function aggregate(rows) {
  const out = {};
  for (const r of rows) {
    (out[r.service] ??= []).push(r);
  }
  return Object.entries(out)
    .map(([service, rs]) => {
      const t = total(rs),
        lat = rs
          .filter((r) => r.p95_ms != null)
          .map((r) => r.p95_ms)
          .sort((a, b) => a - b),
        recent = rs.filter(
          (r) =>
            r.date >=
            subtractDays(
              rs.reduce((m, r) => (r.date > m ? r.date : m), ""),
              6,
            ),
        ),
        prior = rs.filter((r) => {
          const last = rs.reduce((m, r) => (r.date > m ? r.date : m), "");
          return (
            r.date < subtractDays(last, 6) && r.date >= subtractDays(last, 13)
          );
        });
      const rt = total(recent),
        pt = total(prior);
      const errorChange =
        new Set(recent.map((r) => r.date)).size === 7 &&
        new Set(prior.map((r) => r.date)).size === 7 &&
        pt.errorRate
          ? ((rt.errorRate - pt.errorRate) / pt.errorRate) * 100
          : 0;
      const top = lat.length ? lat[Math.ceil(lat.length * 0.95) - 1] : null;
      let status = "healthy",
        reason = "Within normal range",
        score = 0;
      if (t.errorRate >= 2 || top >= 1000 || errorChange > 100) {
        status = "degraded";
        score = 3;
        reason =
          t.errorRate >= 2
            ? "Elevated error rate"
            : top >= 1000
              ? "High tail latency"
              : "Error rate rising";
      } else if (t.errorRate >= 1 || top >= 500 || errorChange > 30) {
        status = "watch";
        score = 2;
        reason =
          top >= 500
            ? "Latency above 500 ms"
            : t.errorRate >= 1
              ? "Error rate above 1%"
              : "Errors trending up";
      }
      return {
        service,
        rows: rs,
        requests: t.requests,
        errors: t.errors,
        errorRate: t.errorRate,
        cost: t.cost,
        latency: top,
        avgLatency: t.latency,
        regions: [...new Set(rs.map((r) => r.region))],
        status,
        reason,
        score,
        errorChange,
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score || b.errorRate - a.errorRate || b.cost - a.cost,
    );
}
function subtractDays(d, n) {
  if (!d) return "";
  return new Date(dateObj(d).getTime() - n * 86400000)
    .toISOString()
    .slice(0, 10);
}
function linePath(values, w, h, pad = 4) {
  if (!values.length) return "";
  const max = Math.max(...values, 1),
    min = Math.min(...values, 0),
    span = max - min || 1;
  return values
    .map(
      (v, i) =>
        `${i ? "L" : "M"} ${((i / Math.max(1, values.length - 1)) * (w - 2 * pad) + pad).toFixed(1)} ${(h - pad - ((v - min) / span) * (h - 2 * pad)).toFixed(1)}`,
    )
    .join(" ");
}
function spark(id, values, color) {
  const e = $(id);
  if (!values.length) {
    e.innerHTML = "";
    return;
  }
  const p = linePath(values, 240, 26, 3),
    area = `${p} L 237 26 L 3 26 Z`;
  e.innerHTML = `<svg viewBox="0 0 240 26" preserveAspectRatio="none"><path d="${area}" fill="${color}" opacity=".09"/><path d="${p}" fill="none" stroke="${color}" stroke-width="1.7" vector-effect="non-scaling-stroke"/></svg>`;
}
function renderChart(rows, from, to) {
  const days = [];
  for (let d = from; d && d <= to; d = subtractDays(to, dayDelta(d, to) - 1)) {
    days.push(d);
    if (days.length > 40) break;
  }
  const values = days.map((d) =>
      rows.filter((r) => r.date === d).reduce((a, r) => a + r.requests, 0),
    ),
    err = days.map((d) => {
      const rs = rows.filter((r) => r.date === d),
        t = total(rs);
      return t.errorRate;
    });
  const svg = $("#traffic-chart"),
    W = 900,
    H = 250,
    pad = 6,
    max = Math.max(...values, 1),
    pts = values.map((v, i) => [
      pad + (i * (W - 2 * pad)) / Math.max(1, values.length - 1),
      H - pad - (v / max) * (H - 2 * pad),
    ]);
  const d = pts
      .map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`)
      .join(" "),
    fill = `${d} L ${W - pad},${H} L ${pad},${H} Z`;
  svg.innerHTML = `<defs><linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#48ad80" stop-opacity=".2"/><stop offset="100%" stop-color="#48ad80" stop-opacity="0"/></linearGradient></defs><path d="${fill}" fill="url(#areaFill)"/><path d="${d}" fill="none" stroke="#39a578" stroke-width="2.1" vector-effect="non-scaling-stroke"/>${pts.map((p, i) => (i === pts.length - 1 ? `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="white" stroke="#31966c" stroke-width="2"/>` : "")).join("")}`;
  const formatter = (n) => compact(n);
  $("#y-top").textContent = formatter(max);
  $("#y-mid").textContent = formatter(max / 2);
  const labelIdx = [
    0,
    Math.floor((days.length - 1) / 3),
    Math.floor((2 * (days.length - 1)) / 3),
    days.length - 1,
  ].filter((v, i, a) => v != null && a.indexOf(v) === i);
  $("#chart-labels").innerHTML = labelIdx
    .map((i) => `<span>${days[i]?.slice(5).replace("-", "/")}</span>`)
    .join("");
  $("#chart-range").textContent =
    `${from.slice(5).replace("-", "/")} – ${to.slice(5).replace("-", "/")}`;
}
function signalList(services, rows) {
  const items = [];
  const search = services.find((s) => s.service === "search");
  if (search && search.errorChange > 30)
    items.push({
      tone: "critical",
      icon: "↗",
      title: `Search error rate up ${search.errorChange.toFixed(0)}%`,
      body: `${pct(search.errorRate)} of requests failed in the selected period. Review the recent increase.`,
      service: "search",
    });
  const reports = services.find((s) => s.service === "reports");
  if (reports && reports.latency > 700)
    items.push({
      tone: "warning",
      icon: "◷",
      title: `Reports latency remains high`,
      body: `P95 reached ${Math.round(reports.latency)} ms across the window. Review the eu-west-1 workload.`,
      service: "reports",
    });
  const anomalies = rows.filter((r) =>
    r.quality.includes("negative_cost"),
  ).length;
  if (anomalies)
    items.push({
      tone: "warning",
      icon: "$",
      title: `${anomalies} invalid spend value excluded`,
      body: "A negative daily cost was left out of spend totals to avoid understating costs.",
      service: null,
    });
  if (!rows.length) return [];
  if (!items.length)
    items.push({
      tone: "good",
      icon: "✓",
      title: "No new service signals",
      body: "No additional signals for this selection. See service statuses below.",
      service: null,
    });
  return items.slice(0, 3);
}
function render() {
  syncRangeCaption();
  syncServicePicker();
  const source = periodRows(getBaseRows()),
    rs = source.current,
    prev = source.previous,
    t = total(rs),
    pt =
      source.prevFrom && source.prevFrom >= state.rows[0].date && rs.length
        ? total(prev)
        : null;
  $("#kpi-requests").textContent = compact(t.requests);
  $("#kpi-errors").textContent = t.requests ? pct(t.errorRate) : "—";
  $("#kpi-cost").textContent = rs.some((r) => r.cost_usd != null)
    ? currency(t.cost)
    : "—";
  $("#kpi-latency").textContent = !rs.some((row) => row.p95_ms != null)
    ? "—"
    : `${Math.round(t.latency)} ms`;
  setChange("#requests-change", t, pt, "requests", false);
  setChange("#errors-change", t, pt, "errorRate", true);
  setChange("#cost-change", t, pt, "cost", true);
  setChange("#latency-change", t, pt, "latency", true);
  const byDate = [...new Set(rs.map((r) => r.date))].sort();
  const trends = byDate.map((d) => total(rs.filter((r) => r.date === d)));
  spark(
    "#spark-requests",
    trends.map((x) => x.requests),
    "#3ca678",
  );
  spark(
    "#spark-errors",
    trends.map((x) => x.errorRate),
    "#d87669",
  );
  spark(
    "#spark-cost",
    trends.map((x) => x.cost),
    "#9073c3",
  );
  spark(
    "#spark-latency",
    byDate.map((d) => total(rs.filter((r) => r.date === d)).latency),
    "#d7a04c",
  );
  if (rs.length) renderChart(rs, source.from, source.to);
  else {
    $("#traffic-chart").innerHTML = "";
    $("#chart-labels").innerHTML = "";
    $("#y-top").textContent = "";
    $("#y-mid").textContent = "";
    $("#chart-range").textContent = "No data in this range";
  }
  const services = aggregate(rs);
  $("#service-total").textContent =
    `${services.length} service${services.length === 1 ? "" : "s"}`;
  $("#nav-service-count").textContent = services.length;
  $("#service-table").innerHTML =
    services
      .map(
        (s, i) =>
          `<tr data-service="${s.service}"><td><div class="service-cell"><span class="service-logo" style="background:${COLORS[state.rows.findIndex((r) => r.service === s.service) % COLORS.length]}">${serviceName(s.service).slice(0, 2).toUpperCase()}</span><span><span class="service-name">${serviceName(s.service)}</span><span class="service-region">${s.regions.join(", ")}</span></span></div></td><td><span class="status ${s.status}">${s.status === "healthy" ? "Healthy" : s.status === "watch" ? "Watch" : "Degraded"}</span></td><td class="numeric">${compact(s.requests)}</td><td><div class="bar-cell"><span class="bar-track"><span class="bar-fill ${s.errorRate >= 2 ? "bad" : s.errorRate >= 1 ? "warn" : ""}" style="display:block;width:${Math.min(100, (s.errorRate / 3) * 100)}%"></span></span><span class="bar-number">${pct(s.errorRate)}</span></div></td><td><span class="latency ${s.latency >= 1000 ? "bad" : s.latency >= 500 ? "warn" : ""}">${s.latency == null ? "—" : Math.round(s.latency) + " ms"}</span></td><td class="numeric"><span class="cost">${s.rows.some((r) => r.cost_usd != null) ? currency(s.cost) : "—"}</span></td><td class="row-chevron">›</td></tr>`,
      )
      .join("") ||
    '<tr><td colspan="7" style="padding:26px;text-align:center;color:#95a19a">No records match these filters.</td></tr>';
  $("#table-summary").textContent =
    `Showing ${services.length} service${services.length === 1 ? "" : "s"} · ${rs.length} daily records`;
  const signals = signalList(services, rs);
  $("#signal-count").textContent = signals.filter(
    (x) => x.tone !== "good",
  ).length;
  $("#signals").innerHTML = signals
    .map(
      (x) =>
        `<div class="signal"><span class="signal-mark ${x.tone === "critical" ? "critical" : x.tone === "good" ? "good" : ""}">${x.icon}</span><div><strong>${x.title}</strong><p>${x.body}${x.service ? ` <a href="#services" data-jump-service="${x.service}">View service →</a>` : ""}</p></div></div>`,
    )
    .join("");
  $("#filter-note").hidden = !state.search;
  $("#filter-note").textContent = state.search
    ? `Searching “${state.search}” across service names and regions`
    : "";
  renderQuality();
  $("#updated-at").textContent = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}
function renderQuality() {
  const i = state.issues;
  const chips = [];
  if (i.duplicate_rows) chips.push([i.duplicate_rows, "duplicate removed"]);
  if (i.service_case_variants)
    chips.push([i.service_case_variants, "label normalized"]);
  if (i.missing_latency) chips.push([i.missing_latency, "latency missing"]);
  if (i.negative_costs) chips.push([i.negative_costs, "invalid cost excluded"]);
  $("#quality-items").innerHTML = chips
    .map((x) => `<span class="quality-chip"><b>${x[0]}</b>${x[1]}</span>`)
    .join("");
  $("#quality-summary").textContent =
    `${i.included_rows} usable rows from ${i.source_rows} source records. Invalid values are flagged and handled transparently.`;
  $("#quality-detail").innerHTML =
    `${i.duplicate_rows || 0} exact duplicate row${i.duplicate_rows === 1 ? "" : "s"} removed from calculations. ${i.service_case_variants || 0} service label casing variant${i.service_case_variants === 1 ? "" : "s"} merged into the canonical service. ${i.missing_latency || 0} missing latency value${i.missing_latency === 1 ? "" : "s"} omitted from latency averages. ${i.negative_costs || 0} negative cost value${i.negative_costs === 1 ? "" : "s"} excluded from spend totals; original values remain visible in the source JSON.`;
}
function toast(msg) {
  const e = $("#toast");
  e.textContent = msg;
  e.classList.add("show");
  setTimeout(() => e.classList.remove("show"), 2300);
}
function csv() {
  const rs = periodRows(getBaseRows()).current;
  const cols = [
    "date",
    "service",
    "region",
    "requests",
    "errors",
    "error_rate_pct",
    "p95_ms",
    "cost_usd",
    "data_quality",
  ];
  const lines = [
    cols.join(","),
    ...rs.map((r) =>
      [
        r.date,
        r.service,
        r.region,
        r.requests,
        r.errors,
        (r.requests ? (r.errors / r.requests) * 100 : 0).toFixed(4),
        r.p95_ms ?? "",
        r.cost_usd ?? "",
        r.quality.join("|"),
      ]
        .map((x) => `"${String(x).replaceAll('"', '""')}"`)
        .join(","),
    ),
  ];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([lines.join("\n")], { type: "text/csv" }),
  );
  a.download = "service-usage-filtered.csv";
  a.click();
  URL.revokeObjectURL(a.href);
  toast("Filtered data exported as CSV");
}
async function init() {
  try {
    const res = await fetch("/api/usage");
    if (!res.ok) throw Error("Unable to load usage data");
    const data = await res.json();
    state.rows = data.rows;
    state.issues = data.issues;
    const services = [...new Set(state.rows.map((r) => r.service))].sort();
    buildServiceOptions(services);
    const dates = [...new Set(state.rows.map((r) => r.date))].sort();
    $("#date-from").value ||= dates[0];
    $("#date-to").value ||= dates.at(-1);
    $("#nav-service-count").textContent = services.length;
    render();
  } catch (e) {
    document.querySelector(".content").innerHTML =
      `<div class="panel" style="padding:30px"><h2>Could not load service data</h2><p>${e.message}. Check that the server is running from the project folder.</p></div>`;
  }
}
$("#search").addEventListener("input", (e) => {
  state.search = e.target.value.trim();
  render();
});
$("#date-from").addEventListener("change", () => {
  document
    .querySelectorAll(".date-pill")
    .forEach((x) => x.classList.remove("selected"));
  render();
});
$("#date-to").addEventListener("change", () => {
  document
    .querySelectorAll(".date-pill")
    .forEach((x) => x.classList.remove("selected"));
  render();
});
document.querySelectorAll(".date-pill").forEach((b) =>
  b.addEventListener("click", () => {
    state.days = Number(b.dataset.days);
    document
      .querySelectorAll(".date-pill")
      .forEach((x) => x.classList.toggle("selected", x === b));
    const ds = [...new Set(state.rows.map((r) => r.date))].sort();
    $("#date-to").value = ds.at(-1);
    $("#date-from").value = ds[Math.max(0, ds.length - state.days)];
    render();
  }),
);
$("#refresh").addEventListener("click", () => {
  const b = $("#refresh");
  b.style.transform = "rotate(360deg)";
  setTimeout(() => (b.style.transform = ""), 350);
  init();
  toast("Usage data refreshed");
});
$("#export").addEventListener("click", csv);
$("#service-table").addEventListener("click", (e) => {
  const row = e.target.closest("tr[data-service]");
  if (!row) return;
  state.service = row.dataset.service;
  render();
  toast(`Showing ${serviceName(state.service)}`);
});
$("#quality-toggle").addEventListener("click", () => {
  const d = $("#quality-detail"),
    open = d.hidden;
  d.hidden = !open;
  $("#quality-toggle").setAttribute("aria-expanded", String(open));
  $("#quality-toggle").innerHTML =
    `${open ? "Hide" : "Details"} <span>${open ? "⌃" : "⌄"}</span>`;
});
document.addEventListener("click", (e) => {
  const link = e.target.closest("[data-jump-service]");
  if (link) {
    e.preventDefault();
    state.service = link.dataset.jumpService;
    render();
    document.querySelector("#services").scrollIntoView({ behavior: "smooth" });
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    $("#search").focus();
  }
  if (
    e.key === "Escape" &&
    !e.defaultPrevented &&
    !document.getElementById("calendar").open
  ) {
    $("#search").value = "";
    state.search = "";
    render();
  }
});
init();

function buildServiceOptions(services) {
  const field = document.getElementById("service-options");
  field.querySelectorAll("label").forEach((label) => label.remove());
  for (const value of ["all", ...services]) {
    const option = document.createElement("label");
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "service";
    radio.value = value;
    const caption = document.createElement("span");
    caption.textContent = value === "all" ? "All services" : serviceName(value);
    radio.setAttribute("aria-label", caption.textContent);
    option.append(radio, caption);
    field.append(option);
  }
}

function syncServicePicker() {
  const caption =
    state.service === "all" ? "All services" : serviceName(state.service);
  document.getElementById("service-caption").textContent = caption;
  document
    .querySelector("#service-picker summary")
    .setAttribute("aria-label", "Service filter: " + caption);
  for (const radio of document.querySelectorAll("#service-options input")) {
    radio.checked = radio.value === state.service;
  }
}

const picker = document.getElementById("service-picker");
function closeServicePicker() {
  picker.open = false;
  picker.querySelector("summary").focus();
}
picker.addEventListener("change", (event) => {
  state.service = event.target.value;
  render();
});
let navigatingOptions = false;
picker.addEventListener("click", (event) => {
  if (event.target.matches("input") && !navigatingOptions) closeServicePicker();
});
picker.addEventListener("keydown", (event) => {
  if (event.key.startsWith("Arrow") && event.target.matches("input")) {
    navigatingOptions = true;
    setTimeout(() => {
      navigatingOptions = false;
    }, 0);
  }
  if (event.key === "Escape" && picker.open) {
    event.preventDefault();
    closeServicePicker();
  }
  if (event.key === "Enter" && event.target.matches("input")) {
    event.preventDefault();
    closeServicePicker();
  }
  if (event.key === "ArrowDown" && event.target.matches("summary")) {
    event.preventDefault();
    picker.open = true;
    picker.querySelector("input:checked")?.focus();
  }
});
document.addEventListener("pointerdown", (event) => {
  if (!picker.contains(event.target)) picker.open = false;
});
picker.addEventListener("focusout", (event) => {
  if (event.relatedTarget && !picker.contains(event.relatedTarget))
    picker.open = false;
});
