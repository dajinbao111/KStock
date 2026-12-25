import * as XLSX from 'xlsx';
import { localDate, type ImportBatch, type Movement } from './model';

export type MonthTotals = { month: number; received: number; issued: number };
export type SourceRow = {
  row: number; name: string; spec: string; unit: string; opening: number; stock: number;
  remark: string; months: MonthTotals[];
};
export type SourceBook = { fileName: string; openingDate: string; rows: SourceRow[] };
export type RowCheck = {
  row: SourceRow; received: number; issued: number; detailed: number; calculated: number;
  issues: string[]; movements: Movement[];
};

const digits: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const maxQty = 1_000_000_000;
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function validDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function parseQty(token: string) {
  if (/^\d+$/.test(token)) return Number(token);
  if (/^[零〇一二两三四五六七八九]+$/.test(token)) return Number([...token].map(char => digits[char]).join(''));
  if (!/^(?:[一二两三四五六七八九]千)?(?:[零〇]?[一二两三四五六七八九]百)?(?:[零〇]?[一二两三四五六七八九]?十)?(?:[零〇]?[一二两三四五六七八九])?$/.test(token)) return NaN;
  let total = 0, digit = 0;
  for (const char of token) {
    if (char in digits) { digit = digits[char]; continue; }
    const place = char === '千' ? 1000 : char === '百' ? 100 : 10;
    total += (digit || 1) * place;
    digit = 0;
  }
  return total + digit;
}

export function parseRemarks(remark: string, year: number) {
  const movements: Movement[] = [], issues: string[] = [];
  const text = remark.normalize('NFKC');
  const segments = text.split(/(?<!\d)(?=\d{1,2}\s*[.月]\s*\d{1,2}(?!\d))/).map(s => s.replace(/^[\s;，,、。]+|[\s;，,、。]+$/g, '')).filter(Boolean);
  for (const segment of segments) {
    const match = /^(\d{1,2})\s*[.月]\s*(\d{1,2})\s*[日号]?\s*(.*)$/s.exec(segment);
    if (!match || !validDate(year, +match[1], +match[2])) { issues.push(`无法识别日期：${segment}`); continue; }
    const date = iso(year, +match[1], +match[2]);
    const actions = /\s*([\p{L}·]+?(?:\s*[、,，]\s*[\p{L}·]+?)*?)\s*(各\s*)?领(?:取|用)?\s*([0-9零〇一二两三四五六七八九十百千]+)\s*(?:[个本盒包支瓶把只粒张卡件卷袋套条枚根提份])?/uy;
    const body = match[3];
    let cursor = 0;
    if (!body) issues.push(`没有领用内容：${segment}`);
    while (cursor < body.length) {
      actions.lastIndex = cursor;
      const action = actions.exec(body);
      if (!action || action[1].includes('领')) { issues.push(`无法识别备注：${body.slice(cursor).trim()}`); break; }
      const people = action[1].split(/\s*[、,，]\s*/);
      const qty = parseQty(action[3]);
      if (people.length > 1 && !action[2]) issues.push(`多人领用未标明“各”：${action[0].trim()}`);
      else if (!Number.isSafeInteger(qty) || qty < 1 || qty > maxQty) issues.push(`领用数量无效：${action[0].trim()}`);
      else for (const recipient of people) movements.push({ kind: 'out', date, qty, recipient, note: '', monthOnly: false });
      cursor = actions.lastIndex;
      cursor += /^[\s;，,、。]*/.exec(body.slice(cursor))![0].length;
    }
  }
  return { movements, issues };
}

export function readWorkbook(data: ArrayBuffer | Uint8Array, fileName: string): SourceBook {
  const book = XLSX.read(data);
  for (const name of book.SheetNames) {
    const sheet = book.Sheets[name];
    if (!sheet['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const str = (r: number, c: number) => String(sheet[XLSX.utils.encode_cell({ r, c })]?.v ?? '').trim();
    const header = Array.from({ length: Math.min(30, range.e.r + 1) }, (_, r) => r)
      .find(r => str(r, 1) === '名称' && str(r, 2) === '单位' && str(r, 3).includes('盘点') && str(r, 4) === '库存' && str(r, 5) === '备注');
    if (header === undefined) continue;
    const y = +(Array.from({ length: header }, (_, r) => str(r, 0)).join(' ').match(/(\d{4})\s*年/)?.[1] ?? 0);
    if (y < 1900 || y > 9998) throw new Error('标题缺少年份，例如“2026年办公用品出入库登记表”。');
    const stamp = str(header, 3).match(/(\d{1,2})\s*[.月]\s*(\d{1,2})/);
    if (!stamp || !validDate(y, +stamp[1], +stamp[2])) throw new Error('盘点表头缺少有效日期，例如“盘点（6.16）”。');
    const openingDate = iso(y, +stamp[1], +stamp[2]);
    if (openingDate > localDate()) throw new Error('期初盘点日晚于今天。');
    const cols: { month: number; c: number }[] = [];
    for (let c = 6; c <= range.e.c; c += 2) {
      const title = str(header, c);
      if (!title && !str(header + 1, c) && !str(header + 1, c + 1)) continue;
      const month = +(title.match(/^(\d{1,2})\s*月$/)?.[1] ?? 0);
      if (month < 1 || month > 12 || month < +stamp[1] || cols.some(col => col.month === month) ||
          str(header + 1, c) !== '入库' || str(header + 1, c + 1) !== '出库') {
        throw new Error(`无法识别月度表头：${XLSX.utils.encode_col(c)} 列。`);
      }
      cols.push({ month, c });
    }
    if (!cols.length) throw new Error('未找到按月排列的入库、出库列。');
    cols.sort((a, b) => b.month - a.month);
    const num = (r: number, c: number, blankZero: boolean, negative = false) => {
      const address = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[address];
      if (cell?.t !== 'e' && blankZero && str(r, c) === '') return 0;
      const raw = str(r, c);
      const value = /^[+-]?\d+$/.test(raw) ? Number(raw) : NaN;
      if (cell?.t === 'e' || !Number.isSafeInteger(value) || value < (negative ? -maxQty : 0) || value > maxQty) {
        throw new Error(`${name}!${address} 的数量无效，请检查原表。`);
      }
      return value;
    };
    const rows: SourceRow[] = [];
    for (let r = header + 2; r <= range.e.r; r++) {
      const label = str(r, 1);
      if (!label && !str(r, 0) && !str(r, 2)) continue;
      if (!str(r, 0) && /^(?:合计|总计)$/.test(label) && !str(r, 2)) continue;
      if (!label || !str(r, 2)) throw new Error(`第 ${r + 1} 行缺少物品名称或单位。`);
      const [itemName, ...spec] = label.split(/\r\n?|\n/).map(s => s.trim());
      rows.push({ row: r + 1, name: itemName, spec: spec.join('\n').trim(), unit: str(r, 2),
        opening: num(r, 3, true), stock: num(r, 4, false, true), remark: str(r, 5),
        months: cols.map(({ month, c }) => ({ month, received: num(r, c, true), issued: num(r, c + 1, true) })),
      });
    }
    if (!rows.length) throw new Error('台账没有物品记录。');
    return { fileName, openingDate, rows };
  }
  throw new Error('未找到原格式台账。需要名称、单位、盘点、库存、备注，以及每月入库/出库列。');
}

export function checkWorkbook(book: SourceBook, today = localDate()): RowCheck[] {
  const year = +book.openingDate.slice(0, 4);
  const identities = new Set<string>();
  return book.rows.map(row => {
    const { movements, issues } = parseRemarks(row.remark, year);
    const people = new Map<number, number>();
    const months = new Set(row.months.map(m => m.month));
    for (const movement of movements) {
      const month = +movement.date.slice(5, 7);
      if (movement.date < book.openingDate || movement.date > today || !months.has(month)) issues.push(`领用日期不在台账范围内：${movement.date}`);
      people.set(month, (people.get(month) ?? 0) + movement.qty);
    }
    let received = 0, issued = 0;
    for (const { month, received: qty, issued: out } of row.months) {
      received += qty; issued += out;
      if (qty > 0) {
        const date = iso(year, month, 1);
        if (date > today) issues.push(`${month} 月入库晚于今天`);
        movements.push({ kind: 'in', date: date < book.openingDate ? book.openingDate : date, qty, recipient: '', note: '原表仅记录月入库合计，无具体日期', monthOnly: true });
      }
      const detail = people.get(month) ?? 0;
      if (detail !== out) issues.push(`${month} 月出库 ${out}，领用备注合计 ${detail}`);
    }
    const detailed = [...people.values()].reduce((sum, qty) => sum + qty, 0);
    const calculated = row.opening + received - issued;
    if (calculated !== row.stock) issues.push(`计算库存 ${calculated} 与核对库存 ${row.stock} 不一致`);
    const days = new Map<string, number>();
    for (const movement of movements) days.set(movement.date, (days.get(movement.date) ?? 0) + (movement.kind === 'in' ? movement.qty : -movement.qty));
    let stock = row.opening;
    for (const [date, qty] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
      stock += qty;
      if (stock < 0) { issues.push(`${date} 的流水会导致负库存（${stock}）`); break; }
    }
    if (calculated < 0 && stock >= 0) issues.push(`月度合计会导致负库存（${calculated}）`);
    const identity = JSON.stringify([row.name, row.spec, row.unit]);
    if (identities.has(identity)) issues.push('名称、规格和单位与其他物品重复');
    identities.add(identity);
    return { row, received, issued, detailed, calculated, issues, movements };
  });
}

export function prepareBatch(book: SourceBook, checks: RowCheck[], reviewNote: string): ImportBatch {
  if (checks.some(check => check.issues.length)) throw new Error('还存在未解决的校验问题。');
  return { sourceName: book.fileName, openingDate: book.openingDate, reviewNote,
    items: checks.map(({ row, movements }) => ({ name: row.name, spec: row.spec, unit: row.unit,
      openingQty: row.opening, sourceStock: row.stock, movements })),
  };
}
