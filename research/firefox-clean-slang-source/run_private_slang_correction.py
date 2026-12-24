#!/usr/bin/env python3
"""One fixed diagnostic correction/FP run on an independently approved local stage.

Only new slang + already-reviewed safety code may differ from prior B's data.
No tuning, retries, model training, external publishing or closed evaluation.
This tool does not authorize source admission. It requires the already verified
v2 STAGE receipt and independently pinned stage/manifest SHA before any test.
"""
from __future__ import annotations
import argparse, hashlib, json, os, subprocess, sys
from pathlib import Path
sys.dont_write_bytecode=True
REPO=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(REPO/'scripts'))
from stage_firefox_resources import require_external, strict_json, safe_read, fingerprint
from prepare_release_rehearsal import RUNTIME, entries, sha
from prepare_firefox_release import materialize

BASE_B='6c9290607043720f6d80fe547cb62afaec69b4cfd99feb0dba36981859c7a18e'
IDENTICAL={
 'data/bigrams.json':'fd0011f4ff2ecdcd66d8e81e2b6bd94c018b742714960d8c6fc44f3c87311a73',
 'data/en_dict.txt.gz':'90a77343aa886d4685f1f6cdfc7ee015cf61d8635ab32544ef577b4dba72c4cd',
 'data/modern_dict.json':'ca3d163bab055381827226140568f3bef7eaac187cebd76878e0b63e9e442356',
 'data/neural_lm.bin.gz':'9676595d9a7472f47659f127706686c0e7381390b15d2596c973ad0e99fdf068',
 'data/ngrams.bin.gz':'0d5e4e041583b4230270d5d767479f98da9b971b58b40c37849930c2638d20a0',
 'data/ru_dict.txt.gz':'3ccf07bc19adcb407d2bf8f4c1c085a12b97a6ae923a6b4603f9e832077ce6c1',
 'data/ru_morph.bin.gz':'c27d5217f2f9a80ad77c0ab6bb86715932c36c90b71027a5042e5ccdd8906b14',
 'data/starter_trigrams.json':'524b6d1ec161810b8dc34cc9916d72bdea4d65a658d96ccb222e59f1c385e9b9',
}
SLANG='data/slang_dict.json'
DISPUTED={'data/bigrams.json','data/starter_trigrams.json','data/ngrams.bin.gz','data/neural_lm.bin.gz'}
REPLACEMENTS={'data/en_dict.txt.gz','data/ru_dict.txt.gz','data/ru_morph.bin.gz','data/modern_dict.json',SLANG}
SCRIPTS=('scripts/benchmark.js','scripts/benchmark_hard.js')
DEV=SCRIPTS+('tests/helpers/mock_sender.js','tests/helpers/disclosure.js')
PREFIXES=('Точность на опечатках','Контекст-префикс','Ложные срабатывания','Сбои API','Производительность','Размер content.js','Content init/фрейм','Фоновый heap','Точность на сложных опечатках','Персональная модель')

def check_receipt(report, manifest_sha):
    if report.get('status')!='NO_GO_LOCAL_RESOURCE_STAGING_ONLY' or report.get('manifestKind')!='pinned-candidate-manifest-v2' or report.get('manifestSha256')!=manifest_sha or report.get('notReleaseApproval') is not True or report.get('runtimeFiles')!=26:
        raise ValueError('not the separately reviewed local v2 stage')
    if set(report.get('changedSource',[]))!=REPLACEMENTS or set(report.get('changedRuntime',[]))!=REPLACEMENTS|{'background.js'}:
        raise ValueError('stage replacement scope mismatch')
    resources=report.get('resources',{})
    if set(resources)!=set(IDENTICAL)|{SLANG}: raise ValueError('all nine resources required')
    for name,digest in IDENTICAL.items():
        if resources[name].get('sha256')!=digest: raise ValueError('prior B comparator mismatch')
    for name in DISPUTED:
        if resources[name].get('disposition')!='retain-disputed-ab-only' or resources[name].get('rights')!='DISPUTED':raise ValueError('old resources may only be disputed comparator')
    label=resources[SLANG]
    if label.get('sha256')==IDENTICAL['data/modern_dict.json'] or label.get('disposition')!='replace-local-test-only' or label.get('lineage',{}).get('receiptType')!='verified-lexical-json-v1' or label.get('parser',{}).get('topLevelKeys',0)<1:
        raise ValueError('need actual nonempty verified protective source, not another ablation')
    if resources['data/modern_dict.json'].get('lineage',{}).get('kind')!='empty-compatible-v1':raise ValueError('modern must remain prior B canonical empty')
    return resources

def run(stage, stage_sha, manifest_sha, output):
    require_external(stage);require_external(output.parent)
    if not output.is_absolute() or output.exists() or output.is_symlink():raise ValueError('fresh private output required')
    raw=safe_read(stage,'STAGE.json')
    if sha(raw)!=stage_sha:raise ValueError('stage receipt digest mismatch')
    report=strict_json(raw); resources=check_receipt(report,manifest_sha)
    source=stage/'source'; require_external(source)
    subprocess.run(['node','build.js','check'],cwd=source,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    subprocess.run(['node','scripts/check_release_package.js','--target','firefox'],cwd=source,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    if fingerprint(source)['digest']!=report['fingerprintAfter']:raise ValueError('resource fingerprint mismatch')
    runtime=entries(source/'dist'/'firefox',RUNTIME)
    for name,m in resources.items():
        if sha(runtime[name])!=m['sha256'] or len(runtime[name])!=m['bytes']:raise ValueError('actual staged package mismatch')
    # Repeat only fixed correction suites; no Predict/KSR, no closed evaluation.
    output.mkdir(mode=0o700)
    test=output/'dev';materialize(test,{**runtime,**entries(REPO,DEV)})
    inventory=hashlib.sha256(''.join(f'{sha(runtime[p])}  {p}\n' for p in sorted(runtime)).encode()).hexdigest()
    summary={'scope':'PRIVATE_RESEARCH_NO_GO','baselineFingerprint':BASE_B,'stageReceiptSha256':stage_sha,'manifestSha256':manifest_sha,'fingerprint':report['fingerprintAfter'],'inventorySha256':inventory,'runtimeFiles':26,'identicalPriorBResources':sorted(IDENTICAL),'changedSlangSha256':resources[SLANG]['sha256'],'benchmarks':{},'runtimeUnchanged':False,'releaseApproval':False}
    target=output/'SUMMARY.json'
    for script in SCRIPTS:
        name=Path(script).stem
        log=output/(name+'.log')
        with log.open('xb') as f: r=subprocess.run(['node',script],cwd=test,stdout=f,stderr=subprocess.STDOUT,check=False)
        lines=[l for l in log.read_text(encoding='utf-8',errors='replace').splitlines() if l.startswith(PREFIXES)]
        summary['benchmarks'][name]={'exit':r.returncode,'aggregateLines':lines}
        target.write_text(json.dumps(summary,ensure_ascii=False,sort_keys=True,indent=2)+'\n')
    if entries(test,RUNTIME)!=runtime or entries(source/'dist'/'firefox',RUNTIME)!=runtime:raise ValueError('runtime changed during tests')
    summary['runtimeUnchanged']=True
    target.write_text(json.dumps(summary,ensure_ascii=False,sort_keys=True,indent=2)+'\n')
    return int(any(x['exit']!=0 for x in summary['benchmarks'].values()))

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ('stage','output'):p.add_argument('--'+name,type=Path,required=True)
    for name in ('stage-sha256','manifest-sha256'):p.add_argument('--'+name,required=True)
    a=p.parse_args()
    try: return run(a.stage,a.stage_sha256,a.manifest_sha256,a.output)
    except (ValueError,OSError,subprocess.SubprocessError):
        print('Private correction preflight blocked or failed; no release approval.',file=sys.stderr);return 1
if __name__=='__main__':raise SystemExit(main())
