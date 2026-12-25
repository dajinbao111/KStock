use super::*;

fn fields(name: &str) -> ItemFields {
    ItemFields {
        name: name.into(),
        spec: "测试规格".into(),
        unit: "个".into(),
        reorder_level: Some(2),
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
    register(&mut conn, id, &movement(Kind::Out, "2020-06-21", 5, "张三")).unwrap();
    assert_eq!(list_items(&conn).unwrap()[0].stock, 0);
    assert_eq!(ledger(&conn, 2020).unwrap().items[0].movements.len(), 2);
}

#[test]
fn batch_rolls_back_on_negative_or_mismatch_and_remains_one_time_after_commit() {
    let mut conn = open(Path::new(":memory:")).unwrap();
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
    batch.items[1].source_stock = 0;
    commit_import(&mut conn, &batch).unwrap();
    let items = list_items(&conn).unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[1].stock, 0);
    assert_eq!(items[1].fields.reorder_level, Some(2));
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
