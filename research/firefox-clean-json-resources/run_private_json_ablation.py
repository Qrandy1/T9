#!/usr/bin/env python3
"""One fixed, local-only diagnostic from verified Firefox staging source.

Baseline quality is the prior documented combined staged result, not rerun.
A: replace modern_dict.json with canonical empty object; correction 112+121.
B: additionally replace slang_dict.json; correction 112+121 and DEV Predict/KSR.
Predict runs alone (no parallel tests/browsers); failures are recorded, not retried.
No old JSON contents are used to construct replacements. No model training,
release package, external network requests, closed evaluation inputs or Git writes.
"""
from __future__ import annotations
import argparse, hashlib, json, os, shutil, subprocess, sys
from pathlib import Path

sys.dont_write_bytecode = True
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / 'scripts'))
from prepare_firefox_release import SOURCE_FILES, materialize
from prepare_release_rehearsal import RUNTIME, entries, sha
from stage_firefox_resources import VALIDATE_RUNTIME, require_external

EMPTY = b'{}\n'
REPLACEMENTS = {
    'no_modern': ('data/modern_dict.json',),
    'no_modern_no_slang': ('data/modern_dict.json', 'data/slang_dict.json'),
}
DEV_FILES = ('scripts/benchmark.js', 'scripts/benchmark_hard.js', 'scripts/benchmark_predict.js', 'scripts/benchmark_ksr.js',
             'tests/helpers/mock_sender.js', 'tests/helpers/disclosure.js')
BENCHMARKS = {'correction': 'scripts/benchmark.js', 'hard': 'scripts/benchmark_hard.js',
              'predict': 'scripts/benchmark_predict.js', 'ksr': 'scripts/benchmark_ksr.js'}
PREFIXES = {
    'correction': ('Точность на опечатках', 'Контекст-префикс', 'Ложные срабатывания', 'Сбои API', 'Производительность', 'Размер content.js', 'Content init/фрейм', 'Фоновый heap'),
    'hard': ('Точность на сложных опечатках', 'Ложные срабатывания', 'Персональная модель', 'Сбои API'),
    'predict': ('[Predict Benchmark | DEV]', '[DEV OVERALL]', '[DEV MIRROR]', 'Прирост семантики', 'Срезы D2:', 'Анти-регрессия neutral_control'),
    'ksr': ('[KSR Benchmark | DEV]', '[DEV MIRROR]', 'Прирост KSR', 'Режим реального ввода')}


def run(root, argv, env, log, *, check=True):
    with log.open('xb') as f:
        result = subprocess.run(argv, cwd=root, env=env, stdout=f, stderr=subprocess.STDOUT, check=False)
    if check and result.returncode:
        raise ValueError(f'local phase {argv[0]} failed (exit {result.returncode}); see private log')
    return result.returncode


def fp(root, env):
    return json.loads(subprocess.check_output(['node', 'build.js', 'fingerprints'], cwd=root, env=env))


def inventory(data):
    return hashlib.sha256(''.join(f'{sha(data[p])}  {p}\n' for p in sorted(data)).encode()).hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--verified-stage', type=Path, required=True)
    p.add_argument('--fingerprint', required=True)
    p.add_argument('--output', type=Path, required=True)
    args = p.parse_args()
    stage=require_external(args.verified_stage); parent=require_external(args.output.parent)
    if not args.output.is_absolute() or args.output.exists() or args.output.is_symlink():
        p.error('new external output only')
    source=stage/'source'; original_report=json.loads((stage/'STAGE.json').read_text())
    if original_report.get('status')!='NO_GO_LOCAL_RESOURCE_STAGING_ONLY' or original_report.get('fingerprintAfter')!=args.fingerprint:
        raise ValueError('verified staging receipt or pinned private fingerprint mismatch')
    if set(original_report.get('changedSource',[]))!={'data/ru_dict.txt.gz','data/en_dict.txt.gz','data/ru_morph.bin.gz'}:
        raise ValueError('expected exactly the previously authorized combined dictionary/morphology stage')
    for name in ('data/neural_lm.bin.gz','data/ngrams.bin.gz'):
        if original_report['resources'][name]['disposition']!='retain-disputed-ab-only':
            raise ValueError('legacy model resources may be A/B only')
    env={**os.environ,'NODE_PATH':str(source/'node_modules')}
    baseline=fp(source,env)
    if baseline['digest']!=args.fingerprint:
        raise ValueError('private stage bytes changed')
    oldsrc=entries(source,SOURCE_FILES); oldruntime=entries(source/'dist'/'firefox',RUNTIME)
    for name,row in original_report['resources'].items():
        if len(oldsrc[name])!=row['bytes'] or sha(oldsrc[name])!=row['sha256'] or oldruntime[name]!=oldsrc[name]:
            raise ValueError('private stage receipt mismatch')
    dev=entries(REPO,DEV_FILES)
    args.output.mkdir(mode=0o700)
    report={'scope':'PRIVATE_RESEARCH_NO_GO', 'baselineFingerprint':baseline['digest'], 'baselineInventorySha256':inventory(oldruntime),
            'baselineMetrics':'previously measured exact e7726b94 staged comparison, no repeat',
            'emptyJsonSha256':sha(EMPTY),'modelAndCorpus':'old T9NL/T9NG retained, disputed A/B only','variants':{}}
    out=args.output/'SUMMARY.json'
    for variant, changed in REPLACEMENTS.items():
        work=args.output/variant; work.mkdir(mode=0o700); logs=work/'logs';logs.mkdir(mode=0o700)
        changed_src={**oldsrc,**{name:EMPTY for name in changed}};root=work/'source'; materialize(root,changed_src)
        run(root,['node','build.js','firefox'],env,logs/'build.log')
        run(root,['node','build.js','check'],env,logs/'build-check.log')
        run(root,['node','scripts/check_release_package.js','--target','firefox'],env,logs/'package-check.log')
        newfp=fp(root,env);expected_paths=set(changed)
        if {name for name in baseline['files'] if baseline['files'][name]!=newfp['files'][name]}!=expected_paths:
            raise ValueError('unexpected fingerprint delta')
        if newfp!=fp(root,env): raise ValueError('non-reproducible fingerprint')
        runtime=entries(root/'dist'/'firefox',RUNTIME)
        if {name for name in oldruntime if runtime[name]!=oldruntime[name]}!=expected_paths|{'background.js'}:
            raise ValueError('unexpected runtime delta')
        if entries(root,SOURCE_FILES)!=changed_src: raise ValueError('unexpected staged source delta')
        parsers=json.loads(subprocess.check_output(['node','-e',VALIDATE_RUNTIME],cwd=root,env=env,stderr=subprocess.DEVNULL))
        if any(parsers[name].get('topLevelKeys')!=0 for name in changed): raise ValueError('disabled JSON parsed non-empty')
        v={'changedSource':list(changed),'changedRuntime':sorted(expected_paths|{'background.js'}),'fingerprint':newfp['digest'],'inventorySha256':inventory(runtime),'runtimeFiles':len(runtime),'parsers':parsers,'benchmarks':{}}
        report['variants'][variant]=v
        # Put only fixed, existing DEV harness sources under private benchmark
        # root. The verified source and package remain untouched.
        test=work/'dev';materialize(test,{**runtime,**dev});
        for name in (('correction','hard') if variant=='no_modern' else ('correction','hard','predict','ksr')):
            log=logs/(name+'.log');code=run(test,['node',BENCHMARKS[name]],env,log,check=False)
            lines=[l for l in log.read_text(encoding='utf-8',errors='replace').splitlines() if l.startswith(PREFIXES[name])]
            v['benchmarks'][name]={'exit':code,'aggregateLines':lines}
            out.write_text(json.dumps(report,ensure_ascii=False,indent=2,sort_keys=True)+'\n')
        if entries(test,RUNTIME)!=runtime or entries(root/'dist'/'firefox',RUNTIME)!=runtime:
            raise ValueError('runtime changed during tests')
        v['runtimeUnchanged']=True
        out.write_text(json.dumps(report,ensure_ascii=False,indent=2,sort_keys=True)+'\n')
    print('Private ablation complete; aggregate report written (not release approval)')

if __name__=='__main__':
    try: main()
    except (ValueError, OSError, subprocess.SubprocessError) as e:
        # Avoid raw parser/program output, private paths or dictionary text.
        print('Ablation blocked or failed: inspect own private diagnostic logs.',file=sys.stderr)
        sys.exit(1)
