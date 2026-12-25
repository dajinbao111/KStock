import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { api } from './api';
import { Icon } from './Icon';
import { newestFirst, type Notify } from './model';
import { Modal } from './Modal';
import { makeCheckExcel } from './exportWorkbook';
import { checkWorkbook, prepareBatch, readWorkbook, type SourceBook, type SourceRow } from './importWorkbook';

const previewTabs = ['校验表', '物品档案', '期初库存', '入库流水', '领用流水'] as const;
type PreviewTab = (typeof previewTabs)[number];

export function ImportPanel({ initialized, notify, complete }: { initialized: boolean; notify: Notify; complete: () => Promise<void> }) {
  const [source, setSource] = useState<SourceBook>();
  const [edits, setEdits] = useState(new Map<number, SourceRow>());
  const [tab, setTab] = useState<PreviewTab>('校验表');
  const [editorRow, setEditorRow] = useState<number>();
  const [onlyProblems, setOnlyProblems] = useState(true);
  const [review, setReview] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const book = useMemo(() => source && { ...source, rows: source.rows.map(row => edits.get(row.row) ?? row) }, [source, edits]);
  const checks = useMemo(() => book ? checkWorkbook(book) : [], [book]);
  const flagged = checks.filter(c => c.issues.length);
  const originalStocks = useMemo(() => new Map(source?.rows.map(row => [row.row, row.stock])), [source]);
  const editing = book?.rows.find(row => row.row === editorRow);
  const original = source?.rows.find(row => row.row === editorRow);
  const flows = useMemo(() => checks.flatMap(c => c.movements.map(m => ({ ...m, name: c.row.name, row: c.row.row }))).sort(newestFirst), [checks]);
  const receipts = flows.filter(m => m.kind === 'in');
  const issues = flows.filter(m => m.kind === 'out');

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true); setError(''); setSource(undefined); setEdits(new Map()); setReview(''); setConfirmed(false); setTab('校验表');
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('请上传不超过 20 MB 的 Excel 台账。');
      setSource(readWorkbook(await file.arrayBuffer(), file.name));
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }
  async function download() {
    if (!book) return;
    setBusy(true); setError('');
    try { if (await api.saveExcel(null, await makeCheckExcel(book, checks, originalStocks))) notify('库存校验表已保存。'); }
    catch (error) { setError(String(error)); }
    finally { setBusy(false); }
  }
  async function commit() {
    if (!book || initialized || flagged.length || !confirmed || (edits.size && !review.trim())) return;
    setBusy(true); setError('');
    try {
      await api.importBatch(prepareBatch(book, checks, review.trim()));
      await complete();
      notify(`初始化完成：已导入 ${book.rows.length} 种物品、${receipts.length} 笔入库、${issues.length} 笔领用。`);
    } catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  }
  const verified = checks.length - flagged.length;
  return <>
    {initialized && <div className="notice"><Icon name="alert"/><span>已有台账数据。仍可上传核对，但初始化导入只允许在空台账执行一次。</span></div>}
    {error && <div className="notice error" role="alert"><Icon name="alert"/><span>{error}</span></div>}
    <section className="panel import-intake">
      <span className="empty-icon"><Icon name="upload"/></span>
      <div><h2>{book ? book.fileName : '上传现有 Excel 台账'}</h2><p>{book ? `期初盘点 ${book.openingDate} · ${book.rows.length} 种物品 · 尚未写入数据库` : '支持原格式 .xls 和 .xlsx，无需拆表。原文件不会改动。'}</p></div>
      <label className="button primary file-button"><Icon name="upload"/>{book ? '更换文件' : '选择 Excel 文件'}<input type="file" aria-label="上传台账 Excel" accept=".xls,.xlsx" disabled={busy} onChange={choose}/></label>
    </section>
    {!book ? <section className="panel"><div className="panel-header"><div><h2>导入前会核对什么</h2><p>每行按期初＋入库−出库核对原表库存，同时比对月度出库和领用备注。</p></div></div><div className="intro-grid"><div><b>01</b><strong>识别原表</strong><p>按单元格内换行拆分名称和规格；期初以原表盘点日为准。</p></div><div><b>02</b><strong>预览与校验</strong><p>提取四类数据，拆分多人领用，识别汉字数量。月度入库不推定实际日期。</p></div><div><b>03</b><strong>确认导入</strong><p>先解决数量差异和负库存，再一次写入。未确认前不会落库。</p></div></div></section> : <>
      <div className={`notice ${flagged.length ? '' : 'success'}`} role="status"><Icon name={flagged.length ? 'alert' : 'check'}/><span><strong>{flagged.length ? `${flagged.length} 行待核对` : '校验通过'}</strong> · {verified} / {checks.length} 行通过{flagged.length > 0 && '。请根据原始凭证修正，或修订原表后重新上传。'}</span></div>
      <section className="panel"><div className="panel-header report-header"><div><h2>导入预览</h2><p>可以逐行核对，修改仅作用于本次导入草稿。</p></div><button onClick={download} disabled={busy}><Icon name="download"/>导出库存校验表</button></div>
        <div className="preview-tabs" aria-label="导入预览类型">{previewTabs.map(label => {
          const count = label === '入库流水' ? receipts.length : label === '领用流水' ? issues.length : book.rows.length;
          return <button key={label} type="button" aria-pressed={tab === label} onClick={() => setTab(label)}>{label}<small>{count}</small></button>;
        })}</div>
        {tab === '校验表' && <>
          <div className="table-tools"><label className="check"><input type="checkbox" checked={onlyProblems} onChange={e => setOnlyProblems(e.target.checked)}/>仅显示待核对</label></div>
          <div className="table-wrap"><table className="check-table"><thead><tr><th>原表行 / 物品</th><th className="number">期初</th><th className="number">入库</th><th className="number">出库</th><th className="number">计算库存</th><th className="number">原表库存</th><th>校验结果</th><th>操作</th></tr></thead><tbody>
            {(onlyProblems ? flagged : checks).map(c => <tr key={c.row.row}><td><strong>{c.row.name}</strong><small>第 {c.row.row} 行{edits.has(c.row.row) && ' · 已修正'}</small></td><td className="number">{c.row.opening}</td><td className="number">{c.received}</td><td className="number">{c.issued}</td><td className="number">{c.calculated}</td><td className="number">{originalStocks.get(c.row.row)}{c.row.stock !== originalStocks.get(c.row.row) && <small>核对值 {c.row.stock}</small>}</td><td>{c.issues.length ? <ul className="issues">{c.issues.map((issue, i) => <li key={i}>{issue}</li>)}</ul> : <span className="tag ok">通过</span>}</td><td><button className="text-button" onClick={() => setEditorRow(c.row.row)}>核对修正</button></td></tr>)}
            {onlyProblems && !flagged.length && <tr><td className="empty" colSpan={8}>无待核对项目。取消筛选可查看全部校验记录。</td></tr>}
          </tbody></table></div>
        </>}
        {(tab === '物品档案' || tab === '期初库存') && <div className="table-wrap"><table><thead><tr><th>原表行号</th><th>名称</th><th>规格</th><th>单位</th>{tab === '期初库存' && <><th>盘点日</th><th className="number">期初数量</th></>}</tr></thead><tbody>{book.rows.map(row => <tr key={row.row}><td>{row.row}</td><td><strong>{row.name}</strong></td><td className="multiline">{row.spec || '—'}</td><td>{row.unit}</td>{tab === '期初库存' && <><td>{book.openingDate}</td><td className="number">{row.opening}</td></>}</tr>)}</tbody></table></div>}
        {(tab === '入库流水' || tab === '领用流水') && <div className="table-wrap"><table><thead><tr><th>原表行 / 物品</th><th>{tab === '入库流水' ? '入库月份' : '领用日期'}</th>{tab === '领用流水' && <th>领用人</th>}<th className="number">数量</th><th>备注</th></tr></thead><tbody>{(tab === '入库流水' ? receipts : issues).map((m, i) => <tr key={i}><td><strong>{m.name}</strong><small>第 {m.row} 行</small></td><td>{m.monthOnly ? m.date.slice(0, 7) : m.date}</td>{tab === '领用流水' && <td>{m.recipient}</td>}<td className="number">{m.qty}</td><td>{m.note || '—'}</td></tr>)}{!(tab === '入库流水' ? receipts : issues).length && <tr><td className="empty" colSpan={5}>无流水记录</td></tr>}</tbody></table></div>}
      </section>
      {!initialized && <section className="panel confirm-panel"><div><h2>确认批量导入</h2><p>校验通过后才可写入本机数据库。</p></div>
        {edits.size > 0 && <label>修正依据<textarea rows={2} placeholder="请说明修正依据（例如补录了哪张凭证）" value={review} onChange={e => { setReview(e.target.value); setConfirmed(false); }}/></label>}
        <div className="confirm-line"><label className="check"><input type="checkbox" checked={confirmed} disabled={flagged.length > 0 || busy} onChange={e => setConfirmed(e.target.checked)}/>我已核对数据，确认导入</label><button className="primary" disabled={flagged.length > 0 || !confirmed || (edits.size > 0 && !review.trim()) || busy} onClick={commit}><Icon name="check"/>确认导入 {book.rows.length} 种物品</button></div>
      </section>}
    </>}
    {editing && original && <ReviewDialog row={editing} original={original} close={() => setEditorRow(undefined)} save={row => {
      setEdits(previous => { const next = new Map(previous); if (JSON.stringify(row) === JSON.stringify(original)) next.delete(row.row); else next.set(row.row, row); return next; });
      setConfirmed(false); setEditorRow(undefined);
    }}/>}
  </>;
}

function ReviewDialog({ row, original, close, save }: { row: SourceRow; original: SourceRow; close: () => void; save: (row: SourceRow) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    save({ ...row, opening: Number(data.get('opening')), stock: Number(data.get('stock')), remark: String(data.get('remark')).trim(),
      months: row.months.map(m => ({ month: m.month, received: Number(data.get(`in-${m.month}`)), issued: Number(data.get(`out-${m.month}`)) })) });
  }
  return <Modal className="review" titleId="review-title" onCancel={close}><form onSubmit={submit}>
    <div className="editor-title"><h2 id="review-title">第 {row.row} 行 · {row.name}</h2><button aria-label="关闭" className="icon-button" type="button" onClick={close}><Icon name="close"/></button></div>
    <p className="hint">只按真实凭证修正。原表库存 {original.stock}，原表期初 {original.opening}。</p>
    <div className="field-grid"><label>期初库存<input autoFocus required name="opening" type="number" min="0" max="1000000000" step="1" defaultValue={row.opening}/></label><label>核对库存<input required name="stock" type="number" min="0" max="1000000000" step="1" defaultValue={row.stock}/></label></div>
    <div className="table-wrap review-months"><table><thead><tr><th>月份</th><th>入库数量</th><th>出库数量</th></tr></thead><tbody>{row.months.map(m => <tr key={m.month}><td>{m.month} 月</td><td><input required aria-label={`${m.month} 月入库数量`} name={`in-${m.month}`} type="number" min="0" max="1000000000" step="1" defaultValue={m.received}/></td><td><input required aria-label={`${m.month} 月出库数量`} name={`out-${m.month}`} type="number" min="0" max="1000000000" step="1" defaultValue={m.issued}/></td></tr>)}</tbody></table></div>
    <label>领用备注<textarea name="remark" rows={4} defaultValue={row.remark} placeholder="例如：7.16 张三、李四各领取 1 个；7.17 王五领取一个"/></label>
    {row.remark !== original.remark && <p className="hint multiline">原表备注：{original.remark || '无'}</p>}
    <div className="form-actions"><button type="button" onClick={() => save(original)}>恢复原值</button><button type="button" onClick={close}>取消</button><button className="primary">保存并重新校验</button></div>
  </form></Modal>;
}
