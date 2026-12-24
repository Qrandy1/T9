# G4 native GPU smoke (GTX 1650, synthetic full-60k vocab)

Ветка `research/deepseek-g4-native-gpu-smoke` от `c7f5d058fe914a9bf552a91d7bdcae68a171ee0e`. Отчёт — `REPORT.md`; минимальный патч для G4 Savant — `g4_fp32_profile.patch`.

- `make_synthetic_g2_fullvocab.py` — выдуманный G2 только с полным 60k RU/EN словарём (без реального корпуса).
- `run_g4_native_gpu_smoke.py` — изолированный синтетический G2→G4 прогон нового тренера: B256 FP32 vs B128 AMP, resume, export-only, JS parity, authorization probe, schedule/ETA; temp вне Git очищается.
- `g4_eta.py` — schedule-aware ETA по реальному G4 расписанию (не наивный `g4-step.eta_seconds`).
- `measurements/` — JSON-сводка, receipt-копии, parity, timings, ETA.

Быстрый повтор (нужен CUDA-torch; временные bridge/чекпоинты вне Git):

```bash
python -B research/deepseek-g4-native-gpu-smoke/run_g4_native_gpu_smoke.py --steps 30 --resume-extra-steps 15
```

Реальный пилот: команды в `REPORT.md` §6; не запускать до получения точного G2 и owner authorization на профиль `pilot_5m_gtx1650_fp32`.
