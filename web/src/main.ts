import "@fontsource/kanit/400.css";
import "@fontsource/kanit/500.css";
import "@fontsource/kanit/600.css";
import "@fontsource-variable/noto-sans-thai";
import "./style.css";

import { t, setLang, getLang, fmtNum, fmtRate, fmtDate, fmtRange, type Lang, type Key } from "./i18n";
import {
  loadMeta, setDataBase, loadDoc, loadDef, districtDoc, Calendar, dayPeriod, weekPeriod, summarize, weeklySeries, parseISO, iso,
  type Meta, type Doc, type Period, type Summary, type WeekPoint, type Named, type Basis, type Top, type GuideLink,
} from "./data";
import {
  el, renderBars, renderNote, renderWeekly, renderDaily, renderTable, renderSpark, renderCum, renderMap, loadGeo, loadProvGeo, hideTip,
  type BarRow, type SparkPt, type DayPoint,
} from "./charts";
import { buildXlsx, download, exportPng, captureNode, type Cell } from "./exporters";
import { fillDefDialog, setDefLoading } from "./defview";
import { initQuick, type QuickPatch } from "./quick";
import { getSession, login, logout, loginAvailable, type Session } from "./auth";

type View = "daily" | "weekly";
type Unit = "n" | "r";      // n = จำนวนผู้ป่วย, r = อัตราป่วยต่อแสนประชากร
interface State {
  view: View; day: number; week: number; group: string; disease: string;
  /** พื้นที่: เขตสุขภาพ (1–13) > จังหวัด > อำเภอ ; ค่าว่าง = ทั้งหมด */
  region: string; prov: string; amp: string;
  basis: Basis; unit: Unit; metric: Metric;
  /** กราฟแนวโน้ม: w = เส้นรายสัปดาห์, d = แท่งรายวัน (เส้นโค้งการระบาด) */
  curve: Curve;
}
type Curve = "w" | "d";
/** จำนวนวันในเส้นโค้งการระบาด */
const CURVE_DAYS = 60;
type Metric = "c" | "d";    // c = ผู้ป่วย, d = ผู้เสียชีวิต (ใช้กับกราฟกลุ่มอายุ 10 อันดับ แนวโน้ม และแผนที่)

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const app = $("app");
const name = (n: Named) => (getLang() === "th" ? n.th : n.en);

let meta: Meta;
let cal: Calendar;
let st: State;
let current: { doc: Doc; pdoc: Doc; th: Doc; period: Period; sum: Summary; weeks: WeekPoint[]; dweeks: WeekPoint[] } | null = null;
let renderToken = 0;
let session: Session | null = null;   // เข้าสู่ระบบแล้ว = ใช้ data-full/ (ข้อมูลครบ)
let notReported = "";      // รหัส 506 ที่ลิงก์มาแต่ปีนี้ไม่มีผู้ป่วย

// ---------------------------------------------------------------- URL state
function readState(): State {
  const q = new URLSearchParams(location.search);
  // ค่าเริ่มต้นภาษาไทย ; ?lang=en เปิดเป็นภาษาอังกฤษ
  setLang((q.get("lang") === "en" ? "en" : "th") as Lang);
  const view: View = q.get("view") === "weekly" ? "weekly" : "daily";
  let day = cal.lastIdx;
  const qd = q.get("date");
  if (qd && /^\d{4}-\d{2}-\d{2}$/.test(qd)) {
    const i = cal.dayIdx(parseISO(qd));
    if (i >= 0 && i <= cal.lastIdx) day = i;
  }
  let week = cal.lastFullWeek;
  const qw = Number(q.get("week"));
  if (Number.isInteger(qw) && qw >= 1 && qw <= cal.lastWeek) week = qw;
  const group = meta.groups.some((g) => g.id === q.get("group")) ? q.get("group")! : "";
  let disease = meta.diseases.some((d) => d.id === q.get("disease")) ? q.get("disease")! : "";
  if (disease && group && meta.diseases.find((d) => d.id === disease)!.g !== group) disease = "";
  const prov = meta.provinces.some((p) => p.c === q.get("prov")) ? q.get("prov")! : "";
  const qa = q.get("amp") || "";
  // ปกปิดค่าน้อย = ไม่มีข้อมูลรายอำเภอ (xa/tt) จึงเลือกอำเภอไม่ได้
  const amp = meta.min_cell <= 1 && meta.amp_data !== false && prov && qa.startsWith(prov) && meta.districts[qa] ? qa : "";
  const qr = q.get("region") || "";
  const region = prov ? String(regionOf(prov)) : meta.provinces.some((p) => String(p.r) === qr) ? qr : "";
  // นับตามวันเริ่มป่วย (ค่าเริ่มต้น) หรือวันที่รักษา ; แสดงเป็นจำนวน (ค่าเริ่มต้น) หรืออัตราป่วย
  const want: Basis = q.get("basis") === "treat" ? "t" : q.get("basis") === "report" ? "r" : "o";
  const basis: Basis = meta.bases.includes(want) ? want : meta.bases[0] ?? "o";
  const unit: Unit = q.get("unit") === "rate" && hasPop() ? "r" : "n";
  const metric: Metric = q.get("metric") === "deaths" ? "d" : "c";
  const curve: Curve = q.get("curve") === "daily" ? "d" : "w";
  // ลิงก์จาก ddscode.pages.dev: ?code506=15 -> เลือกโรครหัสนั้น
  const c506 = (q.get("code506") || "").replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  if (c506 && !q.get("disease")) {
    const d = meta.diseases.find((x) => x.code === c506);
    if (d) {
      disease = d.id;
      if (group && d.g !== group) return { view, day, week, group: "", disease, region, prov, amp, basis, unit, metric, curve };
    } else {
      notReported = c506;
    }
  }
  return { view, day, week, group, disease, region, prov, amp, basis, unit, metric, curve };
}

function writeState() {
  const q = new URLSearchParams();
  q.set("view", st.view);
  q.set("lang", getLang());
  if (st.view === "daily") q.set("date", iso(cal.dayDate(st.day)));
  else q.set("week", String(st.week));
  if (st.group) q.set("group", st.group);
  if (st.disease) q.set("disease", st.disease);
  if (st.region) q.set("region", st.region);
  if (st.prov) q.set("prov", st.prov);
  if (st.amp) q.set("amp", st.amp);
  q.set("basis", basisKey());
  if (st.unit === "r") q.set("unit", "rate");
  if (st.metric === "d") q.set("metric", "deaths");
  if (st.curve === "d") q.set("curve", "daily");
  history.replaceState(null, "", `${location.pathname}?${q}`);
}

// ---------------------------------------------------------------- อัตราป่วยต่อแสนประชากร
const sumArr = (a: number[] | undefined) => (a ?? []).reduce((x, y) => x + y, 0);
function hasPop() {
  return !!meta.pop && !!meta.pop.TH;
}
/** ประชากรรายกลุ่มอายุของพื้นที่ที่เลือก (อำเภอ / จังหวัด / เขต = รวมจังหวัดในเขต / ทั้งประเทศ) */
function popAges(): number[] {
  if (st.amp) return meta.pop_amp?.[st.amp] ?? [];
  if (st.prov) return meta.pop?.[st.prov] ?? [];
  if (st.region) {
    const acc: number[] = [];
    for (const p of meta.provinces.filter((x) => String(x.r) === st.region))
      (meta.pop?.[p.c] ?? []).forEach((v, i) => (acc[i] = (acc[i] ?? 0) + v));
    return acc;
  }
  return meta.pop?.TH ?? [];
}
function popArea() {
  return sumArr(popAges());
}
/** ประชากรของพื้นที่ย่อย: อำเภอ (เมื่อเลือกจังหวัด/อำเภอ) หรือจังหวัด (ทั้งประเทศ/เขต) */
function popSub(code: string) {
  return code.length === 2 ? sumArr(meta.pop?.[code]) : sumArr(meta.pop_amp?.[code]);
}
/** เลือกจังหวัดแต่ข้อมูลไม่ระบุอำเภอ: อันดับพื้นที่ใช้จังหวัดในเขตสุขภาพเดียวกัน (เน้นจังหวัดที่เลือก) */
const provTop = () => !!st.prov && !st.amp && meta.amp_data === false;
function topList(deaths: boolean): Top | null {
  const { sum, th, period } = current!;
  if (!provTop()) return deaths ? sum.dTop : sum.top;
  const all = deaths ? summarize(th, period).dTop : summarize(th, period).top;
  const reg = String(regionOf(st.prov));
  return Array.isArray(all) ? all.filter(([c]) => String(regionOf(c)) === reg) : all;
}
function rate(n: number, pop: number) {
  return pop > 0 ? (n / pop) * 1e5 : 0;
}
const isRate = () => st.unit === "r";
const isDeaths = () => st.metric === "d";
const valFmt = (v: number) => (isRate() ? fmtRate(v) : fmtNum(v));
const unitLabel = () => (isRate() ? t("perLakh") : t(isDeaths() ? "deaths" : "cases"));
/** ต่อท้ายชื่อกราฟเมื่อแสดงเป็นอัตรา */
const rateSuffix = (s: string) => (isRate() ? `${s} (${t("perLakh")})` : s);
const basisName = () => t(st.basis === "t" ? "treat" : st.basis === "r" ? "reportDate" : "onset");
const basisKey = () => (st.basis === "t" ? "treat" : st.basis === "r" ? "report" : "onset");
/** "นับตามวันเริ่มป่วย" / "by onset date" */
const byBasis = () => (getLang() === "th" ? `${t("byBasis")}${basisName()}` : `${t("byBasis")} ${basisName().toLowerCase()}`);

// ---------------------------------------------------------------- labels
function scopeName() {
  if (st.disease) return name(meta.diseases.find((d) => d.id === st.disease)!);
  if (st.group) return name(meta.groups.find((g) => g.id === st.group)!);
  return t("allDiseases");
}
function provName(code = st.prov) {
  return code ? name(meta.provinces.find((p) => p.c === code)!) : t("allProvinces");
}
/** ข้อความเมื่อรายพื้นที่ถูกซ่อน: โรคติดต่อทางเพศสัมพันธ์รายโรคในจังหวัดซ่อนเสมอ (export_json.py SENSITIVE_GROUP) */
function areaHiddenNote() {
  const g = meta.groups.find((x) => x.id === meta.diseases.find((d) => d.id === st.disease)?.g);
  return meta.min_cell > 1 && st.prov && g?.th.includes("เพศสัมพันธ์") ? t("hiddenSens") : t("hiddenNote");
}
function ampName(code: string) {
  const d = meta.districts[code];
  return d ? (getLang() === "th" ? d[0] : d[1]) : t("unknownDistrict");
}
/** ชื่อตำบล (จากไฟล์แผนที่จังหวัด โหลดตอนเลือกอำเภอ) */
let tmbNames: Record<string, [string, string]> = {};
function areaName(code: string) {
  if (code.length === 6) {
    const n = tmbNames[code];
    return n ? (getLang() === "th" ? n[0] : n[1]) : code;
  }
  return code.length === 2 ? provName(code) : ampName(code);
}
function regionOf(prov: string) {
  return meta.provinces.find((p) => p.c === prov)?.r ?? 0;
}
/** ชื่อพื้นที่ที่เลือก ระดับล่างสุด */
function placeName() {
  if (st.amp) return ampName(st.amp);
  if (st.prov) return provName();
  if (st.region) return `${t("regionN")} ${st.region}`;
  return t("allProvinces");
}
function weekLabel(w: number) {
  return `${t("wk")} ${w}: ${fmtRange(cal.weekStart(w), cal.weekEnd(w))}`;
}
function periodLabel() {
  return st.view === "daily" ? fmtDate(cal.dayDate(st.day), { day: "numeric", month: "long", year: "numeric" }) : weekLabel(st.week);
}

function applyStaticText() {
  document.querySelectorAll<HTMLElement>("[data-t]").forEach((n) => (n.textContent = t(n.dataset.t as Key)));
  $<HTMLInputElement>("quick-input").placeholder = t("quickPh");
  const lb = $("lang-btn");
  lb.textContent = t("langSwitch");
  lb.setAttribute("aria-label", t("langLabel"));
  document.title = `${t(st.view === "daily" ? "titleDaily" : "titleWeekly")} · DDS`;
  renderLogin();
}

// ---------------------------------------------------------------- filters
function option(value: string, text: string, selected: boolean) {
  const o = el("option", undefined, text);
  o.value = value;
  o.selected = selected;
  return o;
}

function fillFilters() {
  const inDate = $<HTMLInputElement>("in-date");
  inDate.min = meta.start;
  inDate.max = meta.through;
  inDate.value = iso(cal.dayDate(st.day));
  inDate.lang = getLang();

  const inWeek = $<HTMLSelectElement>("in-week");
  const weeks: HTMLOptionElement[] = [];
  for (let w = cal.lastWeek; w >= 1; w--) {
    const partial = cal.dayIdx(cal.weekEnd(w)) > cal.lastIdx;
    // ชื่อสั้นในรายการ (ไม่มีปี) ; ชื่อเต็มอยู่ใน title
    const short = fmtRange(cal.weekStart(w), cal.weekEnd(w)).replace(/\s\d{4}$/, "");
    const o = option(String(w), `${t("wkAxis")} ${w} · ${short}${partial ? " *" : ""}`, w === st.week);
    o.title = weekLabel(w) + (partial ? ` (${t("prelim")})` : "");
    weeks.push(o);
  }
  inWeek.replaceChildren(...weeks);

  const inGroup = $<HTMLSelectElement>("in-group");
  inGroup.replaceChildren(
    option("", t("all"), !st.group),
    ...[...meta.groups].sort((a, b) => name(a).localeCompare(name(b), getLang())).map((g) => option(g.id, name(g), g.id === st.group)),
  );

  const inDz = $<HTMLSelectElement>("in-disease");
  const dzs = meta.diseases.filter((d) => !st.group || d.g === st.group).sort((a, b) => name(a).localeCompare(name(b), getLang()));
  inDz.replaceChildren(option("", t("all"), !st.disease), ...dzs.map((d) => option(d.id, name(d), d.id === st.disease)));

  const inRegion = $<HTMLSelectElement>("in-region");
  const rs = [...new Set(meta.provinces.map((p) => p.r))].sort((a, b) => a - b);
  inRegion.replaceChildren(option("", t("allRegions"), !st.region), ...rs.map((r) => option(String(r), `${t("regionN")} ${r}`, String(r) === st.region)));

  const inProv = $<HTMLSelectElement>("in-prov");
  const regions = new Map<number, HTMLOptGroupElement>();
  const provList = meta.provinces.filter((p) => !st.region || String(p.r) === st.region);
  for (const p of [...provList].sort((a, b) => a.r - b.r || name(a).localeCompare(name(b), getLang()))) {
    let og = regions.get(p.r);
    if (!og) {
      og = document.createElement("optgroup");
      og.label = `${t("region")} ${p.r}`;
      regions.set(p.r, og);
    }
    og.appendChild(option(p.c, name(p), p.c === st.prov));
  }
  inProv.replaceChildren(
    option("", st.region ? t("all") : t("allProvinces"), !st.prov),
    ...(st.region ? [...regions.values()].flatMap((og) => [...og.children] as HTMLOptionElement[]) : regions.values()),
  );

  // อำเภอ: เลือกได้เมื่อเลือกจังหวัดแล้ว (ไม่แสดงรายการ "ไม่ระบุอำเภอ")
  const inAmp = $<HTMLSelectElement>("in-amp");
  inAmp.closest(".field")!.toggleAttribute("hidden", meta.min_cell > 1 || meta.amp_data === false);
  inAmp.disabled = !st.prov;
  const amps = st.prov
    ? Object.keys(meta.districts).filter((a) => a.startsWith(st.prov) && !a.endsWith("00") && meta.districts[a])
        .sort((a, b) => ampName(a).localeCompare(ampName(b), getLang()))
    : [];
  inAmp.replaceChildren(option("", st.prov ? t("allDistricts") : t("pickProvFirst"), !st.amp), ...amps.map((a) => option(a, ampName(a), a === st.amp)));

  $("f-date").hidden = st.view !== "daily";
  $("f-week").hidden = st.view !== "weekly";
  // แสดงเฉพาะประเภทวันที่ที่มีข้อมูล
  document.querySelectorAll<HTMLButtonElement>("[data-basis]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.basis === st.basis));
    b.hidden = !meta.bases.includes(b.dataset.basis as Basis);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-metric]").forEach((b) =>
    b.addEventListener("click", () => {
      st.metric = b.dataset.metric as Metric;
      update();
    }),
  );
  $("btn-reset").addEventListener("click", () => {
    Object.assign(st, defaults());
    notReported = "";
    update();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-metric]").forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.metric === st.metric)),
  );
  const rb = $<HTMLButtonElement>("btn-reset");
  rb.disabled = isDefault();
  rb.title = t("resetTitle");
  document.querySelectorAll<HTMLButtonElement>("[data-unit]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.unit === st.unit));
    if (b.dataset.unit === "r") b.disabled = !hasPop();
  });
  stepButtons();
}

function stepButtons() {
  $<HTMLButtonElement>("date-prev").disabled = st.day <= 0;
  $<HTMLButtonElement>("date-next").disabled = st.day >= cal.lastIdx;
  $<HTMLButtonElement>("week-prev").disabled = st.week <= 1;
  $<HTMLButtonElement>("week-next").disabled = st.week >= cal.lastWeek;
  const daily = st.view === "daily";
  $<HTMLButtonElement>("hdr-prev").disabled = daily ? st.day <= 0 : st.week <= 1;
  $<HTMLButtonElement>("hdr-next").disabled = daily ? st.day >= cal.lastIdx : st.week >= cal.lastWeek;
}

/** จำนวนตัวกรองที่ไม่ใช่ค่าเริ่มต้น แสดงบนปุ่มตัวกรองในแบนเนอร์ */
function filterBadge() {
  // นับเฉพาะค่าที่ต่างจากค่าเริ่มต้น (ประเภทวันที่: ค่าเริ่มต้นคือประเภทแรกที่มีข้อมูล)
  const n = [st.group || st.disease, st.region || st.prov || st.amp, st.basis !== defaults().basis, st.metric === "d", st.unit === "r"].filter(Boolean).length;
  const b = $("filter-badge");
  b.hidden = n === 0;
  b.textContent = String(n);
}

function bindFilters() {
  // แผงตัวกรอง (เลื่อนออกจากด้านขวา) : เปลี่ยนค่าแล้วหน้าอัปเดตทันที
  const panel = $<HTMLDialogElement>("filter-panel");
  $("btn-filter").addEventListener("click", () => panel.showModal());
  for (const id of ["fp-close", "fp-done"]) $(id).addEventListener("click", () => panel.close());
  panel.addEventListener("click", (e) => {
    if (e.target === panel) panel.close();
  });
  for (const [id, step] of [["hdr-prev", -1], ["hdr-next", 1]] as const) {
    $(id).addEventListener("click", () => {
      if (st.view === "daily") st.day = Math.max(0, Math.min(cal.lastIdx, st.day + step));
      else st.week = Math.max(1, Math.min(cal.lastWeek, st.week + step));
      update();
    });
  }
  $<HTMLInputElement>("in-date").addEventListener("change", (e) => {
    const v = (e.target as HTMLInputElement).value;
    if (!v) return;
    const i = cal.dayIdx(parseISO(v));
    st.day = Math.max(0, Math.min(cal.lastIdx, i));
    update();
  });
  $<HTMLSelectElement>("in-week").addEventListener("change", (e) => {
    st.week = Number((e.target as HTMLSelectElement).value);
    update();
  });
  for (const id of ["date-prev", "date-next", "week-prev", "week-next"]) {
    $(id).addEventListener("click", () => {
      const step = Number($(id).dataset.step);
      if (id.startsWith("date")) st.day = Math.max(0, Math.min(cal.lastIdx, st.day + step));
      else st.week = Math.max(1, Math.min(cal.lastWeek, st.week + step));
      update();
    });
  }
  $<HTMLSelectElement>("in-group").addEventListener("change", (e) => {
    st.group = (e.target as HTMLSelectElement).value;
    if (st.disease && meta.diseases.find((d) => d.id === st.disease)!.g !== st.group && st.group) st.disease = "";
    update();
  });
  $<HTMLSelectElement>("in-disease").addEventListener("change", (e) => {
    st.disease = (e.target as HTMLSelectElement).value;
    notReported = "";
    update();
  });
  $<HTMLSelectElement>("in-region").addEventListener("change", (e) => {
    st.region = (e.target as HTMLSelectElement).value;
    if (st.prov && String(regionOf(st.prov)) !== st.region) {
      st.prov = "";
      st.amp = "";
    }
    update();
  });
  $<HTMLSelectElement>("in-prov").addEventListener("change", (e) => {
    st.prov = (e.target as HTMLSelectElement).value;
    st.amp = "";
    if (st.prov) st.region = String(regionOf(st.prov));
    update();
  });
  $<HTMLSelectElement>("in-amp").addEventListener("change", (e) => {
    st.amp = (e.target as HTMLSelectElement).value;
    update();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) =>
    b.addEventListener("click", () => setView(b.dataset.view as View)),
  );
  document.querySelectorAll<HTMLButtonElement>("[data-basis]").forEach((b) =>
    b.addEventListener("click", () => {
      st.basis = b.dataset.basis as Basis;
      update();
    }),
  );
  document.querySelectorAll<HTMLButtonElement>("[data-unit]").forEach((b) =>
    b.addEventListener("click", () => {
      st.unit = b.dataset.unit as Unit;
      update();
    }),
  );
  $("lang-btn").addEventListener("click", () => {
    setLang(getLang() === "th" ? "en" : "th");
    quick?.relang();
    update();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-table]").forEach((b) =>
    b.addEventListener("click", () => {
      const k = b.dataset.table!;
      const tbl = $(`${k}-table`);
      tbl.hidden = !tbl.hidden;
      $(`${k}-chart`).hidden = !tbl.hidden;
      b.setAttribute("aria-pressed", String(!tbl.hidden));
    }),
  );
  const dlg = $<HTMLDialogElement>("def-dialog");
  $("dd-close").addEventListener("click", () => dlg.close());
  // คลิกพื้นหลังนอกกรอบเพื่อปิด
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });
  $("btn-pdf").addEventListener("click", () => window.print());
  $("btn-png").addEventListener("click", () => runExport("png"));
  $("btn-xlsx").addEventListener("click", () => runExport("xlsx"));
  $("btn-pptx").addEventListener("click", () => (session ? runExport("pptx") : openLogin(t("loginForSlides"))));
  $("btn-copy").addEventListener("click", copyLink);
  document.querySelectorAll<HTMLButtonElement>("[data-curve]").forEach((b) =>
    b.addEventListener("click", () => {
      if (st.curve === b.dataset.curve) return;
      st.curve = b.dataset.curve as Curve;
      writeState();
      renderTrendCard();
    }),
  );
}

/** ช่องถามด่วน: ข้อความ -> ตัวกรอง (quick.ts) */
let quick: { relang: () => void } | null = null;
function bindQuick() {
  quick = initQuick({
    meta,
    cal,
    currentDisease: () => st.disease,
    apply: (p: QuickPatch) => {
      if (p.disease != null) st.disease = p.disease;
      if (p.group != null) st.group = p.group;
      if (p.disease) st.group = "";
      if (p.area) Object.assign(st, p.area);
      if (p.view && p.view !== st.view) {
        if (p.view === "weekly") st.week = cal.weekOf(st.day);
        else st.day = cal.weekDays(st.week)[1];
        st.view = p.view;
      }
      if (p.day != null) st.day = p.day;
      if (p.week != null) st.week = p.week;
      if (p.curve) st.curve = p.curve;
      if (p.metric) st.metric = p.metric;
      if (p.unit) st.unit = p.unit === "r" && !hasPop() ? "n" : p.unit;
      if (p.basis && meta.bases.includes(p.basis)) st.basis = p.basis;
      notReported = "";
      update();
    },
    openDef: (id) => {
      const dz = meta.diseases.find((d) => d.id === id);
      const def = dz?.defs?.find((x) => /^[A-Za-z0-9_-]{1,20}$/.test(x));
      if (dz && def) openDef(def, meta.ddscode?.defs[def]?.[0] ?? dz.th);
    },
    extLink,
    safeHref,
    kindLabel: (k) => t(KIND_KEY[k] ?? "kindGuide"),
  });
}

// ---------------------------------------------------------------- เข้าสู่ระบบ
/** ปุ่มในแถบหัว แถบ "ข้อมูลครบ" และปุ่มสไลด์ ตามสถานะการเข้าสู่ระบบ */
function renderLogin() {
  const btn = $("btn-login");
  $("login-label").textContent = session ? session.user : t("login");
  btn.classList.toggle("on", !!session);
  btn.setAttribute("aria-label", session ? `${t("loggedAs")} ${session.user}` : t("login"));
  // กุญแจเปิด (ห่วงยกขึ้น) เมื่อเข้าสู่ระบบแล้ว
  $("login-shackle").setAttribute("d", session ? "M8 10.5V7.5a4 4 0 0 1 7.6-1.7" : "M8 10.5V7.5a4 4 0 0 1 8 0v3");
  const bar = $("staff-bar");
  bar.hidden = !session;
  bar.textContent = session ? `🔓 ${t("fullData")}` : "";
  const pp = $("btn-pptx");
  pp.classList.toggle("locked", !session);
  pp.title = session ? "PowerPoint 16:9" : t("slidesLocked");
  // ไม่มีระบบเข้าสู่ระบบบนเซิร์ฟเวอร์นี้: ซ่อนปุ่มที่ใช้ไม่ได้
  btn.hidden = !loginAvailable;
  pp.hidden = !loginAvailable;
}

function openLogin(why = "") {
  const dlg = $<HTMLDialogElement>("login-dialog");
  $("login-in").hidden = !!session;
  $("login-out").hidden = !session;
  $("login-err").textContent = "";
  if (session) {
    const until = new Date(session.exp * 1000).toLocaleTimeString(getLang() === "th" ? "th-TH" : "en-GB", { hour: "2-digit", minute: "2-digit" });
    $("login-why").textContent = t("fullData");
    $("login-who").textContent = `${t("loggedAs")} ${session.user} · ${t("sessionUntil")} ${until}`;
  } else {
    $("login-why").textContent = why || t("loginWhy");
  }
  dlg.showModal();
  if (!session) $("login-user").focus();
}

function bindLogin() {
  const dlg = $<HTMLDialogElement>("login-dialog");
  $("btn-login").addEventListener("click", () => openLogin());
  $("login-close").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) dlg.close();
  });
  const go = $<HTMLButtonElement>("login-go");
  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (session) return;
    const user = $<HTMLInputElement>("login-user").value.trim();
    const pass = $<HTMLInputElement>("login-pass").value;
    const err = $("login-err");
    if (!user || !pass) {
      err.textContent = t("loginEmpty");
      return;
    }
    go.disabled = true;
    go.textContent = t("loginBusy");
    const r = await login(user, pass);
    if (r === "ok") {
      // โหลดหน้าใหม่ (ตัวกรองอยู่ใน URL) ให้ใช้ข้อมูลครบตั้งแต่ต้น
      location.reload();
      return;
    }
    go.disabled = false;
    go.textContent = t("loginGo");
    $<HTMLInputElement>("login-pass").value = "";
    err.textContent = t(r === "invalid" ? "loginInvalid" : r === "locked" ? "loginLocked" : r === "not_configured" ? "loginNoCfg" : "loginErr");
  });
  $("btn-logout").addEventListener("click", async () => {
    await logout();
    location.reload();
  });
}

/** คัดลอกลิงก์ของมุมมองปัจจุบัน (ตัวกรองอยู่ใน URL แล้ว) ; มือถือใช้เมนูแชร์ของเครื่อง */
let statusTimer = 0;
function flashStatus(msg: string) {
  const s = $("status");
  s.textContent = msg;
  clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => {
    if (s.textContent === msg) s.textContent = "";
  }, 3500);
}
async function copyLink() {
  writeState();
  const url = location.href;
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      await navigator.share({ title: document.title, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    flashStatus(t("linkCopied"));
  } catch (e) {
    if ((e as DOMException)?.name === "AbortError") return;
    flashStatus(t("copyFailed"));
  }
}

/** ค่าเริ่มต้นของตัวกรองและการแสดงผล (คงมุมมองรายวัน/รายสัปดาห์และภาษาไว้) */
function defaults(): Omit<State, "view" | "curve"> {
  return {
    day: cal.lastIdx, week: cal.lastFullWeek, group: "", disease: "", region: "", prov: "", amp: "",
    basis: meta.bases.includes("o") ? "o" : meta.bases[0], unit: "n", metric: "c",
  };
}
function isDefault() {
  const d = defaults();
  return (Object.keys(d) as (keyof typeof d)[]).every((k) => st[k] === d[k]);
}

function setView(v: View) {
  if (st.view === v) return;
  // คงช่วงเวลาให้สัมพันธ์กัน: รายวัน -> สัปดาห์ของวันนั้น ; รายสัปดาห์ -> วันสุดท้ายของสัปดาห์
  if (v === "weekly") st.week = cal.weekOf(st.day);
  else st.day = cal.weekDays(st.week)[1];
  st.view = v;
  update();
}

// ---------------------------------------------------------------- render
function setDelta(id: string, cur: number, prev: number | null, kind: "change" | "added") {
  const n = $(id);
  n.className = "delta";
  if (kind === "added") {
    n.classList.add(cur > 0 ? "up" : "flat");
    n.textContent = cur > 0 ? `▲ +${fmtNum(cur)}` : "0";
    return;
  }
  if (prev == null) {
    n.classList.add("flat");
    n.textContent = "–";
    return;
  }
  const d = cur - prev;
  n.classList.add(d > 0 ? "up" : d < 0 ? "down" : "flat");
  n.textContent = d > 0 ? `▲ +${fmtNum(d)}` : d < 0 ? `▼ −${fmtNum(-d)}` : `● ${t("noChange")}`;
}

function ageRows(cells: number[]): BarRow[] {
  const pop = popAges();
  return meta.ages
    .map((a, i) => {
      const n = cells[i] ?? 0;
      const value = isRate() && n >= 0 ? rate(n, pop[i] ?? 0) : n;
      return { label: a === "unk" ? t("unknownAge") : a, value, unk: a === "unk" };
    })
    .filter((r) => !r.unk || (!isRate() && r.value !== 0))
    .map(({ label, value }) => ({ label, value }));
}

/** พื้นที่ทั้งหมด -> เรียงตามจำนวนหรืออัตรา (อัตราไม่นับพื้นที่ที่ไม่ทราบประชากร) */
function topRows(list: Top | null): BarRow[] {
  if (!Array.isArray(list)) return [];
  // เขตสุขภาพ: เฉพาะจังหวัดในเขต (ไฟล์เขตมีแต่จังหวัดในเขตอยู่แล้ว)
  // ระดับตำบล (เลือกอำเภอ) ไม่มีประชากร จึงเรียงตามจำนวนราย
  const useRate = isRate() && !st.amp;
  const rows = list.map(([c, n]) => ({ c, label: areaName(c), value: useRate && n >= 0 ? rate(n, popSub(c)) : n, pop: popSub(c) }));
  const sorted = (useRate ? rows.filter((r) => r.pop > 0) : rows).sort((a, b) => b.value - a.value || a.c.localeCompare(b.c));
  const out: BarRow[] = sorted.slice(0, 10).map(({ c, label, value }) => ({ label, value, hl: c === st.amp || (provTop() && c === st.prov) }));
  // อำเภอที่เลือกอยู่นอก 10 อันดับ: ต่อท้ายพร้อมบอกอันดับ
  const at = st.amp ? sorted.findIndex((r) => r.c === st.amp) : -1;
  if (at >= 10) out.push({ label: `${sorted[at].label} (${t("rankOf")} ${at + 1})`, value: sorted[at].value, hl: true });
  return out;
}

/** ตัวเลขนับขึ้น/ลงไปหาค่าใหม่ (ปิดเมื่อผู้ใช้ตั้งค่าลดการเคลื่อนไหว) */
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
function countUp(node: HTMLElement, to: number) {
  const from = Number(node.dataset.v ?? NaN);
  node.dataset.v = String(to);
  if (reduceMotion.matches || !Number.isFinite(from) && to === 0 || from === to) {
    node.textContent = fmtNum(to);
    return;
  }
  const start = Number.isFinite(from) ? from : 0;
  const t0 = performance.now();
  const dur = 650;
  const tick = (now: number) => {
    if (node.dataset.v !== String(to)) return;          // มีค่าใหม่มาแทนแล้ว
    const k = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    node.textContent = fmtNum(Math.round(start + (to - start) * e));
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** ตารางสรุปสถานการณ์ภาษาง่าย สำหรับประชาชน: แนวโน้ม อัตราป่วยเทียบประเทศ กลุ่มอายุ พื้นที่ สัปดาห์สูงสุด */
function renderSummary() {
  if (!current) return;
  const { doc, th, period, weeks } = current;
  const rows: { k: string; v: string; note: string; cls?: string }[] = [];
  const w = selWeek();

  // 1) แนวโน้ม: 2 สัปดาห์ล่าสุดที่ข้อมูลครบ เทียบ 2 สัปดาห์ก่อนหน้า
  const full = weeks.filter((p) => p.w <= w && !p.partial);
  const last = full.slice(-4);
  if (last.length === 4) {
    const cur = last[2].n + last[3].n;
    const prev = last[0].n + last[1].n;
    let v: string, cls: string;
    if (cur === 0 && prev === 0) [v, cls] = [t("trendNone"), "flat"];
    else if (prev === 0) [v, cls] = [`▲ ${t("trendUp")}`, "up"];
    else {
      const pct = ((cur - prev) / prev) * 100;
      // ตัวเลขน้อย (รวมไม่ถึง 10 ราย) ไม่แสดงร้อยละ เพราะเปลี่ยนแรงจากผู้ป่วยไม่กี่ราย
      if (cur + prev < 10) [v, cls] = cur > prev ? [`▲ ${t("trendUp")}`, "up"] : cur < prev ? [`▼ ${t("trendDown")}`, "down"] : [`● ${t("trendFlat")}`, "flat"];
      else if (pct >= 10) [v, cls] = [`▲ ${t("trendUp")} ${Math.round(pct)}%`, "up"];
      else if (pct <= -10) [v, cls] = [`▼ ${t("trendDown")} ${Math.round(-pct)}%`, "down"];
      else [v, cls] = [`● ${t("trendFlat")}`, "flat"];
    }
    rows.push({ k: t("sumTrend"), v, note: `${t("sumTrendNote")} (${t("wkAxis")} ${last[2].w}–${last[3].w})`, cls });
  }

  // 2) อัตราป่วยสะสม เทียบทั้งประเทศ
  const pa = popArea();
  if (pa) {
    const r = rate(current.sum.totalCases, pa);
    let note = t("cumNote");
    if (st.region || st.prov) {
      let thTotal = 0;
      for (let i = 0; i <= period.to; i++) thTotal += th.c[i] ?? 0;
      const rTh = rate(thTotal, sumArr(meta.pop?.TH));
      if (rTh > 0) {
        const x = r / rTh;
        const isTh = getLang() === "th";
        note = x >= 1.1 ? (isTh ? `สูงกว่าทั้งประเทศ ${x.toFixed(1)} เท่า` : `${x.toFixed(1)}× the national rate`)
          : x <= 0.9 ? (isTh ? `ต่ำกว่าทั้งประเทศ (ประเทศ ${fmtRate(rTh)} ต่อแสน)` : `Below national rate (${fmtRate(rTh)} per 100,000)`)
          : t("nearNation");
      }
    }
    rows.push({ k: t("sumRate"), v: `${fmtRate(r)} ${t("perLakh")}`, note });
  }

  // 3) กลุ่มอายุ: รวมรายสัปดาห์ถึงสัปดาห์ที่เลือก
  const ageSum = new Array<number>(meta.ages.length).fill(0);
  for (const [k, v] of Object.entries(doc.aw)) if (+k <= w && Array.isArray(v)) v.forEach((x, i) => (ageSum[i] += Math.max(0, x)));
  const pop = popAges();
  const cand = meta.ages.map((a, i) => ({ a, n: ageSum[i], r: pop[i] ? rate(ageSum[i], pop[i]) : 0 })).filter((x) => x.a !== "unk" && x.n > 0);
  if (cand.length) {
    const byRate = pop.length > 0;
    const best = cand.sort((x, y) => (byRate ? y.r - x.r : y.n - x.n))[0];
    rows.push({
      k: t("sumAge"), v: `${best.a} ${t("years")}`,
      note: byRate ? `${t("byRateNote")} ${fmtRate(best.r)} ${t("perLakh")}` : `${t("byCountNote")} ${fmtNum(best.n)} ${t("cases")}`,
    });
  }

  // 4) พื้นที่: อำเภอที่เลือก = อันดับในจังหวัด ; อื่น ๆ = พื้นที่ย่อยที่มีผู้ป่วยสะสมมากที่สุด
  const areaSum = new Map<string, number>();
  // อำเภอที่เลือก: จัดอันดับเทียบอำเภออื่นในจังหวัด (ไฟล์จังหวัด) ; อื่น ๆ: พื้นที่ย่อยของพื้นที่ที่เลือก
  const twSrc = st.amp ? current.pdoc.tw : doc.tw;
  for (const [k, list] of Object.entries(twSrc)) if (+k <= w && Array.isArray(list)) for (const [c, n] of list) if (n > 0) areaSum.set(c, (areaSum.get(c) ?? 0) + n);
  const ranked = [...areaSum].filter(([c]) => !c.endsWith("00")).sort((a, b) => b[1] - a[1]);
  if (st.amp) {
    const i = ranked.findIndex(([c]) => c === st.amp);
    if (i >= 0) rows.push({ k: t("sumRank"), v: `${i + 1} ${t("rankOfN")} ${ranked.length}`, note: `${provName()} · ${t("cumNote")}` });
  } else if (ranked.length) {
    rows.push({ k: t("sumArea"), v: areaName(ranked[0][0]), note: `${fmtNum(ranked[0][1])} ${t("cases")} · ${t("cumNote")}` });
  }

  // 5) สัปดาห์ที่พบผู้ป่วยสูงสุด (เฉพาะสัปดาห์ที่ข้อมูลครบ)
  const peak = full.reduce<WeekPoint | null>((m, p) => (!m || p.n > m.n ? p : m), null);
  if (peak && peak.n > 0) rows.push({ k: t("sumPeak"), v: `${t("wkAxis")} ${peak.w}`, note: `${fmtRange(peak.from, peak.to)} · ${fmtNum(peak.n)} ${t("cases")}` });

  const tb = $("sum-table");
  const body = el("tbody");
  for (const r of rows) {
    const tr = el("tr");
    const v = el("td", "sum-v" + (r.cls ? ` ${r.cls}` : ""));
    v.append(el("div", undefined, r.v), el("div", "sum-note", r.note));
    tr.append(el("th", undefined, r.k), v);
    body.appendChild(tr);
  }
  tb.replaceChildren(body);
}

function renderAll() {
  if (!current) return;
  const { sum, period } = current;
  const daily = st.view === "daily";
  app.className = `${daily ? "view-daily" : "view-weekly"}${isDeaths() ? " m-deaths" : ""}`;
  applyStaticText();

  $("title").textContent = t(daily ? "titleDaily" : "titleWeekly");
  renderScope();

  countUp($("v-new"), sum.newCases);
  $("l-new").textContent = t(daily ? "vsPrevDay" : "vsPrevWeek");
  setDelta("d-new", sum.newCases, sum.prevCases, "change");
  // ค่าของช่วงก่อนหน้า แยก 2 บรรทัด (ป้าย / ตัวเลข) ให้อ่านง่าย
  const sNew = $("s-new");
  if (sum.prevCases == null) sNew.textContent = t("noPrev");
  else sNew.replaceChildren(el("span", "ds-k", t(daily ? "prevDay" : "prevWeek")), el("span", "ds-v", `${fmtNum(sum.prevCases)} ${t("cases")}`));

  const pa = popArea();
  $("r-new").textContent = pa ? `${t("incidence")} ${fmtRate(rate(sum.newCases, pa))} ${t("perLakh")}` : "";
  $("r-total").textContent = pa ? `${t("incidence")} ${fmtRate(rate(sum.totalCases, pa))} ${t("perLakh")}` : "";
  countUp($("v-total"), sum.totalCases);
  $("l-total").textContent = t(daily ? "addedToday" : "addedWeek");
  setDelta("d-total", sum.newCases, null, "added");

  countUp($("v-ndeath"), sum.newDeaths);
  $("l-ndeath").textContent = t(daily ? "vsPrevDay" : "vsPrevWeek");
  setDelta("d-ndeath", sum.newDeaths, sum.prevDeaths, "change");

  countUp($("v-tdeath"), sum.totalDeaths);
  $("l-tdeath").textContent = t(daily ? "addedToday" : "addedWeek");
  setDelta("d-tdeath", sum.newDeaths, null, "added");
  $("v-cfr").textContent = sum.totalCases > 0 ? `${((sum.totalDeaths / sum.totalCases) * 100).toFixed(2)}%` : "–";

  drawSpark();
  drawCum();
  drawMap();

  // กลุ่มอายุ (อัตรา = ผู้ป่วยกลุ่มอายุนั้น ÷ ประชากรกลุ่มอายุนั้น ; ไม่รวมอายุไม่ระบุ)
  const ageHost = $("age-chart");
  // กลุ่มอายุของพื้นที่ที่กรอง (ประเทศ / เขต / จังหวัด / อำเภอ)
  $("h-age").textContent = `${rateSuffix(t(isDeaths() ? "ageGroupD" : "ageGroup"))} · ${placeName()}`;
  const ageCap = `${$("h-age").textContent} · ${periodLabel()}`;
  const mAges = isDeaths() ? sum.dAges : sum.ages;
  const mNew = isDeaths() ? sum.newDeaths : sum.newCases;
  const none = t(isDeaths() ? "noDeaths" : "noCases");
  const ages = Array.isArray(mAges) ? ageRows(mAges) : [];
  if (mNew === 0) renderNote(ageHost, none);
  else if (mAges === "h" || mAges == null) renderNote(ageHost, t("hiddenNote"));
  else renderBars(ageHost, ages, ageCap, isRate() ? fmtRate : undefined);
  renderTable($("age-table"), [t("ageGroup"), unitLabel()], ages.map((r) => [r.label, r.value]), isRate() ? fmtRate : undefined);

  // 10 อันดับพื้นที่ (ข้อมูลมีทุกพื้นที่ เรียงตามจำนวนหรืออัตรา)
  // ระดับพื้นที่ย่อยตามตัวกรอง: ประเทศ/เขต -> จังหวัด, จังหวัด -> อำเภอ, อำเภอ -> ตำบล
  const dist = !!st.prov && !provTop();
  const topKey: Key = st.amp ? (isDeaths() ? "top10TmbD" : "top10Tmb") : isDeaths()
    ? isRate() ? (dist ? "top10DistDRate" : "top10ProvDRate") : dist ? "top10DistD" : "top10ProvD"
    : isRate() ? (dist ? "top10DistRate" : "top10ProvRate") : dist ? "top10Dist" : "top10Prov";
  const topWhere = st.amp ? ampName(st.amp) : dist ? provName() : provTop() ? `${t("regionN")} ${regionOf(st.prov)}` : st.region ? `${t("regionN")} ${st.region}` : "";
  $("h-top").textContent = `${t(topKey)}${topWhere ? ` · ${topWhere}` : ""}${st.amp && isRate() ? ` (${t("countOnly")})` : ""}`;
  const topHost = $("top-chart");
  const mTop = topList(isDeaths());
  const top = topRows(mTop);
  if (mNew === 0) renderNote(topHost, none);
  else if (!Array.isArray(mTop)) renderNote(topHost, areaHiddenNote());
  else renderBars(topHost, top, $("h-top").textContent!, isRate() && !st.amp ? fmtRate : undefined);
  renderTable($("top-table"), [t("area"), st.amp ? t(isDeaths() ? "deaths" : "cases") : unitLabel()], top.map((r) => [r.label, r.value]), isRate() && !st.amp ? fmtRate : undefined);

  // กราฟแนวโน้ม: รายสัปดาห์ หรือ แท่งรายวัน (เส้นโค้งการระบาด)
  renderTrendCard();

  // ตัวกรอง + ข้อมูล
  fillFilters();
  filterBadge();
  renderSummary();

  // ช่วงเวลาที่เลือกแสดงในแถบด้านบนแล้ว จึงเหลือเฉพาะการเปรียบเทียบและวันที่ข้อมูล
  const info: [string, string][] = [
    [t("comparison"), period.prev ? (daily ? fmtDate(cal.dayDate(st.day - 1)) : weekLabel(st.week - 1)) : "–"],
    [t("latestData"), fmtDate(parseISO(meta.through))],
  ];
  $("info").replaceChildren(...info.flatMap(([k, v]) => [el("dt", undefined, k), el("dd", undefined, v)]));
  $("data-type").textContent = `${t("dataTypeK")}${getLang() === "th" ? "" : " "}${basisName().toLowerCase()}`;
  $("privacy-note").textContent = (meta.min_cell > 1 ? t("privacy") : t("openData")) +
    (meta.pop_year ? ` · ${t("popNote")} ${meta.pop_year}` : "") + ` · ${t("statsNote")}`;

  document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.view === st.view)),
  );
  renderDefLinks();
  renderFieldLinks();
  renderFieldBand();
  const notice = $("notice");
  notice.hidden = !notReported || !!st.disease;
  if (notReported) {
    const n = meta.ddscode?.codes[notReported] ?? meta.ddscode?.codes[notReported.padStart(2, "0")];
    const label = n ? (getLang() === "th" ? n[0] : n[1]) : "";
    notice.textContent = `${label ? label + " " : ""}(${t("code506")} ${notReported}): ${t("notReported")}`;
  }
  const demo = $("demo-banner");
  demo.hidden = !meta.demo;
  demo.textContent = `⚠ ${t("demo")}`;
  $("main").setAttribute("aria-busy", "false");
}

/** ข้อมูลโรคในกล่อง "ข้อมูล": ชื่อ ไทย/อังกฤษ, ICD-10, รหัส 506, กลุ่มโรค และปุ่มนิยามโรค */
function renderDefLinks() {
  const list = $("dz-list");
  const host = $("def-links");
  const dz = st.disease ? meta.diseases.find((d) => d.id === st.disease) : undefined;
  if (!dz) {
    list.replaceChildren(el("p", "dz-hint", t("pickDisease")));
    host.replaceChildren();
    return;
  }
  const rows: [string, string | HTMLElement][] = [
    [t("nameTh"), dz.th],
    [t("nameEn"), dz.en],
  ];
  if (dz.icd10) rows.push([t("icd10"), dz.icd10]);
  rows.push([t("code506"), dz.code]);
  rows.push([t("diseaseGroup"), name(meta.groups.find((g) => g.id === dz.g)!)]);
  list.replaceChildren(
    ...rows.flatMap(([k, v]) => {
      const dd = el("dd");
      if (typeof v === "string") dd.textContent = v;
      else dd.appendChild(v);
      return [el("dt", undefined, k), dd];
    }),
  );

  const ids = (dz.defs ?? []).filter((id) => /^[A-Za-z0-9_-]{1,20}$/.test(id));
  if (!ids.length) {
    host.replaceChildren(el("p", "dz-hint", t("noDef")));
    return;
  }
  host.replaceChildren(
    ...ids.map((id) => {
      const nm = meta.ddscode?.defs[id];
      const b = el("button", "def-link");
      b.type = "button";
      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", "M4 5.5C4 4.7 4.7 4 5.5 4H11v15H5.5c-.8 0-1.5.7-1.5 1.5zM20 5.5c0-.8-.7-1.5-1.5-1.5H13v15h5.5c.8 0 1.5.7 1.5 1.5z");
      icon.appendChild(path);
      const label = ids.length > 1 && nm ? `${t("viewDef")}: ${getLang() === "th" ? nm[0] : nm[1]}` : t("viewDef");
      b.append(icon, el("span", undefined, label));
      b.addEventListener("click", () => openDef(id, nm?.[0] ?? dz.th));
      return b;
    }),
  );
}

/** เปิดหน้าต่างนิยามโรคทันที (ข้อความโหลดจาก data/defs/<id>.json) */
async function openDef(id: string, query: string) {
  const dlg = $<HTMLDialogElement>("def-dialog");
  setDefLoading();
  if (!dlg.open) dlg.showModal();
  let ddscode = "";
  const base = meta.ddscode?.url ?? "";
  if (/^https:\/\/[a-z0-9.-]+(\/|$)/i.test(base)) {
    const u = new URL(base);
    u.searchParams.set("tab", "defs");
    u.searchParams.set("def", id);
    u.searchParams.set("q", query);
    u.searchParams.set("from", "ddssit");
    ddscode = u.toString();
  }
  try {
    const d = await loadDef(meta, id);
    if (dlg.open) fillDefDialog(d, { pdf: meta.ddscode?.pdf, ddscode });
  } catch (e) {
    console.error(e);
    $("dd-title").textContent = t("loadError");
  }
}

/** แถบแสดงโรค / จังหวัด / ช่วงเวลาที่เลือก (ตัวใหญ่ใต้แบนเนอร์) */
function renderScope() {
  const daily = st.view === "daily";
  const dz = st.disease ? meta.diseases.find((d) => d.id === st.disease) : undefined;
  $("sc-dz").textContent = scopeName();
  $("sc-g").textContent = dz
    ? `${t("diseaseGroup")}: ${name(meta.groups.find((g) => g.id === dz.g)!)}`
    : st.group ? t("diseaseGroup") : "";
  $("sc-prov").textContent = placeName();
  const r = st.prov ? regionOf(st.prov) : 0;
  $("sc-r").textContent = st.amp ? `${provName()} · ${t("region")} ${r}` : st.prov ? `${t("region")} ${r}` : "";
  $("sc-per-k").textContent = t(daily ? "date" : "week");
  if (daily) {
    $("sc-per").textContent = fmtDate(cal.dayDate(st.day), { day: "numeric", month: "short", year: "numeric" });
    $("sc-per-s").textContent = `${t("wk")} ${cal.weekOf(st.day)} · ${byBasis()}`;
  } else {
    $("sc-per").textContent = `${t("wk")} ${st.week}`;
    $("sc-per-s").textContent = `${fmtRange(cal.weekStart(st.week), cal.weekEnd(st.week))} · ${byBasis()}`;
  }
}

function selWeek() {
  return st.view === "weekly" ? st.week : cal.weekOf(st.day);
}

/** สัปดาห์ของแผนที่: รายสัปดาห์ = สัปดาห์ที่เลือก ; รายวัน = สัปดาห์ล่าสุดที่ครบ 7 วันถึงวันที่เลือก */
function mapWeek() {
  if (st.view === "weekly") return st.week;
  const w = cal.weekOf(st.day);
  return cal.dayIdx(cal.weekEnd(w)) <= st.day ? w : Math.max(1, w - 1);
}

/** กราฟแท่งเล็ก: 14 วัน / 12 สัปดาห์ล่าสุดจนถึงช่วงที่เลือก */
function drawSpark() {
  if (!current) return;
  const pts: SparkPt[] = [];
  if (st.view === "daily") {
    for (let i = Math.max(0, st.day - 13); i <= st.day; i++)
      pts.push({ label: fmtDate(cal.dayDate(i), { weekday: "short", day: "numeric", month: "short" }), v: current.doc.c[i] ?? 0, sel: i === st.day });
  } else {
    for (const p of current.weeks.slice(Math.max(0, st.week - 12), st.week))
      pts.push({ label: `${t("wk")} ${p.w} · ${fmtRange(p.from, p.to)}`, v: p.n, sel: p.w === st.week, partial: p.partial });
  }
  const cap = t(st.view === "daily" ? "last14" : "last12");
  $("sp-new-cap").textContent = cap;
  renderSpark($("sp-new"), pts, cap);
}

/** เส้นผู้ป่วยสะสมรายสัปดาห์ จนถึงวัน/สัปดาห์ที่เลือก */
function drawCum() {
  if (!current) return;
  const { doc, period } = current;
  const pts: { label: string; v: number }[] = [];
  let acc = 0;
  let from = 0;
  for (let w = 1; w <= selWeek(); w++) {
    const to = Math.min(cal.weekDays(w)[1], period.to);
    for (let i = from; i <= to; i++) acc += doc.c[i] ?? 0;
    from = to + 1;
    pts.push({ label: `${t("upTo")} ${fmtDate(cal.dayDate(to))}`, v: acc });
  }
  renderCum($("sp-cum"), pts, t("cumSince"));
}

type MapLevel = "prov" | "amp" | "tmb";
/** ชื่อพื้นที่ของแผนที่ที่วาดล่าสุด (ใช้ในชีต Excel) */
let mapNameOf: (c: string) => string = (c) => c;
/** ระดับแผนที่ตามตัวกรอง: ประเทศ/เขต = รายจังหวัด, จังหวัด = รายอำเภอ, อำเภอ = รายตำบล */
/** ข้อมูลไม่ระบุอำเภอ (meta.amp_data = false): เลือกจังหวัดแล้วยังเป็นแผนที่รายจังหวัด และเน้นจังหวัดที่เลือก */
const mapLevel = (): MapLevel => (st.amp ? "tmb" : st.prov && meta.amp_data !== false ? "amp" : "prov");

/**
 * ค่าของแต่ละพื้นที่ในสัปดาห์ w ตามระดับแผนที่
 * จำนวน หรือ อัตราต่อแสน (ระดับตำบลไม่มีประชากร จึงเป็นจำนวนเสมอ)
 */
function mapData(w: number) {
  const level = mapLevel();
  const k = String(w);
  const d = isDeaths();
  let raw: Top | undefined;
  if (level === "prov") raw = (d ? current?.th.dtw : current?.th.tw)?.[k];
  else if (level === "amp") raw = (d ? current?.pdoc.dtw : current?.pdoc.tw)?.[k];
  else raw = ((d ? current?.pdoc.dtt : current?.pdoc.tt)?.[k] ?? []).filter(([c]) => c.startsWith(st.amp));
  const asRate = isRate() && level !== "tmb";
  const pop = (c: string) => (level === "prov" ? sumArr(meta.pop?.[c]) : sumArr(meta.pop_amp?.[c]));
  const vals: Record<string, number> | "h" = raw === "h" ? "h" : {};
  const counts: Record<string, number> = {};
  const list: [string, number][] = raw === "h" ? [] : raw ?? [];
  if (vals !== "h") for (const [c, n] of list) {
    if (level === "amp" && c.endsWith("00")) continue;          // อำเภอไม่ระบุ: ไม่มีบนแผนที่
    counts[c] = n;
    vals[c] = asRate && n >= 0 ? rate(n, pop(c)) : n;
  }
  return { level, vals, counts, asRate, pop };
}

/** แผนที่ของสัปดาห์ที่เลือก (หรือสัปดาห์ล่าสุดที่ครบของวันที่เลือก) ตามระดับพื้นที่ที่กรอง */
async function drawMap() {
  if (!current) return;
  const w = mapWeek();
  const partial = cal.dayIdx(cal.weekEnd(w)) > cal.lastIdx;
  const { level, vals, asRate } = mapData(w);
  const d = isDeaths();
  const key: Key = level === "prov" ? (d ? "mapTitleD" : "mapTitle") : level === "amp" ? (d ? "mapTitleAmpD" : "mapTitleAmp") : d ? "mapTitleTmbD" : "mapTitleTmb";
  $("map-title").textContent = asRate ? rateSuffix(t(key)) : t(key);
  $("map-sub").textContent = `${t("wk")} ${w} · ${fmtRange(cal.weekStart(w), cal.weekEnd(w))}${partial ? ` (${t("prelim")})` : ""}`;
  $("map-hint").textContent = level === "prov" ? t("mapHint") : level === "amp" ? (meta.min_cell > 1 ? t("mapHintAmpView") : t("mapHintAmp")) : isRate() ? `${t("mapHintTmb")} · ${t("tmbCountOnly")}` : t("mapHintTmb");

  // เส้นทาง: ประเทศไทย › จังหวัด › อำเภอ (กดเพื่อย้อนขึ้น)
  const crumbs: HTMLElement[] = [];
  const crumb = (label: string, go: (() => void) | null) => {
    if (crumbs.length) crumbs.push(el("span", "crumb-sep", "›"));
    if (!go) return crumbs.push(el("span", "crumb-cur", label));
    const b = el("button", "crumb", label);
    b.type = "button";
    b.addEventListener("click", () => { go(); update(); });
    crumbs.push(b);
  };
  crumb(st.region && level === "prov" ? `${t("thailand")} · ${t("regionN")} ${st.region}` : t("thailand"),
    level === "prov" ? null : () => { st.prov = ""; st.amp = ""; });
  if (st.prov) crumb(provName(), level === "amp" ? null : () => { st.amp = ""; });
  if (st.amp) crumb(ampName(st.amp), null);
  $("map-crumbs").replaceChildren(...crumbs);

  const token = renderToken;
  try {
    let geo: import("./charts").MapGeo;
    let nameOf: (c: string) => string;
    let onPick: ((c: string) => void) | undefined;
    if (level === "prov") {
      geo = await loadGeo();
      nameOf = (c) => provName(c);
      onPick = (c) => {
        st.amp = "";
        if (st.prov === c) st.prov = "";
        else {
          st.prov = c;
          st.region = String(regionOf(c));
        }
        update();
      };
    } else {
      const pg = await loadProvGeo(st.prov);
      const nm = (c: string) => { const n = pg.n[c]; return n ? (getLang() === "th" ? n[0] : n[1]) : c; };
      if (level === "amp") {
        geo = { p: pg.a };
        nameOf = (c) => (meta.districts[c] ? ampName(c) : nm(c));
        // ปกปิดค่าน้อย = ไม่มีข้อมูลรายอำเภอ จึงคลิกกรองไม่ได้ (ชี้ดูจำนวนได้)
        onPick = meta.min_cell > 1 ? undefined : (c) => {
          st.amp = c;
          update();
        };
      } else {
        geo = { p: pg.t.filter((x) => x.a === st.amp) };
        nameOf = nm;
        onPick = undefined;
      }
    }
    if (token !== renderToken || !current) return;
    mapNameOf = nameOf;
    const rows = vals === "h" ? [] : Object.entries(vals).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const head = level === "prov" ? t("province") : level === "amp" ? t("district") : t("tambon");
    renderTable($("map-table"), [head, asRate ? t("perLakh") : t(d ? "deaths" : "cases")], rows.map(([c, v]) => [nameOf(c), v]), asRate ? fmtRate : undefined);
    renderMap($("map-chart"), $("map-legend"), geo, vals, {
      selected: level === "prov" ? st.prov : "",
      focus: level === "prov" && st.region && !st.prov ? meta.provinces.filter((p) => String(p.r) === st.region).map((p) => p.c) : undefined,
      nameOf,
      onPick,
      caption: `${$("map-title").textContent} · ${$("map-sub").textContent}`,
      minCell: meta.min_cell || 0,
      integer: !asRate,
      fmt: asRate ? fmtRate : fmtNum,
      unit: asRate ? t("perLakh") : t(d ? "deaths" : "cases"),
    });
  } catch (e) {
    console.error(e);
    renderNote($("map-chart"), t("loadError"));
  }
}

/** หัวการ์ดแนวโน้ม ปุ่มสลับ คำแนะนำวันเริ่มป่วย และกราฟ */
function renderTrendCard(animate = true) {
  const daily = st.curve === "d";
  $("h-trend").textContent = daily
    ? `${rateSuffix(t(isDeaths() ? "dailyCurveD" : "dailyCurve"))} · ${CURVE_DAYS} ${t("lastNDays")}`
    : rateSuffix(t(isDeaths() ? "weeklyDeaths" : "weeklyCases"));
  $("lg-trend").textContent = t(isDeaths() ? "weeklyAxisD" : "weeklyAxis");
  $("trend-legend").hidden = daily;
  const seg = $("curve-seg");
  seg.setAttribute("aria-label", t("curveLabel"));
  seg.querySelectorAll<HTMLButtonElement>("[data-curve]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.curve === st.curve)));
  // เส้นโค้งการระบาดควรใช้วันเริ่มป่วย: แนะนำให้เปลี่ยน หรือแจ้งว่าข้อมูลยังไม่มี
  const note = $("curve-note");
  note.hidden = !daily || st.basis === "o";
  if (!note.hidden) {
    if (meta.bases.includes("o")) {
      const b = el("button", "link-btn", t("useOnset"));
      b.type = "button";
      b.addEventListener("click", () => {
        st.basis = "o";
        update();
      });
      note.replaceChildren(`${t("onsetHint")} · `, b);
    } else {
      note.textContent = t("onsetNA");
    }
  }
  drawTrend(animate);
}

function drawTrend(animate = true) {
  if (!current) return;
  if (st.curve === "d") return drawDaily(animate);
  const selWeek = st.view === "weekly" ? st.week : cal.weekOf(st.day);
  const pa = popArea();
  const base = isDeaths() ? current.dweeks : current.weeks;
  const pts = isRate() ? base.map((p) => ({ ...p, n: rate(p.n, pa) })) : base;
  renderWeekly($("trend-chart"), pts, {
    fmt: valFmt,
    unit: unitLabel(),
    integer: !isRate(),
    animate,
    selected: selWeek,
    caption: `${$("h-trend").textContent} · ${scopeName()} · ${placeName()}`,
    onPick: (w) => {
      if (st.view === "weekly") st.week = w;
      else st.day = cal.weekDays(w)[1];
      update();
    },
  });
}

/** แท่งรายวัน 60 วัน สิ้นสุดที่วันที่เลือก (รายสัปดาห์: วันสุดท้ายของสัปดาห์) */
function drawDaily(animate = true) {
  const { period, doc } = current!;
  const arr = isDeaths() ? doc.d : doc.c;
  const end = Math.min(cal.lastIdx, period.to);
  const from = Math.max(0, end - CURVE_DAYS + 1);
  const pa = popArea();
  const pts: DayPoint[] = [];
  for (let i = from; i <= end; i++) {
    const n = arr[i] || 0;
    pts.push({ i, date: cal.dayDate(i), n: isRate() ? rate(n, pa) : n, sel: i >= period.from && i <= period.to });
  }
  renderDaily($("trend-chart"), pts, {
    fmt: valFmt,
    unit: unitLabel(),
    integer: !isRate(),
    animate,
    caption: `${$("h-trend").textContent} · ${scopeName()} · ${placeName()}`,
    dateLabel: (d) => fmtDate(d, { day: "numeric", month: "short" }),
    tipTitle: (d) => fmtDate(d, { weekday: "short", day: "numeric", month: "short", year: "numeric" }),
    onPick: (i) => {
      if (st.view === "daily") st.day = i;
      else st.week = cal.weekOf(i);
      update();
    },
  });
}

/** ลิงก์ของโรคที่เลือก: แนวทาง แบบสอบสวน การส่งตรวจ และหน้าโรคในคลังความรู้ JIT (เปิดแท็บใหม่) */
const KIND_KEY: Record<GuideLink["kind"], Key> = { guide: "kindGuide", form: "kindForm", lab: "kindLab", criteria: "kindCriteria", kb: "kindKb" };
function safeHref(u: string, schemes = ["https:"]) {
  try {
    const x = new URL(u);
    return schemes.includes(x.protocol) ? x.href : "";
  } catch {
    return "";
  }
}
function extLink(href: string, label: string, tag?: string, sub?: string) {
  const a = el("a", "ext-link");
  a.href = href;
  if (href.startsWith("https:")) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.title = `${label} (${t("newTab")})`;
  }
  if (tag) a.appendChild(el("span", "ext-tag", tag));
  const body = el("span", "ext-body");
  body.appendChild(el("span", "ext-t", label));
  if (sub) body.appendChild(el("span", "ext-sub", sub));
  a.appendChild(body);
  return a;
}
function renderFieldLinks() {
  const host = $("field-links");
  const dz = st.disease ? meta.diseases.find((d) => d.id === st.disease) : undefined;
  const g = dz ? meta.guides?.codes[dz.code] : undefined;
  const items: HTMLElement[] = [];
  for (const d of g?.docs ?? []) {
    const href = safeHref(d.url);
    if (href) items.push(extLink(href, name(d), t(KIND_KEY[d.kind] ?? "kindGuide"), d.date));
  }
  const jit = g?.jit ? safeHref(g.jit) : "";
  if (jit) items.push(extLink(jit, `${t("jitPage")}: ${name(dz!)}`, t("kindKb")));
  host.hidden = !items.length;
  if (!items.length) return host.replaceChildren();
  const list = el("ul", "fl-list");
  items.forEach((a) => {
    const li = el("li");
    li.appendChild(a);
    list.appendChild(li);
  });
  host.replaceChildren(el("h3", "fl-head", t("fieldDocs")), list);
}

/** แถบ "สำหรับทีมสอบสวนโรค": เอกสารอ้างอิงทั่วไป สคร. ของเขตที่เลือก และช่องทางติดต่อ */
function renderFieldBand() {
  const gd = meta.guides;
  const band = $("field-band");
  band.hidden = !gd;
  if (!gd) return;
  const li = (a: HTMLElement) => {
    const x = el("li");
    x.appendChild(a);
    return x;
  };
  const refs = gd.general
    .map((d) => [safeHref(d.url), d] as const)
    .filter(([h]) => h)
    .map(([h, d]) => li(extLink(h, name(d), t(KIND_KEY[d.kind] ?? "kindKb"))));
  const r = st.prov ? regionOf(st.prov) : st.region ? Number(st.region) : 0;
  if (r) {
    const h = safeHref(r === 13 ? gd.odpc.bkk : gd.odpc.url.replace("{r}", String(r)));
    if (h) refs.push(li(extLink(h, r === 13 ? `${t("odpcBkk")} ${t("odpcWeb")}` : `${t("odpc")} ${r} ${t("odpcWeb")}`, t("fieldContact"))));
  }
  $("fb-refs").replaceChildren(...refs);
  const contacts = gd.contacts
    .map((c) => [safeHref(c.href, ["tel:", "mailto:"]), c] as const)
    .filter(([h]) => h)
    .map(([h, c]) => li(extLink(h, c.value, undefined, name(c))));
  $("fb-contacts").replaceChildren(...contacts);
}

async function update() {
  hideTip();
  writeState();
  const token = ++renderToken;
  const scope = st.disease || st.group || "all";
  // ไฟล์: จังหวัด (รวมกรณีเลือกอำเภอ) / เขต / ประเทศ
  const area = st.prov || (st.region ? `R${st.region}` : "TH");
  $("status").textContent = t("loading");
  try {
    // ไฟล์ระดับประเทศใช้กับแผนที่ (ถ้าเลือกจังหวัดต้องโหลดเพิ่ม: มีแคชในเครื่อง)
    const [fileDoc, th] = await Promise.all([loadDoc(meta, st.basis, scope, area), loadDoc(meta, st.basis, scope, "TH")]);
    const doc = st.amp ? districtDoc(fileDoc, st.amp, cal) : fileDoc;
    if (st.amp) tmbNames = (await loadProvGeo(st.prov).catch(() => null))?.n ?? {};
    if (token !== renderToken) return;
    if (token !== renderToken) return;
    const period = st.view === "daily" ? dayPeriod(st.day) : weekPeriod(cal, st.week);
    current = { doc, pdoc: fileDoc, th, period, sum: summarize(doc, period), weeks: weeklySeries(doc, cal), dweeks: weeklySeries(doc, cal, "d") };
    renderAll();
    $("status").textContent = "";
  } catch (e) {
    console.error(e);
    if (token === renderToken) $("status").textContent = t("loadError");
  }
}

// ---------------------------------------------------------------- export
function fileBase() {
  const p = st.view === "daily" ? iso(cal.dayDate(st.day)) : `${meta.year}-W${String(st.week).padStart(2, "0")}`;
  const sc = st.disease || st.group || "all";
  return `DDS_${st.view}_${basisKey()}_${p}_${sc}_${st.amp || st.prov || (st.region ? `R${st.region}` : "TH")}`;
}

async function runExport(kind: "png" | "xlsx" | "pptx") {
  if (!current) return;
  const status = $("status");
  status.textContent = t("exporting");
  try {
    if (kind === "xlsx") download(buildXlsx(sheets()), `${fileBase()}.xlsx`);
    else {
      app.classList.add("exporting");
      try {
        if (kind === "png") await exportPng($("dashboard"), `${fileBase()}.png`);
        else download(await buildSlides(), `${fileBase()}.pptx`);
      } finally {
        app.classList.remove("exporting");
      }
    }
    status.textContent = "";
  } catch (e) {
    console.error(e);
    status.textContent = t("exportFail");
  }
}

/** ตราสัญลักษณ์ (SVG) -> PNG สำหรับปกสไลด์ */
async function logoPng(): Promise<Uint8Array | null> {
  try {
    const img = new Image();
    img.src = "assets/moph-logo.svg";
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 320;
    c.getContext("2d")!.drawImage(img, 0, 0, 320, 320);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** สไลด์ 16:9 (PowerPoint): ปก + ภาพรวม + แนวโน้ม + พื้นที่ + กลุ่มอายุ ; แต่ละหน้ามีชื่อหน้า ที่มา และเลขหน้า */
async function buildSlides(): Promise<Blob> {
  const { buildPptx, pngSize, fit, SLIDE } = await import("./pptx");
  type Shape = import("./pptx").Shape;
  const imgs: Uint8Array[] = [];
  const sizes: { w: number; h: number }[] = [];
  const add = (b: Uint8Array) => (imgs.push(b), sizes.push(pngSize(b)), imgs.length - 1);
  const grab = async (sel: string) => {
    const node = document.querySelector<HTMLElement>(sel);
    if (!node || !node.offsetWidth) return -1;
    return add(new Uint8Array(await (await captureNode(node)).arrayBuffer()));
  };
  const css = getComputedStyle(app);
  const hexOf = (v: string, fb: string) => (/^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : fb);
  const ca = hexOf(css.getPropertyValue("--hero-a"), "#08205c");
  const cb = hexOf(css.getPropertyValue("--hero-b"), "#123f9e");
  const page = "#EEF1F6";
  const { W, H } = SLIDE;
  const daily = st.view === "daily";
  const title = t(daily ? "titleDaily" : "titleWeekly");
  const scopeLine = `${scopeName()} · ${placeName()}`;
  const periodLine = `${periodLabel()} · ${byBasis()}`;

  // ภาพจากหน้าเว็บ (การ์ดแต่ละใบ ตามตัวชี้วัด/หน่วยที่เลือกอยู่)
  const iNew = await grab(".a-new");
  const iTotal = await grab(".a-total");
  const iDeath = await grab(".a-deaths");
  const iSum = await grab(".a-sum");
  const iInfo = await grab(".a-info");
  const iTrend = await grab(".a-trend");
  const iMap = await grab(".a-map");
  const iTop = await grab(".a-top");
  const iAge = await grab(".a-age");
  const logo = await logoPng();
  const iLogo = logo ? add(logo) : -1;

  const pages: { title: string; body: Shape[] }[] = [];
  const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
  const put = (i: number, b: { x: number; y: number; w: number; h: number }) => (i >= 0 ? [fit(sizes[i], b, i)] : []);
  const Y = 92, BH = 584;
  pages.push({ title: t("slideOverview"), body: [
    ...put(iNew, box(32, Y, 396, 236)), ...put(iTotal, box(442, Y, 396, 236)), ...put(iDeath, box(852, Y, 396, 236)),
    ...put(iSum, box(32, Y + 250, 600, BH - 250)), ...put(iInfo, box(648, Y + 250, 600, BH - 250)),
  ] });
  pages.push({ title: $("h-trend").textContent || t("weeklyCases"), body: put(iTrend, box(32, Y, 1216, BH)) });
  pages.push({ title: t("slideArea"), body: [...put(iMap, box(32, Y, 440, BH)), ...put(iTop, box(488, Y, 760, BH))] });
  pages.push({ title: $("h-age").textContent || t("ageGroup"), body: put(iAge, box(32, Y, 1216, BH)) });

  const total = pages.length + 1;
  const foot = (n: number): Shape[] => [
    { kind: "text", x: 32, y: 690, w: 900, h: 20, size: 9, color: "#75809A",
      text: `${t("source")}: ${t("sourceText")} · ${t("prelimShort")}${meta.demo ? ` · ⚠ ${t("demo")}` : ""}` },
    { kind: "text", x: 1000, y: 690, w: 248, h: 20, size: 9, color: "#75809A", align: "r", text: `${t("page")} ${n}/${total}` },
  ];
  const today = fmtDate(new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())), { day: "numeric", month: "long", year: "numeric" });
  const slides = [
    {
      bg: ca,
      shapes: [
        { kind: "rect", x: 0, y: 0, w: W, h: H, fill: ca },
        { kind: "rect", x: 0, y: 0, w: 14, h: H, fill: daily ? "#F2542D" : "#F06BB0" },
        ...(iLogo >= 0 ? [{ kind: "rect", x: 60, y: 54, w: 92, h: 92, fill: "#FFFFFF", round: "ellipse" } as Shape, fit(sizes[iLogo], box(64, 58, 84, 84), iLogo)] : []),
        { kind: "text", x: 172, y: 70, w: 700, h: 30, size: 18, color: "#FFFFFF", bold: true, text: t("ministry") },
        { kind: "text", x: 172, y: 102, w: 700, h: 24, size: 12, color: "#C9D6F2", text: t("subtitle") },
        { kind: "text", x: 64, y: 210, w: 1150, h: 60, size: 36, color: "#FFFFFF", bold: true, text: title },
        { kind: "text", x: 64, y: 290, w: 1150, h: 56, size: 32, color: "#FFE08A", bold: true, text: scopeName() },
        { kind: "text", x: 64, y: 350, w: 1150, h: 44, size: 24, color: "#FFFFFF", text: placeName() },
        { kind: "text", x: 64, y: 404, w: 1150, h: 32, size: 16, color: "#DCE6FA", text: periodLine },
        ...(meta.demo ? [{ kind: "rect", x: 64, y: 470, w: 640, h: 40, fill: "#FFD34D", round: true } as Shape,
          { kind: "text", x: 80, y: 470, w: 610, h: 40, size: 13, color: "#3A2B00", bold: true, anchor: "ctr", text: `⚠ ${t("demo")}` } as Shape] : []),
        { kind: "text", x: 64, y: 620, w: 1150, h: 24, size: 12, color: "#C9D6F2",
          text: `${t("dataAsOf")} ${fmtDate(parseISO(meta.through), { day: "numeric", month: "long", year: "numeric" })} · ${t("preparedOn")} ${today}` },
        { kind: "text", x: 64, y: 648, w: 1150, h: 24, size: 11, color: "#C9D6F2", text: `${t("source")}: ${t("sourceText")} · ${t("page")} 1/${total}` },
      ] as Shape[],
    },
    ...pages.map((pg, i) => ({
      bg: page,
      shapes: [
        { kind: "rect", x: 0, y: 0, w: W, h: 72, fill: cb },
        { kind: "rect", x: 0, y: 0, w: 10, h: 72, fill: daily ? "#F2542D" : "#F06BB0" },
        { kind: "text", x: 32, y: 0, w: 760, h: 72, size: 24, color: "#FFFFFF", bold: true, anchor: "ctr", text: pg.title },
        { kind: "text", x: 800, y: 10, w: 448, h: 52, size: 11, color: "#FFFFFF", align: "r", anchor: "ctr", text: `${scopeLine}\n${periodLine}` },
        ...pg.body,
        ...foot(i + 2),
      ] as Shape[],
    })),
  ];
  return buildPptx(slides, imgs, `${title} · ${scopeLine}`);
}

function sheets() {
  const { sum } = current!;
  const weeks = isDeaths() ? current!.dweeks : current!.weeks;
  const mAges = isDeaths() ? sum.dAges : sum.ages;
  const mTop = topList(isDeaths());
  const what = t(isDeaths() ? "mDeaths" : "mCases");
  const daily = st.view === "daily";
  const cellVal = (v: number): Cell => (v === -1 ? "<5" : v === -2 ? t("hidden") : v);
  const summary: Cell[][] = [
    [t("item"), t("value")],
    [t(daily ? "titleDaily" : "titleWeekly"), t("subtitle")],
    [t(daily ? "selectedDate" : "selectedWeek"), periodLabel()],
    [t("diseaseGroup"), st.group ? name(meta.groups.find((g) => g.id === st.group)!) : t("all")],
    [t("disease"), scopeName()],
    [t("area"), placeName()],
    [t("basis"), basisName()],
    [t("newCases"), sum.newCases],
    [`${t("newCases")} (${t(daily ? "vsPrevDay" : "vsPrevWeek")})`, sum.prevCases ?? "–"],
    [t("totalCases"), sum.totalCases],
    [`${t("incidence")} (${t("perLakh")})`, +rate(sum.totalCases, popArea()).toFixed(2)],
    [t("newDeaths"), sum.newDeaths],
    [`${t("newDeaths")} (${t(daily ? "vsPrevDay" : "vsPrevWeek")})`, sum.prevDeaths ?? "–"],
    [t("totalDeaths"), sum.totalDeaths],
    [t("cfr"), sum.totalCases > 0 ? `${((sum.totalDeaths / sum.totalCases) * 100).toFixed(2)}%` : "–"],
    [t("latestData"), meta.through],
    [t("source"), t("sourceText")],
    [t("dataType"), t("dataStatus")],
    ["PDPA", t("privacy")],
  ];
  if (meta.demo) summary.splice(1, 0, ["DEMO", t("demo")]);
  const age: Cell[][] = [[t("ageGroup"), what]];
  if (Array.isArray(mAges)) {
    const pop = popAges();
    age[0].push(t("perLakh"));
    meta.ages.forEach((a, i) => {
      const n = (mAges as number[])[i] ?? 0;
      if (a === "unk" && !n) return;
      age.push([a === "unk" ? t("unknownAge") : a, cellVal(n), a !== "unk" && n >= 0 ? +rate(n, pop[i] ?? 0).toFixed(2) : ""]);
    });
  }
  else if (mAges === "h") age.push([t("hiddenNote"), ""]);
  const top: Cell[][] = [["#", t("area"), what, t("perLakh")]];
  if (Array.isArray(mTop)) mTop.forEach(([c, v], i) => top.push([i + 1, areaName(c), cellVal(v), v >= 0 && popSub(c) ? +rate(v, popSub(c)).toFixed(2) : ""]));
  else if (mTop === "h") top.push(["", areaHiddenNote(), ""]);
  const pa = popArea();
  const wk: Cell[][] = [[t("wk"), t("weekRange"), what, t("perLakh"), ""]];
  weeks.forEach((p) => wk.push([p.w, `${iso(p.from)} – ${iso(p.to)}`, p.n, +rate(p.n, pa).toFixed(2), p.partial ? t("prelim") : ""]));
  const md = mapData(mapWeek());
  const mName = (c: string) => (md.level === "prov" ? provName(c) : md.level === "amp" ? ampName(c) : mapNameOf(c));
  const mp: Cell[][] = [[`${$("map-title").textContent} · ${t("wk")} ${mapWeek()}`, t(isDeaths() ? "deaths" : "cases"), md.level === "tmb" ? "" : t("perLakh")]];
  if (md.vals === "h") mp.push([areaHiddenNote(), "", ""]);
  else Object.entries(md.counts).sort((a, b) => b[1] - a[1]).forEach(([c, v]) =>
    mp.push([mName(c), cellVal(v), md.level !== "tmb" && v >= 0 && md.pop(c) ? +rate(v, md.pop(c)).toFixed(2) : ""]));
  return [
    { name: t("sheetSummary"), rows: summary },
    { name: t("sheetMap"), rows: mp },
    { name: t("sheetAge"), rows: age },
    { name: t("sheetTop"), rows: top },
    { name: t("sheetWeekly"), rows: wk },
  ];
}

// ---------------------------------------------------------------- start
async function start() {
  setLang(new URLSearchParams(location.search).get("lang") === "en" ? "en" : "th");
  session = await getSession();
  try {
    if (session) {
      setDataBase("data-full/");
      // โหลดข้อมูลครบไม่ได้ (เช่น session หมดอายุพอดี): กลับไปใช้ข้อมูลสาธารณะ
      meta = await loadMeta().catch(() => {
        session = null;
        setDataBase("data/");
        return loadMeta();
      });
    } else {
      meta = await loadMeta();
    }
  } catch (e) {
    console.error(e);
    applyStaticTextSafe();
    $("status").textContent = t("loadError");
    return;
  }
  cal = new Calendar(meta);
  st = readState();
  applyStaticText();
  bindFilters();
  bindQuick();
  bindLogin();
  await update();

  let raf = 0;
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      drawTrend(false);
      drawCum();
    });
  });
  ro.observe($("trend-chart"));
  ro.observe($("sp-cum"));
  window.addEventListener("beforeprint", () => drawTrend(false));
  window.addEventListener("afterprint", () => drawTrend(false));
}

function applyStaticTextSafe() {
  document.querySelectorAll<HTMLElement>("[data-t]").forEach((n) => (n.textContent = t(n.dataset.t as Key)));
}

start();
