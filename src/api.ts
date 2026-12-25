import { invoke } from '@tauri-apps/api/core';
import type { ImportBatch, Item, ItemFields, Ledger, Movement } from './model';

export const api = {
  items: () => invoke<Item[]>('list_items'),
  saveItem: (id: number | null, fields: ItemFields) => invoke<number>('save_item', { id, fields }),
  recipients: () => invoke<string[]>('list_recipients'),
  addRecipient: (name: string) => invoke<void>('add_recipient', { name }),
  register: (itemId: number, movement: Movement) => invoke<void>('register', { itemId, movement }),
  ledger: (year: number) => invoke<Ledger>('ledger', { year }),
  importBatch: (batch: ImportBatch) => invoke<void>('commit_import', { batch }),
  saveExcel: (year: number | null, data: ArrayBuffer) =>
    invoke<boolean>('save_excel', new Uint8Array(data), { headers: { 'x-kstock-export': year === null ? 'check' : String(year) } }),
};
