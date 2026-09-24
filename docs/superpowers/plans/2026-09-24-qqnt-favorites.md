# QQNT 收藏表情导出实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 在现有 Windows 应用中添加 QQNT 收藏表情的账号扫描、账号选择与原格式导出。

**Architecture:** 新建一个标准库实现的 `qqnt.py`，负责配置路径解析、候选发现和安全复制；在现有 Tkinter 主窗口添加独立 QQNT 导出区域，复用输出目录与进度展示。微信模块不共享或改变密钥/数据库流程。

**Tech Stack:** Python 3.10+、Tkinter、pathlib、configparser、shutil；不增加第三方依赖。

**Spec:** `docs/superpowers/specs/2026-09-24-qqnt-favorites-design.md`

## 全局约束

- 仅支持 Windows PC QQNT 的 `personal_emoji/Ori` 或 `personal-emoji/Ori` 收藏目录。
- 账号必须由用户明确选择，不推断昵称或当前登录身份。
- 仅复制源文件；不修改或删除 QQ 数据。
- GIF 和其他已识别图片均按原字节复制，按内容决定输出扩展名。
- 不新增第三方依赖，也不复用 GPL-3.0 代码。
- 不改变微信现有解密与导出流程。

## 文件职责

- 新建 `src/wechat_meme_export/qqnt.py`：QQNT 配置读取、账号候选发现、图片格式识别和复制导出。
- 修改 `src/wechat_meme_export/gui.py`：增加 QQNT 页面/区域、账号和输出路径选择、后台导出及结果反馈。
- 修改 `README.md`：记录 QQNT 支持范围、发现路径与导出步骤。
- 修改 `STATE.md`：记录 QQNT 支持落地后的项目状态。

## 实施步骤

### 任务 1：实现 QQNT 数据发现和复制核心

1. 创建简单的账号候选数据结构，包含账号目录标识、收藏原图目录和图片数量。
2. 从 QQ 公共文档目录读取 `UserDataInfo.ini`，解析 `UserDataSavePath`；若该路径没有账号候选，再检查当前用户文档目录和本地固定盘根目录下的 `Tencent Files`。用户仍可手选数据根目录。
3. 只检查数字命名账号目录下的 `nt_qq/nt_data/Emoji/personal_emoji/Ori` 或 `personal-emoji/Ori`，跳过缺失或不可读目录。
4. 识别 PNG、JPEG、GIF、WebP、BMP、TIFF 魔数；复制时保留字节，使用识别出的扩展名。未知文件不复制。
5. 为目标文件名冲突添加稳定短哈希后缀；逐文件容错并返回成功、跳过和失败统计。

### 任务 2：接入 Tkinter 界面

1. 在主窗口增加“微信导出”和“QQNT 导出”分区或标签，默认入口不改变现有微信流程。
2. QQNT 区域提供自动发现与“选择数据文件夹并扫描”、账号候选下拉框、输出路径和导出按钮；自动发现到其他路径时更新路径框。
3. 扫描后列出账号目录标识及数量；没有昵称或当前登录确认时使用明确的中性文案。
4. 将目录扫描与复制放入后台线程，主线程通过 `after` 更新状态与进度。
5. 对没有账号、账号没有收藏表情、目标目录不可写等情况分别给出说明；完成时汇总成功、跳过、失败数。

### 任务 3：更新用户说明并检查变更

1. 在 README 中说明仅支持 Windows PC QQNT 收藏表情，及账号确认方式、输出结构和 GIF 保真行为。
2. 更新 STATE.md 的目标、已完成与限制/下一步。
3. 检查差异，确认没有变更微信解密逻辑、没有新增依赖、没有写入 QQ 源目录，并执行不涉及新增测试的语法与补丁格式检查。

## 人工验收关注点

- `UserDataInfo.ini` 缺失、格式异常或指向不可访问路径时，仍可手选数据目录。
- 账号目录存在但没有 `Ori` 子目录时，不能显示为可导出账号。
- 源文件无扩展名、扩展名错误或内容未知时，输出结果与提示准确。
- 同名目标文件冲突时，不覆盖用户已有导出文件。
- 大目录扫描/复制期间窗口保持响应；失败或部分失败时不报告整体成功。

## 执行方式

由当前会话按任务顺序原生执行；工作集中在一个新增扫描/复制模块、现有单文件 GUI 和文档，模块接口简单且彼此依赖明确。
