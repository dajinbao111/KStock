use super::{open, sql, Result};
use rusqlite::{
    backup::{Backup, StepResult},
    Connection, OpenFlags,
};
use std::{fs, path::Path, time::Duration};

pub fn open_installed(install_dir: &Path, legacy_dir: &Path) -> Result<Connection> {
    let data_dir = install_dir.join("data");
    let target = data_dir.join("inventory.sqlite3");
    let legacy = legacy_dir.join("inventory.sqlite3");
    let result = (|| {
        fs::create_dir_all(&data_dir).map_err(|error| error.to_string())?;
        if !target.try_exists().map_err(|error| error.to_string())?
            && legacy.try_exists().map_err(|error| error.to_string())?
        {
            migrate(&legacy, &target)
                .map_err(|error| format!("迁移旧台账 {} 失败：{error}", legacy.display()))?;
        }
        let conn = open(&target)?;
        conn.execute_batch("BEGIN IMMEDIATE; ROLLBACK;")
            .map_err(sql)?;
        Ok::<_, String>(conn)
    })();
    result.map_err(|error| format!("无法使用安装目录中的台账 {}。请检查目录写入权限或安装至当前用户可写的目录。详情：{error}", target.display()))
}

fn migrate(source: &Path, target: &Path) -> Result<()> {
    let parent = target
        .parent()
        .expect("target is inside the installation data directory");
    let snapshot = tempfile::Builder::new()
        .prefix(".inventory-migration-")
        .tempfile_in(parent)
        .map_err(|error| error.to_string())?
        .into_temp_path();
    let source =
        Connection::open_with_flags(source, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(sql)?;
    source.busy_timeout(Duration::from_secs(5)).map_err(sql)?;
    {
        let mut dest = Connection::open(&snapshot).map_err(sql)?;
        let backup = Backup::new(&source, &mut dest).map_err(sql)?;
        if !matches!(backup.step(-1).map_err(sql)?, StepResult::Done) {
            return Err("旧台账正在使用，请关闭旧版应用后重试。".into());
        }
    }
    match snapshot.persist_noclobber(target) {
        Ok(()) => Ok(()),
        Err(error) if error.error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}
