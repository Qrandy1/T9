#!/usr/bin/env python3
"""Local-only Firefox resource staging, never a publisher or rights decision.

Example (approved operator pins reviewed manifest digest separately):
  python -B scripts/stage_firefox_resources.py --source /clean/t9 --input-dir /private/extracted \
    --manifest /private/extracted/manifest.json --manifest-sha256 <reviewed-sha256> \
    --commit <approved-base-commit> --tree <approved-base-tree> --output /private/new-stage

Output is a new non-Git directory with allowlisted source, unsigned unpacked
Firefox runtime, and a hash/count-only STAGE.json. No archive or store action.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
from prepare_release_rehearsal import GENERATED, RUNTIME, exact_tree, entries, git_output, sha
from prepare_firefox_release import SOURCE_FILES, committed, require_identity, materialize, validate_manifest

ROOT = Path(__file__).resolve().parents[1]
RESOURCES = tuple(sorted(p for p in RUNTIME if p.startswith('data/')))
PRIVATE_REPLACEMENTS = ('data/en_dict.txt.gz', 'data/ru_dict.txt.gz', 'data/ru_morph.bin.gz')
PRIVATE_RECEIPTS = ('receipts/en_dictionary.json', 'receipts/ru_dictionary.json', 'receipts/ru_morphology.json')
PRIVATE_MEMBERS = tuple(sorted([*(f'candidates/{p}' for p in PRIVATE_REPLACEMENTS), *PRIVATE_RECEIPTS]))
BINARY = ('data/neural_lm.bin.gz', 'data/ngrams.bin.gz', 'data/ru_morph.bin.gz')
DISPUTED = {'data/neural_lm.bin.gz', 'data/ngrams.bin.gz'}
MAX_FILE = 200_000_000
MAX_MANIFEST = 1_000_000
HEX = re.compile(r'[0-9a-f]{64}')
STATUS = 'NO_GO_LOCAL_RESOURCE_STAGING_ONLY'


def require_external(path: Path, *, directory: bool = True) -> Path:
    """Explicit absolute paths, no traversal/symlink component or Git ancestor."""
    if not path.is_absolute() or '..' in path.parts:
        raise ValueError('external paths must be absolute and traversal-free')
    p = Path(path.anchor)
    for component in path.parts[1:]:
        p = p / component
        info = p.lstat()
        if stat.S_ISLNK(info.st_mode):
            raise ValueError('external path must not use a symlink component')
        if p != path or directory:
            if not stat.S_ISDIR(info.st_mode):
                raise ValueError('external path must be a regular directory')
        elif not stat.S_ISREG(info.st_mode):
            raise ValueError('external manifest must be a regular file')
    check = path if directory else path.parent
    # A Git worktree may have a .git file rather than directory. Reject any
    # containing checkout, regardless of which repository it belongs to.
    if any((p / '.git').exists() or (p / '.git').is_symlink() for p in (check, *check.parents)):
        raise ValueError('external inputs/output must be outside every Git checkout')
    return path


def strict_json(raw: bytes) -> dict:
    def pairs(items):
        out = {}
        for k, v in items:
            if k in out:
                raise ValueError('duplicate JSON field')
            out[k] = v
        return out
    try:
        value = json.loads(raw.decode('utf-8'), object_pairs_hook=pairs,
                           parse_constant=lambda _: (_ for _ in ()).throw(ValueError('invalid JSON constant')))
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise ValueError('invalid UTF-8 JSON manifest') from exc
    if not isinstance(value, dict):
        raise ValueError('manifest must be a JSON object')
    return value


def safe_read(root: Path, rel: str, limit: int = MAX_FILE) -> bytes:
    """Descriptor-relative O_NOFOLLOW for every path component on POSIX.

    This is deliberately fail-closed on platforms lacking the primitives.
    Payload bytes are read once and the checked bytes are used for staging.
    """
    p = PurePosixPath(rel)
    if p.is_absolute() or p.as_posix() != rel or not p.parts or any(x in ('.','..') or ':' in x or '\\' in x for x in p.parts):
        raise ValueError('unsafe external member name')
    if not hasattr(os, 'O_NOFOLLOW') or os.open not in os.supports_dir_fd:
        raise ValueError('confined staging requires POSIX descriptor-relative no-follow support')
    dirs = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open(root.anchor, dirs)
    try:
        for component in (*root.parts[1:], *p.parts[:-1]):
            next_fd = os.open(component, dirs, dir_fd=fd)
            os.close(fd)
            fd = next_fd
        file_fd = os.open(p.parts[-1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
        with os.fdopen(file_fd, 'rb') as stream:
            before = os.fstat(stream.fileno())
            if not stat.S_ISREG(before.st_mode) or before.st_size < 1 or before.st_size > limit:
                raise ValueError('external member must be a nonempty bounded regular file')
            raw = stream.read(limit + 1)
            after = os.fstat(stream.fileno())
            if len(raw) != before.st_size or (before.st_size,before.st_mtime_ns) != (after.st_size,after.st_mtime_ns):
                raise ValueError('external member changed during read')
            return raw
    finally:
        os.close(fd)


def metadata(row: dict) -> dict:
    if not isinstance(row, dict) or set(row) != {'bytes','sha256'} or type(row['bytes']) is not int or not 0 < row['bytes'] <= MAX_FILE or not isinstance(row['sha256'],str) or not HEX.fullmatch(row['sha256']):
        raise ValueError('invalid resource size/SHA-256 declaration')
    return row


def row_for(raw: bytes) -> dict:
    return {'bytes':len(raw), 'sha256':sha(raw)}


def approved_plan(manifest: dict, base: dict, original: dict[str,bytes]) -> tuple[dict,dict,str]:
    """Validate complete names and operator-staged scope before reading bytes.

    Legacy private archive metadata is descriptive, not a rights approval. A
    pinned, separately reviewed digest authorizes local checks only. The new
    generic contract explicitly states dispositions for all nine resources.
    """
    if manifest.get('status') == 'PRIVATE_RESEARCH_NOT_APPROVED_FOR_RELEASE':
        required = {'engine_fix_commit','members','morph_builder_commit','no_legacy_model_included','no_training_corpus_included','quality','source_decisions','status'}
        if set(manifest) != required or manifest['no_legacy_model_included'] is not True or manifest['no_training_corpus_included'] is not True:
            raise ValueError('unexpected private archive scope')
        members = manifest['members']
        if not isinstance(members,dict) or set(members) != set(PRIVATE_MEMBERS):
            raise ValueError('unexpected private archive member names')
        members = {rel:metadata(row) for rel,row in members.items()}
        plan = {}
        for rel in RESOURCES:
            if rel in PRIVATE_REPLACEMENTS:
                plan[rel] = {**members['candidates/'+rel], 'disposition':'replace-local-test-only', 'source':'candidates/'+rel, 'rights':'PRIVATE_RESEARCH_NOT_APPROVED_FOR_RELEASE'}
            else:
                plan[rel] = {**row_for(original[rel]), 'disposition':'retain-disputed-ab-only' if rel in DISPUTED else 'retain-unreviewed-ab-only', 'rights':'DISPUTED' if rel in DISPUTED else 'UNREVIEWED'}
        return plan,members,'private-research-archive'
    if set(manifest) != {'schemaVersion','scope','base','resources'} or type(manifest['schemaVersion']) is not int or manifest['schemaVersion'] != 1 or manifest['scope'] != 'LOCAL_STAGING_NO_GO' or manifest['base'] != base:
        raise ValueError('invalid local candidate scope/base/schema')
    rows = manifest['resources']
    if not isinstance(rows,dict) or set(rows) != set(RESOURCES):
        raise ValueError('candidate manifest must name exactly all nine resources')
    plan, members = {}, {}
    for rel in RESOURCES:
        row = rows[rel]
        if not isinstance(row,dict) or set(row) != {'bytes','sha256','disposition','rights'}:
            raise ValueError('unexpected candidate resource fields')
        expected = metadata({k:row[k] for k in ('bytes','sha256')})
        disposition, rights = row['disposition'], row['rights']
        if disposition == 'replace-local-test-only' and rights in ('OPERATOR_APPROVED_LOCAL_TEST_ONLY','OPERATOR_REVIEWED_REPLACEMENT_PREFLIGHT'):
            if expected == row_for(original[rel]):
                raise ValueError('replacement must differ from pinned base bytes; declare retain explicitly')
            members[rel] = expected
            plan[rel] = {**row,'source':rel}
        elif disposition in ('retain-disputed-ab-only','retain-unreviewed-ab-only','retain-reviewed-ab-only') and rights == {'retain-disputed-ab-only':'DISPUTED','retain-unreviewed-ab-only':'UNREVIEWED','retain-reviewed-ab-only':'OPERATOR_REVIEWED_LOCAL_TEST_ONLY'}[disposition]:
            if expected != row_for(original[rel]):
                raise ValueError('retained resource hash differs from pinned base')
            if rel in DISPUTED and disposition != 'retain-disputed-ab-only':
                raise ValueError('retained legacy T9NL/T9NG must remain explicitly disputed')
            plan[rel] = row.copy()
        else:
            raise ValueError('resource disposition/rights incompatible with local staging')
    if not members:
        raise ValueError('candidate has no replacement resources')
    return plan,members,'pinned-candidate-manifest-v1'


def verify_member_tree(root: Path, members: dict, manifest: Path, mode: str) -> None:
    allowed = set(members)
    if manifest.parent == root:
        allowed.add(manifest.name)
    # The separately created local archive inspection receipt is metadata only;
    # it is not read, staged, or trusted for approvals.
    if mode == 'private-research-archive' and (root / 'archive-verification.json').exists():
        allowed.add('archive-verification.json')
    try:
        exact_tree(root,allowed)
    except (ValueError,OSError) as exc:
        raise ValueError("external member tree differs from exact approved names or types") from exc


def read_verified_members(root: Path, members: dict) -> dict[str,bytes]:
    checked = {}
    for rel, expected in sorted(members.items()):
        raw = safe_read(root,rel)
        if row_for(raw) != expected:
            raise ValueError('external member size/SHA-256 mismatch')
        checked[rel] = raw
    return checked


# Actual packaged engine parses every binary, including retained old resources.
# Parse dictionaries via the same trusted-clean collector as background runtime.
# JSON data checks only shape and never prints any word/example/receipt.
VALIDATE_RUNTIME = r'''
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
require(path.resolve('languages.js'));const E=require(path.resolve('engine.js'));
const registry=globalThis.T9_LANGUAGE_REGISTRY, out={};
const read=rel=>fs.readFileSync(rel), unzip=rel=>zlib.gunzipSync(read(rel),{maxOutputLength:200000000});
const text=buf=>new TextDecoder('utf-8',{fatal:true}).decode(buf);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const fail=()=>{throw Error('resource parser/format rejected')};
try {
 for(const [rel,fn,magic,fields] of [
 ['data/neural_lm.bin.gz',E.parseNeuralLmBuffer,'T9NL',['version','vocabSize','ruCount','enCount','dim','numLayers']],
 ['data/ngrams.bin.gz',E.parseCorpusNgramsBuffer,'T9NG',['version','vocabSize','biKeyCount','biEntryCount','triKeyCount','triEntryCount','voKeyCount','voEntryCount']],
 ['data/ru_morph.bin.gz',E.parseRuMorphBuffer,'T9RM',['version','nounLemmaCount','adjLemmaCount','verbStemCount','exactVerbCount','nounParadigmCount']]]) {
  const b=unzip(rel); if(b.subarray(0,4).toString('ascii')!==magic)fail();
  const model=fn(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));if(!model)fail();
  out[rel]={format:magic,decodedBytes:b.length,...Object.fromEntries(fields.filter(k=>Number.isFinite(model[k])).map(k=>[k,model[k]]))};
 }
 for(const lang of ['en','ru']){
  const rel=`data/${lang}_dict.txt.gz`,b=unzip(rel),t=text(b),active=registry.getActiveLanguages([lang]);
  const lines=t.split('\n').filter(s=>s.trim());if(!lines.length)fail();
  for(const s of lines){const n=s.trim().lastIndexOf(' ');const w=s.trim().slice(0,n).trim(), f=Number(s.trim().slice(n+1));if(n<=0||!w||!Number.isFinite(f)||f<=0||!active[0].wordPattern.test(w.toLowerCase()))fail();}
  const collector=E.createDictionaryCollector(active);E.parseDictionaryText(t,active[0].wordPattern,collector,lang,null,{trustedClean:true});
  if(collector.words.length!==lines.length)fail();out[rel]={format:'T9_DICTIONARY_TEXT',decodedBytes:b.length,wordRows:collector.words.length};
 }
 for(const rel of ['data/bigrams.json','data/starter_trigrams.json','data/slang_dict.json','data/modern_dict.json']){
  const b=read(rel),v=JSON.parse(text(b));if(!obj(v))fail();
  if(rel.endsWith('modern_dict.json')){if(!Object.values(v).every(obj))fail();}
  else if(!Object.values(v).every(x=>Array.isArray(x)&&x.every(s=>typeof s==='string')))fail();
  out[rel]={format:'T9_JSON',decodedBytes:b.length,topLevelKeys:Object.keys(v).length};
 }
 process.stdout.write(JSON.stringify(out));
}catch(_){process.exitCode=1;}
'''


def run(root: Path, *args: str) -> bytes:
    # Don't put subprocess output in logs: a parser error may contain a private
    # token. npm is offline and scripts disabled before resource replacement.
    p = subprocess.run(args,cwd=root,stdout=subprocess.PIPE,stderr=subprocess.PIPE, check=False,
                       env={**os.environ,'npm_config_offline':'true','npm_config_audit':'false','npm_config_fund':'false','PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD':'1'},timeout=600)
    if p.returncode:
        raise ValueError(f'local {args[0]} stage failed (exit {p.returncode}); no staging output published')
    return p.stdout


def fingerprint(root: Path) -> dict:
    return strict_json(run(root,'node','build.js','fingerprints'))


def stage(source: Path, input_dir: Path, manifest_file: Path, manifest_sha256: str, commit_id: str, tree_id: str, output: Path) -> dict:
    source=source.resolve(strict=True)
    base=require_identity(source,commit_id,tree_id)
    input_dir=require_external(input_dir)
    manifest_file=require_external(manifest_file,directory=False)
    parent=require_external(output.parent)
    if not output.is_absolute() or output.name in ('','.','..') or output.exists() or output.is_symlink():
        raise ValueError('output must be a new absolute directory')
    if not isinstance(manifest_sha256,str) or not HEX.fullmatch(manifest_sha256):
        raise ValueError('separate exact reviewed manifest SHA-256 required')
    raw=safe_read(manifest_file.parent,manifest_file.name,MAX_MANIFEST)
    if sha(raw)!=manifest_sha256:
        raise ValueError('reviewed manifest SHA-256 mismatch')
    report_manifest=strict_json(raw)
    # Copy only the existing publisher source allowlist; never read unrelated
    # source tree paths or closed tests. Every byte must match pinned Git blob.
    original=committed(source,base,SOURCE_FILES)
    original_runtime=committed(source,base,RUNTIME)
    plan,members,mode=approved_plan(report_manifest,base,original)
    verify_member_tree(input_dir,members,manifest_file,mode)
    blobs=read_verified_members(input_dir,members)
    for rel,row in plan.items():
        if 'source' in row and row_for(original[rel]) == row_for(blobs[row['source']]):
            raise ValueError('replacement bytes equal pinned base; no implicit relabeling')
    if require_identity(source,commit_id,tree_id)!=base:
        raise ValueError('base source changed before staging')
    # mkdtemp sets 0700. All candidate bytes live only in this private, non-Git
    # staging tree. On failure it is removed; on success rename atomically.
    with tempfile.TemporaryDirectory(prefix='.t9-stage-',dir=parent) as tmp:
        complete=Path(tmp)/'complete';complete.mkdir(mode=0o700)
        root=complete/'source';materialize(root,original)
        # Installed from exact lock, offline/no lifecycle scripts, before any
        # private candidate bytes are written to the source build directory.
        run(root,'npm','ci','--offline','--ignore-scripts','--no-audit','--no-fund')
        run(root,'node','build.js','firefox')
        baseline=fingerprint(root)
        if entries(root/'dist'/'firefox',RUNTIME)!=original_runtime:
            raise ValueError('pinned source baseline does not reproduce exact committed runtime')
        replacement_rows={}
        for rel,row in sorted(plan.items()):
            if 'source' in row:
                replacement_rows[rel]=blobs[row['source']]
                (root/rel).write_bytes(blobs[row['source']])
        run(root,'node','build.js','firefox')
        run(root,'node','build.js','check')
        run(root,'node','scripts/check_release_package.js','--target','firefox')
        new=fingerprint(root)
        if new!=fingerprint(root) or baseline==new:
            raise ValueError('resource fingerprint unchanged or non-deterministic')
        checked=strict_json(run(root,'node','-e',VALIDATE_RUNTIME))
        if set(checked)!=set(RESOURCES):
            raise ValueError('runtime parser evidence incomplete')
        expected_source={**original,**replacement_rows}
        if entries(root,SOURCE_FILES)!=expected_source:
            raise ValueError('staged source differs beyond reviewed resource replacements')
        runtime=entries(root/'dist'/'firefox',RUNTIME)
        changed_runtime=sorted(rel for rel in RUNTIME if runtime[rel]!=original_runtime[rel])
        if set(changed_runtime)!=set(replacement_rows)|{'background.js'}:
            raise ValueError('runtime delta includes unexpected code or missing resources')
        for p,row in plan.items():
            if row_for(runtime[p]) != {k:row[k] for k in ('bytes','sha256')}:
                raise ValueError('runtime resource bytes differ from reviewed manifest/base')
        if {rel for rel in new['files'] if new['files'][rel]!=baseline['files'][rel]}!=set(replacement_rows):
            raise ValueError('fingerprint resource diff differs from approved staged file list')
        validate_manifest(runtime['manifest.json'],release=False)
        report={'status':STATUS,'notReleaseApproval':True,'strictPublisherGate':'UNCHANGED_NOT_RUN_ON_PRIVATE_STAGE',
                'base':base,'manifestSha256':manifest_sha256,'manifestKind':mode,
                'fingerprintBefore':baseline['digest'],'fingerprintAfter':new['digest'],
                'changedSource':sorted(replacement_rows),'changedRuntime':changed_runtime,
                'runtimeFiles':len(runtime),'resources':{rel:{**{k:v for k,v in row.items() if k!='source'},'parser':checked[rel]} for rel,row in sorted(plan.items())}}
        (complete/'STAGE.json').write_text(json.dumps(report,indent=2,sort_keys=True)+'\n',encoding='utf-8')
        # Refuse even a newly appeared target; never overwrite existing files.
        output.mkdir(mode=0o700)
        try: os.replace(complete,output)
        except BaseException:
            output.rmdir()
            raise
    return report


def main(argv=None) -> int:
    p=argparse.ArgumentParser(description=__doc__)
    for name in ('source','input-dir','manifest','output'):
        p.add_argument('--'+name,type=Path,required=True)
    for name in ('manifest-sha256','commit','tree'):
        p.add_argument('--'+name,required=True)
    a=p.parse_args(argv)
    try:
        report=stage(a.source,a.input_dir,a.manifest,a.manifest_sha256,a.commit,a.tree,a.output)
    except (ValueError,OSError,subprocess.SubprocessError) as exc:
        # No private paths or raw subprocess messages. ValueErrors are our
        # fixed diagnostics (third-party errors are not copied).
        print(json.dumps({'status':'BLOCKED_LOCAL_STAGING','reason':str(exc) if type(exc) is ValueError else type(exc).__name__}),file=sys.stderr)
        return 1
    print(json.dumps(report,sort_keys=True));return 0

if __name__=='__main__':
    raise SystemExit(main())
