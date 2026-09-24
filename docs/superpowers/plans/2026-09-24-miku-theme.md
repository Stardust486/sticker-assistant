# 初音未来全局主题系统实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 为 QQ / 微信表情包导出助手实现可切换的初音主题、侧栏控制台主布局，以及可点击的最近表情预览带。

**Architecture:** 在独立 `theme.py` 中集中管理 MIKU LIVE / MIKU MIST 颜色和 Tk 样式；`MainApp` 持有当前主题并构建左导航、中间页面、右舞台卡和底部预览。筛选与成功窗口通过父窗口读取当前主题，图片素材放在 Python 包内，预览缩略图从最近一条可用导出记录按需加载。

**Tech Stack:** Python 3、Tkinter/ttk、现有 Pillow（可选）、ImageGen 2.5 生成 PNG 素材。

**Spec:** `docs/superpowers/specs/2026-09-24-miku-theme-design.md`

## Global Constraints

- 主题色仅使用藏蓝 `#17213B`、初音青 `#39C5BB`、雾白 `#F2FAFA`、舞台粉 `#F28CA8`。
- 不增加 UI 框架或图标依赖，优先使用 Tk/ttk 和 Canvas。
- 不改数据库扫描、密钥读取、下载、去重、QQNT 文件识别和 GIF 转换逻辑。
- 预览只读取本地导出内容；缩略图失败不能影响导出与历史功能。
- 初始主窗口约 1080×760，并可缩放；辅助窗口沿用相同主题 token。
- 生图素材提示词最多包含四种主题色，不生成文字、按钮或完整 UI 截图。
- 保留工作区中与本功能无关的既有改动，不暂存或改写它们。
- 按项目指令，不新增或运行测试；用静态语法检查、差异检查和可用时的界面启动检查验证。

## Review Focus

- 窄窗口/缩放：导航、操作区、舞台卡与预览带不重叠，窗口仍可操作。
- 无图片或 Pillow 缺失：主窗口显示空状态，导出与历史列表仍可使用。
- 混合微信/QQ历史记录：预览来自最近一条有图记录，点击按来源打开微信筛选或 QQ 文件夹。
- 辅助窗口已打开时切换主题：筛选窗口与完成窗口同步更新。
- Tk 图片引用与窗口关闭：图像不会因 Python 引用释放而闪失，销毁窗口后不残留回调。

---

### Task 1: 建立主题 token 与窗口级样式应用

**Files:**
- Create: `src/wechat_meme_export/theme.py`
- Modify: `src/wechat_meme_export/gui.py:1-60`

**Interfaces:**
- Produces `Theme` 数据类、`THEMES` 映射（键为 `miku_live`、`miku_mist`）、`configure_ttk(style, theme)`。
- `MainApp` 持有 `theme_name` 和 `theme_windows`；任何注册窗口可经 `apply_theme()` 按当前 token 更新。

- [x] 在 `theme.py` 定义两种主题，共享四个指定色值，只调整背景/前景映射、控件状态、字体和间距。
- [x] 用 `ttk.Style` 的 `clam` 主题配置 Frame、Label、Labelframe、Button、Entry、Combobox、Notebook、Treeview、Progressbar 与 Scrollbar 状态。
- [x] 在 `MainApp` 初始化处设置 1080×760、合理最小尺寸、默认 `miku_live`，并初始化可重绘窗口集合。
- [x] 定义 `register_theme_window(window)`、`unregister_theme_window(window)`、`set_theme(name)`；`set_theme` 更新全局 ttk 样式并通知已注册窗口的 `apply_theme(theme)`。
- [x] 检查 `theme.py` 与 GUI 导入可由 `python -m compileall src/wechat_meme_export` 编译；不启动导出任务。

### Task 2: 将主窗口调整为侧栏控制台结构

**Files:**
- Modify: `src/wechat_meme_export/gui.py:534-710` (`MainApp.build_ui` 及页面构建方法)

**Interfaces:**
- `MainApp` 提供 `show_page(name)`，页面名为 `wechat`、`qq`、`history`。
- `build_wechat_page(parent)`、`build_qq_page(parent)`、`build_history_page(parent)` 将既有控件放到指定内容容器，并保留原回调与控件属性名。

- [x] 将 Notebook 标签导航改为左侧纵向轨道导航，三个页面按钮调用 `show_page`；只创建一个内容页并按需切换显示。
- [x] 重排现有微信与 QQ 表单、目录选择、进度和导出按钮，复用既有 `StringVar`、回调、账号选择和密钥内存行为。
- [x] 增加右侧舞台卡占位容器，容纳角色图、当前页面短提示和最近导出摘要；使用 Canvas 绘制简洁斜切边/音波装饰，不放入表单路径。
- [x] 顶栏添加产品标识和主题选择控件；选择项调用 `set_theme`，页面切换只更新内容区和当前导航样式。
- [x] 主体使用 `grid` 权重和最小宽度，窗口收窄时舞台卡可隐藏/收缩，内容区保持纵向滚动或完整可达。
- [x] 手动核对旧控件字段与 `start_export`、`start_qqnt_export`、历史记录选择方法的引用仍一致。

### Task 3: 在布局稳定后生成并接入初音视觉素材

**Files:**
- Create: `src/wechat_meme_export/assets/miku_chibi.png`
- Create: `src/wechat_meme_export/assets/miku_decor.png`
- Modify: `src/wechat_meme_export/gui.py`（资产加载和舞台卡绘制）

**Interfaces:**
- 新增 `load_theme_assets()`，从包内 assets 读取资源；返回图像引用供 `MainApp` 生命周期持有。
- 舞台卡重绘时使用主视觉；Canvas 装饰在无 Pillow 时仍可由简易矢量元素替代。

- [x] 根据实际布局中的舞台卡比例，通过 image_gen 分别生成透明 Q 版半身主视觉和透明音波/音符/双马尾装饰素材；提示词限定藏蓝、初音青、雾白、舞台粉，不含文字。
- [x] 查看生成结果，选择边缘干净、适合小尺寸显示的版本；将 PNG 复制到包内 assets，确认应用运行不依赖生成目录。
- [x] 用 Pillow 对主视觉按卡片尺寸缩放；缺失 Pillow、文件或透明图读取失败时隐藏图像并保留卡片内文字状态。
- [x] 在 MIKU LIVE 与 MIKU MIST 中使用同一素材，通过底色/描边映射保持四色系统一致；显式保存 `PhotoImage` 引用。

### Task 4: 加入最近表情预览带与历史记录联动

**Files:**
- Modify: `src/wechat_meme_export/gui.py`（`MainApp.refresh_history`、导出完成回调、底部预览带）

**Interfaces:**
- `refresh_recent_preview()` 从 `history_paths` 读取最近一条存在图片的记录，最多生成五项 `(path, kind, photo)`。
- 点击回调：微信记录用该路径和 `added_stickers_index.csv` 打开 `StickerSelectionWindow`；QQ记录用 `os.startfile(path)` 打开目录。

- [x] 在主窗口底部建立水平缩略图容器和空状态；仅展示最近一条有图历史记录中的最多五张图片。
- [x] 微信记录从 `images/` 读取并按索引表过滤 `filtered_out` 项；QQ记录只选取支持的图片文件，跳过无法读取的图片。
- [x] 缩略图懒加载并限制尺寸，保留 `PhotoImage` 到控件/窗口字段；每次历史刷新或导出成功后重建预览。
- [x] 给微信和 QQ 缩略图绑定正确打开动作；路径缺失、图片已删除或 Pillow 不可用时显示空状态或文字卡，不抛出回调异常。
- [x] 点击左侧历史页打开既有详细历史列表时保留原选择、删除、打开目录和微信筛选功能。

### Task 5: 统一辅助窗口主题并完成静态核对

**Files:**
- Modify: `src/wechat_meme_export/gui.py:146-493` (`StickerSelectionWindow`)
- Modify: `src/wechat_meme_export/gui.py:494-533` (`SuccessWindow`)
- Modify: `README.md`
- Modify: `STATE.md`

**Interfaces:**
- 两种辅助窗口实现 `apply_theme(theme)` 并在创建/销毁时注册和注销。
- `MainApp.set_theme()` 对主窗口、仍打开的筛选窗和成功窗同步更新。

- [x] 将筛选窗口的背景、提示文字、图片卡、勾选状态、分页与按钮样式接到当前 token，保留筛选/转换行为。
- [x] 将成功窗口接到当前 token；主题切换后更新背景、摘要文字和动作按钮，不改变关闭回调。
- [x] 检查多个同时打开的辅助窗口，确保关闭窗口时安全注销；主窗口退出后不再调度主题更新。
- [x] 更新 README 的界面说明和主题切换行为，并在 STATE.md 记录完成项与仍存在的限制。
- [x] 运行 `python -m compileall src/wechat_meme_export` 与 `git diff --check`；若当前 Windows 会话允许启动界面，再只检查布局与关闭行为，不执行真实微信/QQ导出。

## Self-Review

- 规格覆盖：主题 tokens / 两个变体由 Task 1；侧栏布局、三页面与右舞台卡由 Task 2；生成素材由 Task 3；五张本地预览与按来源点击由 Task 4；辅助窗和文档由 Task 5。
- 不包含自动化测试步骤，遵守项目指令；手动 UI 检查和静态编译用于发现界面集成错误。
- 接口一致：任务 1 定义主题对象和应用方式；任务 2 创建页面容器；任务 3 使用舞台卡容器；任务 4 依赖 `history_paths`；任务 5 将辅助窗注册至同一主题控制器。
- 范围边界：密钥、数据库扫描、下载、去重、GIF 转换、QQNT 导出实现保持不变。


## Execution Notes

- 编译检查：`.venv\Scripts\python.exe -m compileall -q src/wechat_meme_export` 通过。
- 差异检查：`git diff --check` 通过。
- 手动启动检查：设置项目既有 Tcl/Tk 运行时路径后，窗口构造为 1080×760，三个页面均已建立；主应用已在当前桌面启动供查看。未运行数据库导出或自动化测试。
- 最终审查：已按主题规格审查；修复窄窗舞台卡折叠阈值、微信筛选状态预览、异常索引/素材加载，以及窗口关闭清理。
