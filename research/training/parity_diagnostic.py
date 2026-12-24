#!/usr/bin/env python3
"""Diagnose T9NL v1 parity using the actual exported bytes.

Usage:
  python -B research/training/parity_diagnostic.py \
    <model.bin.gz> <parity_probe.json> \
    [--enriched-out <probe_v2.json>] [--json-out <diagnostic.json>]

It computes an exact Python reference from all int8/int16 sections of the
actual T9NL bytes (t9nl_reference.py), and reports separately:
  1. FP32 Python reference vs quantized Python reference using the same
     topic IDs (genuine FP32->int8 quantization fidelity; 0.25 gate);
  2. the effect of the JS-compatible topic filter on old v1 probes;
  3. quantized Python estimates for the topic set JS will actually use.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import t9nl_reference as ref  # noqa: E402
from g4_config import PARITY_FP32_TO_QUANTIZED_TOLERANCE, canonical_bytes  # noqa: E402

STOPWORDS_NOTE = "T9 TOPIC_STOPWORDS / JS NEURAL_TOPIC_STOPWORDS"


def _map_topic_ids(meta, topic_words, lang):
    out = []
    seen = set()
    for raw in list(topic_words or [])[:20]:
        word = str(raw or "").strip().lower()
        if not word:
            continue
        folded = word.replace("ё", "е") if lang == "ru" else word
        tid = (meta["ru_map"] if lang == "ru" else meta["en_map"]).get(folded)
        if tid is not None and tid >= meta["special_count"] and tid not in seen:
            seen.add(tid)
            out.append(tid)
    return out


def _kept_topic_words(meta, topic_words, lang, js_topic_ids):
    kept = []
    seen = set()
    for raw in list(topic_words or [])[:20]:
        word = str(raw or "").strip().lower()
        if not word:
            continue
        folded = word.replace("ё", "е") if lang == "ru" else word
        tid = (meta["ru_map"] if lang == "ru" else meta["en_map"]).get(folded)
        if tid in js_topic_ids and tid not in seen:
            seen.add(tid)
            kept.append(word)
    return kept


def diagnose(model_path, probe_path, *, enriched_out=None):
    model_path = Path(model_path)
    probe_path = Path(probe_path)
    model_sha = hashlib.sha256(model_path.read_bytes()).hexdigest()
    meta, state = ref.load_t9nl_gz(model_path)
    probe = json.loads(probe_path.read_text(encoding="utf-8"))
    if probe.get("vocab_size") not in (None, meta["vocab_size"]) \
            or probe.get("ru_count") not in (None, meta["ru_count"]) \
            or probe.get("en_count") not in (None, meta["en_count"]):
        raise ref.T9NLReferenceError("probe vocab metadata differs from exported model")
    t9, model = ref.build_model(meta, state)
    enriched = copy.deepcopy(probe) if enriched_out else None

    max_fp32_same = 0.0
    max_topic_effect = 0.0
    max_fp32_js_topics = 0.0
    topic_mismatch_detected = False
    probe_reports = []
    for idx, pr in enumerate(probe.get("probes") or []):
        lang = pr.get("lang")
        if lang not in ("ru", "en"):
            raise ref.T9NLReferenceError("invalid probe language")
        ctx_ids = list(pr.get("ctx_ids") or [])
        if not ctx_ids:
            raise ref.T9NLReferenceError("probe has no ctx_ids")
        cands = pr.get("cands") or []
        if not cands:
            raise ref.T9NLReferenceError("probe has no cands")

        raw_topic_words = list(pr.get("topic_words") or [])
        if "topic_ids" in pr and pr["topic_ids"] is not None:
            reference_topic_ids = [int(x) for x in pr["topic_ids"]]
        else:
            reference_topic_ids = _map_topic_ids(meta, raw_topic_words, lang)
        js_topic_ids = ref.resolve_topic_ids(meta, raw_topic_words, lang, t9)
        dropped_words = [
            w for w in raw_topic_words
            if _map_topic_ids(meta, [w], lang) == []
            or _map_topic_ids(meta, [w], lang)[0] not in js_topic_ids
        ]
        if reference_topic_ids != js_topic_ids:
            topic_mismatch_detected = True

        base = {**pr, "topic_ids": reference_topic_ids}
        q_same = ref.score_probe(meta, state, base, t9=t9, model=model)
        if reference_topic_ids == js_topic_ids:
            q_js = q_same
        else:
            q_js = ref.score_probe(
                meta, state, {**pr, "topic_ids": js_topic_ids}, t9=t9, model=model
            )

        cand_reports = []
        for cand in cands:
            if "fp32_logit" not in cand:
                raise ref.T9NLReferenceError("probe candidate lacks fp32_logit")
            word = cand["word"]
            fp32 = float(cand["fp32_logit"])
            same = float(q_same["scores"][word])
            js_topics = float(q_js["scores"][word])
            d_fp32_same = abs(fp32 - same)
            d_topic = abs(same - js_topics)
            d_fp32_js = abs(fp32 - js_topics)
            max_fp32_same = max(max_fp32_same, d_fp32_same)
            max_topic_effect = max(max_topic_effect, d_topic)
            max_fp32_js_topics = max(max_fp32_js_topics, d_fp32_js)
            cand_reports.append({
                "word": word,
                "id": int(cand["id"]),
                "fp32_logit": fp32,
                "quantized_python_same_topics": same,
                "quantized_python_js_topics": js_topics,
                "abs_fp32_minus_quantized_same_topics": d_fp32_same,
                "abs_topic_filter_effect": d_topic,
                "abs_fp32_minus_quantized_js_topics": d_fp32_js,
            })
            if enriched is not None:
                for ec in enriched["probes"][idx]["cands"]:
                    if ec["word"] == word and int(ec["id"]) == int(cand["id"]):
                        ec["quantized_logit"] = js_topics
                        break
        probe_reports.append({
            "lang": lang,
            "ctx_ids": ctx_ids,
            "topic_words_original": raw_topic_words,
            "reference_topic_ids": reference_topic_ids,
            "js_topic_ids": js_topic_ids,
            "topic_words_dropped_by_js_filter": dropped_words,
            "topic_filter_mismatch": reference_topic_ids != js_topic_ids,
            "candidates": cand_reports,
        })
        if enriched is not None:
            enriched["probes"][idx]["topic_words"] = _kept_topic_words(
                meta, raw_topic_words, lang, js_topic_ids
            )
            enriched["probes"][idx]["topic_ids"] = js_topic_ids
            enriched["probes"][idx]["topic_words_original"] = raw_topic_words

    fp32_pass = max_fp32_same <= PARITY_FP32_TO_QUANTIZED_TOLERANCE
    result = {
        "model_sha256": model_sha,
        "model": str(model_path.name),
        "probe": str(probe_path.name),
        "probe_schema_version": probe.get("schema_version"),
        "quantized_reference_source": "exact_dequantization_of_actual_T9NL_bytes",
        "topic_filter": STOPWORDS_NOTE,
        "topic_filter_mismatch_detected": topic_mismatch_detected,
        "fp32_to_quantized_same_topics": {
            "tolerance": PARITY_FP32_TO_QUANTIZED_TOLERANCE,
            "max_abs_diff": max_fp32_same,
            "pass": fp32_pass,
        },
        "topic_filter_effect": {
            "max_abs_diff": max_topic_effect,
            "note": "difference between quantized Python with original probe topics and JS-filtered topics",
        },
        "fp32_vs_quantized_with_js_topics": {
            "max_abs_diff": max_fp32_js_topics,
            "note": "if topic_filter_mismatch_detected=true this includes the probe topic bug, not pure quantization",
        },
        "probes": probe_reports,
    }
    if enriched is not None:
        enriched["schema_version"] = 2
        enriched["topic_filter"] = "len>=3 and not " + STOPWORDS_NOTE
        enriched["topic_filter_originally_mismatched"] = topic_mismatch_detected
        enriched["quantized_model_sha256"] = model_sha
        enriched["fp32_reference_preserved"] = True
        Path(enriched_out).write_bytes(canonical_bytes(enriched))
        result["enriched_probe_out"] = str(Path(enriched_out))
    return result


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model")
    parser.add_argument("probe")
    parser.add_argument("--enriched-out", default="")
    parser.add_argument("--json-out", default="")
    args = parser.parse_args(argv)
    try:
        result = diagnose(args.model, args.probe,
                          enriched_out=args.enriched_out or None)
    except (ref.T9NLReferenceError, OSError, ValueError, KeyError) as exc:
        print("T9NL parity diagnostic failed: " + str(exc), file=sys.stderr)
        return 1
    text = json.dumps(result, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    print(text, end="")
    if args.json_out:
        Path(args.json_out).write_text(text, encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
