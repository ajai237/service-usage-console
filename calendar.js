const rangeDialog = document.getElementById("calendar");
const rangeTrigger = document.getElementById("range-trigger");
const startInput = document.getElementById("date-from");
const endInput = document.getElementById("date-to");
const formatDate = (iso, options) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
    timeZone: "UTC",
    ...options,
  });
const shortDate = (iso) => formatDate(iso, { month: "short", day: "numeric" });
let draft, edge, month, earliest, latest;

function syncRangeCaption() {
  if (!startInput.value || !endInput.value) return;
  const caption =
    shortDate(startInput.value) + " – " + shortDate(endInput.value);
  document.getElementById("range-caption").textContent = caption;
  rangeTrigger.setAttribute(
    "aria-label",
    "Choose reporting period, " + caption,
  );
}

function shiftMonth(step) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + step);
  return date.toISOString().slice(0, 7);
}

function drawMonth() {
  for (const button of rangeDialog.querySelectorAll("[data-edge]")) {
    button.setAttribute("aria-pressed", button.dataset.edge === edge);
    button.querySelector("strong").textContent = shortDate(
      draft[button.dataset.edge],
    );
  }
  const first = month + "-01";
  document.getElementById("calendar-month").textContent = formatDate(first, {
    month: "long",
    year: "numeric",
  });
  document.getElementById("month-prev").disabled =
    month <= earliest.slice(0, 7);
  document.getElementById("month-next").disabled = month >= latest.slice(0, 7);
  const grid = document.getElementById("calendar-days");
  grid.replaceChildren();
  const date = new Date(first + "T00:00:00Z");
  while (date.toISOString().startsWith(month)) {
    const iso = date.toISOString().slice(0, 10);
    const button = document.createElement("button");
    button.textContent = date.getUTCDate();
    button.dataset.date = iso;
    button.setAttribute(
      "aria-label",
      formatDate(iso, { month: "long", day: "numeric", year: "numeric" }),
    );
    button.setAttribute("aria-pressed", iso === draft[edge]);
    button.disabled =
      iso < earliest || iso > latest || (edge === "end" && iso < draft.start);
    if (iso === first)
      button.style.gridColumnStart = ((date.getUTCDay() + 6) % 7) + 1;
    if (iso >= draft.start && iso <= draft.end)
      button.classList.add("in-range");
    if (iso === draft.start || iso === draft.end)
      button.classList.add("endpoint");
    grid.append(button);
    date.setUTCDate(date.getUTCDate() + 1);
  }
  const days = 1 + (Date.parse(draft.end) - Date.parse(draft.start)) / 86400000;
  document.getElementById("range-count").textContent =
    days + (days === 1 ? " day selected" : " days selected");
}

rangeTrigger.addEventListener("click", () => {
  if (!startInput.value) return;
  const dates = state.rows.map((row) => row.date).sort();
  earliest = dates[0];
  latest = dates.at(-1);
  draft = { start: startInput.value, end: endInput.value };
  edge = "start";
  month = draft.start.slice(0, 7);
  drawMonth();
  rangeDialog.showModal();
  rangeDialog.querySelector('[data-edge="start"]').focus();
});
rangeDialog.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.id === "calendar-close") return rangeDialog.close();
  if (button.id === "range-apply") {
    startInput.value = draft.start;
    endInput.value = draft.end;
    startInput.dispatchEvent(new Event("change"));
    rangeDialog.close();
    return;
  }
  if (button.dataset.edge) {
    edge = button.dataset.edge;
    month = draft[edge].slice(0, 7);
  } else if (button.dataset.date) {
    draft[edge] = button.dataset.date;
    if (draft.end < draft.start) draft.end = draft.start;
    edge = "end";
  } else if (button.id === "month-prev" || button.id === "month-next") {
    month = shiftMonth(button.id === "month-prev" ? -1 : 1);
  }
  drawMonth();
  if (button.dataset.date) {
    rangeDialog
      .querySelector('[data-date="' + button.dataset.date + '"]')
      .focus();
  }
});
rangeDialog.addEventListener("close", () => rangeTrigger.focus());
