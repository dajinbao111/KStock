# KStock · 办公用品台账

一款单机 Windows 桌面应用，用于管理办公用品库存。界面使用 React + TypeScript，桌面端使用 Tauri，业务数据保存在本机 SQLite，不需要服务器或登录账号。

## 使用方式

- **有现成 Excel 台账**：在空台账中打开「Excel 初始化」，上传 `.xls` 或 `.xlsx`。预览物品档案、期初库存、入库流水、领用流水，核对或导出校验表。待核对项修正后，勾选确认并批量导入。不会改动原文件。
- **没有历史台账**：在「物品库存」新增物品，再登记入库。可以为每种物品单独设置补货线，实际库存低于该数时会提醒。
- 在「出入库登记」选择物品、日期、数量；领用还需填写领用人。可能造成负库存的登记不会保存。
- 在「月度台账」选择月份可查看每种物品的期初、入库、出库、期末和逐笔领用；可按原表结构导出整年的 `.xlsx`。
- 右上角「外观」可切换浅色、深色或跟随系统。默认跟随系统，偏好只保存在本机。

## Excel 导入格式

| 位置 | 要求 |
| --- | --- |
| 标题 | 含四位年份，例如 `2026年办公用品出入库登记表` |
| 固定列 | `序号`、`名称`、`单位`、`盘点（6.16）`、`库存`、`备注` |
| 月份列 | 每月两列，次行表头分别为 `入库`、`出库` |
| 名称单元格 | 首行为名称，换行后的内容为规格 |
| 领用备注 | 例如 `7.16 张三、李四各领取 1 个；7.18 王五领取一个` |

期初取盘点列，空值按 0 处理。原表只有月度入库数时，导入后仍按月份记录，不将其视为实际入库日期。系统逐行用「期初＋入库−出库」核对结存，并比对每月出库数和备注中的领用数。存在差异或负库存时，不会写入数据库。

## 开发、测试和打包

Windows 构建需要 Node.js 22.12+（或 20.19+）、Rust stable（MSVC 工具链）、Visual Studio C++ Build Tools、Windows SDK 和 Microsoft Edge WebView2 Runtime。

```powershell
npm ci
npm run tauri -- dev
```

```powershell
npm run test
cargo test --manifest-path src-tauri/Cargo.toml db::tests
npm run tauri -- build
```

NSIS 安装包生成在 `src-tauri/target/release/bundle/nsis/`。已有用户可在关闭应用后安装新版；默认数据目录不变。

## 本机数据

Windows 默认数据库：`%LOCALAPPDATA%\com.kstock.office\inventory.sqlite3`。备份时先关闭应用，再复制整个 `com.kstock.office` 目录。真实 Excel、校验表、数据库和构建产物不纳入版本控制；测试使用虚构数据。
