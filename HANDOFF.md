# 交接说明

## 项目目标

Windows 本地 QQNT / 微信表情导出助手。微信 4.x 支持自定义表情；QQ 支持 PC QQNT 收藏表情。导出原始 GIF 保留字节，静态图片可另存为 GIF 副本供微信自定义表情管理导入。

## 当前功能

- 微信与 QQ 页面可切换；导出密钥只在内存中使用，不显示、不写入文件。
- 选择微信数据目录后自动检索数据库并尝试匹配当前登录账号；不能确认时明确标记“未确认”。
- QQNT 扫描本地账号收藏目录；不猜测昵称或当前账号身份。
- 历史记录支持打开文件夹、筛选微信表情、重新导出/增量补充、移除记录或连本地图片一起删除。
- 历史记录可将 QQ 或微信导出图准备成微信 GIF 副本，按内容去重；原图保留。微信聊天中的普通图片消息不会被转换成表情消息，需从微信自定义表情管理导入生成的 GIF。
- 初音未来主题支持深浅两种配色，打包资源位于 `src/wechat_meme_export/assets/`。
- Windows 应用和安装包图标来自 `src/wechat_meme_export/assets/app_icon.ico`；图形是简洁的笑脸贴纸与导出箭头。

## 构建开箱即用安装包

在 Windows 项目根目录按顺序执行：

1. 安装 Python 3.10 或更新版本。
2. 双击 `启动助手.bat`，等待它创建 `.venv` 并安装运行依赖。网络受限时先配置 pip 镜像。
3. 双击 `build_exe.bat`。它会安装缺失的 PyInstaller，然后生成带软件图标的独立 GUI EXE，再用 Windows 自带 IExpress 封装带图标的安装程序。
4. 交付 `dist/QQ微信表情包导出助手-安装版.exe`。单独运行 `dist/QQ微信表情包导出助手.exe` 是免安装版本。

安装版按当前用户安装到 `%LOCALAPPDATA%\Programs\QQ微信表情包导出助手`，创建开始菜单入口、卸载注册项，并询问是否创建桌面快捷方式。安装时可选择立即启动。卸载会保留 `exports` 下已导出的表情和历史记录。

构建细节：PyInstaller 入口是 `packaging/gui_launcher.py`；IExpress 封装逻辑在 `packaging/build_installer.ps1`；安装和卸载行为分别在 `packaging/install.ps1` 与 `packaging/uninstall.ps1`。临时 payload 与 SED 文件只写入被忽略的 `build/`，发布产物只写入被忽略的 `dist/`。

## 验证与限制

- Python 源码可用 `.venv\Scripts\python.exe -m compileall -q src/wechat_meme_export` 做语法检查。
- `git diff --check` 检查空白错误。
- 运行安装器后检查开始菜单/可选桌面入口；通过 Windows“已安装的应用”运行卸载，确认导出目录保留。
- 微信密钥扫描受微信版本、登录状态和进程权限影响；未在真实用户数据库上保证适配。
- 本机当前 Git 分支为 `codex/qqnt-export`，尚未配置远程仓库。上传前需设置 Git remote（例如 `git remote add origin <仓库地址>`），再推送分支。

## 安全与提交注意

不要提交 `exports/`、`startup.log`、本地数据库/密钥、`.venv/`、`build/` 或 `dist/`。`keyboard-model/` 与本项目无关，不应随本仓库上传。修改完成后先检查 `git status` 和差异，再只暂存助手源码、资源、许可文件和项目文档。
