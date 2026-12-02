"""Extract caption-associated figures locally, preserving immutable cached output."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any

import pymupdf

VERSION = "caption-geometry-3"
MAX_FIGURE_PIXELS = 40_000_000
CAPTION = re.compile(
    r"^(?:(Supplementary|Supplemental|Extended Data)\s+)?"
    r"Fig(?:ure)?\.?\s*(S?\d+)(?:\.\s*|\s+)(?=[A-Z(])"
)


def digest(path: Path) -> str:
    """Hash a file in chunks to identify unchanged inputs without retaining their bytes."""
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(block)
    return value.hexdigest()


def captions_on_page(page: Any) -> list[dict[str, Any]]:
    """Find caption starts while rejecting references with panel suffixes such as Figure 3E."""
    found = []
    for block in page.get_text("blocks"):
        if block[6] != 0:
            continue
        text = block[4].strip()
        match = CAPTION.match(text)
        if not match:
            continue
        prefix, number = match.groups()
        label = f"{prefix} Figure {number}" if prefix else f"Figure {number}"
        caption = re.sub(r"(?<=\w)-\n(?=\w)", "", text)
        caption = re.sub(r"\s+", " ", caption)
        found.append({"label": label, "caption": caption, "bbox": list(block[:4])})
    return sorted(found, key=lambda item: item["bbox"][1])


def drawing_boxes(page: Any) -> list[Any]:
    """Collect visible raster and vector bounds so charts survive without embedded images."""
    boxes = [pymupdf.Rect(item["bbox"]) for item in page.get_image_info()]
    boxes.extend(pymupdf.Rect(item["rect"]) for item in page.get_drawings())
    result = []
    for rect in boxes:
        rect = rect & page.rect
        if rect.is_empty or rect.get_area() > page.rect.get_area() * 0.95:
            continue
        if rect.width < 1 or rect.height < 1:
            continue
        if rect.get_area() >= 12:
            result.append(rect)
    return result


def figure_region(page: Any, floor: float, ceiling: float) -> Any | None:
    """Bound the graphics between captions, adding nearby panel labels without paragraph text."""
    candidates = [
        rect
        for rect in drawing_boxes(page)
        if rect.y0 >= floor - 2 and rect.y1 <= ceiling + 2
    ]
    if not candidates:
        return None
    region = pymupdf.Rect(candidates[0])
    for rect in candidates[1:]:
        region |= rect
    if region.width < 35 or region.height < 25:
        return None
    complete_image = any(
        (pymupdf.Rect(item["bbox"]) & region).get_area() / region.get_area() > 0.995
        for item in page.get_image_info()
    )
    if complete_image:
        return (region + (-6, -6, 6, 6)) & pymupdf.Rect(0, floor, page.rect.width, ceiling)
    # Figure labels and tick labels can sit just outside their drawing bounds.
    nearby = region + (-16, -14, 16, 14)
    prose = [
        pymupdf.Rect(block[:4])
        for block in page.get_text("blocks")
        if block[6] == 0 and len(block[4]) > 250 and block[3] - block[1] > 24
    ]
    for word in page.get_text("words"):
        rect = pymupdf.Rect(word[:4])
        if any(
            paragraph.contains(rect) for paragraph in prose
        ) and not region.intersects(rect):
            continue
        if rect.y0 >= floor and rect.y1 <= ceiling and nearby.intersects(rect):
            region |= rect
    return (region + (-6, -6, 6, 6)) & pymupdf.Rect(0, floor, page.rect.width, ceiling)


def find_figures(doc: Any) -> tuple[list[dict[str, Any]], list[str]]:
    """Associate caption bands with complete render regions, including preceding-page figures."""
    figures = []
    warnings = []
    seen = set()
    for page_index, page in enumerate(doc):
        captions = captions_on_page(page)
        floor = max(45.0, page.rect.height * 0.04)
        for caption in captions:
            ceiling = caption["bbox"][1] - 4
            region = figure_region(page, floor, ceiling)
            source_page = page_index
            if region is None and page_index > 0 and ceiling < page.rect.height * 0.26:
                previous = doc[page_index - 1]
                previous_captions = captions_on_page(previous)
                previous_floor = max(45.0, previous.rect.height * 0.04)
                if previous_captions:
                    previous_floor = (
                        max(item["bbox"][3] for item in previous_captions) + 4
                    )
                region = figure_region(
                    previous, previous_floor, previous.rect.height - 35
                )
                source_page -= 1
            floor = caption["bbox"][3] + 4
            if region is None:
                warnings.append(
                    f"No figure region matched {caption['label']} on page {page_index + 1}."
                )
                continue
            identity = (
                caption["label"],
                source_page,
                tuple(round(x, 1) for x in region),
            )
            if identity in seen:
                continue
            seen.add(identity)
            figures.append(
                {
                    **caption,
                    "page": source_page + 1,
                    "captionPage": page_index + 1,
                    "bbox": [round(value, 3) for value in region],
                    "method": "caption-associated rendered region",
                }
            )
    return figures, warnings


def read_cache(directory: Path, cache_key: str) -> dict[str, Any] | None:
    """Reuse only complete unmodified caches, refusing to replace edited image assets."""
    if not directory.exists():
        return None
    manifest = directory / "manifest.json"
    if not manifest.is_file():
        raise ValueError(
            "Existing figure directory has no manifest; refusing to overwrite it"
        )
    result = json.loads(manifest.read_text())
    if result.get("cacheKey") != cache_key:
        raise ValueError("Figure cache identity mismatch")
    for figure in result["figures"]:
        file = directory / figure["file"]
        if (
            file.parent != directory
            or not file.is_file()
            or digest(file) != figure["sha256"]
        ):
            raise ValueError(
                "Figure cache has missing or edited images; refusing to overwrite it"
            )
    return result


def extract_figures(pdf: Path, output: Path, dpi: int = 360) -> dict[str, Any]:
    """Render figures to an immutable cache so repeated imports cannot overwrite local work."""
    pdf = pdf.resolve(strict=True)
    if not 72 <= dpi <= 600:
        raise ValueError("Resolution must be between 72 and 600 DPI")
    source_hash = digest(pdf)
    cache_key = hashlib.sha256(
        f"{source_hash}:{VERSION}:{pymupdf.VersionBind}:{dpi}".encode()
    ).hexdigest()
    directory = output.resolve() / cache_key[:20]
    cached = read_cache(directory, cache_key)
    if cached is not None:
        return cached
    # Open and inspect before creating output, so corrupt PDFs leave no debris.
    with pymupdf.open(pdf) as doc:
        if doc.needs_pass:
            raise ValueError("The PDF requires a password")
        figures, warnings = find_figures(doc)
        output.mkdir(parents=True, exist_ok=True)
        lock = output / f".{cache_key[:20]}.lock"
        try:
            lock.mkdir()
        except FileExistsError as error:
            raise ValueError(
                "Figure extraction is already running; retry after it finishes"
            ) from error
        stage = Path(tempfile.mkdtemp(prefix=".figures-", dir=output))
        try:
            for index, figure in enumerate(figures, 1):
                name = f"figure-{index:03d}.png"
                bounds = pymupdf.Rect(figure["bbox"])
                scale = dpi / 72
                pixels = (math.ceil(bounds.width * scale) + 2) * (
                    math.ceil(bounds.height * scale) + 2
                )
                if pixels > MAX_FIGURE_PIXELS:
                    raise ValueError("Figure exceeds the 40 million pixel limit")
                pixmap = doc[figure["page"] - 1].get_pixmap(
                    matrix=pymupdf.Matrix(dpi / 72, dpi / 72),
                    clip=pymupdf.Rect(figure["bbox"]),
                    alpha=False,
                    annots=False,
                )
                pixmap.save(stage / name)
                figure.update(
                    file=name,
                    width=pixmap.width,
                    height=pixmap.height,
                    sha256=digest(stage / name),
                )
            if digest(pdf) != source_hash:
                raise ValueError(
                    "The PDF changed during extraction; retry with the new version"
                )
            result = {
                "version": VERSION,
                "cacheKey": cache_key,
                "sourceSha256": source_hash,
                "directory": str(directory),
                "pages": len(doc),
                "dpi": dpi,
                "figures": figures,
                "warnings": warnings,
            }
            (stage / "manifest.json").write_text(json.dumps(result, indent=2) + "\n")
            stage.rename(directory)
            return result
        finally:
            if stage.exists():
                shutil.rmtree(stage)
            lock.rmdir()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--dpi", type=int, default=360)
    args = parser.parse_args()
    try:
        result = extract_figures(args.pdf, args.output, args.dpi)
    except Exception as error:
        print(f"Figure extraction failed: {error}", file=sys.stderr)
        raise SystemExit(1) from error
    print(json.dumps(result))


if __name__ == "__main__":
    main()
