<p align="center">
  <img src="./src-tauri/icons/128x128.png" alt="KStock 应用图标" width="72" height="72">
</p>

<h1 align="center">KStock · 办公用品台账</h1>

<p align="center"><strong>把原有 Excel 台账搬进桌面应用，日常只登记入库和领用。</strong></p>
<p align="center">Windows x64 · Tauri 2 · React + TypeScript · SQLite</p>
<p align="center"><strong><a href="https://github.com/dajinbao111/KStock/releases/latest">下载 Windows 安装包</a></strong> · <a href="#快速上手">快速上手</a> · <a href="#界面预览">界面预览</a> · <a href="#excel-导入格式">Excel 导入格式</a> · <a href="#本机数据与备份">本机数据与备份</a> · <a href="#开发与打包">开发与打包</a></p>

![KStock 浅色库存首页：当前库存、零库存筛选和红色无库存标签](./docs/screenshots/inventory.png)

## 能做什么

| 场景 | 功能 |
| --- | --- |
| 管库存 | 维护名称、规格和单位；点击「零库存」筛出库存为 0 的物品，无库存用红色标签标记。 |
| 记流水 | 按名称、规格或单位模糊搜索物品；领用时从下拉名单选择领用人，记录日期和数量。登记不能导致负库存。 |
| 管领用人 | 在「领用人档案」新增姓名，也可在登记时直接新增。旧台账和新导入 Excel 中的领用人会去重加入名单。 |
| 查月报 | 按月查看期初、入库、出库和期末，领用明细最新在前；年度 Excel 的月份从新到旧。 |
| 迁移旧账 | 原样上传 `.xls` 或 `.xlsx`，预览四类数据、核对差异、导出校验表，确认后一次写入。 |
| 设置外观 | 右上角月亮／太阳按钮在浅色和深色间切换。默认浅色，记住上次选择。 |

不需要服务器或登录账号。台账只保存在本机，原始 Excel 不会被修改。

## 快速上手

1. **下载安装。** 在 [GitHub Releases](https://github.com/dajinbao111/KStock/releases/latest) 的 **Assets** 下载 `KStock-v…-windows-x64-setup.exe`，双击安装到当前用户可写的目录。也可按[开发与打包](#开发与打包)从源码启动。
2. **初始化台账。** 有旧 Excel 时，先进入「Excel 初始化」，不要提前新增物品。没有旧台账时，直接从「物品库存 → 新增物品」开始。
3. **日常登记。** 可从库存清单直接点「入库」或「领用」，也可在「出入库登记」中选择物品。领用时从下拉名单选择领用人；名单里没有的可以直接新增。
4. **查账与导出。** 在「月度台账」选月份核对数量和领用人；需要留档时，使用年度 Excel 导出。

## 界面预览

以下均为实际应用截图，使用虚构物品台账和领用人，不含真实业务数据。

### Excel 初始化 · 先校验，再写入

预览物品档案、期初库存、入库流水和领用流水。库存或月度领用不一致时，界面标出原表行号；可按凭证修正草稿，或者修改原表副本后重新上传。

![Excel 初始化：两条待核对差异、四类数据预览和导入确认区域](./docs/screenshots/excel-import.png)

### 月度台账 · 深色界面

每种物品一行，显示期初、入库、出库和期末；右侧可以展开领用记录，右上可导出同一年度的 Excel。

![深色月度台账：月份筛选、收发存汇总和年度导出](./docs/screenshots/monthly-report-dark.png)

<details>
<summary>查看逐笔领用明细截图</summary>

![领用明细弹窗：领用日期、人员、数量和备注](./docs/screenshots/issue-detail.png)

</details>

## Excel 导入格式

适用于下列结构的办公用品出入库表，而不是任意列名的 Excel。初始化仅可在空台账执行一次。

| 位置 | 要求 |
| --- | --- |
| 标题 | 含四位年份，例如 `2026年办公用品出入库登记表` |
| 固定列 | `序号`、`名称`、`单位`、`盘点（6.16）`、`库存`、`备注` |
| 月份列 | 每月两列，次行表头分别为 `入库`、`出库` |
| 名称单元格 | 首行为名称，换行后的内容为规格 |
| 领用备注 | 例如 `7.16 张三、李四各领取 1 个；7.18 王五领取一个` |

- **期初库存**取表头标注日期的盘点数，空值按 `0` 处理。原表只有月度入库数时，只按月记录，不推断实际入库日期。
- **领用备注**支持按人拆分“各领取”，并将“一个”“两盒”等写法解析为数字。
- **导入校验**同时比对「期初＋入库−出库」与原表库存、每月出库与备注合计。有差异或负库存时不会写入数据库。

## 本机数据与备份

- **台账位置：** `<安装目录>\data\inventory.sqlite3`，即应用可执行文件旁的 `data` 文件夹。目录不可写时会提示，不会改到其他位置创建空台账。外观偏好由本机 WebView 单独保存。
- **从旧版升级：** 关闭旧版后安装新版。若安装目录还没有数据库，首次打开会从 `%LOCALAPPDATA%\com.kstock.office\inventory.sqlite3` 复制完整台账。旧文件保留；若安装目录已有数据库，不覆盖、不合并。
- **升级至 v1.4.0：** 不再保留待补货设置。首次打开会自动升级数据库，保留物品档案、库存和出入库流水。
- **备份或换机：** 先关闭应用，再复制整个 `data` 文件夹。恢复时放到可执行文件旁；若目标已有数据，先备份目标的 `data` 文件夹。

真实 Excel、校验表、数据库和构建产物不纳入版本控制；测试使用虚构数据。

## 开发与打包

**环境：** Node.js 22.12+（或 20.19+）、Rust stable（MSVC 工具链）、Visual Studio C++ Build Tools、Windows SDK、Microsoft Edge WebView2 Runtime。

```powershell
npm ci
npm run tauri -- dev
```

```powershell
npm run test
cargo test --manifest-path src-tauri/Cargo.toml db::tests
npm run tauri -- build
```

NSIS 安装包生成在 `src-tauri/target/release/bundle/nsis/`，默认按当前 Windows 用户安装。
