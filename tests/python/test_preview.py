import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "tools/figures"))
from preview import create_only


def test_edited_preview_is_preserved(tmp_path: Path) -> None:
    target = tmp_path / "preview.md"
    target.write_text("My personal notes.")
    result = create_only(target, "Generated figures.")
    assert result != target
    assert target.read_text() == "My personal notes."
    assert result.read_text() == "Generated figures."
    assert create_only(target, "Generated figures.") == result
