// สร้าง bot-line/tnklegacy.gs จากโค้ดบอทเดิมใน b-clone/ (คงตรรกะเดิม ไม่เขียนใหม่)
//   node .dev/build-bot-legacy.mjs          → เขียนไฟล์
//   node .dev/build-bot-legacy.mjs --check  → เทียบกับไฟล์ที่มีอยู่ (exit 1 ถ้า b-clone เปลี่ยนแต่ยังไม่ได้สร้างใหม่)
// ทำอะไร: เริ่มจาก doPost + งานตามเวลาที่ส่งเข้ากลุ่ม → หาฟังก์ชัน/ตัวแปรระดับบนสุดที่เรียกใช้ต่อกันทั้งหมด → คัดลอกมาทั้งก้อน
//   แล้วแก้ 3 อย่างเท่านั้น: doPost→tnkDoPost_, ScriptApp.getService().getUrl()→tnkWebAppUrl_(), Logger→console
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// b-clone (ซอร์สบอทเดิม) อยู่ใน repo sales-insight และห้าม commit — ชี้ที่อื่นได้ด้วย env B_CLONE_DIR
const SRC = process.env.B_CLONE_DIR || path.join(root, '..', 'sales-insight', 'b-clone'), OUT = path.join(root, 'bot-line', 'tnklegacy.gs');
export const ENTRIES = ['doPost', 'triggerPushWeeklyToGroup_', 'triggerPushWeekly2ToGroup_', 'triggerPushSalesReportToGroup_', 'triggerPushBlitzReportToGroup_', 'sendMonthlyCompetitorReport_'];
const PROVIDED = new Set(['tnkProp_', 'tnkWebAppUrl_', 'Logger', 'BetterLog']);   // มีใน prelude ของไฟล์ที่สร้าง / ถูกแทนที่
const JS_GLOBAL_CALLS = new Set(('if for while switch catch function return typeof new parseInt parseFloat String Number Boolean isNaN isFinite Array Object Date RegExp Error ' +
  'encodeURIComponent decodeURIComponent encodeURI decodeURI escape unescape setTimeout require Set Map').split(' '));

/** หน้ากากโค้ด: 0 = โค้ด, 1 = สตริง/คอมเมนต์/regex (ไม่นับวงเล็บในนั้น) */
function mask(t) {
  const m = new Uint8Array(t.length); const stack = []; let i = 0; let prev = '';   // prev = อักขระโค้ดตัวสุดท้ายที่ไม่ใช่ช่องว่าง
  const lastWord = () => { const mm = /([A-Za-z_$][\w$]*)\s*$/.exec(t.slice(Math.max(0, i - 12), i)); return mm ? mm[1] : ''; };
  while (i < t.length) {
    const c = t[i], n = t[i + 1];
    if (c === '/' && n === '/') { const e = t.indexOf('\n', i); const end = e < 0 ? t.length : e; m.fill(1, i, end); i = end; continue; }
    if (c === '/' && n === '*') { const e = t.indexOf('*/', i + 2); const end = e < 0 ? t.length : e + 2; m.fill(1, i, end); i = end; continue; }
    if (c === '"' || c === "'") { let j = i + 1; while (j < t.length && t[j] !== c) { if (t[j] === '\\') j++; j++; } m.fill(1, i, j + 1); i = j + 1; prev = 'x'; continue; }
    if (c === '`') { let j = i + 1; m[i] = 1; while (j < t.length && t[j] !== '`') { if (t[j] === '\\') { m[j] = 1; m[j + 1] = 1; j += 2; continue; }
        if (t[j] === '$' && t[j + 1] === '{') { m[j] = 1; m[j + 1] = 1; let d = 1; j += 2; while (j < t.length && d) { if (t[j] === '{') d++; else if (t[j] === '}') { d--; if (!d) break; } j++; } j++; continue; }
        m[j] = 1; j++; } m[j] = 1; i = j + 1; prev = 'x'; continue; }
    if (c === '/') {
      const regexOk = !prev || '(,=:[!&|?{};+-*%<>~^'.includes(prev) || ['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new'].includes(lastWord());
      if (regexOk) { let j = i + 1, cls = false; while (j < t.length) { const d = t[j]; if (d === '\\') { j += 2; continue; } if (d === '\n') break; if (d === '[') cls = true; else if (d === ']') cls = false; else if (d === '/' && !cls) break; j++; }
        j++; while (/[a-z]/i.test(t[j] || '')) j++; m.fill(1, i, j); i = j; prev = 'x'; continue; }
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return m;
}

/** รายการระดับบนสุดของไฟล์: ฟังก์ชัน และการประกาศตัวแปร */
function topLevel(file, t) {
  const m = mask(t); const out = []; let depth = 0, i = 0;
  while (i < t.length) {
    if (m[i]) { i++; continue; }
    const c = t[i];
    if (depth === 0 && (i === 0 || /[\n;}\s]/.test(t[i - 1]))) {
      const rest = t.slice(i, i + 200);
      let mm = /^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(rest);
      if (mm) { const open = t.indexOf('{', i + mm[0].length); let d = 0, j = open; for (; j < t.length; j++) { if (m[j]) continue; if (t[j] === '{') d++; else if (t[j] === '}') { d--; if (!d) break; } }
        out.push({ kind: 'fn', name: mm[1], file, text: t.slice(i, j + 1) }); i = j + 1; continue; }
      mm = /^(var|const|let)\s+([A-Za-z_$][\w$]*)\s*=/.exec(rest);
      // ตัวแปรระดับบนสุดต้องชิดซ้าย (กันตัวแปรในฟังก์ชันที่สแกนพลาดมาปนเป็น global)
      if (mm && (i === 0 || t[i - 1] === '\n')) { let d = 0, j = i; for (; j < t.length; j++) { if (m[j]) continue; const ch = t[j]; if ('({['.includes(ch)) d++; else if (')}]'.includes(ch)) d--; else if (ch === ';' && d === 0) break; }
        out.push({ kind: 'var', name: mm[2], file, text: t.slice(i, j + 1) }); i = j + 1; continue; }
    }
    if (c === '{') depth++; else if (c === '}') depth--;
    i++;
  }
  return out;
}

const re = (n) => new RegExp('(?<![\\w$.])' + n.replace(/\$/g, '\\$') + '(?![\\w$])');
function transform(s) {
  return s.replace(/\bfunction\s+doPost\s*\(/, 'function tnkDoPost_(')
    .replace(/ScriptApp\.getService\(\)\.getUrl\(\)/g, 'tnkWebAppUrl_()')
    .replace(/\bUrlFetchApp\.fetch\s*\(/g, 'tnkFetch_(')                       // จดคำตอบลง log แชท (bot-line/chatlog.gs)
    .replace(/trackSheet\.appendRow\([^\n]*\);/g, '/* บันทึกแชทอยู่ที่ chatlog.gs */')
    .replace(/\bLogger\.(log|warn|error|info)\s*\(/g, 'console.$1(');
}

const PRELUDE = `
// ───────── พื้นฐานของโมดูล (ไม่ได้มาจาก b-clone) ─────────
var TNK_PROP_ALIASES_ = { TNK_LINE_ACCESS_TOKEN: ['LINE_CHANNEL_ACCESS_TOKEN'] };   // บอทนี้ใช้ token ตัวเดียวกับ Ranger (channel เดียวกัน)
var tnkPropCache_ = null;
/** อ่าน Script Property (ตัดช่องว่างหัวท้าย) · โหลดทั้งก้อนครั้งเดียวต่อการรัน — ตัวแปรระดับบนสุดด้านล่างเรียกทุกครั้งที่ไฟล์โหลด */
function tnkProp_(key, fallback) {
  if (!tnkPropCache_) { try { tnkPropCache_ = PropertiesService.getScriptProperties().getProperties() || {}; } catch (e) { tnkPropCache_ = {}; } }
  var v = tnkPropCache_[key];
  if ((v === undefined || v === null || String(v).trim() === '') && TNK_PROP_ALIASES_[key]) {
    for (var i = 0; i < TNK_PROP_ALIASES_[key].length; i++) { var a = tnkPropCache_[TNK_PROP_ALIASES_[key][i]]; if (a !== undefined && a !== null && String(a).trim() !== '') { v = a; break; } }
  }
  v = (v === undefined || v === null) ? '' : String(v).trim();
  return v !== '' ? v : (fallback === undefined ? '' : fallback);
}
/** ฐานลิงก์หน้าเว็บของระบบ TNK (เช็คอิน/วางแผน/รายงาน) — ต้องตั้ง TNK_WEBAPP_URL เป็น Web app ของ B (หรือ C) · ห้ามใช้ URL ของบอทนี้ (เป็นหน้าพิมพ์รายงาน Ranger) */
function tnkWebAppUrl_() { return tnkProp_('TNK_WEBAPP_URL'); }
`;

export function build() {
  const files = fs.readdirSync(SRC).filter((f) => /\.(js|gs)$/.test(f) && !f.startsWith('_') && f !== 'Ops.js').sort();
  const items = []; const shas = [];
  for (const f of files) { const t = fs.readFileSync(path.join(SRC, f), 'utf8'); shas.push(f + ':' + crypto.createHash('sha1').update(t).digest('hex').slice(0, 8)); items.push(...topLevel(f, t)); }
  const fns = new Map(); items.filter((x) => x.kind === 'fn').forEach((x) => { if (fns.has(x.name)) throw new Error('ฟังก์ชันซ้ำใน b-clone: ' + x.name); fns.set(x.name, x); });
  const vars = new Map();
  items.filter((x) => x.kind === 'var').forEach((x) => {
    const old = vars.get(x.name);
    if (!old || /tnkProp_\(/.test(x.text) || !/tnkProp_\(/.test(old.text)) vars.set(x.name, x);   // ซ้ำ: เอาตัวที่อ่านจาก Script Property
  });
  for (const e of ENTRIES) if (!fns.has(e)) throw new Error('ไม่พบฟังก์ชันตั้งต้น ' + e + ' ใน b-clone');
  const needF = new Set(), needV = new Set(); const q = [...ENTRIES];
  const visit = (name) => { if (PROVIDED.has(name) || needF.has(name) || needV.has(name)) return; if (fns.has(name)) { needF.add(name); q.push(fns.get(name)); } else if (vars.has(name)) { needV.add(name); q.push(vars.get(name)); } };
  ENTRIES.forEach((e) => { needF.add(e); });
  const work = ENTRIES.map((e) => fns.get(e));
  while (work.length) { const it = work.pop(); const body = it.text.replace(/^(var|const|let)\s+[\w$]+\s*=/, '');
    for (const n of [...fns.keys(), ...vars.keys()]) if (!PROVIDED.has(n) && re(n).test(body) && n !== it.name) {
      if (fns.has(n) && !needF.has(n)) { needF.add(n); work.push(fns.get(n)); } else if (!fns.has(n) && vars.has(n) && !needV.has(n)) { needV.add(n); work.push(vars.get(n)); } } }
  const order = (x) => files.indexOf(x.file) * 1e6 + items.indexOf(x);
  const chosenVars = [...needV].map((n) => vars.get(n)).sort((a, b) => order(a) - order(b));
  const chosenFns = [...needF].map((n) => fns.get(n)).sort((a, b) => order(a) - order(b));
  let out = '// ⚠️ ไฟล์นี้สร้างอัตโนมัติจาก b-clone/ ด้วย .dev/build-bot-legacy.mjs — ห้ามแก้ด้วยมือ (แก้แล้วจะถูกทับ)\n' +
    '// ต้นฉบับ: ' + shas.join(' ') + '\n' +
    '// โมดูลนี้คือ "หน้าที่ของบอท TNK ASSIS เดิม" (A/B) ทั้งหมด: ' + ENTRIES.join(', ') + '\n' +
    '// แก้เพียง 5 อย่างจากต้นฉบับ: doPost→tnkDoPost_ · UrlFetchApp.fetch→tnkFetch_ · เลิกเขียนแท็บ Track · ScriptApp.getService().getUrl()→tnkWebAppUrl_() · Logger→console\n' + PRELUDE +
    '\n// ───────── ตัวแปรตั้งค่าระดับบนสุด (จาก b-clone) ─────────\n' + chosenVars.map((v) => transform(v.text)).join('\n') + '\n';
  let lastFile = '';
  for (const f of chosenFns) { if (f.file !== lastFile) { out += '\n// ───────── ' + f.file + ' ─────────\n'; lastFile = f.file; } out += '\n' + transform(f.text) + '\n'; }
  out = out.replace(/\n/g, '\r\n');
  // ตรวจ: ไวยากรณ์ถูก · ไม่มีการเรียกฟังก์ชันที่ไม่ได้นิยามไว้ (เช่นฟังก์ชันของ B ที่ตกหล่น)
  try { new vm.Script(out, { filename: 'tnklegacy.gs' }); } catch (e) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT + '.bad', out); throw e; }
  const defined = new Set([...chosenFns.map((f) => f.name === 'doPost' ? 'tnkDoPost_' : f.name), 'tnkProp_', 'tnkWebAppUrl_', 'tnkFetch_']);
  for (const nm of out.matchAll(/function\s+([A-Za-z_$][\w$]*)\s*\(/g)) defined.add(nm[1]);   // ฟังก์ชันซ้อนในฟังก์ชัน
  for (const nm of out.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*function\b/g)) defined.add(nm[1]);   // ตัวแปรที่เป็นฟังก์ชัน
  const m = mask(out); const unresolved = new Set(); const callRe = /(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g; let mm;
  while ((mm = callRe.exec(out))) { if (m[mm.index]) continue; const n = mm[1]; if (!defined.has(n) && !JS_GLOBAL_CALLS.has(n) && !/function\s*$/.test(out.slice(Math.max(0, mm.index - 12), mm.index))) unresolved.add(n); }
  return { out, fns: chosenFns.map((f) => f.name), vars: chosenVars.map((v) => v.name), unresolved: [...unresolved], files: shas };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const r = build();
  if (r.unresolved.length) { console.error('❌ มีการเรียกฟังก์ชันที่ไม่มีนิยามในโมดูล: ' + r.unresolved.join(', ')); process.exit(1); }
  if (process.argv.includes('--check')) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (cur !== r.out) { console.error('❌ bot-line/tnklegacy.gs ไม่ตรงกับ b-clone — รัน node .dev/build-bot-legacy.mjs'); process.exit(1); }
    console.log('✔ tnklegacy.gs ตรงกับ b-clone'); process.exit(0);
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, r.out);
  console.log('เขียน ' + path.relative(root, OUT) + ': ฟังก์ชัน ' + r.fns.length + ' · ตัวแปร ' + r.vars.length + ' · ' + r.out.split('\n').length + ' บรรทัด');
  console.log('ฟังก์ชัน: ' + r.fns.join(', ')); console.log('ตัวแปร: ' + r.vars.join(', '));
}
