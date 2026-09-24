from __future__ import annotations

import configparser
import ctypes
import hashlib
import os
import shutil
from dataclasses import dataclass
from pathlib import Path
from typing import Callable


@dataclass(frozen=True)
class QQNTAccount:
    account_id: str
    account_dir: Path
    originals_dir: Path
    image_count: int


@dataclass(frozen=True)
class QQNTExportResult:
    exported: int
    skipped: int
    duplicates: int
    failed: tuple[str, ...]


IMAGE_SIGNATURES = (
    (b"\x89PNG\r\n\x1a\n", "png"),
    (b"\xff\xd8\xff", "jpg"),
    (b"GIF87a", "gif"),
    (b"GIF89a", "gif"),
    (b"BM", "bmp"),
    (b"II*\x00", "tiff"),
    (b"MM\x00*", "tiff"),
)


def detect_image_extension(header: bytes) -> str | None:
    for signature, extension in IMAGE_SIGNATURES:
        if header.startswith(signature):
            return extension
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return "webp"
    return None


def default_config_path() -> Path:
    public_dir = Path(os.environ.get("PUBLIC", r"C:\Users\Public"))
    return public_dir / "Documents" / "Tencent" / "QQ" / "UserDataInfo.ini"


def read_userdata_save_path(config_path: Path | None = None) -> Path | None:
    path = config_path or default_config_path()
    try:
        raw = path.read_bytes()
    except OSError:
        return None

    text = None
    for encoding in ("utf-8-sig", "utf-16", "gbk"):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeError:
            continue
    if text is None:
        return None

    parser = configparser.ConfigParser(interpolation=None)
    try:
        parser.read_string(text)
    except configparser.Error:
        return None

    for section in parser.sections():
        for key, value in parser.items(section):
            if key.casefold() == "userdatasavepath" and value.strip():
                root = Path(os.path.expandvars(value.strip().strip('"')))
                return root if root.is_dir() else None
    return None


def default_qqnt_data_roots() -> list[Path]:
    """Return configured and conventional local QQ data roots, most likely first."""
    candidates: list[Path] = []
    configured = read_userdata_save_path()
    if configured:
        candidates.append(configured)

    user_profile = os.environ.get("USERPROFILE")
    if user_profile:
        candidates.append(Path(user_profile) / "Documents" / "Tencent Files")

    if os.name == "nt":
        try:
            drive_mask = ctypes.windll.kernel32.GetLogicalDrives()
            get_drive_type = ctypes.windll.kernel32.GetDriveTypeW
            for index in range(26):
                if not drive_mask & (1 << index):
                    continue
                drive_root = f"{chr(ord('A') + index)}:\\"
                if get_drive_type(drive_root) == 3:  # DRIVE_FIXED
                    candidates.append(Path(drive_root) / "Tencent Files")
        except (AttributeError, OSError):
            pass

    roots: list[Path] = []
    seen: set[str] = set()
    for candidate in candidates:
        try:
            if not candidate.is_dir():
                continue
            key = os.path.normcase(str(candidate.resolve()))
        except OSError:
            continue
        if key not in seen:
            seen.add(key)
            roots.append(candidate)
    return roots


def discover_qqnt_accounts(data_root: Path) -> list[QQNTAccount]:
    accounts: list[QQNTAccount] = []
    children = list(data_root.iterdir())

    for account_dir in children:
        if not account_dir.is_dir() or not account_dir.name.isascii() or not account_dir.name.isdecimal():
            continue
        emoji_root = account_dir / "nt_qq" / "nt_data" / "Emoji"
        originals_dir = next(
            (
                candidate
                for folder_name in ("personal_emoji", "personal-emoji")
                if (candidate := emoji_root / folder_name / "Ori").is_dir()
            ),
            None,
        )
        if originals_dir is None:
            continue

        count = 0
        try:
            for source in originals_dir.rglob("*"):
                if not source.is_file():
                    continue
                try:
                    with source.open("rb") as image:
                        if detect_image_extension(image.read(12)):
                            count += 1
                except OSError:
                    continue
        except OSError:
            continue

        if count:
            accounts.append(QQNTAccount(account_dir.name, account_dir, originals_dir, count))

    return sorted(accounts, key=lambda account: account.account_id)


def _unique_target(output_dir: Path, filename: str, extension: str, digest: str) -> Path:
    stem = Path(filename).stem or "sticker"
    target = output_dir / f"{stem}.{extension}"
    if not target.exists():
        return target

    target = output_dir / f"{stem}_{digest[:8]}.{extension}"
    suffix = 2
    while target.exists():
        target = output_dir / f"{stem}_{digest[:8]}_{suffix}.{extension}"
        suffix += 1
    return target


def export_qqnt_favorites(
    account: QQNTAccount,
    output_dir: Path,
    progress_callback: Callable[[int, int], None] | None = None,
) -> QQNTExportResult:
    output_dir.mkdir(parents=True, exist_ok=True)
    sources = sorted(path for path in account.originals_dir.rglob("*") if path.is_file())
    exported = 0
    skipped = 0
    failed: list[str] = []
    existing_hashes: set[str] = set()
    for path in output_dir.iterdir():
        if path.is_file():
            try:
                existing_hashes.add(hashlib.sha256(path.read_bytes()).hexdigest())
            except OSError:
                pass
    duplicates = 0
    total = len(sources)

    for index, source in enumerate(sources, start=1):
        if progress_callback:
            progress_callback(index, total)
        try:
            with source.open("rb") as image:
                header = image.read(12)
            extension = detect_image_extension(header)
            if not extension:
                skipped += 1
                continue

            digest_builder = hashlib.sha256()
            with source.open("rb") as image:
                for chunk in iter(lambda: image.read(1024 * 1024), b""):
                    digest_builder.update(chunk)
            digest = digest_builder.hexdigest()
            if digest in existing_hashes:
                duplicates += 1
                continue
            target = _unique_target(output_dir, source.name, extension, digest)

            # Exclusive creation avoids overwriting an existing user file.
            created = False
            try:
                with source.open("rb") as original, target.open("xb") as output:
                    created = True
                    shutil.copyfileobj(original, output)
            except OSError:
                if created:
                    try:
                        target.unlink(missing_ok=True)
                    except OSError:
                        pass
                raise
            exported += 1
            existing_hashes.add(digest)
        except OSError as exc:
            failed.append(f"{source.name}: {exc}")

    return QQNTExportResult(exported, skipped, duplicates, tuple(failed))
