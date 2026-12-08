// หน้าต่างนิยามโรค: แสดงข้อความนิยามจาก ddscode ในหน้านี้เลย (กดครั้งเดียว)
// จัดรูปแบบตามหน้าเว็บ ddscode (หัวข้อหลัก 1. 2. 3., หัวข้อย่อย 1.1, รายการ -, หมายเหตุ)
// สร้างด้วย DOM API + textContent ทั้งหมด ไม่ใช้ innerHTML กับข้อความจากภายนอก
import { el } from "./charts";
import { t } from "./i18n";
import type { Definition } from "./data";

interface Section { num: string; title: string; en: string; lines: string[] }

function parseDef(content: string) {
  const lines = String(content || "").split("\n").map((s) => s.trim()).filter(Boolean);
  const intro: string[] = [];
  const sections: Section[] = [];
  let expect = 1;
  let cur: Section | null = null;
  for (const l of lines) {
    const m = l.match(/^(\d)\.\s+(.*)$/);
    if (m && (+m[1] === expect || +m[1] === expect + 1)) {
      // หัวข้อหลัก: ภาษาไทย + วงเล็บภาษาอังกฤษ เช่น "นิยามในการเฝ้าระวังโรค (Case definition for surveillance)"
      const h = m[2].match(/^([^()]{1,120}?\(([A-Z][A-Za-z][^)]*)\))\s*(.*)$/);
      if (h && /[฀-๿]/.test(h[1])) {
        cur = { num: m[1], title: h[1], en: h[2], lines: h[3] ? [h[3]] : [] };
        sections.push(cur);
        expect = +m[1] + 1;
        continue;
      }
    }
    (cur ? cur.lines : intro).push(l);
  }
  return { intro, sections };
}

/** ข้อความ + ลิงก์ https ที่อยู่ในข้อความ (เฉพาะหัวข้ออ้างอิง) */
function textWithLinks(text: string, links: boolean): Node[] {
  if (!links) return [document.createTextNode(text)];
  const out: Node[] = [];
  let last = 0;
  for (const m of text.matchAll(/https:\/\/[^\s<>"]+/g)) {
    out.push(document.createTextNode(text.slice(last, m.index)));
    const a = el("a", "dd-ext", m[0]);
    a.href = m[0];
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    out.push(a);
    last = m.index! + m[0].length;
  }
  out.push(document.createTextNode(text.slice(last)));
  return out;
}

function renderLine(l: string, ctx: { depth: number }, links: boolean): HTMLElement {
  let m: RegExpMatchArray | null;
  if ((m = l.match(/^(\d+(?:\.\d+)+)\s+(.*)$/))) {
    // หัวข้อย่อย 1.1 / 1.1.1: ตัวหนาที่ชื่อหัวข้อ
    const depth = m[1].split(".").length - 2;
    ctx.depth = depth;
    const p = el("p", `dd-sub d${Math.min(depth, 3)}`);
    p.append(el("span", "dd-num", m[1]));
    const lab = m[2].match(/^([^()]{1,60}?\([^)]*\))\s*(.*)$/) || m[2].match(/^(.{1,60}?)\s(หมายถึง\s.*)$/);
    if (lab) {
      p.append(el("b", undefined, lab[1]));
      if (lab[2]) p.append(" ", ...textWithLinks(lab[2], links));
    } else p.append(...textWithLinks(m[2], links));
    return p;
  }
  const d = `d${Math.min(ctx.depth + 1, 3)}`;
  if ((m = l.match(/^[-•–]\s*(.*)$/))) {
    const p = el("p", `dd-li ${d}`);
    p.append(el("span", "dd-bullet", "•"), ...textWithLinks(m[1], links));
    return p;
  }
  if ((m = l.match(/^(\d+)\.\s+(.*)$/))) {
    const p = el("p", `dd-li ${d}`);
    p.append(el("span", "dd-bullet num", `${m[1]}.`), ...textWithLinks(m[2], links));
    return p;
  }
  if (/^หมายเหตุ/.test(l)) return el("p", "dd-note", l);
  const p = el("p");
  p.append(...textWithLinks(l, links));
  return p;
}

export interface DefLinks { pdf?: string; ddscode?: string }

export function fillDefDialog(d: Definition, links: DefLinks) {
  const $ = (id: string) => document.getElementById(id)!;
  $("dd-group").textContent = d.group;
  $("dd-title").textContent = d.nameTh;
  $("dd-en").textContent = d.nameEn;

  const chips: HTMLElement[] = [];
  const chip = (k: string, v: string) => {
    const c = el("span", "dd-chip");
    c.append(el("b", undefined, k), ` ${v}`);
    return c;
  };
  if (d.icd10) chips.push(chip("ICD-10", d.icd10));
  chips.push(chip(t("code506"), d.codes.length ? d.codes.join(", ") : "–"));
  if (d.bookPage) chips.push(chip(t("page"), d.bookPage));
  $("dd-chips").replaceChildren(...chips);

  const body = $("dd-body");
  const { intro, sections } = parseDef(d.content);
  const nodes: HTMLElement[] = [];
  if (t("defThaiOnly")) nodes.push(el("p", "dd-lang", t("defThaiOnly")));
  if (intro.length) {
    const box = el("div", "dd-intro");
    const ctx = { depth: -1 };
    intro.forEach((l) => box.appendChild(renderLine(l, ctx, false)));
    nodes.push(box);
  }
  for (const s of sections) {
    const isRef = /References|อ้างอิง/.test(s.title);
    const isReport = /Reporting/.test(s.en);
    const det = el("details", "dd-sec" + (isRef ? " ref" : ""));
    det.open = !isRef;
    const sum = el("summary");
    const ttl = el("span", "dd-sec-title", s.title.replace(/\s*\([^)]*\)\s*$/, ""));
    ttl.append(el("span", "dd-sec-en", ` ${s.en}`));
    sum.append(el("span", "dd-sec-num", s.num), ttl);
    det.appendChild(sum);
    const box = el("div", "dd-sec-body");
    if (isReport && d.codes.length) box.appendChild(el("p", "dd-hint", `${t("reportCode")}: ${d.codes.join(", ")}`));
    const ctx = { depth: -1 };
    s.lines.forEach((l) => box.appendChild(renderLine(l, ctx, isRef)));
    if (!s.lines.length) box.appendChild(el("p", "dd-empty", "-"));
    det.appendChild(box);
    nodes.push(det);
  }
  body.replaceChildren(...nodes);
  body.scrollTop = 0;

  const foot: HTMLElement[] = [];
  const link = (href: string, text: string, cls = "") => {
    const a = el("a", `dd-link ${cls}`, text);
    a.href = href;
    a.target = "_blank";
    a.rel = "noopener";
    return a;
  };
  const safePdf = links.pdf && /^https:\/\//.test(links.pdf) ? links.pdf : "";
  if (safePdf && /^\d+$/.test(d.pdfPage)) foot.push(link(`${safePdf}#page=${d.pdfPage}`, `${t("openPdf")} ${d.bookPage})`, "pdf"));
  if (safePdf && /^\d+$/.test(d.invPdfPage)) foot.push(link(`${safePdf}#page=${d.invPdfPage}`, `${t("invForm")} ${d.invBookPage})`));
  if (links.ddscode) foot.push(link(links.ddscode, t("openDdscode")));
  foot.push(el("span", "dd-src", t("defNote")));
  $("dd-foot").replaceChildren(...foot);
}

export function setDefLoading() {
  const $ = (id: string) => document.getElementById(id)!;
  for (const id of ["dd-group", "dd-en"]) $(id).textContent = "";
  $("dd-title").textContent = t("defLoading");
  $("dd-chips").replaceChildren();
  $("dd-foot").replaceChildren();
  $("dd-body").replaceChildren(el("p", "dd-empty", "…"));
}
