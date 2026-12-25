import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';
import { makeLedgerExcel } from './exportWorkbook';
import { localDate, monthView, type Item, type ItemFields, type Ledger, type Movement, type Notify } from './model';
import { Icon } from './Icon';
import { ImportPanel } from './ImportPanel';
import { Modal } from './Modal';
import { ThemePicker } from './ThemePicker';

const nav = [
  { id: 'items', name: '物品库存', icon: 'box', text: '查看实时库存、维护物品档案和补货线。' },
  { id: 'register', name: '出入库登记', icon: 'transfer', text: '为已有物品登记入库或领用，库存自动更新。' },
  { id: 'reports', name: '月度台账', icon: 'report', text: '按月核对物品的入库、出库与每笔领用，并按年导出 Excel。' },
  { id: 'import', name: 'Excel 初始化', icon: 'upload', text: '上传原始台账，核对库存和领用明细，再确认写入。' },
] as const;
type Tab = (typeof nav)[number]['id'];

export function App() {
  const [tab, setTab] = useState<Tab>('items');
  const [items, setItems] = useState<Item[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean }>();
  const [itemEdit, setItemEdit] = useState<Item | 'new' | null>(null);
  const [selected, setSelected] = useState(0);
  const [kind, setKind] = useState<Movement['kind']>('in');
  const notify: Notify = (text, error = false) => setMessage({ text, error });
  async function refresh() {
    try { setItems(await api.items()); setLoadError(''); }
    catch (error) { setLoadError(String(error)); }
  }
  useEffect(() => { void refresh(); }, []);
  const active = nav.find(page => page.id === tab)!;
  const today = localDate();
  const low = items?.filter(item => item.reorderLevel !== null && item.stock < item.reorderLevel).length ?? 0;
  function goTo(next: Tab) { setMessage(undefined); setTab(next); }
  function register(itemId: number, next: Movement['kind']) {
    setSelected(itemId); setKind(next); goTo('register');
  }
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark"><Icon name="box" /></span><div><strong>办公用品台账</strong><small>KSTOCK</small></div></div>
      <div className="nav-label">工作台</div>
      <nav aria-label="工作台">{nav.map(page => <button className={tab === page.id ? 'nav active' : 'nav'} key={page.id} aria-current={tab === page.id ? 'page' : undefined} onClick={() => goTo(page.id)}><Icon name={page.icon}/>{page.name}{page.id === 'items' && low > 0 && <span className="nav-count">{low}</span>}</button>)}</nav>
      <div className="local-state"><span />本机台账<small>数据保存在安装目录的 data 文件夹</small></div>
    </aside>
    <main>
      <header className="topline"><span>工作台 <b>/</b> {active.name}</span><div className="topline-tools"><ThemePicker/><time dateTime={today}>{today}</time></div></header>
      <div className="content">
        <div className="page-heading"><div><h1>{active.name}</h1><p>{active.text}</p></div>{tab === 'items' && items && <button className="primary" onClick={() => setItemEdit('new')}><Icon name="plus"/>新增物品</button>}</div>
        {message && <div className={`notice ${message.error ? 'error' : 'success'}`} role={message.error ? 'alert' : 'status'}><Icon name={message.error ? 'alert' : 'check'}/><span>{message.text}</span><button className="icon-button" aria-label="关闭提示" onClick={() => setMessage(undefined)}><Icon name="close"/></button></div>}
        {loadError ? <div className="panel empty"><strong>无法打开台账</strong><p>{loadError}</p><button onClick={refresh}>重试</button></div> : !items ? <div className="panel empty" role="status">正在打开本机台账…</div> : <>
          {tab === 'items' && <Inventory items={items} low={low} edit={setItemEdit} register={register} openImport={() => goTo('import')}/>}
          {tab === 'register' && <Register items={items} selected={selected} setSelected={setSelected} kind={kind} setKind={setKind} today={today} refresh={refresh} notify={notify} add={() => setItemEdit('new')}/>}
          {tab === 'reports' && <Reports today={today} notify={notify}/>}
          <div hidden={tab !== 'import'}><ImportPanel initialized={items.length > 0} notify={notify} complete={async () => { await refresh(); goTo('items'); }}/></div>
        </>}
      </div>
    </main>
    {itemEdit && <ItemDialog item={itemEdit === 'new' ? undefined : itemEdit} close={() => setItemEdit(null)} saved={async id => { setItemEdit(null); await refresh(); if (tab === 'register') setSelected(id); notify('物品档案已保存。'); }}/>} 
  </div>;
}

function Inventory({ items, low, edit, register, openImport }: { items: Item[]; low: number; edit: (item: Item) => void; register: (id: number, kind: Movement['kind']) => void; openImport: () => void }) {
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const countZero = items.filter(item => item.stock === 0).length;
  const matching = items.filter(i => (!onlyLow || (i.reorderLevel !== null && i.stock < i.reorderLevel)) && `${i.name} ${i.spec} ${i.unit}`.toLowerCase().includes(search.trim().toLowerCase()));
  return <>
    <div className="metrics">
      <div className="metric"><span><Icon name="box"/>物品种类</span><strong>{items.length}</strong></div>
      <button className={`metric warning ${onlyLow ? 'chosen' : ''}`} aria-pressed={onlyLow} onClick={() => setOnlyLow(!onlyLow)}><span><Icon name="alert"/>待补货</span><strong>{low}</strong></button>
      <div className="metric"><span><Icon name="report"/>零库存</span><strong>{countZero}</strong></div>
    </div>
    <section className="panel">
      <div className="panel-header"><div><h2>库存清单</h2><p>{onlyLow ? '仅显示低于补货线的物品' : `${items.length} 种物品`}</p></div><label className="search"><Icon name="search"/><input aria-label="搜索物品" placeholder="搜索名称、规格或单位" value={search} onChange={e => setSearch(e.target.value)}/></label></div>
      {items.length === 0 ? <div className="empty"><span className="empty-icon"><Icon name="box"/></span><strong>还没有物品</strong><p>已有 Excel 台账？可以一次导入，不用逐项录入。</p><button onClick={openImport}><Icon name="upload"/>导入现有台账</button></div> : <div className="table-wrap"><table><thead><tr><th>物品 / 规格</th><th>单位</th><th className="number">当前库存</th><th className="number">补货线</th><th>状态</th><th>操作</th></tr></thead><tbody>
        {matching.map(item => { const warning = item.reorderLevel !== null && item.stock < item.reorderLevel; return <tr key={item.id}><td><strong>{item.name}</strong>{item.spec && <small>{item.spec}</small>}</td><td>{item.unit}</td><td className={`number stock ${warning ? 'low' : ''}`}>{item.stock}</td><td className="number">{item.reorderLevel ?? '—'}</td><td><span className={`tag ${warning ? 'warn' : item.stock ? 'ok' : ''}`}>{warning ? '待补货' : item.stock === 0 ? '无库存' : '正常'}</span></td><td><div className="row-actions"><button onClick={() => register(item.id, 'in')}>入库</button><button onClick={() => register(item.id, 'out')}>领用</button><button onClick={() => edit(item)}>编辑</button></div></td></tr>; })}
        {!matching.length && <tr><td colSpan={6} className="empty">没有符合条件的物品</td></tr>}
      </tbody></table></div>}
    </section>
  </>;
}

function ItemDialog({ item, close, saved }: { item?: Item; close: () => void; saved: (id: number) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const level = data.get('level');
    const fields: ItemFields = { name: String(data.get('name')).trim(), spec: String(data.get('spec')).trim(), unit: String(data.get('unit')).trim(), reorderLevel: level === '' ? null : Number(level) };
    setBusy(true); setError('');
    try { await saved(await api.saveItem(item?.id ?? null, fields)); }
    catch (error) { setError(String(error)); }
    finally { setBusy(false); }
  }
  return <Modal titleId="item-dialog-title" onCancel={() => { if (!busy) close(); }}>
    <form onSubmit={submit}><div className="editor-title"><h2 id="item-dialog-title">{item ? '编辑物品' : '新增物品'}</h2><button type="button" className="icon-button" disabled={busy} aria-label="关闭" onClick={close}><Icon name="close"/></button></div>
      <label>名称<input autoFocus required name="name" defaultValue={item?.name} placeholder="例如：面巾纸"/></label>
      <label>规格<textarea name="spec" defaultValue={item?.spec} placeholder="例如：维达 120 抽" rows={2}/></label>
      <div className="field-grid"><label>单位<input required name="unit" defaultValue={item?.unit} placeholder="例如：包"/></label><label>补货线<input name="level" type="number" min="0" max="1000000000" step="1" defaultValue={item?.reorderLevel ?? ''} placeholder="留空不提醒"/></label></div>
      <p className="hint">当前库存{item ? `为 ${item.stock} ${item.unit}，` : '从 0 开始，'}仅随入库、领用流水变化。</p>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="form-actions"><button type="button" disabled={busy} onClick={close}>取消</button><button className="primary" disabled={busy}>{busy ? '保存中…' : '保存物品'}</button></div>
    </form>
  </Modal>;
}

function Register({ items, selected, setSelected, kind, setKind, today, refresh, notify, add }: { items: Item[]; selected: number; setSelected: (id: number) => void; kind: Movement['kind']; setKind: (kind: Movement['kind']) => void; today: string; refresh: () => Promise<void>; notify: Notify; add: () => void }) {
  const [busy, setBusy] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [error, setError] = useState('');
  const item = items.find(i => i.id === selected);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!item) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setError('');
    try {
      await api.register(item.id, { kind, date: String(data.get('date')), qty: Number(data.get('qty')), recipient: String(data.get('recipient') ?? '').trim(), note: String(data.get('note')).trim(), monthOnly: false });
      await refresh();
      form.reset();
      notify(`${kind === 'in' ? '入库' : '领用'}登记已保存。`);
    } catch (error) { setError(String(error)); }
    finally { setBusy(false); }
  }
  if (!items.length) return <div className="panel empty"><strong>请先添加物品</strong><p>登记入库或领用时，需要选择一个已有物品。</p><button className="primary" onClick={add}><Icon name="plus"/>新增物品</button></div>;
  return <section className="panel form-panel"><div className="panel-header"><div><h2>登记流水</h2><p>库存不足时，不会保存领用流水。</p></div></div>
    <form onSubmit={submit} className="form-body"><fieldset disabled={busy}>
      <div className="segments" aria-label="流水类型"><button type="button" aria-pressed={kind === 'in'} onClick={() => { setKind('in'); setError(''); }}>入库</button><button type="button" aria-pressed={kind === 'out'} onClick={() => { setKind('out'); setError(''); }}>领用</button></div>
      <label>筛选物品<input type="search" placeholder="输入名称或规格缩小列表" value={itemSearch} onChange={e => setItemSearch(e.target.value)}/></label>
      <label>物品<select required value={selected || ''} onChange={e => setSelected(Number(e.target.value))}><option value="">请选择物品</option>{items.filter(i => i.id === selected || `${i.name} ${i.spec}`.toLowerCase().includes(itemSearch.trim().toLowerCase())).map(i => <option key={i.id} value={i.id}>{i.name}{i.spec && ` · ${i.spec.replace(/\n/g, ' ')}`}</option>)}</select></label>
      {item && <p className="hint">当前库存：<strong>{item.stock} {item.unit}</strong>{item.reorderLevel !== null && item.stock < item.reorderLevel && ' · 待补货'}</p>}
      <div className="field-grid"><label>日期<input name="date" type="date" defaultValue={today} min="1900-01-01" max={today} required/></label><label>数量{item ? `（${item.unit}）` : ''}<input name="qty" type="number" min="1" max="1000000000" step="1" required placeholder="请输入正整数"/></label></div>
      {kind === 'out' && <label>领用人<input name="recipient" required placeholder="输入实际领用人姓名"/></label>}
      <label>备注<textarea name="note" rows={2} placeholder="可选"/></label>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="form-actions"><button disabled={!item || busy} className="primary">{busy ? '保存中…' : kind === 'in' ? '确认入库' : '确认领用'}<Icon name="arrow"/></button></div>
    </fieldset></form>
  </section>;
}

function Reports({ today, notify }: { today: string; notify: Notify }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [loaded, setLoaded] = useState<{ year: number; ledger: Ledger }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<number>();
  const [search, setSearch] = useState('');
  const year = Number(month.slice(0, 4));
  const ledger = loaded?.year === year ? loaded.ledger : undefined;
  useEffect(() => {
    let canceled = false;
    setError('');
    if (year >= 1900 && year <= Number(today.slice(0, 4))) {
      api.ledger(year).then(ledger => { if (!canceled) setLoaded({ year, ledger }); }, error => { if (!canceled) setError(String(error)); });
    }
    return () => { canceled = true; };
  }, [year, today]);
  async function exportYear() {
    if (!ledger) return;
    setBusy(true);
    try {
      if (await api.saveExcel(year, await makeLedgerExcel(ledger, year))) notify('年度 Excel 已保存。');
    } catch (error) { notify(String(error), true); }
    finally { setBusy(false); }
  }
  const shown = ledger?.items.filter(item => `${item.name} ${item.spec}`.toLowerCase().includes(search.trim().toLowerCase()));
  const active = ledger?.items.find(item => item.id === selected);
  const detail = active && monthView(active, month);
  return <>
    <section className="panel"><div className="panel-header report-header"><div><h2>月度汇总</h2><p>每种物品按档案单位统计</p></div><div className="tools"><input type="month" aria-label="统计月份" value={month} min="1900-01" max={today.slice(0, 7)} onChange={e => { if (e.target.value) { setMonth(e.target.value); setSelected(undefined); } }}/><button onClick={exportYear} disabled={!ledger?.items.length || busy}><Icon name="download"/>{busy ? '正在导出…' : `导出 ${year} 年 Excel`}</button></div></div>
      {error ? <p className="empty inline-error" role="alert">{error}</p> : !ledger ? <p className="empty">{year < 1900 || year > Number(today.slice(0, 4)) ? '请选择有效月份' : '正在读取台账…'}</p> : shown && ledger.items.length > 0 ? <>
        <div className="table-tools"><label className="search"><Icon name="search"/><input aria-label="筛选月报物品" placeholder="搜索名称或规格" value={search} onChange={e => setSearch(e.target.value)}/></label></div>
        {ledger.initialDate && month < ledger.initialDate.slice(0, 7) && <p className="table-tools hint">此月早于初始化盘点，无历史流水。</p>}
        <div className="table-wrap"><table><thead><tr><th>物品 / 规格</th><th>单位</th><th className="number">期初</th><th className="number">入库</th><th className="number">出库</th><th className="number">期末</th><th>领用明细</th></tr></thead><tbody>
          {shown.map(item => { const m = monthView(item, month); return <tr key={item.id}><td><strong>{item.name}</strong>{item.spec && <small>{item.spec}</small>}</td><td>{item.unit}</td><td className="number">{m.opening}</td><td className="number">{m.received}</td><td className="number">{m.issued}</td><td className="number stock">{m.closing}</td><td>{m.recipients.length ? <button className="text-button" onClick={() => setSelected(item.id)}>{m.recipients.length} 笔 · 查看</button> : '—'}</td></tr>; })}
          {!shown.length && <tr><td className="empty" colSpan={7}>没有符合条件的物品</td></tr>}
        </tbody></table></div>
      </> : <div className="empty">暂无物品台账</div>}
    </section>
    {active && detail && <Modal className="detail" titleId="detail-title" onCancel={() => setSelected(undefined)}><div className="editor-title"><h2 id="detail-title">{active.name} · 领用明细</h2><button autoFocus className="icon-button" aria-label="关闭" onClick={() => setSelected(undefined)}><Icon name="close"/></button></div><p className="hint">{month} · 出库 {detail.issued} {active.unit}</p><div className="table-wrap"><table><thead><tr><th>日期</th><th>领用人</th><th className="number">数量</th><th>备注</th></tr></thead><tbody>{detail.recipients.map((m, index) => <tr key={index}><td>{m.date}</td><td>{m.recipient}</td><td className="number">{m.qty}</td><td>{m.note || '—'}</td></tr>)}</tbody></table></div></Modal>}
  </>;
}
