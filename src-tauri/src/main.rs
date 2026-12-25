#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod db;

use db::{ImportBatch, Item, ItemFields, Ledger, Movement, Result};
use rusqlite::Connection;
use std::{path::PathBuf, sync::Mutex};
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Manager, State,
};
use tauri_plugin_dialog::DialogExt;

struct Database {
    connection: Mutex<Option<Connection>>,
    install_dir: PathBuf,
    legacy_dir: PathBuf,
}

impl Database {
    fn access<T>(&self, action: impl FnOnce(&mut Connection) -> Result<T>) -> Result<T> {
        let mut connection = self
            .connection
            .lock()
            .map_err(|_| "台账连接不可用，请重启应用。")?;
        if connection.is_none() {
            *connection = Some(db::open_installed(&self.install_dir, &self.legacy_dir)?);
        }
        action(connection.as_mut().expect("connection is initialized"))
    }
}

#[tauri::command]
async fn list_items(db: State<'_, Database>) -> Result<Vec<Item>> {
    db.access(|conn| db::list_items(conn))
}

#[tauri::command]
async fn save_item(db: State<'_, Database>, id: Option<i64>, fields: ItemFields) -> Result<i64> {
    db.access(|conn| db::save_item(conn, id, &fields))
}

#[tauri::command]
async fn list_recipients(db: State<'_, Database>) -> Result<Vec<String>> {
    db.access(|conn| db::list_recipients(conn))
}

#[tauri::command]
async fn add_recipient(db: State<'_, Database>, name: String) -> Result<()> {
    db.access(|conn| db::add_recipient(conn, &name))
}

#[tauri::command]
async fn register(db: State<'_, Database>, item_id: i64, movement: Movement) -> Result<()> {
    db.access(|conn| db::register(conn, item_id, &movement))
}

#[tauri::command]
async fn ledger(db: State<'_, Database>, year: i32) -> Result<Ledger> {
    db.access(|conn| db::ledger(conn, year))
}

#[tauri::command]
async fn commit_import(db: State<'_, Database>, batch: ImportBatch) -> Result<()> {
    db.access(|conn| db::commit_import(conn, &batch))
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
            let exe = std::env::current_exe()?;
            let install_dir = exe
                .parent()
                .ok_or_else(|| std::io::Error::other("无法确定安装目录"))?;
            app.manage(Database {
                connection: Mutex::new(None),
                install_dir: install_dir.to_owned(),
                legacy_dir: app.path().app_local_data_dir()?,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_items,
            save_item,
            list_recipients,
            add_recipient,
            register,
            ledger,
            commit_import,
            save_excel
        ])
        .run(tauri::generate_context!())
        .expect("无法启动办公用品台账");
}
