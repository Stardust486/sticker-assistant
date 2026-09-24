from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class WeChatDatabase:
    path: Path
    account_dir: Path
    modified_at: float
    size: int
    nickname: str | None = None


def _account_nickname(account_dir: Path) -> str | None:
    """Read the nickname from plaintext account metadata, when WeChat provides it."""
    # Some WeChat builds leave account metadata in a small profile file. Search
    # only shallow, clearly named files; contact.db is encrypted and needs a key.
    for filename in ("userinfo.json", "user_info.json", "account.json", "profile.json"):
        path = account_dir / filename
        try:
            import json

            data = json.loads(path.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError, UnicodeError):
            continue
        if isinstance(data, dict):
            for key in ("nickname", "nickName", "nick_name", "displayName", "display_name"):
                value = data.get(key)
                if isinstance(value, str) and value.strip():
                    return value.strip()
    return None


def default_wechat_roots() -> list[Path]:
    roots: list[Path] = []
    user_profile = os.environ.get("USERPROFILE")
    if user_profile:
        profile = Path(user_profile)
        roots.extend((profile / "Documents" / "xwechat_files", profile / "xwechat_files"))

        # Windows may redirect Documents to OneDrive or another drive.
        if os.name == "nt":
            try:
                import winreg

                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders") as key:
                    documents = winreg.QueryValueEx(key, "Personal")[0]
                roots.append(Path(os.path.expandvars(documents)) / "xwechat_files")
            except (ImportError, OSError):
                pass

    return list(dict.fromkeys(roots))


def discover_emoticon_databases(roots: list[Path] | None = None) -> list[WeChatDatabase]:
    candidates: list[WeChatDatabase] = []
    for root in roots or default_wechat_roots():
        if not root.exists():
            continue
        patterns = (
            "db_storage/emoticon/emoticon.db",                 # selected account folder
            "*/db_storage/emoticon/emoticon.db",               # xwechat_files folder
            "xwechat_files/*/db_storage/emoticon/emoticon.db", # Documents folder
            "*/xwechat_files/*/db_storage/emoticon/emoticon.db",
        )
        db_paths = {path for pattern in patterns for path in root.glob(pattern)}
        for db_path in db_paths:
            try:
                stat = db_path.stat()
            except OSError:
                continue
            candidates.append(
                WeChatDatabase(
                    path=db_path,
                    account_dir=db_path.parents[2],
                    modified_at=stat.st_mtime,
                    size=stat.st_size,
                    nickname=_account_nickname(db_path.parents[2]),
                )
            )
    return sorted(candidates, key=lambda item: item.modified_at, reverse=True)


def resolve_database(db: str | None, wechat_root: str | None = None, index: int = 1) -> Path:
    if db:
        return Path(db)

    roots = [Path(wechat_root)] if wechat_root else None
    candidates = discover_emoticon_databases(roots)
    if not candidates:
        raise FileNotFoundError("no emoticon.db found; pass --db explicitly or use --wechat-root")
    if index < 1 or index > len(candidates):
        raise IndexError(f"--db-index must be between 1 and {len(candidates)}")
    return candidates[index - 1].path
