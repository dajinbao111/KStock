use chrono::{Local, NaiveDate};
use rusqlite::{params, Connection, ErrorCode, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::Path};

mod storage;
pub use storage::open_installed;

pub type Result<T, E = String> = std::result::Result<T, E>;
const MAX_QTY: i64 = 1_000_000_000;
const ITEMS_SQL: &str = "SELECT i.id, i.name, i.spec, i.unit, i.opening_date, i.opening_qty,
    i.opening_qty + COALESCE((SELECT SUM(CASE m.kind WHEN 'in' THEN m.qty ELSE -m.qty END)
    FROM movements m WHERE m.item_id=i.id), 0) FROM items i ORDER BY i.id";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemFields {
    pub name: String,
    pub spec: String,
    pub unit: String,
}

#[derive(Debug, Serialize)]
pub struct Item {
    id: i64,
    #[serde(flatten)]
    fields: ItemFields,
    stock: i64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    In,
    Out,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Movement {
    pub kind: Kind,
    pub date: String,
    pub qty: i64,
    pub recipient: String,
    pub note: String,
    #[serde(default, rename = "monthOnly")]
    pub month_only: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LedgerItem {
    #[serde(flatten)]
    item: Item,
    opening_date: Option<String>,
    opening_qty: i64,
    movements: Vec<Movement>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ledger {
    initial_date: Option<String>,
    items: Vec<LedgerItem>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportItem {
    #[serde(flatten)]
    pub fields: ItemFields,
    pub opening_qty: i64,
    pub source_stock: i64,
    pub movements: Vec<Movement>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportBatch {
    pub source_name: String,
    pub opening_date: String,
    pub review_note: String,
    pub items: Vec<ImportItem>,
}

fn sql(error: rusqlite::Error) -> String {
    if matches!(&error, rusqlite::Error::SqliteFailure(e, _) if e.extended_code == rusqlite::ffi::SQLITE_CONSTRAINT_UNIQUE)
    {
        return "已存在名称、规格和单位完全相同的物品。".into();
    }
    if error.sqlite_error_code() == Some(ErrorCode::DatabaseBusy) {
        return "台账正在写入，请稍后重试。".into();
    }
    format!("数据库操作失败：{error}")
}

pub fn open(path: &Path) -> Result<Connection> {
    let mut conn = Connection::open(path).map_err(sql)?;
    conn.busy_timeout(std::time::Duration::from_secs(5))
        .map_err(sql)?;
    conn.execute_batch(include_str!("schema.sql"))
        .map_err(sql)?;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let has_reorder_level: bool = tx
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('items') WHERE name='reorder_level')",
            [],
            |row| row.get(0),
        )
        .map_err(sql)?;
    if has_reorder_level {
        tx.execute_batch("ALTER TABLE items DROP COLUMN reorder_level")
            .map_err(sql)?;
    }
    let version: i64 = tx
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(sql)?;
    if version < 1 {
        tx.execute_batch(
            "CREATE TABLE recipients (name TEXT PRIMARY KEY NOT NULL CHECK (length(trim(name)) > 0)) WITHOUT ROWID;",
        ).map_err(sql)?;
        collect_recipients(&tx)?;
        tx.pragma_update(None, "user_version", 1).map_err(sql)?;
    }
    tx.commit().map_err(sql)?;
    Ok(conn)
}

fn collect_recipients(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "INSERT INTO recipients (name) SELECT DISTINCT trim(recipient) FROM movements
         WHERE kind = 'out' ON CONFLICT(name) DO NOTHING;",
    )
    .map_err(sql)
}

pub fn list_recipients(conn: &Connection) -> Result<Vec<String>> {
    let mut stmt = conn
        .prepare("SELECT name FROM recipients ORDER BY name COLLATE NOCASE, name")
        .map_err(sql)?;
    let rows = stmt.query_map([], |row| row.get(0)).map_err(sql)?;
    rows.collect::<rusqlite::Result<_>>().map_err(sql)
}

pub fn add_recipient(conn: &Connection, name: &str) -> Result<()> {
    let name = name.trim();
    if name.is_empty() {
        return Err("请输入领用人姓名。".into());
    }
    let added = conn
        .execute(
            "INSERT INTO recipients (name) VALUES (?) ON CONFLICT(name) DO NOTHING",
            [name],
        )
        .map_err(sql)?;
    if added == 0 {
        return Err("该领用人已存在，请直接选择。".into());
    }
    Ok(())
}

fn check_fields(fields: &ItemFields) -> Result<()> {
    if fields.name.trim().is_empty() || fields.unit.trim().is_empty() {
        return Err("名称和单位不能为空。".into());
    }
    Ok(())
}

fn parse_date(date: &str) -> Result<NaiveDate> {
    let parsed =
        NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| format!("日期无效：{date}"))?;
    if parsed.to_string() != date
        || parsed < NaiveDate::from_ymd_opt(1900, 1, 1).unwrap()
        || parsed > Local::now().date_naive()
    {
        return Err(format!("日期无效或晚于今天：{date}"));
    }
    Ok(parsed)
}

fn check_movement(m: &Movement, earliest: Option<&str>) -> Result<()> {
    parse_date(&m.date)?;
    if earliest.is_some_and(|date| m.date.as_str() < date) {
        return Err(format!("{} 的流水早于期初盘点日。", m.date));
    }
    if !(1..=MAX_QTY).contains(&m.qty) {
        return Err("数量必须是 1 到 10 亿之间的整数。".into());
    }
    if m.month_only && matches!(m.kind, Kind::Out) {
        return Err("领用流水必须有具体日期。".into());
    }
    if matches!(m.kind, Kind::Out) && m.recipient.trim().is_empty() {
        return Err("请填写领用人。".into());
    }
    Ok(())
}

fn insert_item(
    conn: &Connection,
    fields: &ItemFields,
    date: Option<&str>,
    qty: i64,
) -> Result<i64> {
    check_fields(fields)?;
    conn.execute(
        "INSERT INTO items(name,spec,unit,opening_date,opening_qty) VALUES (?,?,?,?,?)",
        params![
            fields.name.trim(),
            fields.spec.trim(),
            fields.unit.trim(),
            date,
            qty
        ],
    )
    .map_err(sql)?;
    Ok(conn.last_insert_rowid())
}

pub fn save_item(conn: &Connection, id: Option<i64>, fields: &ItemFields) -> Result<i64> {
    let Some(id) = id else {
        return insert_item(conn, fields, None, 0);
    };
    check_fields(fields)?;
    let updated = conn
        .execute(
            "UPDATE items SET name=?,spec=?,unit=? WHERE id=?",
            params![
                fields.name.trim(),
                fields.spec.trim(),
                fields.unit.trim(),
                id
            ],
        )
        .map_err(sql)?;
    if updated == 0 {
        return Err("该物品不存在。".into());
    }
    Ok(id)
}

fn initial_date(conn: &Connection) -> Result<Option<String>> {
    conn.query_row(
        "SELECT opening_date FROM initial_import WHERE id=1",
        [],
        |row| row.get(0),
    )
    .optional()
    .map_err(sql)
}

fn read_item(row: &rusqlite::Row<'_>) -> rusqlite::Result<Item> {
    Ok(Item {
        id: row.get(0)?,
        fields: ItemFields {
            name: row.get(1)?,
            spec: row.get(2)?,
            unit: row.get(3)?,
        },
        stock: row.get(6)?,
    })
}

pub fn list_items(conn: &Connection) -> Result<Vec<Item>> {
    let mut stmt = conn.prepare(ITEMS_SQL).map_err(sql)?;
    let items = stmt.query_map([], read_item).map_err(sql)?;
    items.collect::<rusqlite::Result<Vec<_>>>().map_err(sql)
}

pub fn ledger(conn: &Connection, year: i32) -> Result<Ledger> {
    if !(1900..=9998).contains(&year) {
        return Err("年份无效。".into());
    }
    let from = format!("{year:04}-01-01");
    let before = format!("{:04}-01-01", year + 1);
    let mut stmt = conn.prepare(ITEMS_SQL).map_err(sql)?;
    let mut entries = stmt
        .query_map([], |row| {
            Ok(LedgerItem {
                item: read_item(row)?,
                opening_date: row.get(4)?,
                opening_qty: row.get(5)?,
                movements: Vec::new(),
            })
        })
        .map_err(sql)?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(sql)?;
    let mut stmt = conn.prepare("SELECT item_id,kind,date,qty,recipient,note,month_only FROM movements WHERE date >= ? AND date < ? ORDER BY item_id,date DESC,id DESC").map_err(sql)?;
    let mut rows = stmt.query(params![from, before]).map_err(sql)?;
    let mut pos = 0;
    while let Some(row) = rows.next().map_err(sql)? {
        let id: i64 = row.get(0).map_err(sql)?;
        while entries[pos].item.id < id {
            pos += 1;
        }
        let kind: String = row.get(1).map_err(sql)?;
        entries[pos].movements.push(Movement {
            kind: if kind == "in" { Kind::In } else { Kind::Out },
            date: row.get(2).map_err(sql)?,
            qty: row.get(3).map_err(sql)?,
            recipient: row.get(4).map_err(sql)?,
            note: row.get(5).map_err(sql)?,
            month_only: row.get(6).map_err(sql)?,
        });
    }
    let mut stmt = conn
        .prepare(
            "SELECT item_id, SUM(CASE kind WHEN 'in' THEN qty ELSE -qty END)
        FROM movements WHERE date < ? GROUP BY item_id ORDER BY item_id",
        )
        .map_err(sql)?;
    let mut rows = stmt.query([&from]).map_err(sql)?;
    let mut pos = 0;
    while let Some(row) = rows.next().map_err(sql)? {
        let id: i64 = row.get(0).map_err(sql)?;
        while entries[pos].item.id < id {
            pos += 1;
        }
        let carry: i64 = row.get(1).map_err(sql)?;
        entries[pos].opening_qty += carry;
        entries[pos].opening_date = Some(from.clone());
    }
    Ok(Ledger {
        initial_date: initial_date(conn)?,
        items: entries,
    })
}

fn insert_movement(conn: &Connection, item_id: i64, m: &Movement) -> Result<()> {
    let (kind, person) = match m.kind {
        Kind::In => ("in", ""),
        Kind::Out => ("out", m.recipient.trim()),
    };
    conn.execute("INSERT INTO movements(item_id,kind,date,qty,recipient,note,month_only) VALUES (?,?,?,?,?,?,?)",
        params![item_id, kind, m.date, m.qty, person, m.note.trim(), m.month_only]).map_err(sql)?;
    Ok(())
}

pub fn register(conn: &mut Connection, item_id: i64, movement: &Movement) -> Result<()> {
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    let earliest = initial_date(&tx)?;
    check_movement(movement, earliest.as_deref())?;
    let opening: i64 = tx
        .query_row(
            "SELECT opening_qty FROM items WHERE id=?",
            [item_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(sql)?
        .ok_or("该物品不存在。")?;
    if matches!(movement.kind, Kind::Out)
        && !tx
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM recipients WHERE name = ?)",
                [movement.recipient.trim()],
                |row| row.get::<_, bool>(0),
            )
            .map_err(sql)?
    {
        return Err("请从领用人档案选择领用人。".into());
    }
    insert_movement(&tx, item_id, movement)?;
    if matches!(movement.kind, Kind::Out) {
        let negative: Option<(String, i64)> = tx.query_row(
            "SELECT date, balance FROM (SELECT date, ? + SUM(SUM(CASE kind WHEN 'in' THEN qty ELSE -qty END))
             OVER (ORDER BY date) AS balance FROM movements WHERE item_id=? GROUP BY date)
             WHERE balance < 0 ORDER BY date LIMIT 1", params![opening, item_id], |row| Ok((row.get(0)?, row.get(1)?)),
        ).optional().map_err(sql)?;
        if let Some((date, balance)) = negative {
            return Err(format!(
                "库存不足：登记后 {date} 的库存将为 {balance}，未保存。"
            ));
        }
    }
    tx.commit().map_err(sql)
}

pub fn commit_import(conn: &mut Connection, batch: &ImportBatch) -> Result<()> {
    parse_date(&batch.opening_date)?;
    if batch.items.is_empty() || batch.source_name.trim().is_empty() {
        return Err("没有待导入的数据。".into());
    }
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(sql)?;
    if initial_date(&tx)?.is_some()
        || tx
            .query_row("SELECT EXISTS(SELECT 1 FROM items)", [], |r| {
                r.get::<_, bool>(0)
            })
            .map_err(sql)?
    {
        return Err("初始化导入仅可在空台账执行一次，现有数据未修改。".into());
    }
    tx.execute(
        "INSERT INTO initial_import(id,source_name,opening_date,review_note) VALUES (1,?,?,?)",
        params![
            batch.source_name,
            batch.opening_date,
            batch.review_note.trim()
        ],
    )
    .map_err(sql)?;
    for item in &batch.items {
        if !(0..=MAX_QTY).contains(&item.opening_qty) {
            return Err(format!("{}：期初库存无效。", item.fields.name));
        }
        let id = insert_item(
            &tx,
            &item.fields,
            Some(&batch.opening_date),
            item.opening_qty,
        )?;
        let mut days = BTreeMap::<&str, i64>::new();
        for movement in &item.movements {
            check_movement(movement, Some(&batch.opening_date))?;
            let delta = if matches!(movement.kind, Kind::In) {
                movement.qty
            } else {
                -movement.qty
            };
            *days.entry(&movement.date).or_default() += delta;
            insert_movement(&tx, id, movement)?;
        }
        let mut balance = item.opening_qty;
        for (date, change) in days {
            balance += change;
            if balance < 0 {
                return Err(format!(
                    "{}：{} 的库存会变为 {}。",
                    item.fields.name, date, balance
                ));
            }
        }
        if balance != item.source_stock {
            return Err(format!(
                "{}：计算库存 {balance} 与核对库存 {} 不一致。",
                item.fields.name, item.source_stock
            ));
        }
    }
    collect_recipients(&tx)?;
    tx.commit().map_err(sql)
}

#[cfg(test)]
mod tests;
