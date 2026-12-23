"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(new URL("../site/app.js", `file://${__filename}`), "utf8");

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.style = {};
    this.dataset = {};
    this.className = "";
    this.textContent = "";
    this.value = "";
    this._innerHTML = "";
  }

  set innerHTML(value) {
    this._innerHTML = value;
    if (value === "") {
      this.children = [];
      if (this.tagName === "select") this.value = "";
    }
  }

  get innerHTML() {
    return this._innerHTML;
  }

  get options() {
    return this.children;
  }

  appendChild(child) {
    this.children.push(child);
    if (this.tagName === "select" && child.tagName === "option" && !this.value) {
      this.value = child.value;
    }
    return child;
  }

  addEventListener() {}

  querySelector() {
    return new FakeElement("div");
  }
}

function loadApp() {
  const elements = new Map();
  const selectors = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) {
        elements.set(id, new FakeElement(id === "period-select" ? "select" : "div"));
      }
      return elements.get(id);
    },
    createElement(tagName) {
      return new FakeElement(tagName);
    },
    querySelector(selector) {
      if (!selectors.has(selector)) selectors.set(selector, new FakeElement("div"));
      return selectors.get(selector);
    },
    querySelectorAll() {
      return [];
    },
    addEventListener() {},
  };
  const context = {
    console,
    document,
    window: { devicePixelRatio: 1 },
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  return { context, document, elements };
}

test("mixed reports explain that TripUpdates completes API data", () => {
  const { context, elements } = loadApp();
  const index = {
    data_source: "mixed",
    trip_updates_only: { active: false },
    cross_check: {},
  };

  vm.runInContext(`renderSourceBanner(${JSON.stringify(index)})`, context);

  assert.equal(elements.get("source-badge").textContent, "API SNCF + GTFS-RT");
  assert.match(elements.get("source-message").textContent, /complétées par GTFS-RT/);
});

test("period selection defaults to the latest measured report", () => {
  const { context, document } = loadApp();
  const reports = [
    { url: "reports/daily-2026-12-21.json", start: "2026-12-21", summary: { measured: 6, punctuality_rate: 100 } },
    { url: "reports/daily-2026-12-22.json", start: "2026-12-22", summary: { measured: 13, punctuality_rate: 92.3 } },
    { url: "reports/daily-2026-12-23.json", start: "2026-12-23", summary: { measured: 0, punctuality_rate: null } },
  ];
  context.reportFixtures = reports;
  vm.runInContext(`
    state.period = "daily";
    state.index = { periods: [{ type: "daily", reports: reportFixtures }] };
    state.series = { days: [] };
    loadReport = (ref) => { globalThis.loadedReport = ref.url; };
    fillPeriodSelect();
  `, context);

  assert.equal(context.loadedReport, "reports/daily-2026-12-22.json");
  assert.equal(document.getElementById("period-select").value, "reports/daily-2026-12-22.json");
});

test("JSON fetches revalidate cached reports", async () => {
  const { context } = loadApp();
  let requestOptions;
  context.fetch = async (url, options) => {
    requestOptions = options;
    return { ok: true, json: async () => ({}) };
  };

  await context.fetchJson("index.json");

  assert.equal(requestOptions?.cache, "no-cache");
});

test("train data is rendered as text rather than HTML", () => {
  const { context, document } = loadApp();
  const train = {
    train_number: "<img src=x onerror=alert(1)>",
    line_code: "K22",
    line_name: "K22",
    origin_station: "Rouen Rive Droite",
    direction: "Paris Saint-Lazare",
    scheduled_departure: null,
    actual_departure: null,
    scheduled_arrival: null,
    actual_arrival: null,
    trip_update_delay_seconds: null,
    delay_minutes: null,
    delay_cross_check_difference_seconds: null,
    delay_cross_check_agrees: null,
    data_source: "sncf_api",
    status: "scheduled",
  };

  vm.runInContext(`renderTrains(${JSON.stringify([train])})`, context);

  const tbody = document.querySelector("#trains-table tbody");
  const firstCell = tbody.children[0].children[0];
  assert.equal(firstCell.textContent, train.train_number);
  assert.equal(firstCell.innerHTML, "");
});
