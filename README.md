# QQ / 微信表情包导出助手

Windows 本地 QQNT 和微信 4.x 收藏表情导出工具。微信部分基于现有开源项目，复用数据库解密、表情解析与原格式导出逻辑；GIF 会按原始字节保留，不转换成静态图片。

## 运行

需要 Windows、Python 3.10+ 和已登录的 Windows 微信 4.x。首次启动需联网安装 Python 依赖；也可以在安装好 Python 后双击 `启动助手.bat`：

```powershell
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e .
wechat-meme-export-gui
```

也可命令行查看帮助：`wechat-meme-export --help`。程序只在临时目录解密数据库，完成后自动清理；导出的图片保存在所选目录的 `images` 子目录。

## 微信使用范围

当前版本导出微信“我添加的表情”（自定义/收藏表情），不导出表情商店整套表情。目标是 Windows 微信 4.x；新版账号密钥扫描参考并适配到微信 4.1.12.26+ 的密钥结构。微信后续更新仍可能改变数据库结构或内存布局。获取密钥需微信保持登录；如果权限不足，程序会提示需要与微信相同权限运行。

如果列表显示未找到数据库，请在微信“设置 → 文件管理”中查看数据目录，在助手里点“选择数据文件夹并扫描”，选中微信数据目录、`xwechat_files` 或某个账号文件夹即可，助手会自动检索数据库。扫描后会尝试匹配正在登录的微信账号，匹配成功会自动选中并标记“当前登录”，同时填入密钥；匹配失败时会标记“未确认”，不会自动替你选错账号。这里只定位微信已有的数据，不需要手动导出或复制表情。微信 3.x 的 `WeChat Files` 存储格式暂不支持。

密钥仅在本机读取和使用。导出图片会从表情记录中的微信 CDN 地址下载；请勿分享解密密钥、数据库或包含 CDN 地址的索引 CSV。

## QQNT 使用范围

支持 Windows PC QQNT 的收藏表情。助手优先从 `C:\Users\Public\Documents\Tencent\QQ\UserDataInfo.ini` 读取用户数据目录；如果其中没有账号收藏目录，还会检查当前用户文档目录和本地固定盘根目录下的 `Tencent Files`。也可在窗口中手动选择数据文件夹。扫描范围为数字账号目录下的 `nt_qq/nt_data/Emoji/personal_emoji/Ori` 或 `personal-emoji/Ori`，列表显示账号目录标识和可识别图片数量。QQ 不提供可由本工具可靠读取的昵称或当前登录账号确认，因此请根据目录与表情数量自行选择。

选择导出目录后，助手会复制可识别的 PNG、JPEG、GIF、WebP、BMP 和 TIFF 文件，不会修改 QQ 原目录。文件格式按内容识别，因此即使 GIF 源文件扩展名错误或缺失，导出副本仍使用 `.gif` 且保留原始字节。未知格式会跳过并计入结果。旧版 QQ、手机 QQ 和市场表情包暂不支持。

如果扫描不到账号，请确认 QQNT 已登录并打开过收藏表情页，使收藏缓存写入本地；如果使用自定义数据位置，请手动选择配置文件中 `UserDataSavePath` 指向的目录。`nt_qq/global` 是全局目录，不代表账号收藏目录。

## 上游与许可

核心实现来自 [Ant39140/wechat_meme_export](https://github.com/Ant39140/wechat_meme_export)，MIT 许可，版权声明见 [LICENSE](LICENSE)。新版密钥扫描改编自 [wechatauto-replica](https://github.com/fanyuantaier/wechatauto-replica)，Apache-2.0 许可，见 [第三方许可](licenses/wechatauto-replica-Apache-2.0.txt)。原始仓库和参考包保存在被忽略的 `reference/` 目录供对照。
首次启动需 Windows Python 3.10+。启动脚本依次使用 `py -3`、`python`，并在 Codex 桌面环境下回退到随附的 Python；缺少依赖时会使用 pip 当前配置的包索引或镜像安装。
