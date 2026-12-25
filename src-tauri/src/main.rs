#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod db;

use db::{ImportBatch, Item, ItemFields, Ledger, Movement, Result};
use rusqlite::Connection;
use std::sync::{Mutex, MutexGuard};
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Manager, State,
};
use tauri_plugin_dialog::DialogExt;

struct Database(Mutex<Connection>);

impl Database {
    fn connection(&self) -> Result<MutexGuard<'_, Connection>> {
        self.0
            .lock()
            .map_err(|_| "台账连接不可用，请重启应用。".into())
    }
}

#[tauri::command]
async fn list_items(db: State<'_, Database>) -> Result<Vec<Item>> {
    db::list_items(&*db.connection()?)
}

#[tauri::command]
async fn save_item(db: State<'_, Database>, id: Option<i64>, fields: ItemFields) -> Result<i64> {
    db::save_item(&*db.connection()?, id, &fields)
}

#[tauri::command]
async fn register(db: State<'_, Database>, item_id: i64, movement: Movement) -> Result<()> {
    db::register(&mut *db.connection()?, item_id, &movement)
}

#[tauri::command]
async fn ledger(db: State<'_, Database>, year: i32) -> Result<Ledger> {
    db::ledger(&*db.connection()?, year)
}

#[tauri::command]
async fn commit_import(db: State<'_, Database>, batch: ImportBatch) -> Result<()> {
    db::commit_import(&mut *db.connection()?, &batch)
}

#[tauri::command]
async fn save_excel(app: AppHandle, request: Request<'_>) -> Result<bool> {
    let name = request
        .headers()
        .get("x-kstock-export")
        .and_then(|value| value.to_str().ok());
    let file_name = match name {
        Some("check") => "办公用品台账_库存校验.xlsx".to_owned(),
        Some(year) if year.len() == 4 && year.bytes().all(|b| b.is_ascii_digit()) => {
            format!("{year}年办公用品出入库登记表.xlsx")
        }
        _ => return Err("导出类型无效。".into()),
    };
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("无有效的 Excel 数据。".into());
    };
    let Some(file) = app
        .dialog()
        .file()
        .set_title("保存 Excel")
        .set_file_name(file_name)
        .add_filter("Excel 工作簿", &["xlsx"])
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = file
        .into_path()
        .map_err(|e| format!("无法访问保存路径：{e}"))?;
    std::fs::write(path, bytes).map_err(|e| format!("保存 Excel 失败：{e}"))?;
    Ok(true)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let conn = db::open(&dir.join("inventory.sqlite3")).map_err(std::io::Error::other)?;
            app.manage(Database(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_items,
            save_item,
            register,
            ledger,
            commit_import,
            save_excel
        ])
        .run(tauri::generate_context!())
        .expect("无法启动办公用品台账");
}
