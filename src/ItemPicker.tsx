import { useId, useState, type KeyboardEvent } from 'react';
import { Icon } from './Icon';
import { itemSearch, type Item } from './model';

export function ItemPicker({ items, item, onSelect }: { items: Item[]; item?: Item; onSelect: (id: number) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const matching = open ? items.filter(itemSearch(draft ?? '')) : [];
  const highlighted = matching[active];

  function choose(next: Item) {
    onSelect(next.id);
    setDraft(null);
    setOpen(false);
  }

  function keyboard(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (!open) setActive(event.key === 'ArrowUp' ? Math.max(0, items.filter(itemSearch(draft ?? '')).length - 1) : 0);
      else if (matching.length) {
        const index = (active + (event.key === 'ArrowDown' ? 1 : -1) + matching.length) % matching.length;
        setActive(index);
        document.getElementById(`${id}-${matching[index].id}`)?.scrollIntoView({ block: 'nearest' });
      }
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (highlighted) choose(highlighted);
    }
  }

  return <div className="item-picker">
    <label htmlFor={`${id}-input`}>物品</label>
    <div className="search"><Icon name="search"/><input id={`${id}-input`} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={highlighted ? `${id}-${highlighted.id}` : undefined}
      autoComplete="off" placeholder="输入名称、规格或单位后选择" value={draft ?? (item ? [item.name, item.spec].filter(Boolean).join(' · ').replace(/\s+/g, ' ') : '')}
      onFocus={event => { event.currentTarget.select(); setActive(0); setOpen(true); }} onClick={() => { if (!open) { setActive(0); setOpen(true); } }} onBlur={() => setOpen(false)}
      onChange={event => { setDraft(event.target.value); onSelect(0); setActive(0); setOpen(true); }} onKeyDown={keyboard}/></div>
    <div className="item-options" hidden={!open}>
      <ul id={`${id}-list`} role="listbox" aria-label="匹配物品">{matching.map((option, index) => <li id={`${id}-${option.id}`} key={option.id} role="option" aria-selected={index === active}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}><strong>{option.name}</strong>{option.spec && <span>{option.spec}</span>}<small>{option.stock} {option.unit}</small></li>)}</ul>
      {!matching.length && open && <p role="status">没有匹配的物品</p>}
    </div>
  </div>;
}
