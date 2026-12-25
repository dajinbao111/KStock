PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  spec TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (length(trim(unit)) > 0),
  reorder_level INTEGER CHECK (reorder_level >= 0),
  opening_date TEXT,
  opening_qty INTEGER NOT NULL DEFAULT 0 CHECK (opening_qty >= 0),
  UNIQUE (name, spec, unit)
);

CREATE TABLE IF NOT EXISTS movements (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id),
  kind TEXT NOT NULL CHECK (kind IN ('in', 'out')),
  date TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  recipient TEXT NOT NULL CHECK ((kind = 'out' AND length(trim(recipient)) > 0) OR (kind = 'in' AND recipient = '')),
  note TEXT NOT NULL,
  month_only INTEGER NOT NULL CHECK (month_only IN (0, 1) AND (month_only = 0 OR kind = 'in'))
);
CREATE INDEX IF NOT EXISTS movements_item_date ON movements(item_id, date, kind);

CREATE TABLE IF NOT EXISTS initial_import (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  source_name TEXT NOT NULL,
  opening_date TEXT NOT NULL,
  imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  review_note TEXT NOT NULL
);
