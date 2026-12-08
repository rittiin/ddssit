// ช่องถามด่วน: แปลข้อความสั้น ๆ (ไทย/อังกฤษ) เป็นตัวกรองของแดชบอร์ด ทำงานในเบราว์เซอร์ทั้งหมด ไม่ใช้ AI
// ผลลัพธ์มาจากข้อมูลบนแดชบอร์ดเท่านั้น ; คำที่ไม่รู้จักจะแสดงให้เห็น ไม่เดา
import { t, getLang, fmtDate, type Key } from "./i18n";
import type { Meta, Calendar, Basis, GuideKind } from "./data";
import { el } from "./charts";

export type QView = "daily" | "weekly";
export interface QuickPatch {
  disease?: string;          // "" = ทุกโรค
  group?: string;
  area?: { region: string; prov: string; amp: string };
  view?: QView;
  curve?: "w" | "d";
  day?: number;
  week?: number;
  metric?: "c" | "d";
  unit?: "n" | "r";
  basis?: Basis;
}
type Intent = "form" | "guide" | "lab" | "def" | "criteria" | "contact" | "kb";
export interface Parsed {
  patch: QuickPatch;
  intents: Set<Intent>;
  chips: { text: string; warn?: boolean }[];
  rest: string[];
  /** คำที่เติมต่อท้ายเพื่อแก้ความกำกวม (เช่น ชื่อจังหวัดของอำเภอที่ชื่อซ้ำ) */
  choices: string[];
}

export interface QuickCtx {
  meta: Meta;
  cal: Calendar;
  /** โรคที่เลือกอยู่ (ใช้เมื่อถามหาเอกสารโดยไม่พิมพ์ชื่อโรค) */
  currentDisease: () => string;
  apply: (p: QuickPatch) => void;
  openDef: (diseaseId: string) => void;
  extLink: (href: string, label: string, tag?: string, sub?: string) => HTMLElement;
  safeHref: (u: string, schemes?: string[]) => string;
  kindLabel: (k: GuideKind) => string;
}

// ---------------------------------------------------------------- พจนานุกรม
type Entry =
  | { key: string; k: "dz"; id: string }
  | { key: string; k: "nodz"; label: string }
  | { key: string; k: "grp"; id: string }
  | { key: string; k: "prov"; c: string }
  | { key: string; k: "amp"; c: string }
  | { key: string; k: "th" }
  | { key: string; k: "alldz" }
  | { key: string; k: "word"; patch: QuickPatch; label: Key }
  | { key: string; k: "intent"; intent: Intent };

type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** ชื่อเรียกที่ใช้บ่อย (รหัส 506 -> คำ) ; ใช้เฉพาะโรคที่มีในข้อมูล */
const ALIAS: Record<string, string[]> = {
  "1": ["อหิวาต์", "cholera"],
  "2": ["ท้องเสีย", "ท้องร่วง", "diarrhea", "diarrhoea"],
  "3": ["food poisoning"],
  "15": ["flu", "influenza"],
  "16": ["rubella"],
  "17": ["อีสุกอีใส", "chickenpox"],
  "21": ["measles"],
  "26": ["ไข้เลือดออก", "dengue", "dhf"],
  "31": ["ปอดบวม", "pneumonia"],
  "43": ["ฉี่หนู", "lepto", "leptospirosis"],
  "44": ["scrub typhus"],
  "45": ["anthrax"],
  "71": ["มือ เท้า ปาก", "hfmd", "hand foot mouth", "hand foot and mouth"],
  "82": ["หูดับ", "strep suis", "streptococcus suis", "s. suis"],
  "92": ["โควิด", "โควิด-19", "โควิด19", "covid", "covid-19", "covid19"],
  "94": ["ฝีดาษลิง", "mpox", "monkeypox"],
  "96": ["rsv", "อาร์เอสวี"],
};

const WORDS: [string[], QuickPatch, Key][] = [
  [["รายวัน", "daily", "epi curve", "epidemic curve", "เส้นโค้งการระบาด"], { view: "daily", curve: "d" }, "qDaily"],
  [["รายสัปดาห์", "weekly"], { view: "weekly", curve: "w" }, "qWeekly"],
  [["อัตราป่วย", "incidence"], { unit: "r", metric: "c" }, "qRateC"],
  [["อัตราตาย", "mortality"], { unit: "r", metric: "d" }, "qRateD"],
  [["อัตรา", "ต่อแสน", "rate", "per 100,000", "per 100000"], { unit: "r" }, "unitRate"],
  [["จำนวน", "count"], { unit: "n" }, "unitCount"],
  [["ผู้เสียชีวิต", "เสียชีวิต", "ตาย", "deaths", "death", "died"], { metric: "d" }, "mDeaths"],
  [["ผู้ป่วย", "ป่วย", "cases", "case"], { metric: "c" }, "mCases"],
  [["วันเริ่มป่วย", "เริ่มป่วย", "onset"], { basis: "o" }, "qOnset"],
  [["วันที่รายงาน", "วันรายงาน", "report date"], { basis: "r" }, "qReport"],
  [["วันที่รักษา", "วันรักษา", "treatment date"], { basis: "t" }, "qTreat"],
];
const INTENTS: [string[], Intent][] = [
  [["แบบสอบสวน", "แบบฟอร์ม", "cif", "investigation form", "form"], "form"],
  [["แนวทาง", "คู่มือ", "guideline", "guidelines", "guide"], "guide"],
  [["ส่งตรวจ", "เก็บตัวอย่าง", "แล็บ", "แลป", "lab", "specimen"], "lab"],
  [["นิยามโรค", "นิยาม", "case definition", "definition"], "def"],
  [["เกณฑ์ออกสอบสวน", "เกณฑ์", "criteria"], "criteria"],
  [["ติดต่อ", "เบอร์โทร", "เบอร์", "โทร", "contact", "phone", "email"], "contact"],
  [["คลังความรู้", "jit"], "kb"],
];
/** คำเชื่อมที่ไม่มีความหมายต่อการกรอง */
const STOP = new Set([
  "ที่", "ใน", "ของ", "และ", "กับ", "ดู", "แสดง", "ขอ", "ข้อมูล", "สถานการณ์", "โรค", "จำนวน", "มี", "กี่", "ราย", "เท่าไร", "เท่าไหร่",
  "ทีม", "สอบสวน", "เขต", "ตำบล", "วันที่", "วัน", "ดู", "ข้อมูลโรค", "ทีมสอบสวน", "ออกสอบสวน", "ออกสอบสวนโรค", "สอบสวนโรค", "ช่วง", "ล่าสุด", "หน่อย", "ครับ", "ค่ะ", "คะ", "ไหน", "อะไร",
  "show", "in", "of", "the", "for", "and", "me", "data", "situation", "at", "on", "team", "investigation", "disease",
]);

const MONTHS: [RegExp, number][] = [
  [/^(ม\.?ค\.?|มกรา(คม)?|jan(uary)?)$/, 0], [/^(ก\.?พ\.?|กุมภา(พันธ์)?|feb(ruary)?)$/, 1], [/^(มี\.?ค\.?|มีนา(คม)?|mar(ch)?)$/, 2],
  [/^(เม\.?ย\.?|เมษา(ยน)?|apr(il)?)$/, 3], [/^(พ\.?ค\.?|พฤษภา(คม)?|may)$/, 4], [/^(มิ\.?ย\.?|มิถุนา(ยน)?|jun(e)?)$/, 5],
  [/^(ก\.?ค\.?|กรกฎา(คม)?|jul(y)?)$/, 6], [/^(ส\.?ค\.?|สิงหา(คม)?|aug(ust)?)$/, 7], [/^(ก\.?ย\.?|กันยา(ยน)?|sep(tember)?)$/, 8],
  [/^(ต\.?ค\.?|ตุลา(คม)?|oct(ober)?)$/, 9], [/^(พ\.?ย\.?|พฤศจิกา(ยน)?|nov(ember)?)$/, 10], [/^(ธ\.?ค\.?|ธันวา(คม)?|dec(ember)?)$/, 11],
];
const MONTH_RE = "(ม\\.?ค\\.?|มกรา(?:คม)?|ก\\.?พ\\.?|กุมภา(?:พันธ์)?|มี\\.?ค\\.?|มีนา(?:คม)?|เม\\.?ย\\.?|เมษา(?:ยน)?|พ\\.?ค\\.?|พฤษภา(?:คม)?|มิ\\.?ย\\.?|มิถุนา(?:ยน)?|ก\\.?ค\\.?|กรกฎา(?:คม)?|ส\\.?ค\\.?|สิงหา(?:คม)?|ก\\.?ย\\.?|กันยา(?:ยน)?|ต\\.?ค\\.?|ตุลา(?:คม)?|พ\\.?ย\\.?|พฤศจิกา(?:ยน)?|ธ\\.?ค\\.?|ธันวา(?:คม)?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

const norm = (s: string) => s.toLowerCase().replace(/[“”"'’]/g, "").replace(/\s+/g, " ").trim();
const isLatin = (s: string) => /^[a-z0-9 .,\-/()]+$/.test(s);

let dict: Entry[] | null = null;
/** ชื่ออำเภอ -> รหัส (ชื่อซ้ำได้หลายจังหวัด เช่น จอมทอง) */
let ampIndex = new Map<string, string[]>();
function buildDict(meta: Meta): Entry[] {
  const out: Entry[] = [];
  ampIndex = new Map();
  const add = (key: string, e: DistOmit<Entry, "key">) => {
    const k = norm(key);
    if (k.length >= 2) out.push({ ...e, key: k } as Entry);
  };
  const codes = new Set<string>();
  for (const d of meta.diseases) {
    codes.add(d.code);
    add(d.th, { k: "dz", id: d.id });
    add(d.en, { k: "dz", id: d.id });
    // ชื่ออังกฤษหลายชื่อ คั่นด้วย , / ( )
    d.en.split(/[,/()]/).forEach((p) => p.trim().length >= 4 && add(p, { k: "dz", id: d.id }));
    const short = d.th.replace(/^(ไข้|โรค)/, "");
    if (short !== d.th && short.length >= 2) add(short, { k: "dz", id: d.id });
    (ALIAS[d.code] ?? []).forEach((a) => add(a, { k: "dz", id: d.id }));
  }
  // โรคที่รู้จัก (ddscode) แต่ปีนี้ยังไม่มีรายงาน
  for (const [c, [th, en]] of Object.entries(meta.ddscode?.codes ?? {})) {
    const code = c.replace(/^0+(?=\d)/, "");
    if (codes.has(code)) continue;
    const label = getLang() === "th" ? th : en;
    add(th, { k: "nodz", label });
    add(en, { k: "nodz", label });
    (ALIAS[code] ?? []).forEach((a) => add(a, { k: "nodz", label }));
  }
  for (const g of meta.groups) {
    add(g.th, { k: "grp", id: g.id });
    add(g.en, { k: "grp", id: g.id });
    const short = g.th.replace(/^กลุ่มโรค(ติดเชื้อ)?/, "");
    if (short !== g.th && short.length >= 4) add(short, { k: "grp", id: g.id });
  }
  for (const p of meta.provinces) {
    add(p.th, { k: "prov", c: p.c });
    add(p.en, { k: "prov", c: p.c });
  }
  ["กทม", "กทม.", "กรุงเทพ", "bkk"].forEach((a) => add(a, { k: "prov", c: "10" }));
  for (const [c, n] of Object.entries(meta.districts)) {
    if (!n) continue;
    // ชื่อสั้น 2 ตัวอักษรเสี่ยงไปตรงกับส่วนของคำอื่น
    for (const nm of n[0].length >= 3 ? n : [n[1]]) {
      add(nm, { k: "amp", c });
      const k = norm(nm);
      ampIndex.set(k, [...(ampIndex.get(k) ?? []), c]);
    }
  }
  ["ทั้งประเทศ", "ทั่วประเทศ", "ประเทศไทย", "thailand", "national", "nationwide"].forEach((a) => add(a, { k: "th" }));
  ["ทุกโรค", "all diseases"].forEach((a) => add(a, { k: "alldz" }));
  for (const [keys, patch, label] of WORDS) keys.forEach((a) => add(a, { k: "word", patch, label }));
  for (const [keys, intent] of INTENTS) keys.forEach((a) => add(a, { k: "intent", intent }));
  // ยาวก่อน: "หัดเยอรมัน" ต้องชนะ "หัด", "เมืองเชียงใหม่" ชนะ "เชียงใหม่"
  return out.sort((a, b) => b.key.length - a.key.length);
}

// ---------------------------------------------------------------- แปลข้อความ
export function parse(ctx: QuickCtx, text: string): Parsed {
  const { meta, cal } = ctx;
  dict ??= buildDict(meta);
  const res: Parsed = { patch: {}, intents: new Set(), chips: [], rest: [], choices: [] };
  const p = res.patch;
  // คำนำหน้าพื้นที่ไม่ใช้ในการเทียบชื่อ (จ. อ. ต.)
  let s = " " + norm(text).replace(/(^|\s)(จังหวัด|จ\.|อำเภอ|อ\.|เขตพื้นที่)\s*/g, " $1") + " ";
  const used = new Array<boolean>(s.length).fill(false);
  const take = (i: number, n: number) => { for (let k = i; k < i + n; k++) used[k] = true; };
  const free = (i: number, n: number) => { for (let k = i; k < i + n; k++) if (used[k]) return false; return true; };
  const chip = (text: string, warn = false) => res.chips.push({ text, warn });

  // 1) รูปแบบตัวเลข: เขตสุขภาพ, สัปดาห์, วันที่, รหัส 506
  const rx = (re: RegExp, fn: (m: RegExpExecArray) => boolean) => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(s))) if (free(m.index, m[0].length) && fn(m)) take(m.index, m[0].length);
  };
  rx(/(?:เขตสุขภาพ(?:ที่)?|เขต(?:ที่)?|health region|region|(?<![a-z])r)\s*(\d{1,2})(?!\d)/g, (m) => {
    const r = +m[1];
    if (r < 1 || r > 13) return false;
    p.area = { region: String(r), prov: "", amp: "" };
    chip(`${t("regionN")} ${r}`);
    return true;
  });
  rx(/(?:สัปดาห์(?:ที่)?|week|(?<![a-z])wk|(?<![a-z])w)\s*(\d{1,2})(?!\d)/g, (m) => {
    const w = +m[1];
    if (w < 1 || w > cal.lastWeek) {
      chip(`${t("wk")} ${w}: ${t("qNoWeek")}`, true);
      return true;
    }
    Object.assign(p, { view: "weekly", week: w });
    chip(`${t("wk")} ${w}`);
    return true;
  });
  const setDay = (d: Date) => {
    const i = cal.dayIdx(d);
    if (isNaN(i) || i < 0 || i > cal.lastIdx) {
      chip(`${fmtDate(d)}: ${t("qNoDay")}`, true);
      return;
    }
    Object.assign(p, { view: "daily", day: i });
    chip(fmtDate(d));
  };
  const yearOf = (y?: string) => {
    if (!y) return meta.year;
    let n = +y;
    if (n < 100) n += n > 50 ? 2500 : 2000;
    return n > 2400 ? n - 543 : n;
  };
  rx(/(\d{4})-(\d{2})-(\d{2})/g, (m) => (setDay(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))), true));
  rx(new RegExp(`(\\d{1,2})\\s*${MONTH_RE}(?:\\s*(\\d{2,4}))?`, "g"), (m) => {
    const mo = MONTHS.find(([re]) => re.test(m[2]))?.[1];
    if (mo == null) return false;
    setDay(new Date(Date.UTC(yearOf(m[3]), mo, +m[1])));
    return true;
  });
  rx(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/g, (m) => (setDay(new Date(Date.UTC(yearOf(m[3]), +m[2] - 1, +m[1]))), true));
  rx(/(?:506|รหัส|code)\s*:?\s*(\d{1,3})(?!\d)/g, (m) => {
    const c = m[1].replace(/^0+(?=\d)/, "");
    const d = meta.diseases.find((x) => x.code === c);
    if (d) {
      Object.assign(p, { disease: d.id, group: "" });
      chip(`${t("disease")}: ${getLang() === "th" ? d.th : d.en}`);
    } else chip(`${t("code506")} ${c}: ${t("qNoData")}`, true);
    return true;
  });
  // คำบอกเวลา
  const rel: [string[], () => void][] = [
    [["สัปดาห์ที่แล้ว", "สัปดาห์ก่อน", "last week"], () => { Object.assign(p, { view: "weekly", week: Math.max(1, cal.lastWeek - 1) }); chip(`${t("wk")} ${cal.lastWeek - 1}`); }],
    [["สัปดาห์นี้", "this week"], () => { Object.assign(p, { view: "weekly", week: cal.lastWeek }); chip(`${t("wk")} ${cal.lastWeek}`); }],
    [["เมื่อวานนี้", "เมื่อวาน", "yesterday"], () => setDay(cal.dayDate(Math.max(0, cal.lastIdx - 1)))],
    [["วันนี้", "วันล่าสุด", "today", "latest"], () => setDay(cal.dayDate(cal.lastIdx))],
  ];
  for (const [keys, fn] of rel) for (const k of keys) {
    const i = s.indexOf(k);
    if (i >= 0 && free(i, k.length)) { take(i, k.length); fn(); break; }
  }

  // 2) ชื่อ (ยาวก่อน) ; อังกฤษต้องเป็นคำเต็ม
  const amps: string[] = [];
  let provHit = "";
  for (const e of dict) {
    let from = 0;
    for (;;) {
      const i = s.indexOf(e.key, from);
      if (i < 0) break;
      from = i + 1;
      if (!free(i, e.key.length)) continue;
      if (isLatin(e.key) && (/[a-z0-9]/.test(s[i - 1] ?? "") || /[a-z0-9]/.test(s[i + e.key.length] ?? ""))) continue;
      take(i, e.key.length);
      switch (e.k) {
        case "dz":
          if (p.disease == null) {
            const d = meta.diseases.find((x) => x.id === e.id)!;
            Object.assign(p, { disease: d.id, group: "" });
            chip(`${t("disease")}: ${getLang() === "th" ? d.th : d.en}`);
          }
          break;
        case "nodz":
          chip(`${e.label}: ${t("qNoData")}`, true);
          break;
        case "grp":
          if (p.disease == null && p.group == null) {
            const g = meta.groups.find((x) => x.id === e.id)!;
            Object.assign(p, { group: g.id, disease: "" });
            chip(`${t("diseaseGroup")}: ${getLang() === "th" ? g.th : g.en}`);
          }
          break;
        case "alldz":
          Object.assign(p, { disease: "", group: "" });
          chip(t("allDiseases"));
          break;
        case "prov":
          if (!provHit) provHit = e.c;
          break;
        case "amp":
          for (const c of ampIndex.get(e.key) ?? [e.c]) if (!amps.includes(c)) amps.push(c);
          break;
        case "th":
          p.area = { region: "", prov: "", amp: "" };
          chip(t("allProvinces"));
          break;
        case "word": {
          const w = e.patch;
          if (w.basis && !meta.bases.includes(w.basis)) {
            chip(`${t(e.label)}: ${t("qNoBasis")}`, true);
            break;
          }
          Object.assign(p, { ...w, ...(p.view && w.view ? { view: p.view } : {}) });
          chip(t(e.label));
          break;
        }
        case "intent":
          res.intents.add(e.intent);
          break;
      }
    }
  }
  // พื้นที่: อำเภอ (ถ้าชื่อซ้ำหลายจังหวัด ใช้จังหวัดที่พิมพ์มา) > จังหวัด
  const provOf = (c: string) => meta.provinces.find((x) => x.c === c)!;
  const pn = (c: string) => (getLang() === "th" ? provOf(c).th : provOf(c).en);
  const an = (c: string) => meta.districts[c]![getLang() === "th" ? 0 : 1];
  const ampPick = provHit ? amps.filter((a) => a.startsWith(provHit)) : amps;
  if (ampPick.length === 1) {
    const a = ampPick[0];
    p.area = { region: String(provOf(a.slice(0, 2)).r), prov: a.slice(0, 2), amp: a };
    chip(`${t("district")}: ${an(a)} (${pn(a.slice(0, 2))})`);
  } else if (ampPick.length > 1 && !provHit) {
    chip(`${t("district")}: ${an(ampPick[0])} — ${t("qAmbiguous")}`, true);
    res.choices = ampPick.map((a) => pn(a.slice(0, 2)));
  } else if (provHit) {
    p.area = { region: String(provOf(provHit).r), prov: provHit, amp: "" };
    chip(`${t("province")}: ${pn(provHit)}`);
  }

  // 3) คำที่เหลือ
  const left = s.split("").map((c, i) => (used[i] ? " " : c)).join("");
  // ภาษาไทยไม่เว้นวรรค: ตัดคำเชื่อมที่ติดกันออกด้วย (ยาวก่อน)
  const stopTh = [...STOP, "อำเภอ", "จังหวัด"].filter((w) => !isLatin(w)).sort((a, b) => b.length - a.length);
  res.rest = left
    .split(/[\s,.;:!?()]+/)
    .map((w) => (isLatin(w) || STOP.has(w) ? w : stopTh.reduce((x, sw) => x.split(sw).join(" "), w)))
    .flatMap((w) => (STOP.has(w) ? [] : w.split(" ")))
    .filter((w) => w.length >= 2 && !STOP.has(w) && !/^\d+$/.test(w));
  return res;
}

/** คำแนะนำสำหรับคำที่ยังไม่รู้จัก (ชื่อที่มีคำนั้นอยู่) */
function suggest(ctx: QuickCtx, word: string): string[] {
  dict ??= buildDict(ctx.meta);
  if (word.length < 2) return [];
  const out = new Set<string>();
  const th = getLang() === "th";
  for (const e of dict) {
    if (out.size >= 5) break;
    if (!e.key.includes(word)) continue;
    if (e.k === "dz") { const d = ctx.meta.diseases.find((x) => x.id === e.id)!; out.add(th ? d.th : d.en); }
    else if (e.k === "prov") { const x = ctx.meta.provinces.find((q) => q.c === e.c)!; out.add(th ? x.th : x.en); }
    else if (e.k === "amp") { const n = ctx.meta.districts[e.c]!; out.add(th ? `อ.${n[0]}` : n[1]); }
    else if (e.k === "grp") { const g = ctx.meta.groups.find((x) => x.id === e.id)!; out.add(th ? g.th : g.en); }
  }
  return [...out];
}

// ---------------------------------------------------------------- หน้าต่างถามด่วน
const EXAMPLES: Record<"th" | "en", { view: string[]; docs: string[] }> = {
  th: {
    view: ["มือเท้าปาก เชียงใหม่ รายวัน", "ผู้เสียชีวิต ปอดอักเสบ ทั้งประเทศ", "อัตราป่วย ไข้หวัดใหญ่ เขต 9", "อุจจาระร่วง อ.ฝาง สัปดาห์ 40", "ทุกโรค ทั้งประเทศ เมื่อวาน", "หัด กทม รายวัน"],
    docs: ["แนวทาง หัด", "นิยาม ไข้หูดับ", "เกณฑ์ออกสอบสวน", "ส่งตรวจ แอนแทรกซ์", "ติดต่อทีมสอบสวน"],
  },
  en: {
    view: ["hand foot mouth chiang mai daily", "deaths pneumonia thailand", "incidence influenza region 9", "diarrhea fang week 40", "all diseases thailand yesterday", "measles bangkok daily"],
    docs: ["guideline measles", "definition streptococcus suis", "criteria", "lab anthrax", "contact"],
  },
};
const RECENT_KEY = "ddssit.quick.recent";
function recent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}
function remember(q: string) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([q, ...recent().filter((x) => x !== q)].slice(0, 5)));
  } catch { /* ไม่มีที่เก็บก็ใช้ได้ปกติ */ }
}

export function initQuick(ctx: QuickCtx) {
  const dlg = document.getElementById("quick-dialog") as HTMLDialogElement;
  const input = document.getElementById("quick-input") as HTMLInputElement;
  const out = document.getElementById("quick-out")!;
  const go = document.getElementById("quick-go") as HTMLButtonElement;
  let last: Parsed | null = null;

  const hasFilter = (r: Parsed) => Object.keys(r.patch).length > 0;
  const usable = (q: string) => {
    const r = parse(ctx, q);
    return !r.rest.length && !r.chips.some((c) => c.warn) && (hasFilter(r) || r.intents.size > 0);
  };
  const chipBtn = (q: string) => {
    const b = el("button", "q-ex", q);
    b.type = "button";
    b.addEventListener("click", () => {
      input.value = q;
      render();
      if (last && hasFilter(last) && !last.intents.size) run();
      else input.focus();
    });
    return b;
  };
  const section = (title: string, ...kids: HTMLElement[]) => {
    const sec = el("section", "q-sec");
    sec.append(el("h3", undefined, title), ...kids);
    return sec;
  };

  function examples() {
    const ex = EXAMPLES[getLang()];
    const secs: HTMLElement[] = [];
    const rc = recent();
    if (rc.length) secs.push(section(t("qRecent"), wrap(rc.map(chipBtn))));
    secs.push(section(t("qExView"), wrap(ex.view.filter(usable).map(chipBtn))));
    secs.push(section(t("qExDocs"), wrap(ex.docs.filter(usable).map(chipBtn))));
    return secs;
  }
  const wrap = (kids: HTMLElement[]) => {
    const d = el("div", "q-chips");
    d.append(...kids);
    return d;
  };

  function docs(r: Parsed): HTMLElement[] {
    const { meta } = ctx;
    const g = meta.guides;
    const items: HTMLElement[] = [];
    const dzId = r.patch.disease || ctx.currentDisease();
    const dz = dzId ? meta.diseases.find((d) => d.id === dzId) : undefined;
    const th = getLang() === "th";
    const want = (["form", "guide", "lab"] as const).filter((k) => r.intents.has(k));
    if (want.length || r.intents.has("kb")) {
      if (dz) {
        const gd = g?.codes[dz.code];
        const list = (gd?.docs ?? []).filter((d) => !want.length || want.includes(d.kind as "form" | "guide" | "lab"));
        for (const d of list.length ? list : gd?.docs ?? []) {
          const h = ctx.safeHref(d.url);
          if (h) items.push(ctx.extLink(h, th ? d.th : d.en, ctx.kindLabel(d.kind), d.date));
        }
        const jit = gd?.jit ? ctx.safeHref(gd.jit) : "";
        if (jit) items.push(ctx.extLink(jit, `${t("jitPage")}: ${th ? dz.th : dz.en}`, ctx.kindLabel("kb")));
      }
      // ทั่วไป: การส่งตรวจ / คลังความรู้
      for (const d of g?.general ?? []) {
        if ((r.intents.has("lab") && d.kind === "lab") || (r.intents.has("kb") && d.kind === "kb") || (!dz && want.includes("guide") && d.kind === "kb")) {
          const h = ctx.safeHref(d.url);
          if (h) items.push(ctx.extLink(h, th ? d.th : d.en, ctx.kindLabel(d.kind)));
        }
      }
      if (!dz && !items.length) items.push(el("p", "q-note", t("qPickDz")));
    }
    if (r.intents.has("criteria")) {
      for (const d of g?.general ?? []) if (d.kind === "criteria") {
        const h = ctx.safeHref(d.url);
        if (h) items.push(ctx.extLink(h, th ? d.th : d.en, ctx.kindLabel("criteria")));
      }
    }
    if (r.intents.has("def")) {
      if (dz?.defs?.length) {
        const b = el("button", "def-link q-def", `${t("viewDef")}: ${th ? dz.th : dz.en}`);
        b.type = "button";
        b.addEventListener("click", () => {
          dlg.close();
          ctx.openDef(dz.id);
        });
        items.push(b);
      } else items.push(el("p", "q-note", dz ? t("noDef") : t("qPickDz")));
    }
    if (r.intents.has("contact")) {
      for (const c of g?.contacts ?? []) {
        const h = ctx.safeHref(c.href, ["tel:", "mailto:"]);
        if (h) items.push(ctx.extLink(h, c.value, undefined, th ? c.th : c.en));
      }
    }
    return items;
  }

  function render() {
    const q = input.value.trim();
    if (!q) {
      last = null;
      go.disabled = true;
      out.replaceChildren(...examples());
      return;
    }
    const r = (last = parse(ctx, q));
    const secs: HTMLElement[] = [];
    if (r.chips.length) {
      const d = el("div", "q-chips");
      r.chips.forEach((c) => d.appendChild(el("span", c.warn ? "q-chip warn" : "q-chip", c.text)));
      for (const c of r.choices) {
        const b = el("button", "q-ex sm", c);
        b.type = "button";
        b.addEventListener("click", () => {
          input.value = `${input.value.trim()} ${c}`;
          render();
          input.focus();
        });
        d.appendChild(b);
      }
      const sec = section(t("qUnderstood"), d);
      if (hasFilter(r)) sec.appendChild(el("p", "q-note", t("qKeep")));
      secs.push(sec);
    }
    if (r.rest.length) {
      const d = el("div", "q-rest");
      for (const w of r.rest) {
        const row = el("div", "q-rest-row");
        row.appendChild(el("span", "q-unknown", `“${w}”`));
        const sg = suggest(ctx, w);
        if (sg.length) {
          row.appendChild(el("span", "q-note", t("qDidYouMean")));
          sg.forEach((x) => {
            const b = el("button", "q-ex sm", x);
            b.type = "button";
            b.addEventListener("click", () => {
              input.value = input.value.replace(w, x).replace(new RegExp(w, "i"), x);
              render();
              input.focus();
            });
            row.appendChild(b);
          });
        }
        d.appendChild(row);
      }
      secs.push(section(t("qNotUnderstood"), d));
    }
    const links = docs(r);
    if (links.length) {
      const ul = el("ul", "fl-list");
      links.forEach((a) => {
        const li = el("li");
        li.appendChild(a);
        ul.appendChild(li);
      });
      secs.push(section(t("qResults"), ul));
    }
    if (!secs.length) secs.push(el("p", "q-note", t("qNothing")), ...examples());
    go.disabled = !hasFilter(r);
    out.replaceChildren(...secs);
  }

  function run() {
    if (!last || !hasFilter(last)) return;
    remember(input.value.trim());
    ctx.apply(last.patch);
    dlg.close();
  }

  const open = () => {
    input.value = "";
    render();
    dlg.showModal();
    input.focus();
  };
  document.getElementById("btn-quick")!.addEventListener("click", open);
  document.getElementById("quick-close")!.addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  input.addEventListener("input", render);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      if (last && hasFilter(last)) run();
      else (out.querySelector("a, button") as HTMLElement | null)?.focus();
    }
  });
  go.addEventListener("click", run);
  // กด / เพื่อเปิด (ยกเว้นกำลังพิมพ์ในช่องอื่น)
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = document.activeElement as HTMLElement | null;
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault();
    open();
  });
  /** เปลี่ยนภาษาแล้วสร้างพจนานุกรมใหม่ (ชื่อที่แสดงตามภาษา) */
  return { relang: () => { dict = null; } };
}
