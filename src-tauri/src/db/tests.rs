use super::*;
use std::fs;

#[test]
fn fresh_database_is_created_only_in_installation_data_directory() {
    let root = tempfile::tempdir().unwrap();
    let install = root.path().join("安装目录");
    let legacy = root.path().join("旧目录");
    let conn = open_installed(&install, &legacy).unwrap();
    assert!(list_items(&conn).unwrap().is_empty());
    assert!(install.join("data/inventory.sqlite3").is_file());
    assert!(!legacy.exists());
}

#[test]
fn migrates_wal_and_does_not_replace_an_existing_installation_database() {
    let root = tempfile::tempdir().unwrap();
    let install = root.path().join("安装目录");
    let legacy = root.path().join("旧目录");
    fs::create_dir(&legacy).unwrap();
    let legacy_path = legacy.join("inventory.sqlite3");
    let mut old = open(&legacy_path).unwrap();
    old.execute_batch("PRAGMA wal_autocheckpoint=0").unwrap();
    let batch = ImportBatch {
        source_name: "测试.xls".into(),
        opening_date: "2020-06-16".into(),
        review_note: "已核对".into(),
        items: vec![ImportItem {
            fields: fields("订书机"),
            opening_qty: 4,
            source_stock: 3,
            movements: vec![movement(Kind::Out, "2020-06-20", 1, "张三")],
        }],
    };
    commit_import(&mut old, &batch).unwrap();
    old.execute_batch(
        "ALTER TABLE items ADD COLUMN reorder_level INTEGER CHECK (reorder_level >= 0);
         UPDATE items SET reorder_level=2;
         DROP TABLE recipients;
         PRAGMA user_version = 0;
         INSERT INTO movements(item_id,kind,date,qty,recipient,note,month_only)
         SELECT item_id,kind,date,qty,recipient,note,month_only FROM movements;",
    )
    .unwrap();
    assert!(legacy.join("inventory.sqlite3-wal").is_file());
    let mut installed = open_installed(&install, &legacy).unwrap();
    let items = list_items(&installed).unwrap();
    assert_eq!(items[0].stock, 2);
    assert_eq!(list_recipients(&installed).unwrap(), ["张三"]);
    let legacy_level: i64 = old
        .query_row("SELECT reorder_level FROM items", [], |row| row.get(0))
        .unwrap();
    assert_eq!(legacy_level, 2);
    assert!(installed
        .prepare("SELECT reorder_level FROM items")
        .is_err());
    assert_eq!(
        initial_date(&installed).unwrap().as_deref(),
        Some("2020-06-16")
    );
    assert_eq!(
        ledger(&installed, 2020).unwrap().items[0].movements[0].recipient,
        "张三"
    );
    register(
        &mut installed,
        items[0].id,
        &movement(Kind::In, "2020-06-22", 2, ""),
    )
    .unwrap();
    drop(installed);
    let reopened = open_installed(&install, &legacy).unwrap();
    assert_eq!(list_items(&reopened).unwrap()[0].stock, 4);
    assert_eq!(list_items(&old).unwrap()[0].stock, 2);
    assert_eq!(list_recipients(&reopened).unwrap(), ["张三"]);
    assert!(legacy_path.is_file());
}

#[test]
fn migration_failure_preserves_legacy_and_does_not_publish_an_empty_database() {
    let root = tempfile::tempdir().unwrap();
    let install = root.path().join("安装目录");
    let legacy = root.path().join("旧目录");
    fs::create_dir(&legacy).unwrap();
    let legacy_path = legacy.join("inventory.sqlite3");
    fs::write(&legacy_path, "不是 SQLite 文件").unwrap();
    let error = open_installed(&install, &legacy).unwrap_err();
    assert!(error.contains("迁移旧台账"), "{error}");
    assert_eq!(
        fs::read_to_string(&legacy_path).unwrap(),
        "不是 SQLite 文件"
    );
    let data_dir = install.join("data");
    assert_eq!(fs::read_dir(&data_dir).unwrap().count(), 0);
    fs::remove_file(&legacy_path).unwrap();
    save_item(&open(&legacy_path).unwrap(), None, &fields("白纸")).unwrap();
    assert_eq!(
        list_items(&open_installed(&install, &legacy).unwrap()).unwrap()[0]
            .fields
            .name,
        "白纸"
    );
}

#[test]
fn blocked_data_directory_reports_target_and_leaves_legacy_unchanged() {
    let root = tempfile::tempdir().unwrap();
    let install = root.path();
    let legacy = install.join("旧目录");
    fs::create_dir(&legacy).unwrap();
    let legacy_path = legacy.join("inventory.sqlite3");
    let old = open(&legacy_path).unwrap();
    save_item(&old, None, &fields("白纸")).unwrap();
    fs::write(install.join("data"), "占用目录名").unwrap();
    let error = open_installed(install, &legacy).unwrap_err();
    assert!(
        error.contains("目录写入权限") && error.contains("inventory.sqlite3"),
        "{error}"
    );
    assert_eq!(list_items(&old).unwrap()[0].fields.name, "白纸");
}

#[test]
fn ledger_orders_same_item_by_newest_date_then_last_entry() {
    let mut conn = open(Path::new(":memory:")).unwrap();
    let id = save_item(&conn, None, &fields("订书机")).unwrap();
    for name in ["较新", "补录旧单", "同日后登记"] {
        add_recipient(&conn, name).unwrap();
    }
    register(&mut conn, id, &movement(Kind::In, "2020-06-01", 10, "")).unwrap();
    register(&mut conn, id, &movement(Kind::Out, "2020-06-20", 1, "较新")).unwrap();
    register(
        &mut conn,
        id,
        &movement(Kind::Out, "2020-06-10", 1, "补录旧单"),
    )
    .unwrap();
    register(
        &mut conn,
        id,
        &movement(Kind::Out, "2020-06-20", 1, "同日后登记"),
    )
    .unwrap();
    let entries = ledger(&conn, 2020).unwrap();
    let movements = &entries.items[0].movements;
    assert_eq!(
        movements
            .iter()
            .map(|m| m.recipient.as_str())
            .collect::<Vec<_>>(),
        ["同日后登记", "较新", "补录旧单", ""]
    );
    assert_eq!(entries.items[0].item.stock, 7);
}
fn fields(name: &str) -> ItemFields {
    ItemFields {
        name: name.into(),
        spec: "测试规格".into(),
        unit: "个".into(),
    }
}

fn movement(kind: Kind, date: &str, qty: i64, person: &str) -> Movement {
    Movement {
        kind,
        date: date.into(),
        qty,
        recipient: person.into(),
        note: "".into(),
        month_only: false,
    }
}

#[test]
fn rejects_insufficient_and_backdated_issues_without_writing_a_movement() {
    let mut conn = open(Path::new(":memory:")).unwrap();
    let id = save_item(&conn, None, &fields("纸巾")).unwrap();
    add_recipient(&conn, "张三").unwrap();
    register(&mut conn, id, &movement(Kind::In, "2020-06-20", 5, "")).unwrap();
    assert!(
        register(&mut conn, id, &movement(Kind::Out, "2020-06-21", 6, "张三"))
            .unwrap_err()
            .contains("库存不足")
    );
    assert!(
        register(&mut conn, id, &movement(Kind::Out, "2020-06-19", 1, "张三"))
            .unwrap_err()
            .contains("2020-06-19")
    );
    assert!(
        register(&mut conn, id, &movement(Kind::Out, "2020-06-21", 1, " "))
            .unwrap_err()
            .contains("领用人")
    );
    assert!(register(&mut conn, id, &movement(Kind::In, "2020-06-31", 1, "")).is_err());
    assert!(register(&mut conn, id, &movement(Kind::In, "2020-06-21", 0, "")).is_err());
    assert!(
        register(&mut conn, id, &movement(Kind::Out, "2020-06-21", 1, "李四"))
            .unwrap_err()
            .contains("从领用人档案选择")
    );
    register(&mut conn, id, &movement(Kind::Out, "2020-06-21", 5, "张三")).unwrap();
    assert_eq!(list_items(&conn).unwrap()[0].stock, 0);
    assert_eq!(ledger(&conn, 2020).unwrap().items[0].movements.len(), 2);
}

#[test]
fn rejects_blank_and_duplicate_recipient_names_and_persists_trimmed_name() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("inventory.sqlite3");
    let conn = open(&path).unwrap();
    assert!(add_recipient(&conn, "　 \t").unwrap_err().contains("姓名"));
    add_recipient(&conn, " 张三　").unwrap();
    assert!(add_recipient(&conn, "张三").unwrap_err().contains("已存在"));
    drop(conn);
    assert_eq!(list_recipients(&open(&path).unwrap()).unwrap(), ["张三"]);
}

#[test]
fn batch_rolls_back_on_negative_or_mismatch_and_remains_one_time_after_commit() {
    let mut conn = open(Path::new(":memory:")).unwrap();
    add_recipient(&conn, "王五").unwrap();
    let mut batch = ImportBatch {
        source_name: "台账.xls".into(),
        opening_date: "2020-06-16".into(),
        review_note: "已核对".into(),
        items: vec![
            ImportItem {
                fields: fields("纸巾"),
                opening_qty: 3,
                source_stock: 3,
                movements: Vec::new(),
            },
            ImportItem {
                fields: fields("长尾夹"),
                opening_qty: 1,
                source_stock: -1,
                movements: vec![movement(Kind::Out, "2020-06-23", 2, "李四")],
            },
        ],
    };
    assert!(commit_import(&mut conn, &batch)
        .unwrap_err()
        .contains("库存会变为 -1"));
    assert!(list_items(&conn).unwrap().is_empty());
    batch.items[1].movements[0].qty = 1;
    assert!(commit_import(&mut conn, &batch)
        .unwrap_err()
        .contains("不一致"));
    assert!(initial_date(&conn).unwrap().is_none());
    assert_eq!(list_recipients(&conn).unwrap(), ["王五"]);
    batch.items[1].source_stock = 0;
    commit_import(&mut conn, &batch).unwrap();
    assert_eq!(list_recipients(&conn).unwrap(), ["李四", "王五"]);
    let items = list_items(&conn).unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[1].stock, 0);
    assert!(commit_import(&mut conn, &batch)
        .unwrap_err()
        .contains("一次"));
    assert!(register(
        &mut conn,
        items[0].id,
        &movement(Kind::In, "2020-06-15", 2, "")
    )
    .is_err());
    let report = ledger(&conn, 2020).unwrap();
    assert_eq!(report.initial_date.as_deref(), Some("2020-06-16"));
    assert_eq!(report.items[1].movements[0].recipient, "李四");
    assert_eq!(report.items[1].movements[0].date, "2020-06-23");
    let later = ledger(&conn, 2021).unwrap();
    assert_eq!(later.items[1].opening_qty, 0);
    assert!(later.items[1].movements.is_empty());
    assert_eq!(later.items[0].opening_qty, 3);
}
