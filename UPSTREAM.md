# Upstream reference

- Repository: https://github.com/Ant39140/wechat_meme_export
- Commit used: 908adfa (Initial release)
- License: MIT; keep the upstream LICENSE for redistributed source.
- Reused modules: database discovery/decryption, Weixin process key scan, custom sticker download/export, Tkinter GUI.
- GIFs are detected by file signature and written unchanged with a `.gif` suffix. Tkinter list thumbnails currently show a still frame.
- Local change: decrypted database is held in a temporary directory and removed automatically after export.
- Account key scan: adapted the Weixin 4.x `Config.Cipher` key-candidate scan and page-HMAC verification from `wechatauto-replica` 1.2.3 (Apache-2.0), because its release notes identify the older literal scan as broken on WeChat 4.1.12.26 and later. The upstream wheel is kept under ignored `reference/downloads/` for review; its license is included at `licenses/wechatauto-replica-Apache-2.0.txt`.
