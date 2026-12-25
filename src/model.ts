export type Notify = (text: string, error?: boolean) => void;
export type ItemFields = { name: string; spec: string; unit: string; reorderLevel: number | null };
export type Item = ItemFields & { id: number; stock: number };
export type Movement = {
  kind: 'in' | 'out'; date: string; qty: number; recipient: string; note: string; monthOnly: boolean;
};
export type LedgerItem = Item & { openingDate: string | null; openingQty: number; movements: Movement[] };
export type Ledger = { initialDate: string | null; items: LedgerItem[] };
export type ImportItem = ItemFields & { openingQty: number; sourceStock: number; movements: Movement[] };
export type ImportBatch = { sourceName: string; openingDate: string; reviewNote: string; items: ImportItem[] };

export function localDate(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function monthView(item: LedgerItem, month: string) {
  let opening = item.openingDate && item.openingDate.slice(0, 7) <= month ? item.openingQty : 0;
  let received = 0, issued = 0;
  const recipients: Movement[] = [];
  for (const movement of item.movements) {
    const when = movement.date.slice(0, 7);
    if (when < month) opening += movement.kind === 'in' ? movement.qty : -movement.qty;
    if (when !== month) continue;
    if (movement.kind === 'in') received += movement.qty;
    else { issued += movement.qty; recipients.push(movement); }
  }
  return { opening, received, issued, closing: opening + received - issued, recipients };
}
