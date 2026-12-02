"""Build separate figure previews from local PDFs, preserving every source note."""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import math
import os
from pathlib import Path
from typing import Any
from urllib.parse import quote

from extract_figures import extract_figures
from PIL import Image, ImageDraw


def create_only(path: Path, content: str) -> Path:
    """Create a new preview or reuse identical output, preserving any edited preview."""
    path.parent.mkdir(parents=True, exist_ok=True)
    for index in range(10000):
        target = path if index == 0 else path.with_stem(f"{path.stem}-{index}")
        if target.exists():
            if target.read_text() == content:
                return target
            continue
        try:
            with target.open("x") as stream:
                stream.write(content)
            return target
        except FileExistsError:
            continue
    raise ValueError("Too many edited preview versions")


def contact_sheet(manifest: dict[str, Any], target: Path) -> None:
    """Render an overview of every exported figure so crop boundaries can be reviewed."""
    figures = manifest["figures"]
    sheet = Image.new(
        "RGB", (1500, max(1, math.ceil(len(figures) / 3)) * 620), "#e6e6e6"
    )
    draw = ImageDraw.Draw(sheet)
    for index, figure in enumerate(figures):
        with Image.open(Path(manifest["directory"]) / figure["file"]) as source:
            image = source.convert("RGB")
        image.thumbnail((480, 575))
        x, y = index % 3 * 500, index // 3 * 620
        sheet.paste(image, (x + (500 - image.width) // 2, y + 30))
        draw.text(
            (x + 12, y + 10),
            f"{figure['label']} - PDF page {figure['page']}",
            fill="black",
        )
    sheet.save(target)


def run_cases(cases: list[dict[str, Any]], output: Path) -> dict[str, Any]:
    """Extract the specified papers and append figures only to independent preview copies."""
    output = output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    reports = []
    sections = []
    for case in cases:
        pdf = Path(case["pdf"]).resolve(strict=True)
        note = Path(case["note"]).resolve(strict=True)
        original = note.read_bytes()
        before_hash = hashlib.sha256(original).hexdigest()
        assets = output / "Images/Zotero" / case["id"]
        manifest = extract_figures(pdf, assets)
        if "expectedLabels" in case:
            actual = [figure["label"] for figure in manifest["figures"]]
            if actual != case["expectedLabels"]:
                raise ValueError(f"Unexpected figures for {case['id']}: {actual}")
        stamps = {
            p.name: p.stat().st_mtime_ns for p in Path(manifest["directory"]).iterdir()
        }
        assert extract_figures(pdf, assets) == manifest
        assert stamps == {
            p.name: p.stat().st_mtime_ns for p in Path(manifest["directory"]).iterdir()
        }
        note_path = output / "Notes" / f"{case['id']}.figure-preview.md"
        gallery = []
        cards = []
        for figure in manifest["figures"]:
            image = Path(manifest["directory"]) / figure["file"]
            link = quote(os.path.relpath(image, note_path.parent), safe="/")
            gallery.extend(
                [
                    f"#### {figure['label']}",
                    "",
                    f"![{figure['label']}]({link})",
                    "",
                    figure["caption"],
                    "",
                    f"Source PDF page {figure['page']}; caption page {figure['captionPage']}.",
                    "",
                ]
            )
            html_link = quote(os.path.relpath(image, output), safe="/")
            cards.append(
                f'<article><h3>{html.escape(figure["label"])}</h3><a href="{html_link}"><img loading="lazy" src="{html_link}" alt="{html.escape(figure["label"])}"></a><p>{html.escape(figure["caption"])}</p><small>PDF page {figure["page"]}; caption page {figure["captionPage"]}</small></article>'
            )
        preview = create_only(
            note_path,
            original.decode("utf-8") + "\n\n### Figures\n\n" + "\n".join(gallery),
        )
        assert preview.read_text().startswith(original.decode("utf-8"))
        assert note.read_bytes() == original
        contact = output / f"{case['id']}-figures-contact.jpg"
        contact_sheet(manifest, contact)
        reports.append(
            {
                "paper": case["id"],
                "figures": len(manifest["figures"]),
                "labels": [f["label"] for f in manifest["figures"]],
                "sourceNoteSha256Before": before_hash,
                "sourceNoteSha256After": hashlib.sha256(note.read_bytes()).hexdigest(),
                "sourceNoteUnchanged": True,
                "preview": str(preview),
                "cacheRerunUnchanged": True,
                "warnings": manifest["warnings"],
            }
        )
        sections.append(
            f'<section><h2>{html.escape(case["id"])}</h2><div class="grid">'
            + "".join(cards)
            + "</div></section>"
        )
    page = (
        '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Local paper figure prototype</title><style>body{font:16px system-ui;margin:32px;background:#f4f3ef;color:#202522;max-width:1600px}h1{font-size:30px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:24px}article{background:white;border:1px solid #ddd;padding:20px;border-radius:12px}img{width:100%;max-height:700px;object-fit:contain}p{line-height:1.5;font-size:14px}small{color:#666}section{margin:36px 0}a{color:#23664c}</style><h1>Local paper figures</h1><p>Automatically detected figure regions. Click an image for the full-resolution PNG. Source notes were read only; previews are separate files.</p>'
        + "".join(sections)
        + "</html>"
    )
    gallery_path = create_only(output / "index.html", page)
    result = {
        "papers": reports,
        "gallery": str(gallery_path),
        "allSourceNotesUnchanged": True,
    }
    create_only(output / "verification.json", json.dumps(result, indent=2) + "\n")
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", required=True, type=Path)
    parser.add_argument(
        "--output", type=Path, default=Path("output/figure-prototype/preview-vault")
    )
    args = parser.parse_args()
    print(
        json.dumps(run_cases(json.loads(args.cases.read_text()), args.output), indent=2)
    )


if __name__ == "__main__":
    main()
