#!/usr/bin/env python3
"""Validate UTF-8/encoding integrity of the Colab notebook (and all cell sources)."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

REQUIRED_RUSSIAN_MARKERS = (
    "Neural Error Detector",
    "Google Colab",
    "возобнов",
    "кодировк",
    "T4",
)

_SUSPICIOUS_QUESTION_RUN = re.compile(r"\?{2,}")


def _has_cyrillic(text: str) -> bool:
    return any("а" <= ch.lower() <= "я" or ch.lower() == "ё" for ch in text)


def check_notebook(path: str | Path) -> dict[str, Any]:
    p = Path(path)
    errors: list[str] = []
    warnings: list[str] = []
    raw = p.read_bytes()
    try:
        text = raw.decode("utf-8", errors="strict")
    except UnicodeDecodeError as exc:
        return {
            "notebook": str(p),
            "ok": False,
            "encoding": "invalid-utf8",
            "errors": [f"notebook is not valid UTF-8: {exc}"],
            "warnings": [],
        }
    if "\ufffd" in text:
        errors.append("notebook contains Unicode replacement character U+FFFD")
    if text.startswith("\ufeff"):
        warnings.append("UTF-8 BOM present (accepted but unnecessary)")
    try:
        nb = json.loads(text)
    except json.JSONDecodeError as exc:
        return {
            "notebook": str(p),
            "ok": False,
            "encoding": "utf-8",
            "errors": errors + [f"invalid notebook JSON: {exc}"],
            "warnings": warnings,
        }
    cells = nb.get("cells")
    if not isinstance(cells, list) or not cells:
        errors.append("notebook has no cells")
        cells = []
    cell_reports: list[dict[str, Any]] = []
    all_text_parts: list[str] = []
    russian_cells = 0
    for i, cell in enumerate(cells):
        ctype = cell.get("cell_type", "?")
        src = cell.get("source", "")
        if isinstance(src, list):
            src_text = "".join(src)
        else:
            src_text = str(src)
        all_text_parts.append(src_text)
        cell_errors: list[str] = []
        if not src_text.strip() and ctype != "code":
            cell_errors.append("empty cell")
        if "\ufffd" in src_text:
            cell_errors.append("replacement character U+FFFD")
        if _SUSPICIOUS_QUESTION_RUN.search(src_text):
            cell_errors.append("suspicious run of '?' characters (??+)")
        if ctype == "code":
            # Reject common mojibake / broken-question fragments in Russian strings.
            try:
                compile(src_text, f"<cell {i}>", "exec")
            except SyntaxError as exc:
                cell_errors.append(f"code cell does not compile: {exc}")
            if _has_cyrillic(src_text):
                russian_cells += 1
        else:
            if _has_cyrillic(src_text):
                russian_cells += 1
        if cell_errors:
            errors.extend(f"cell {i} ({ctype}): {e}" for e in cell_errors)
        cell_reports.append(
            {
                "index": i,
                "cell_type": ctype,
                "chars": len(src_text),
                "has_cyrillic": _has_cyrillic(src_text),
                "ok": not cell_errors,
            }
        )
    joined = "\n".join(all_text_parts)
    for marker in REQUIRED_RUSSIAN_MARKERS:
        if marker not in joined:
            errors.append(f"required marker missing from notebook: {marker!r}")
    if russian_cells < max(3, len(cells) // 2):
        errors.append(
            f"too few cells with Russian text ({russian_cells}/{len(cells)}); encoding loss suspected"
        )
    return {
        "notebook": str(p),
        "ok": not errors,
        "encoding": "utf-8",
        "bytes": len(raw),
        "cells": len(cells),
        "russian_cells": russian_cells,
        "cell_reports": cell_reports,
        "errors": errors,
        "warnings": warnings,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("notebook", nargs="?", default=str(Path(__file__).resolve().parents[1] / "colab" / "colab_train_neural_error_detector.ipynb"))
    ap.add_argument("--out", type=str, default="")
    args = ap.parse_args()
    report = check_notebook(args.notebook)
    if args.out:
        Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
