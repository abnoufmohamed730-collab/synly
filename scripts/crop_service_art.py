#!/usr/bin/env python3
"""Crop the nine Synly service illustrations from a reference screenshot.

Example:
    python scripts/crop_service_art.py \
        --image image_363cc7.webp \
        --boxes scripts/service_boxes.example.json \
        --out src/assets/services \
        --size 512 \
        --rembg

The boxes file uses normalized [x1, y1, x2, y2] values in the 0..1 range,
or pixel boxes when --pixels is supplied. Each crop is optionally cut out
with rembg, fitted into a transparent square, and written as WebP + PNG.
A _preview.jpg contact sheet and manifest.json are written for review.
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFont

SERVICES: tuple[str, ...] = (
    "roadside-assistance",
    "spare-parts",
    "diagnostics",
    "towing",
    "battery",
    "tire-change",
    "fuel-delivery",
    "lockout",
    "mechanical",
)


def parse_box(value: Any, width: int, height: int, pixels: bool) -> tuple[int, int, int, int]:
    if not isinstance(value, (list, tuple)) or len(value) != 4:
        raise ValueError(f"expected [x1, y1, x2, y2], got {value!r}")
    if pixels:
        x1, y1, x2, y2 = (float(v) for v in value)
    else:
        if any(not isinstance(v, (int, float)) or not 0 <= v <= 1 for v in value):
            raise ValueError(f"normalized box must contain values in 0..1, got {value!r}")
        x1, y1, x2, y2 = (float(value[0]) * width, float(value[1]) * height,
                          float(value[2]) * width, float(value[3]) * height)

    left, top = max(0, min(width, int(round(min(x1, x2))))), max(0, min(height, int(round(min(y1, y2)))))
    right, bottom = max(0, min(width, int(round(max(x1, x2))))), max(0, min(height, int(round(max(y1, y2)))))
    if right - left < 2 or bottom - top < 2:
        raise ValueError(f"box is too small after clamping: {(left, top, right, bottom)}")
    return left, top, right, bottom


def load_boxes(path: Path, width: int, height: int, pixels: bool) -> dict[str, tuple[int, int, int, int]]:
    data: Any = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("boxes JSON must be an object keyed by service slug")
    missing = [name for name in SERVICES if name not in data]
    extra = [name for name in data if name not in SERVICES]
    if missing:
        raise ValueError(f"missing boxes for: {', '.join(missing)}")
    if extra:
        print(f"warning: ignoring unknown keys: {', '.join(extra)}", file=sys.stderr)
    return {name: parse_box(data[name], width, height, pixels) for name in SERVICES}


def remove_background(image: Image.Image) -> Image.Image:
    try:
        import importlib

        rembg = importlib.import_module("rembg")
    except ImportError as exc:
        raise SystemExit("rembg is required for --rembg. Install it with: pip install rembg") from exc
    return rembg.remove(image)


def fit_square(image: Image.Image, size: int) -> Image.Image:
    image = image.convert("RGBA")
    ratio = min(size / image.width, size / image.height)
    new_size = (max(1, round(image.width * ratio)), max(1, round(image.height * ratio)))
    resized = image.resize(new_size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(resized, ((size - new_size[0]) // 2, (size - new_size[1]) // 2), resized)
    return canvas


def make_preview(images: list[tuple[str, Image.Image]], path: Path) -> None:
    cols = 3
    thumb = 256
    label = 26
    pad = 16
    rows = math.ceil(len(images) / cols)
    sheet = Image.new("RGB", (cols * (thumb + pad) + pad, rows * (thumb + label + pad) + pad), (10, 12, 18))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()
    for index, (name, image) in enumerate(images):
        x = pad + (index % cols) * (thumb + pad)
        y = pad + (index // cols) * (thumb + label + pad)
        sheet.paste(image.resize((thumb, thumb)), (x, y))
        draw.text((x, y + thumb + 5), name, fill=(215, 222, 235), font=font)
    sheet.save(path, "JPEG", quality=90)


def draw_grid_preview(source_path: Path, boxes: dict[str, tuple[int, int, int, int]], out_path: Path) -> None:
    """Write the source screenshot with a grid and every service box overlaid."""
    with Image.open(source_path) as source:
        source_image = source.convert("RGB")
        source_width, source_height = source.size

    max_width = 1600
    scale = min(1.0, max_width / source_width)
    if scale < 1.0:
        image = source_image.resize(
            (max(1, round(source_width * scale)), max(1, round(source_height * scale))),
            Image.Resampling.LANCZOS,
        )
    else:
        image = source_image.copy()

    draw = ImageDraw.Draw(image, "RGBA")
    for index in range(1, 10):
        x = round(image.width * index / 10)
        y = round(image.height * index / 10)
        draw.line((x, 0, x, image.height), fill=(255, 255, 255, 38), width=1)
        draw.line((0, y, image.width, y), fill=(255, 255, 255, 38), width=1)
    draw.rectangle((0, 0, image.width - 1, image.height - 1), outline=(255, 255, 255, 90), width=2)

    colors = (
        (255, 59, 48),
        (10, 132, 255),
        (48, 209, 88),
        (255, 159, 10),
        (191, 90, 242),
        (255, 55, 95),
        (100, 210, 255),
        (255, 214, 10),
        (172, 142, 104),
    )
    font = ImageFont.load_default()
    for index, (name, box) in enumerate(boxes.items()):
        x1, y1, x2, y2 = (int(round(value * scale)) for value in box)
        color = colors[index % len(colors)] + (255,)
        draw.rectangle((x1, y1, x2, y2), outline=color, width=3)
        label = f"{name}  [{x1},{y1}]-[ {x2},{y2}]"
        text_box = draw.textbbox((0, 0), label, font=font)
        text_width = text_box[2] - text_box[0]
        text_height = text_box[3] - text_box[1]
        label_x = max(0, min(x1, image.width - text_width - 14))
        label_y = max(0, min(y1 - text_height - 10, image.height - text_height - 6))
        draw.rectangle((label_x, label_y, label_x + text_width + 10, label_y + text_height + 8), fill=(0, 0, 0, 185))
        draw.text((label_x + 5, label_y + 3), label, fill=color, font=font)

    image.save(out_path, "JPEG", quality=92)


def main() -> int:
    parser = argparse.ArgumentParser(description="Crop nine service illustrations from a reference screenshot.")
    parser.add_argument("--image", required=True, type=Path, help="reference screenshot (webp/png/jpg)")
    parser.add_argument("--boxes", required=True, type=Path, help="JSON object of normalized or pixel boxes")
    parser.add_argument("--out", default=Path("src/assets/services"), type=Path, help="output directory")
    parser.add_argument("--size", type=int, default=512, help="square output size in pixels (default: 512)")
    parser.add_argument("--pixels", action="store_true", help="treat box coordinates as pixels instead of normalized 0..1")
    parser.add_argument("--rembg", action="store_true", help="remove backgrounds with rembg (requires rembg installed)")
    args = parser.parse_args()

    if args.size < 64:
        parser.error("--size must be at least 64")

    with Image.open(args.image) as source:
        width, height = source.size
        boxes = load_boxes(args.boxes, width, height, args.pixels)
        source_image = source.convert("RGBA")

    args.out.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, Any] = {
        "source": str(args.image),
        "sourceSize": [width, height],
        "outputSize": args.size,
        "rembg": args.rembg,
        "services": {},
    }
    previews: list[tuple[str, Image.Image]] = []

    for name in SERVICES:
        box = boxes[name]
        crop = source_image.crop(box)
        if args.rembg:
            crop = remove_background(crop)
        fitted = fit_square(crop, args.size)
        webp_path = args.out / f"{name}.webp"
        png_path = args.out / f"{name}.png"
        fitted.save(webp_path, "WEBP", quality=92, method=6)
        fitted.save(png_path, "PNG")
        manifest["services"][name] = {
            "box": list(box),
            "webp": webp_path.as_posix(),
            "png": png_path.as_posix(),
        }
        previews.append((name, fitted))
        print(f"wrote {webp_path} and {png_path} from box {box}")

    grid_path = args.out / "_grid_preview.jpg"
    draw_grid_preview(args.image, boxes, grid_path)
    make_preview(previews, args.out / "_preview.jpg")
    manifest["gridPreview"] = grid_path.as_posix()
    (args.out / "manifest.json").write_text(
        json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(f"wrote {grid_path}, {args.out / '_preview.jpg'} and {args.out / 'manifest.json'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())