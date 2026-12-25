import ExcelJS from 'exceljs';
import { monthView, type Ledger } from './model';
import type { RowCheck, SourceBook } from './importWorkbook';

export async function makeLedgerExcel(ledger: Ledger, year: number): Promise<ArrayBuffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Sheet1', { views: [{ state: 'frozen', xSplit: 2, ySplit: 3 }] });
  const sameYear = ledger.initialDate?.slice(0, 4) === String(year);
  const first = sameYear ? Number(ledger.initialDate!.slice(5, 7)) : 1;
  const period = Array.from({ length: 13 - first }, (_, index) => first + index);
  const end = 6 + period.length * 2;
  sheet.getRow(1).values = [`${year}年办公用品出入库登记表`];
  const stamp = sameYear ? `${first}.${Number(ledger.initialDate!.slice(8))}` : '1.1';
  sheet.getRow(2).values = ['序号', '名称', '单位', `盘点\n（${stamp}）`, '库存', '备注'];
  sheet.mergeCells(1, 1, 1, end);
  for (let c = 1; c < 7; c++) sheet.mergeCells(2, c, 3, c);
  for (const [i, month] of period.entries()) {
    const c = 7 + i * 2;
    sheet.getCell(2, c).value = `${month}月`;
    sheet.mergeCells(2, c, 2, c + 1);
    sheet.getCell(3, c).value = '入库';
    sheet.getCell(3, c + 1).value = '出库';
  }
  for (const [i, width] of [5.875, 41.125, 6.625, 10, 6.5, 34.5, ...period.flatMap(() => [8.625, 8.625])].entries()) {
    sheet.getColumn(i + 1).width = width;
  }
  for (const [index, item] of ledger.items.entries()) {
    const row = index + 4;
    const views = period.map(month => monthView(item, `${year}-${String(month).padStart(2, '0')}`));
    const last = views[views.length - 1];
    const remarks = views.flatMap(view => view.recipients.map(m => `${Number(m.date.slice(5, 7))}.${Number(m.date.slice(8))}${m.recipient}领取${m.qty}${item.unit}`));
    sheet.getRow(row).values = [index + 1, item.spec ? `${item.name}\n${item.spec}` : item.name, item.unit, views[0].opening, null,
      remarks.join('；'), ...views.flatMap(view => [view.received || null, view.issued || null])];
    const sums = period.map((_, i) => `+${sheet.getCell(row, 7 + i * 2).address}-${sheet.getCell(row, 8 + i * 2).address}`);
    sheet.getCell(row, 5).value = { formula: `D${row}${sums.join('')}`, result: last.closing };
    const remarkLines = Math.ceil(remarks.join('；').length / 20);
    const nameLines = [item.name, ...item.spec.split('\n')].filter(Boolean).reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 26)), 0);
    sheet.getRow(row).height = Math.min(409, Math.max(26, Math.max(nameLines, remarkLines) * 13));
  }
  const edge = { style: 'thin' as const, color: { argb: 'FF000000' } };
  const border = { top: edge, bottom: edge, left: edge, right: edge };
  for (let r = 1; r <= sheet.rowCount; r++) {
    if (r <= 3) sheet.getRow(r).height = 26;
    for (let c = 1; c <= end; c++) {
      const cell = sheet.getCell(r, c);
      cell.border = border;
      cell.font = { name: '宋体', size: r === 1 ? 20 : r <= 3 || (c !== 2 && c < 6) ? 12 : 10, bold: r <= 3 };
      cell.alignment = { vertical: 'middle', horizontal: r > 3 && c === 6 ? 'left' : 'center', wrapText: r <= 3 || c === 2 || c === 6 };
    }
  }
  return book.xlsx.writeBuffer();
}

export async function makeCheckExcel(source: SourceBook, checks: RowCheck[], originalStocks: Map<number, number>): Promise<ArrayBuffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('库存校验', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.addRow(['原表行号', '名称', '规格', '单位', `期初（${source.openingDate}）`, '入库', '出库', '领用明细', '计算库存', '原表库存', '核对库存', '差额（相比原表）', '校验结果']);
  for (const { row, received, issued, detailed, calculated, issues } of checks) {
    const original = originalStocks.get(row.row) ?? row.stock;
    sheet.addRow([row.row, row.name, row.spec, row.unit, row.opening, received, issued, detailed, calculated,
      original, row.stock, calculated - original, issues.join('；') || '通过']);
  }
  for (const [i, width] of [11, 29, 36, 8, 24, 10, 10, 12, 12, 12, 12, 19, 59].entries()) sheet.getColumn(i + 1).width = width;
  sheet.getRow(1).font = { name: '宋体', bold: true };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3EDE3' } };
  sheet.autoFilter = `A1:M${sheet.rowCount}`;
  return book.xlsx.writeBuffer();
}
