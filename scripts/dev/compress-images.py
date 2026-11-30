"""压缩内容图片：限制最长边并重新编码，同时输出前后体积对比。

用法：
  python scripts/dev/compress-images.py            # 预览，不写文件
  python scripts/dev/compress-images.py --apply    # 实际覆盖
"""

import io
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
# 尺寸与质量是权衡结果：640px 在详情页大图上略微放大，但换来了近 70% 的体积下降。
# 卡片缩略图只有 108–160px，不受影响。
TARGETS = [
    (ROOT / "apps" / "web" / "public" / "poi", 640, 76),
    (ROOT / "apps" / "web" / "public" / "covers", 900, 80),
]

APPLY = "--apply" in sys.argv


def human(num: int) -> str:
    return f"{num / 1024:.0f} KB" if num < 1024 * 1024 else f"{num / 1024 / 1024:.2f} MB"


def compress(path: Path, max_edge: int, quality: int) -> tuple[int, int, tuple[int, int]]:
    before = path.stat().st_size
    with Image.open(path) as img:
        original_size = img.size
        # 统一转 RGB，避免带透明通道的图片存 JPEG 时报错
        rgb = img.convert("RGB") if img.mode != "RGB" else img
        scale = min(1.0, max_edge / max(rgb.size))
        if scale < 1.0:
            new_size = (max(1, round(rgb.width * scale)), max(1, round(rgb.height * scale)))
            rgb = rgb.resize(new_size, Image.LANCZOS)
        buffer = io.BytesIO()
        rgb.save(buffer, format="JPEG", quality=quality, optimize=True, progressive=True)
    data = buffer.getvalue()

    if APPLY and len(data) < before:
        path.write_bytes(data)

    return before, len(data) if len(data) < before else before, original_size


def main() -> None:
    grand_before = grand_after = 0
    for directory, max_edge, quality in TARGETS:
        if not directory.exists():
            continue
        files = sorted(p for p in directory.iterdir() if p.suffix.lower() in {".jpg", ".jpeg", ".png"})
        print(f"\n=== {directory.relative_to(ROOT)} ({len(files)} 张, 最长边 {max_edge}px, q{quality}) ===")
        dir_before = dir_after = 0
        for path in files:
            before, after, size = compress(path, max_edge, quality)
            dir_before += before
            dir_after += after
            saved = (1 - after / before) * 100 if before else 0
            print(f"  {path.name:<16} {size[0]}x{size[1]:<6} {human(before):>8} → {human(after):>8}  -{saved:.0f}%")
        print(f"  小计: {human(dir_before)} → {human(dir_after)}")
        grand_before += dir_before
        grand_after += dir_after

    print(f"\n总计: {human(grand_before)} → {human(grand_after)}")
    if not APPLY:
        print("（预览模式，未写入；加 --apply 生效）")


if __name__ == "__main__":
    main()
