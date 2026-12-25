import assert from 'node:assert/strict';
import test from 'node:test';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { checkWorkbook, parseRemarks, prepareBatch, readWorkbook, type SourceBook } from '../src/importWorkbook';
import { makeCheckExcel, makeLedgerExcel } from '../src/exportWorkbook';
import { itemSearch, monthView, type Ledger } from '../src/model';

const asOf = '2020-12-25';

test('物品查询支持跳字、规格和单位组合、全角与大小写', () => {
  const item = { name: '黑色中性笔', spec: 'A4\n0.5 mm', unit: '支' };
  for (const query of [' 黑笔  ａ４ 支 ', '中性', '0.5 mm', ' ']) assert.equal(itemSearch(query)(item), true, query);
  for (const query of ['笔黑', '中笔 盒', '黑色 文件']) assert.equal(itemSearch(query)(item), false, query);
});

test('解析多人、汉字数量、承接同日以及两位月份', () => {
  const result = parseRemarks('7.16 张三、李四各领取 1 个；10.12 王五领取一个、赵六领取两盒；12.23 王五领十一支', 2026);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.movements.map(m => [m.date, m.recipient, m.qty]), [
    ['2026-07-16', '张三', 1], ['2026-07-16', '李四', 1], ['2026-10-12', '王五', 1],
    ['2026-10-12', '赵六', 2], ['2026-12-23', '王五', 11],
  ]);
  for (const text of ['7.16 张三、李四领1个', '2.30 张三领1个', '7.16 张三领零个', '7.16 张三领1个；漏了一条']) {
    assert.notEqual(parseRemarks(text, 2026).issues.length, 0, text);
  }
});

test('从旧版 XLS 提取盘点与规格，区分负库存、月度差异、结存差异', () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['2020年办公用品出入库登记表'],
    ['序号', '名称', '单位', '盘点\n（6.16）', '库存', '备注', '6月', null, '7月'],
    [null, null, null, null, null, null, '入库', '出库', '入库', '出库'],
    [1, '订书机\n甲型', '个', 0, -1, '6.16 张三领一个', null, 1],
    [2, '铅笔', '支', 2, 1, '7.16 李四领一支', null, 1],
    [3, '文件夹', '个', null, 4, '', null, null, 3],
    [4, '笔记本', '本', 1, 2, '7.16 王五领一本', null, null, 2, 1],
  ]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, '办公用品');
  const source = readWorkbook(XLSX.write(book, { type: 'buffer', bookType: 'xls' }), '测试.xls');
  assert.equal(source.openingDate, '2020-06-16');
  assert.equal(source.rows[0].name, '订书机');
  assert.equal(source.rows[0].spec, '甲型');
  assert.equal(source.rows[2].opening, 0);
  const checks = checkWorkbook(source, asOf);
  assert.deepEqual(checks.filter(c => c.issues.length).map(c => c.row.row), [4, 5, 6]);
  assert.match(checks[0].issues.join(' '), /负库存/);
  assert.match(checks[1].issues.join(' '), /6 月出库 1，领用备注合计 0/);
  assert.match(checks[1].issues.join(' '), /7 月出库 0，领用备注合计 1/);
  assert.match(checks[2].issues.join(' '), /计算库存 3 与核对库存 4 不一致/);
  assert.throws(() => prepareBatch(source, checks, ''), /未解决/);
});

const clean: SourceBook = { fileName: '测试.xls', openingDate: '2020-06-16', rows: [
  { row: 4, name: '面巾纸', spec: '测试规格', unit: '包', opening: 2, stock: 3,
    remark: '6.16 张三领一个；7.16 张三领取一包；7.20 李四领一个', months: [
      { month: 6, received: 4, issued: 1 }, { month: 7, received: 0, issued: 2 },
    ] },
] };

test('校验通过后生成档案、期初、月入库和逐人出库；导出与原表结构匹配', async () => {
  const checks = checkWorkbook(clean, asOf);
  assert.deepEqual(checks[0].issues, []);
  const batch = prepareBatch(clean, checks, '凭证已核对');
  assert.equal(batch.items[0].openingQty, 2);
  assert.deepEqual(batch.items[0].movements.find(m => m.kind === 'in'), { kind: 'in', date: '2020-06-16', qty: 4,
    monthOnly: true, recipient: '', note: '原表仅记录月入库合计，无具体日期' });
  const ledger: Ledger = { initialDate: batch.openingDate, items: [{ ...batch.items[0], id: 1, openingDate: batch.openingDate, stock: 3 }] };
  const july = monthView(ledger.items[0], '2020-07');
  assert.deepEqual([july.opening, july.received, july.issued, july.closing], [5, 0, 2, 3]);
  assert.deepEqual(july.recipients.map(m => m.recipient), ['李四', '张三']);
  assert.equal(monthView(ledger.items[0], '2020-05').closing, 0);
  const output = await makeLedgerExcel(ledger, 2020);
  const [row] = readWorkbook(new Uint8Array(output), '导出.xlsx').rows;
  assert.equal(row.spec, '测试规格');
  assert.equal(row.stock, 3);
  assert.deepEqual(row.months.map(m => m.month), [12, 11, 10, 9, 8, 7, 6]);
  assert.deepEqual(row.months.slice(-2), [clean.rows[0].months[1], clean.rows[0].months[0]]);
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(output);
  const sheet = reloaded.getWorksheet('Sheet1')!;
  assert.equal(sheet.getCell('T1').master.address, 'A1');
  assert.match(sheet.getCell('E4').formula, /^D4\+G4-H4/);
  assert.equal(sheet.getCell('G2').text, '12月');
  assert.equal(sheet.getCell('S2').text, '6月');
  assert.equal(sheet.getCell('D4').value, 2);
  assert.equal(sheet.getCell('F4').text, '7.20李四领取1包；7.16张三领取1包；6.16张三领取1包');
  assert.equal(sheet.getColumn(2).width, 41.125);
  const checkOutput = await makeCheckExcel(clean, checks, new Map([[4, 2]]));
  await reloaded.xlsx.load(checkOutput);
  assert.equal(reloaded.getWorksheet('库存校验')!.getCell('L2').value, 1);
});
