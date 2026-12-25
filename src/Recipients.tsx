import { useState, type FormEvent } from 'react';
import { Icon } from './Icon';
import { Modal } from './Modal';

export function RecipientList({ recipients }: { recipients: string[] }) {
  return <section className="panel">
    <div className="panel-header"><div><h2>领用人名单</h2><p>{recipients.length} 位领用人</p></div></div>
    {recipients.length ? <div className="table-wrap"><table>
      <thead><tr><th scope="col">姓名</th></tr></thead>
      <tbody>{recipients.map(name => <tr key={name}><td>{name}</td></tr>)}</tbody>
    </table></div> : <div className="empty"><strong>还没有领用人</strong><p>点击「新增领用人」，录入后即可在领用登记中选择。</p></div>}
  </section>;
}

export function RecipientDialog({ close, save }: { close: () => void; save: (name: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    setBusy(true); setError('');
    try { await save(name); close(); }
    catch (error) { setError(String(error)); }
    finally { setBusy(false); }
  }
  return <Modal titleId="recipient-dialog-title" onCancel={() => { if (!busy) close(); }}>
    <form onSubmit={submit}>
      <div className="editor-title"><h2 id="recipient-dialog-title">新增领用人</h2><button type="button" className="icon-button" disabled={busy} aria-label="关闭" onClick={close}><Icon name="close"/></button></div>
      <label>姓名<input autoFocus required name="name" placeholder="例如：张三" disabled={busy}/></label>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="form-actions"><button type="button" disabled={busy} onClick={close}>取消</button><button className="primary" disabled={busy}>{busy ? '保存中…' : '保存领用人'}</button></div>
    </form>
  </Modal>;
}
