// From the repository root, use Node.js 20+:
// npm install --no-save --package-lock=false jsdom@26.1.0
// node --test _tests/planner.test.cjs
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");

const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");
const scheduled = [10622, 10624, 10747, 12177, 13420, 13421, 13512, 14011, 14024, 15557, 15881];
const all = [...scheduled, 10626].sort((a, b) => a - b);

function openPlanner(t, legacy, current) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (error) => errors.push(error.message));
  const dom = new JSDOM(html, {
    url: "https://example.org/",
    runScripts: "dangerously",
    virtualConsole,
    beforeParse(window) {
      window.confirm = () => true;
      if (legacy) window.localStorage.setItem("msaib.public.27.v1", JSON.stringify(legacy));
      if (current) window.localStorage.setItem("msaib.public.27.v2", current);
    },
  });
  const { window } = dom;
  t.after(() => {
    window.close();
    assert.deepEqual(errors, [], "Unexpected page script error");
  });
  const find = (selector) => {
    const el = window.document.querySelector(selector);
    assert.ok(el, "Missing " + selector);
    return el;
  };
  const list = (selector) => Array.from(window.document.querySelectorAll(selector));
  // Rendering replaces the buttons. Query the current node before each action.
  const card = (crn, grid = "#desktopPlan") => find(grid + ' button.lesson[data-crn="' + crn + '"]');
  const check = (crn) => find('#options input[value="' + crn + '"]');
  const selected = (crn, state, locked) => {
    for (const grid of crn === 10626 ? ["#flexible"] : ["#desktopPlan", "#mobilePlan"]) {
      assert.equal(card(crn, grid).getAttribute("aria-pressed"), String(state), grid + " " + crn);
      if (locked !== undefined) assert.equal(card(crn, grid).disabled, locked, grid + " lock " + crn);
    }
    assert.equal(check(crn).checked, state, "Comparison checkbox " + crn);
    if (locked !== undefined) assert.equal(check(crn).disabled, locked, "Checkbox lock " + crn);
  };
  function setRegistered() {
    card(13421).click();
    card(13420).click();
    window.setBase();
  }
  return { window, find, list, card, check, selected, setRegistered };
}

test("desktop, mobile, unscheduled project and course comparison cover the same 12 sections", (t) => {
  const { list, selected, card, check } = openPlanner(t);
  for (const grid of ["#desktopPlan", "#mobilePlan"]) {
    const crns = list(grid + " button.lesson")
      .map((b) => Number(b.dataset.crn))
      .sort((a, b) => a - b);
    assert.deepEqual(crns, scheduled);
  }
  assert.equal(list("#flexible button.lesson").length, 1);
  assert.deepEqual(
    list("#options input")
      .map((c) => Number(c.value))
      .sort((a, b) => a - b),
    all,
  );
  assert.equal(list("#lib section").length, 13);
  for (const id of [13420, 13421, 13512]) assert.match(check(id).closest("label").textContent, /AI Core/);
  assert.match(check(14011).closest("label").textContent, /Business Core/);
  assert.match(check(10626).closest("label").textContent, /Electives/);
  assert.equal(new Set(list("#lib a[href$='.pdf']").map((a) => a.href)).size, 13);
  for (const crn of all) selected(crn, false);
  check(10626).click();
  selected(10626, true);
  card(10626, "#flexible").click();
  selected(10626, false);
});

test("untouched plan B inherits the registered classes and re-locking restores the original section", (t) => {
  const { find, card, selected, setRegistered } = openPlanner(t);
  setRegistered();
  find("#bBtn").click();
  selected(13421, true, true);
  selected(13420, true, true);
  selected(13512, false, true);
  card(13512).click();
  selected(13420, true, true);
  find("#lockBtn").click();
  selected(13512, false, false);
  card(13512).click();
  selected(13512, true);
  selected(13420, false);
  find("#lockBtn").click();
  selected(13420, true, true);
  selected(13512, false, true);
});

test("plan A and plan B keep their own electives across repeated switches", (t) => {
  const { find, card, selected, setRegistered } = openPlanner(t);
  setRegistered();
  card(15881).click();
  find("#bBtn").click();
  selected(15881, false);
  card(14011, "#mobilePlan").click();
  find("#aBtn").click();
  selected(15881, true);
  selected(14011, false);
  find("#bBtn").click();
  selected(15881, false);
  selected(14011, true);
  selected(13421, true, true);
});

test("keep clashing electives, flag both conflicts and clear both warnings on removal", (t) => {
  const { find, list, card, check, selected, setRegistered } = openPlanner(t);
  setRegistered();
  card(15881).click();
  check(12177).click();
  selected(15881, true);
  selected(12177, true);
  const warning = find("#summary").textContent;
  assert.equal(find("#summary").classList.contains("bad"), true);
  assert.match(warning, /撞堂/);
  assert.match(warning, /超過[^。]*11\s*CU/i);
  assert.equal(list("#desktopPlan td.clash").length, 1);
  assert.equal(list("#mobilePlan td.clash").length, 1);
  card(12177).click();
  selected(15881, true);
  assert.equal(list("td.clash").length, 0);
  assert.equal(find("#summary").classList.contains("bad"), false);
  assert.doesNotMatch(find("#summary").textContent, /超過[^。]*11\s*CU/i);
});

test("v1 array indexes restore the correct CRNs and pending IS6924 does not inflate confirmed credit", (t) => {
  const { selected, find } = openPlanner(t, {
    plans: [[0, 1, 12], []],
    activePlan: 0,
    enrolled: [0, 1],
  });
  selected(13421, true, true);
  selected(13420, true, true);
  selected(15881, true, false);
  assert.match(find("#road").textContent, /18\s*\/\s*30/);
  assert.match(find("#road").textContent, /IS6924/);
  find("#bBtn").click();
  selected(13421, true, true);
  selected(13420, true, true);
  selected(15881, false);
});

test("custom prior credits and both plans survive reloading without counting surplus core twice", (t) => {
  const p = openPlanner(t);
  p.setRegistered();
  const prior = p.find("#creditFields select[name=business]");
  prior.value = "9";
  prior.dispatchEvent(new p.window.Event("change", { bubbles: true }));
  p.card(14011).click();
  assert.match(p.find("#road").textContent, /21\s*\/\s*30/);
  assert.match(p.find("#summary").textContent, /多出/);
  p.find("#bBtn").click();
  p.check(12177).click();
  const q = openPlanner(t, null, p.window.localStorage.getItem("msaib.public.27.v2"));
  assert.equal(q.find("#creditFields select[name=business]").value, "9");
  assert.match(q.find("#road").textContent, /24\s*\/\s*30/);
  q.selected(12177, true);
  q.find("#aBtn").click();
  q.selected(14011, true);
  q.selected(12177, false);
});

test("changing the baseline leaves a customized plan intact", (t) => {
  const p = openPlanner(t);
  p.setRegistered();
  p.check(12177).click();
  p.find("#bBtn").click();
  p.check(14011).click();
  p.window.setBase();
  p.find("#aBtn").click();
  p.selected(12177, true, false);
  p.selected(14011, false, true);
  assert.match(p.find("#changes").textContent, /試移除/);
});

test("damaged saved data is not overwritten on load or selection", (t) => {
  const p = openPlanner(t, null, "invalid");
  p.card(13421).click();
  assert.equal(p.window.localStorage.getItem("msaib.public.27.v2"), "invalid");
  assert.match(p.find("#saveState").textContent, /唔會覆寫/);
});

test("CSV counts only the proposed section after a swap", (t) => {
  const { window, find, card, setRegistered } = openPlanner(t);
  setRegistered();
  find("#lockBtn").click();
  card(13512).click();
  const [header, ...data] = window.planRows();
  const credits = header.indexOf("計入方案 CU");
  const crn = header.indexOf("CRN");
  assert.ok(credits >= 0 && crn >= 0, "Missing CSV header");
  assert.equal(
    data.reduce((sum, row) => sum + Number(row[credits]), 0),
    6,
  );
  const bySection = new Map(data.map((row) => [Number(row[crn]), Number(row[credits])]));
  assert.equal(bySection.get(13420), 0);
  assert.equal(bySection.get(13512), 3);
  assert.equal(bySection.get(13421), 3);
});
