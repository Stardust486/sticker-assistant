from __future__ import annotations

import csv
import hashlib
import io
from dataclasses import dataclass
from pathlib import Path

from PIL import Image


IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}


@dataclass(frozen=True)
class StickerItem:
    number: int
    path: Path
    md5: str = ""
    caption: str = ""
    product_id: str = ""


def load_stickers(images_dir: Path, index_csv: Path | None = None) -> list[StickerItem]:
    if index_csv and index_csv.exists():
        items: list[StickerItem] = []
        with index_csv.open("r", encoding="utf-8-sig", newline="") as fh:
            reader = csv.DictReader(fh)
            for row in reader:
                if row.get("status") not in {None, "", "exported"}:
                    continue
                output = row.get("output") or ""
                path = Path(output) if output else images_dir / f"{row.get('md5', '')}.png"
                if not path.exists():
                    matches = list(images_dir.glob(f"{row.get('md5', '')}.*"))
                    if not matches:
                        continue
                    path = matches[0]
                if path.suffix.lower() in IMAGE_SUFFIXES:
                    items.append(
                        StickerItem(
                            number=len(items) + 1,
                            path=path,
                            md5=row.get("md5", ""),
                            caption=row.get("caption", ""),
                            product_id=row.get("product_id", ""),
                        )
                    )
        return items

    files = sorted(path for path in images_dir.iterdir() if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES)
    return [StickerItem(number=index + 1, path=path, md5=path.stem) for index, path in enumerate(files)]


@dataclass(frozen=True)
class WeChatStickerPrepareResult:
    converted: int
    copied_gifs: int
    skipped: int
    failed: tuple[str, ...]
    output_dir: Path


def prepare_wechat_stickers(sources: list[Path], output_dir: Path) -> WeChatStickerPrepareResult:
    """Create GIF copies suitable for importing through WeChat's sticker manager."""
    output_dir.mkdir(parents=True, exist_ok=True)
    existing_hashes = set()
    for path in output_dir.glob("*.gif"):
        try:
            existing_hashes.add(hashlib.sha256(path.read_bytes()).hexdigest())
        except OSError:
            continue

    converted = copied_gifs = skipped = 0
    failed = []
    for source in sources:
        try:
            source_data = source.read_bytes()
            with Image.open(io.BytesIO(source_data)) as image:
                was_gif = image.format == "GIF"
                if was_gif:
                    output_data = source_data
                else:
                    frame = image.convert("RGBA")
                    buffer = io.BytesIO()
                    frame.save(
                        buffer,
                        format="GIF",
                        save_all=True,
                        append_images=[frame.copy()],
                        duration=[100, 200],
                        loop=0,
                        optimize=False,
                    )
                    output_data = buffer.getvalue()

            output_hash = hashlib.sha256(output_data).hexdigest()
            if output_hash in existing_hashes:
                skipped += 1
                continue

            stem = source.stem or "sticker"
            target = output_dir / f"{stem}.gif"
            if target.exists():
                target = output_dir / f"{stem}_{output_hash[:8]}.gif"
            suffix = 2
            while target.exists():
                target = output_dir / f"{stem}_{output_hash[:8]}_{suffix}.gif"
                suffix += 1
            target.write_bytes(output_data)
            existing_hashes.add(output_hash)
            if was_gif:
                copied_gifs += 1
            else:
                converted += 1
        except Exception as exc:
            failed.append(f"{source.name}: {type(exc).__name__}: {exc}")

    return WeChatStickerPrepareResult(converted, copied_gifs, skipped, tuple(failed), output_dir)
