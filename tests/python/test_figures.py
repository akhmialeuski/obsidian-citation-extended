import importlib.util
from pathlib import Path

import pymupdf
import pytest
from PIL import Image, ImageDraw

MODULE = Path(__file__).parents[2] / "tools/figures/extract_figures.py"
spec = importlib.util.spec_from_file_location("extract_figures", MODULE)
extractor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(extractor)


def make_pdf(path: Path, following_page: bool = False) -> None:
    doc = pymupdf.open()
    page = doc.new_page(width=400, height=500)
    page.draw_rect((50, 80, 340, 260), color=(0, 0, 1))
    page.draw_line((60, 240), (320, 110), color=(1, 0, 0))
    page.insert_text((55, 100), "Panel A: vector chart", fontsize=10)
    if following_page:
        page = doc.new_page(width=400, height=500)
    page.insert_text(
        (50, 310 if not following_page else 70),
        "Fig. 1. A vector chart with all panels.",
        fontsize=9,
    )
    doc.save(path)


@pytest.mark.parametrize("following_page", [False, True])
def test_vector_figure_and_caption_on_following_page(
    tmp_path: Path, following_page: bool
) -> None:
    pdf = tmp_path / "paper.pdf"
    make_pdf(pdf, following_page)
    result = extractor.extract_figures(pdf, tmp_path / "assets")
    assert len(result["figures"]) == 1
    figure = result["figures"][0]
    assert figure["page"] == 1
    assert figure["captionPage"] == (2 if following_page else 1)
    assert figure["label"] == "Figure 1"
    assert (Path(result["directory"]) / figure["file"]).is_file()
    assert figure["bbox"][0] <= 50 and figure["bbox"][2] >= 340


def test_rerun_reuses_successful_cache_and_never_changes_notes(tmp_path: Path) -> None:
    pdf = tmp_path / "paper.pdf"
    make_pdf(pdf)
    note = tmp_path / "personal.md"
    content = (
        b"### Notes\nMy writing and [[links]].\n### Annotations\nEdited highlight.\n"
    )
    note.write_bytes(content)
    first = extractor.extract_figures(pdf, tmp_path / "assets")
    image = Path(first["directory"]) / first["figures"][0]["file"]
    stamp = image.stat().st_mtime_ns
    second = extractor.extract_figures(pdf, tmp_path / "assets")
    assert first == second
    assert image.stat().st_mtime_ns == stamp
    assert note.read_bytes() == content


def test_text_reference_is_not_a_caption(tmp_path: Path) -> None:
    pdf = tmp_path / "text.pdf"
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text(
        (60, 80), "Figure 3E, F. We discuss the results here.", fontsize=11
    )
    doc.save(pdf)
    assert extractor.extract_figures(pdf, tmp_path / "assets")["figures"] == []


def test_corrupt_pdf_leaves_existing_assets_and_notes_untouched(tmp_path: Path) -> None:
    assets = tmp_path / "assets"
    assets.mkdir()
    sentinel = assets / "keep.txt"
    sentinel.write_text("keep")
    bad = tmp_path / "bad.pdf"
    bad.write_text("not a PDF")
    with pytest.raises(pymupdf.FileDataError):
        extractor.extract_figures(bad, assets)
    assert sentinel.read_text() == "keep"
    assert list(assets.iterdir()) == [sentinel]


def test_edited_cached_image_is_never_overwritten(tmp_path: Path) -> None:
    pdf = tmp_path / "paper.pdf"
    make_pdf(pdf)
    result = extractor.extract_figures(pdf, tmp_path / "assets")
    image = Path(result["directory"]) / result["figures"][0]["file"]
    image.write_bytes(b"my edited image")
    with pytest.raises(ValueError, match="edited images"):
        extractor.extract_figures(pdf, tmp_path / "assets")
    assert image.read_bytes() == b"my edited image"


def test_complete_raster_figure_excludes_nearby_body_text(tmp_path: Path) -> None:
    image_path = tmp_path / "figure.png"
    image = Image.new("RGB", (600, 300), "white")
    ImageDraw.Draw(image).rectangle((5, 5, 595, 295), outline="blue", width=3)
    image.save(image_path)
    doc = pymupdf.open()
    page = doc.new_page(width=400, height=500)
    page.insert_text((50, 92), "Surrounding prose must stay out.", fontsize=10)
    page.insert_image((50, 100, 350, 250), filename=str(image_path))
    page.insert_text((50, 280), "Fig. 1. Complete raster figure.", fontsize=9)
    pdf = tmp_path / "paper.pdf"
    doc.save(pdf)
    result = extractor.extract_figures(pdf, tmp_path / "assets")
    assert result["figures"][0]["bbox"][1] >= 94


def test_default_hd_resolution_preserves_existing_standard_cache(tmp_path: Path) -> None:
    pdf = tmp_path / "paper.pdf"
    make_pdf(pdf)
    output = tmp_path / "assets"
    standard = extractor.extract_figures(pdf, output, dpi=180)
    image = Path(standard["directory"]) / standard["figures"][0]["file"]
    original = image.read_bytes()
    stamp = image.stat().st_mtime_ns
    hd = extractor.extract_figures(pdf, output)
    assert hd["dpi"] == 360
    assert hd["directory"] != standard["directory"]
    for dimension in ["width", "height"]:
        assert abs(hd["figures"][0][dimension] - 2 * standard["figures"][0][dimension]) <= 2
    assert image.read_bytes() == original
    assert image.stat().st_mtime_ns == stamp


def test_600_dpi_export_is_available(tmp_path: Path) -> None:
    pdf = tmp_path / "paper.pdf"
    make_pdf(pdf)
    result = extractor.extract_figures(pdf, tmp_path / "assets", dpi=600)
    assert result["dpi"] == 600
    assert result["figures"][0]["width"] > 2400


@pytest.mark.parametrize("dpi", [71, 601])
def test_invalid_resolution_leaves_no_output(tmp_path: Path, dpi: int) -> None:
    pdf = tmp_path / "paper.pdf"
    make_pdf(pdf)
    output = tmp_path / "assets"
    with pytest.raises(ValueError, match="Resolution"):
        extractor.extract_figures(pdf, output, dpi=dpi)
    assert not output.exists()


def test_extreme_page_size_is_rejected_before_creating_images(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    doc = pymupdf.open()
    page = doc.new_page(width=10000, height=10000)
    page.draw_rect((500, 500, 9500, 9500), color=(0, 0, 1))
    page.insert_text((100, 9850), 'Fig. 1. Oversized chart.', fontsize=10)
    pdf = tmp_path / 'oversized.pdf'
    doc.save(pdf)
    monkeypatch.setattr(
        pymupdf.Page,
        'get_pixmap',
        lambda *args, **kwargs: pytest.fail('Oversized rendering was attempted'),
    )
    output = tmp_path / 'assets'
    with pytest.raises(ValueError, match='pixel limit'):
        extractor.extract_figures(pdf, output)
    assert not list(output.rglob('*.png'))
