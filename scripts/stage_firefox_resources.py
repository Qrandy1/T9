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
import stage_mixed_lineage as mixed_lineage
import stage_g4_parity_repair as parity_repair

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
            if not stat.S_ISREG(before.st_mode) or before.st_nlink!=1 or before.st_size < 1 or before.st_size > limit:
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


# V2 lineage is a local, pinned consistency contract. It does not interpret a
# receipt's rights claims as owner authorization or bypass the strict publisher.
LINEAGE_TYPES={
    'verified-starter-v1':{'data/bigrams.json','data/starter_trigrams.json'},
    'native-g3-v1':{'data/en_dict.txt.gz','data/ru_dict.txt.gz','data/ngrams.bin.gz'},
    'curator-dictionary-v1':{'data/en_dict.txt.gz','data/ru_dict.txt.gz'},
    'train-only-dictionary-v1':{'data/en_dict.txt.gz','data/ru_dict.txt.gz'},
    'curator-morphology-v1':{'data/ru_morph.bin.gz'},
    'train-only-morphology-v1':{'data/ru_morph.bin.gz'},
    'post-g2-vo-v1':{'data/ngrams.bin.gz'},
    'g4-training-export-v1':{'data/neural_lm.bin.gz'},
    'g4-parity-repair-v2':{'data/neural_lm.bin.gz'},
    'actual-model-export-v1':{'data/neural_lm.bin.gz'},
    'verified-lexical-json-v1':{'data/modern_dict.json','data/slang_dict.json'},
}
RECEIPT_PATH=re.compile(r'receipts/[a-z0-9][a-z0-9_-]{0,80}\.json')
EMPTY_COMPATIBLE={'data/modern_dict.json','data/slang_dict.json'}
EMPTY_BYTES=b'{}\n'
# Additional private receipt sidecars; not resources and never packaged.
EVIDENCE_ROLES={
    'train-only-dictionary-v1': {'g2','scope'},
    'train-only-morphology-v1': {'scope'},
    'g4-training-export-v1': {'g2','config','vocab','manifest','parity'},
    'g4-parity-repair-v2': parity_repair.ENRICHED|parity_repair.NATIVE,
    'post-g2-vo-v1': {'g2','postG2','scope'},
    'verified-starter-v1': {'g2','review','admission'},
    'verified-lexical-json-v1': {'g2','modernCompiler','modernScope'},
}



def lineage_members(rel,row,base):
    lineage=row.get('lineage')
    if not isinstance(lineage,dict):raise ValueError('missing resource lineage')
    kind=lineage.get('kind')
    if row['disposition']!='replace-local-test-only':
        if lineage!={'kind':'base-resource-ab-comparator',**base}:
            raise ValueError('retained resource must bind exact base as A/B comparator only')
        return {}
    if kind=='empty-compatible-v1' and rel in EMPTY_COMPATIBLE and lineage=={'kind':'empty-compatible-v1','recipe':'UTF8_EMPTY_OBJECT_LF_NO_INPUTS'}:
        return {}
    if kind!='receipt-bound' or set(lineage) not in ({'kind','receiptType','receiptPath','receipt'},{'kind','receiptType','receiptPath','receipt','evidence'}) or not isinstance(lineage.get('receiptType'),str) or lineage.get('receiptType') not in LINEAGE_TYPES or rel not in LINEAGE_TYPES[lineage['receiptType']]:
        raise ValueError('unsupported resource producer lineage type')
    receipt_path=lineage['receiptPath']
    if not isinstance(receipt_path,str) or not RECEIPT_PATH.fullmatch(receipt_path):raise ValueError('unsafe/noncanonical producer receipt name')
    members={receipt_path:metadata(lineage['receipt'])}
    evidence=lineage.get('evidence',{})
    if not isinstance(evidence,dict) or not set(evidence)<=EVIDENCE_ROLES.get(lineage['receiptType'],set()):raise ValueError('unsupported producer evidence roles')
    for role,descriptor in evidence.items():
        if not isinstance(descriptor,dict) or set(descriptor)!={'path','bytes','sha256'} or not isinstance(descriptor['path'],str) or not RECEIPT_PATH.fullmatch(descriptor['path']) or descriptor['path'] in members:raise ValueError('unsafe or duplicate producer evidence name')
        members[descriptor['path']]=metadata({k:descriptor[k] for k in ('bytes','sha256')})
    return members


def _hash(value):return isinstance(value,str) and HEX.fullmatch(value) is not None


def lineage_output(rel,lineage,receipt):
    """Return the artifact metadata actually recorded by a supported producer.

    This is receipt-to-byte binding, not a signature check. External operator
    review pins actual evidence; the helper never manufactures legal clearance.
    """
    kind=lineage['receiptType'];name=Path(rel).name
    if kind=='verified-starter-v1':
        if receipt.get('schemaVersion')!=1 or receipt.get('status')!='RESEARCH_ONLY_NO_GO_STARTER_JSON' or receipt.get('legalReleaseAuthority')!='NONE' or receipt.get('productionReplacementAllowed') is not False or receipt.get('trainingAllowed') is not False or receipt.get('validationReadByWrapper') is not False or not all(_hash(receipt.get(k)) for k in ('g2ReceiptSha256','trainSha256','validationSha256','scopeSha256','manifestSha256','builderSha256','wrapperSha256')):
            raise ValueError('invalid verified starter producer receipt')
        if receipt.get('g3Required') is False:
            if receipt.get('splitEvidence')!='PINNED_MIXED_G2_ADMISSION_CHAIN_TRAIN_ONLY_NO_G3' or 'g3ReceiptSha256' in receipt or not all(_hash(receipt.get(k)) for k in ('g2AdmissionReceiptSha256','mixedReviewSha256','mixedContractCodeSha256')) or receipt.get('admissionKind') not in ('real','synthetic-integration') or not isinstance(receipt.get('familyReconciliation'),dict):raise ValueError('invalid direct mixed G2 starter receipt')
        elif not _hash(receipt.get('g3ReceiptSha256')):raise ValueError('native starter requires genuine G3 receipt')
        metadata(receipt.get('builderReceipt'))
        outputs=receipt.get('outputs')
        if not isinstance(outputs,dict) or set(outputs)!={'bigrams.json','starter_trigrams.json'}:raise ValueError('starter producer outputs mismatch')
        return metadata(outputs[name])
    if kind=='native-g3-v1':
        if type(receipt.get('schema_version')) is not int or receipt['schema_version']!=1 or receipt.get('stage')!='G3' or receipt.get('status')!='complete' or receipt.get('production_replacement_allowed') is not False or receipt.get('training_allowed') is not False or not all(_hash(receipt.get(k)) for k in ('process_receipt_sha256','train_sha256','validation_sha256','manifest_sha256','scope_sha256')) or not isinstance(receipt.get('actual_train_source_usage'),list) or not receipt['actual_train_source_usage']:
            raise ValueError('invalid native G3 producer receipt')
        artifacts=receipt.get('artifacts');record=artifacts.get(name) if isinstance(artifacts,dict) else None
        if not isinstance(record,dict):raise ValueError('G3 artifact missing from producer receipt')
        return metadata({k:record.get(k) for k in ('bytes','sha256')})
    if kind=='train-only-dictionary-v1':
        return mixed_lineage.dictionary_receipt(receipt,'ru' if rel.endswith('ru_dict.txt.gz') else 'en')
    if kind=='train-only-morphology-v1':
        return mixed_lineage.morph_receipt(receipt)
    if kind=='post-g2-vo-v1':
        return mixed_lineage.vo_receipt(receipt)
    if kind in ('g4-training-export-v1','g4-parity-repair-v2'):
        return mixed_lineage.g4_receipt(receipt)
    if kind=='curator-dictionary-v1':
        if receipt.get('status')!='research_only' or not isinstance(receipt.get('inputs'),dict) or set(receipt['inputs'])!=({'us','gb','counts','builder'} if rel.endswith('en_dict.txt.gz') else {'dictionary_wheel','reader_wheel','frequencies','builder'}) or not all(_hash(v) for v in receipt['inputs'].values()):
            raise ValueError('invalid curator dictionary receipt')
        return metadata({'bytes':receipt.get('output_bytes'),'sha256':receipt.get('output_sha256')})
    if kind=='curator-morphology-v1':
        if receipt.get('status')!='research_only' or receipt.get('no_legacy_neural_or_embedding') is not True or receipt.get('modern_dict_used') is not False or not isinstance(receipt.get('inputs'),dict) or set(receipt['inputs'])!={'dictionary','builder','pymorphy','dict_wheel','dawg','setuptools'} or not all(_hash(v) for v in receipt['inputs'].values()):
            raise ValueError('invalid curator morphology receipt')
        return metadata({'bytes':receipt.get('gzip_bytes'),'sha256':receipt.get('gzip_sha256')})
    if kind=='verified-lexical-json-v1':
        if type(receipt.get('schemaVersion')) is not int or receipt['schemaVersion']!=1 or receipt.get('status')!='RESEARCH_ONLY_NO_GO_LEXICAL_JSON' or receipt.get('legalReleaseAuthority')!='NONE' or receipt.get('productionReplacementAllowed') is not False or not _hash(receipt.get('producerSha256')) or not _hash(receipt.get('manifestSha256')) or receipt.get('legacyOverlayRead') is not False or receipt.get('qualityAcceptance') is not False or not isinstance(receipt.get('inputs'),dict) or not receipt['inputs']:
            raise ValueError('invalid lexical JSON producer receipt')
        for input_meta in receipt['inputs'].values():
            if not isinstance(input_meta,dict) or not _hash(input_meta.get('receiptSha256')):raise ValueError('missing approved lexical input lineage')
            metadata({k:input_meta.get(k) for k in ('bytes','sha256')})
        outputs=receipt.get('outputs')
        if not isinstance(outputs,dict) or not set(outputs)<={'modern_dict.json','slang_dict.json'} or name not in outputs:raise ValueError('lexical JSON output identity mismatch')
        return metadata(outputs[name])
    if kind=='actual-model-export-v1':
        # Forward contract for real exporter evidence, not generated by this
        # script. No producer or training receipts yet means this path is blocked.
        if set(receipt)!={'schemaVersion','status','legalReleaseAuthority','producer','inputs','outputs'} or type(receipt.get('schemaVersion')) is not int or receipt['schemaVersion']!=1 or receipt['status']!='RESEARCH_ONLY_NO_GO_MODEL_EXPORT' or receipt['legalReleaseAuthority']!='NONE':raise ValueError('invalid actual model export receipt')
        producer=receipt['producer'];inputs=receipt['inputs'];outputs=receipt['outputs']
        if not isinstance(producer,dict) or set(producer)!={'revision','codeSha256'} or not isinstance(producer['revision'],str) or not re.fullmatch(r'[0-9a-f]{40,64}',producer['revision']) or not _hash(producer['codeSha256']):raise ValueError('model exporter identity missing')
        roles={'g2-receipt','g3-receipt','training-receipt','checkpoint','config','vocab'}
        if not isinstance(inputs,dict) or set(inputs)!=roles:raise ValueError('model export must bind actual training/checkpoint/config/vocab lineage')
        for evidence in inputs.values():metadata(evidence)
        if not isinstance(outputs,dict) or set(outputs)!={name}:raise ValueError('model export output identity mismatch')
        return metadata(outputs[name])
    raise ValueError('unsupported producer receipt')


def _verify_lineage(plan,blobs,base):
    validated={};g2_identities=set()
    for rel,row in plan.items():
        if 'lineage' not in row:continue # legacy manifest adapter only
        members=lineage_members(rel,row,base)
        if row['disposition']!='replace-local-test-only':continue
        actual=row_for(blobs[rel]);lineage=row['lineage']
        if lineage['kind']=='empty-compatible-v1':
            if blobs[rel]!=EMPTY_BYTES:raise ValueError('empty-compatible resource violates exact no-input recipe')
            continue
        for path,expected in members.items():
            if path not in blobs or row_for(blobs[path])!=expected:raise ValueError('producer evidence actual bytes/SHA mismatch')
        raw=blobs[lineage['receiptPath']];receipt=strict_json(raw)
        if lineage_output(rel,lineage,receipt)!=actual:raise ValueError('producer receipt output bytes/SHA mismatch')
        eraws={role:blobs[descriptor['path']] for role,descriptor in lineage.get('evidence',{}).items()}
        evidence={role:strict_json(b) for role,b in eraws.items()}
        validated[rel]=(lineage['receiptType'],receipt,raw,evidence,eraws)
    # Cross-resource links use actual pinned receipt bytes, never labels or fake G3.
    for rel,(kind,r,raw,ev,eraws) in validated.items():
        g=None
        if kind=='train-only-dictionary-v1':
            if 'g2' not in ev:raise ValueError('train-only dictionary requires actual G2 receipt evidence')
            g=mixed_lineage.dictionary_evidence(r,ev,eraws)
            other=validated.get('data/en_dict.txt.gz' if rel.endswith('ru_dict.txt.gz') else 'data/ru_dict.txt.gz')
            if other is not None and (other[0]!='train-only-dictionary-v1' or other[2]!=raw):raise ValueError('train-only dictionary pair must share exact producer receipt')
        elif kind=='train-only-morphology-v1':
            dr=validated.get('data/ru_dict.txt.gz')
            if dr is None or dr[0]!='train-only-dictionary-v1':raise ValueError('new morphology requires matching staged train-only RU dictionary')
            mixed_lineage.morph_evidence(r,ev,eraws,dr[1],sha(dr[2]),blobs[rel])
        elif kind=='post-g2-vo-v1':g=mixed_lineage.vo_evidence(r,raw,ev,eraws)
        elif kind=='g4-training-export-v1':g=mixed_lineage.g4_evidence(r,ev,eraws,blobs[rel])
        elif kind=='g4-parity-repair-v2':g=parity_repair.verify(r,ev,eraws,blobs[rel])
        elif kind=='verified-starter-v1' and r.get('g3Required') is False:
            g=mixed_lineage.starter_evidence(r,ev,eraws)
            other=validated.get('data/starter_trigrams.json' if rel.endswith('bigrams.json') else 'data/bigrams.json')
            if other is not None and (other[0]!='verified-starter-v1' or other[2]!=raw):raise ValueError('direct starter pair must share exact producer receipt')
        elif kind=='verified-lexical-json-v1' and rel=='data/modern_dict.json' and ev:
            dr=validated.get('data/ru_dict.txt.gz');en=validated.get('data/en_dict.txt.gz')
            if dr is None or en is None or dr[0]!='train-only-dictionary-v1' or en[0]!=dr[0] or en[2]!=dr[2]:raise ValueError('direct modern requires exact staged train-only dictionary pair')
            g=mixed_lineage.modern_evidence(r,ev,eraws,dr[1],sha(dr[2]))
        elif ev:raise ValueError('unexpected sidecar evidence for legacy lineage')
        if g is not None:g2_identities.add((sha(eraws['g2']),g['train_sha256'],g['validation_sha256'],g['mode']))
    if len(g2_identities)>1:raise ValueError('mixed resources bind different exact G2 train/validation receipts')
    if g2_identities and next(iter(g2_identities))[3]==mixed_lineage.MIXED:
        if any(row['disposition']!='replace-local-test-only' and (row['disposition']!='retain-disputed-ab-only' or row['rights']!='DISPUTED') for row in plan.values()):raise ValueError('mixed candidate may retain legacy resources only as disputed A/B')
        # Never pass off unlinked replacement resources as members of a mixed
        # G2 lineage; retaining old resources explicitly as A/B remains possible.
        for rel,(kind,r,raw,ev,eraws) in validated.items():
            if rel in ('data/ru_dict.txt.gz','data/en_dict.txt.gz') and kind!='train-only-dictionary-v1':raise ValueError('mixed dictionary replacement requires actual train-only lineage')
            if rel=='data/ru_morph.bin.gz' and kind!='train-only-morphology-v1':raise ValueError('mixed morphology replacement requires linked train-only lineage')
            if rel=='data/ngrams.bin.gz' and kind!='post-g2-vo-v1':raise ValueError('mixed T9NG replacement requires actual selected VO profile')
            if rel=='data/neural_lm.bin.gz' and kind not in ('g4-training-export-v1','g4-parity-repair-v2'):raise ValueError('mixed T9NL replacement requires actual G4 export receipt')
            if rel in ('data/bigrams.json','data/starter_trigrams.json') and (kind!='verified-starter-v1' or r.get('g3Required') is not False):raise ValueError('mixed starters require direct G2 receipt')
            if rel=='data/modern_dict.json' and not ev:raise ValueError('mixed modern requires actual direct train-only compiler evidence')



def verify_lineage(plan,blobs,base):
    try:
        return _verify_lineage(plan,blobs,base)
    except (KeyError,TypeError,AttributeError,IndexError,OverflowError) as exc:
        # A malformed private receipt cannot leak its fields via a traceback.
        raise ValueError('malformed producer lineage/evidence') from exc


def base_resource_metadata(source,base):
    """Use committed generated fingerprint + Git blob sizes, not old JSON/model
    contents, for manifest preparation. Stage builds verify these against real
    pinned base bytes before any A/B candidate is accepted.
    """
    raw=git_output(source,'cat-file','blob',base['commit']+':background.js').decode('utf-8')
    matches=re.findall(r'^const T9_RESOURCE_FINGERPRINT = Object\.freeze\((\{.*\})\);$',raw,re.M)
    if len(matches)!=1:raise ValueError('pinned source lacks unique generated resource fingerprint')
    f=strict_json(matches[0].encode());files=f.get('files')
    if f.get('version')!=1 or not isinstance(files,dict):raise ValueError('invalid pinned generated fingerprint')
    return {rel:metadata({'bytes':int(git_output(source,'cat-file','-s',base['commit']+':'+rel)), 'sha256':files.get(rel)}) for rel in RESOURCES}


def create_lineage_manifest(source,input_dir,plan_file,plan_sha,commit_id,tree_id,output):
    source=source.resolve(strict=True);base=require_identity(source,commit_id,tree_id)
    input_dir=require_external(input_dir);plan_file=require_external(plan_file,directory=False);require_external(output.parent)
    if input_dir==plan_file.parent or input_dir in plan_file.parents:raise ValueError('lineage plan must be separate from exact resource input directory')
    if not output.is_absolute() or output.exists() or output.is_symlink() or not _hash(plan_sha):raise ValueError('new external manifest output and separately pinned plan SHA required')
    raw=safe_read(plan_file.parent,plan_file.name,MAX_MANIFEST)
    if sha(raw)!=plan_sha:raise ValueError('lineage plan SHA mismatch')
    plan_doc=strict_json(raw)
    if set(plan_doc)!={'schemaVersion','scope','base','legalReleaseAuthority','resources'} or type(plan_doc.get('schemaVersion')) is not int or plan_doc['schemaVersion']!=2 or plan_doc['scope']!='LOCAL_STAGING_NO_GO' or plan_doc['base']!=base or plan_doc['legalReleaseAuthority']!='NONE' or not isinstance(plan_doc['resources'],dict) or set(plan_doc['resources'])!=set(RESOURCES):raise ValueError('invalid unified nine-resource lineage plan')
    existing=base_resource_metadata(source,base);rows={};receipts={};replace=set()
    for rel,raw_row in sorted(plan_doc['resources'].items()):
        if not isinstance(raw_row,dict) or set(raw_row)!={'disposition','rights','lineage'}:raise ValueError('invalid lineage plan resource row')
        disposition,rights=raw_row['disposition'],raw_row['rights']
        if disposition=='replace-local-test-only' and rights in ('OPERATOR_APPROVED_LOCAL_TEST_ONLY','OPERATOR_REVIEWED_REPLACEMENT_PREFLIGHT'):
            replace.add(rel)
        elif disposition in ('retain-disputed-ab-only','retain-unreviewed-ab-only','retain-reviewed-ab-only') and rights=={'retain-disputed-ab-only':'DISPUTED','retain-unreviewed-ab-only':'UNREVIEWED','retain-reviewed-ab-only':'OPERATOR_REVIEWED_LOCAL_TEST_ONLY'}[disposition]:
            if rel in DISPUTED and rights!='DISPUTED':raise ValueError('retained T9NL/T9NG must remain disputed')
        else:raise ValueError('non-local resource disposition or rights claim')
        for path,meta in lineage_members(rel,raw_row,base).items():
            if path in receipts and receipts[path]!=meta:raise ValueError('conflicting producer receipt identity')
            receipts[path]=meta
        rows[rel]=dict(raw_row)
    if not replace:raise ValueError('unified manifest must stage at least one actual replacement')
    # The plan is separate from the input directory: only actual replacement
    # files and pinned producer receipts are admitted by exact member tree.
    verify_member_tree(input_dir,{**dict.fromkeys(replace),**receipts},plan_file,'pinned-candidate-manifest-v2')
    blobs=read_verified_members(input_dir,receipts)
    for rel in sorted(replace):blobs[rel]=safe_read(input_dir,rel)
    for rel,row in rows.items():
        actual=row_for(blobs[rel]) if rel in replace else existing[rel]
        if rel in replace and actual==existing[rel]:raise ValueError('no-op replacement must be explicitly retained')
        row.update(actual)
    verify_lineage(rows,blobs,base)
    result={**plan_doc,'resources':rows}
    body=(json.dumps(result,sort_keys=True,indent=2)+'\n').encode()
    if require_identity(source,commit_id,tree_id)!=base:raise ValueError('pinned source changed during manifest preparation')
    # Atomic no-overwrite publication; this is a manifest for operator review,
    # not its own approval. Stage still requires a separately reviewed SHA.
    with tempfile.NamedTemporaryFile(prefix='.t9-lineage-',dir=output.parent,delete=False) as f:
        pending=Path(f.name);f.write(body);f.flush();os.fsync(f.fileno())
    try:os.link(pending,output)
    finally:pending.unlink()
    return {'status':'NO_GO_MANIFEST_REVIEW_REQUIRED','manifestSha256':sha(body),'resources':len(rows),'replacements':sorted(replace),'legalReleaseAuthority':'NONE'}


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
    version=manifest.get('schemaVersion');v2=type(version) is int and version==2
    expected_fields={'schemaVersion','scope','base','resources'} | ({'legalReleaseAuthority'} if v2 else set())
    if set(manifest) != expected_fields or type(version) is not int or version not in (1,2) or manifest['scope'] != 'LOCAL_STAGING_NO_GO' or manifest['base'] != base or (v2 and manifest['legalReleaseAuthority']!='NONE'):
        raise ValueError('invalid local candidate scope/base/schema')
    rows = manifest['resources']
    if not isinstance(rows,dict) or set(rows) != set(RESOURCES):
        raise ValueError('candidate manifest must name exactly all nine resources')
    plan, members = {}, {}
    for rel in RESOURCES:
        row = rows[rel]
        if not isinstance(row,dict) or set(row) != {'bytes','sha256','disposition','rights'} | ({'lineage'} if v2 else set()):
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
    if v2:
        for rel,row in plan.items():
            for path,meta in lineage_members(rel,row,base).items():
                if path in members and members[path]!=meta:raise ValueError('conflicting producer receipt identity')
                members[path]=meta
    return plan,members,'pinned-candidate-manifest-v2' if v2 else 'pinned-candidate-manifest-v1'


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
    verify_lineage(plan,blobs,base)
    modelrow=plan['data/neural_lm.bin.gz']
    if modelrow['disposition']=='replace-local-test-only' and modelrow.get('lineage',{}).get('receiptType')!='g4-parity-repair-v2':
        raise ValueError('actual model staging requires separate passing G4 parity repair; original receipt remains preflight only')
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
        model_parity_replay=None
        for rel,row in plan.items():
            lineage=row.get('lineage',{})
            if row['disposition']!='replace-local-test-only' or lineage.get('kind')!='receipt-bound':continue
            typ=lineage.get('receiptType');receipt=strict_json(blobs[lineage['receiptPath']]);observed=checked[rel]
            if typ=='train-only-dictionary-v1' and observed.get('wordRows')!=receipt['outputs']['ru' if rel.endswith('ru_dict.txt.gz') else 'en']['words']:raise ValueError('actual dictionary parser count differs from producer')
            if typ=='train-only-morphology-v1':
                fields={'paradigms':'nounParadigmCount','nouns':'nounLemmaCount','adjectives':'adjLemmaCount','verb_stems':'verbStemCount','exact_verbs':'exactVerbCount'}
                if any(observed.get(key)!=receipt['counts'][name] for name,key in fields.items()):raise ValueError('actual morphology parser count differs from producer')
            if typ=='post-g2-vo-v1':
                n=receipt.get('t9ng',{});fields={'vocab_size':'vocabSize','bi_keys':'biKeyCount','bi_entries':'biEntryCount','tri_keys':'triKeyCount','tri_entries':'triEntryCount','vo_keys':'voKeyCount','vo_entries':'voEntryCount','raw_bytes':'decodedBytes'}
                if any(type(n.get(name)) is not int or n[name]!=observed.get(key) for name,key in fields.items()):raise ValueError('actual T9NG parser count differs from selected VO profile')
            if typ=='g4-parity-repair-v2':
                # Independently evaluate actual candidate bytes using the exact
                # public Savant checker, never substitute a supplied PASS label.
                checker=committed(source,base,(parity_repair.CHECKER_PATH,))[parity_repair.CHECKER_PATH]
                if sha(checker)!=parity_repair.CHECKER_SHA:raise ValueError('pinned parity checker source mismatch')
                checkpath=complete/'check-g4-parity.js';checkpath.write_bytes(checker)
                proofpath=complete/'corrected-parity.json';proofpath.write_bytes(blobs[lineage['evidence']['correctedParity']['path']])
                actual_raw=run(root,'node',str(checkpath),str(root/rel),str(proofpath),str(root))
                actual=strict_json(actual_raw)
                ev={k:strict_json(blobs[v['path']]) for k,v in lineage['evidence'].items()}
                rows=parity_repair.probe_pairs(ev['parity'],ev['correctedParity'],ev['vocab'],'correctedReceipt' in ev)
                parity_repair.check_js(actual,ev['correctedParity'],rows,receipt['model_output']['sha256'],receipt['architecture'])
                model_parity_replay={'reportSha256':sha(actual_raw),'checkerSha256':parity_repair.CHECKER_SHA,'quantizedPythonVsJs':actual['quantized_python_vs_js'],'fp32ToQuantizedFidelity':actual['fp32_to_quantized_fidelity'],'probes':actual['probes'],'candidatesChecked':actual['candidates_checked']}
                checkpath.unlink();proofpath.unlink()
                v=receipt['adapter_receipt']['vocab']
                if observed.get('vocabSize')!=v['vocab_size'] or observed.get('ruCount')!=v['ru_count'] or observed.get('enCount')!=v['en_count']:raise ValueError('actual model parser count differs from exporter')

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
        if model_parity_replay is not None:report['modelParityReplay']=model_parity_replay
        (complete/'STAGE.json').write_text(json.dumps(report,indent=2,sort_keys=True)+'\n',encoding='utf-8')
        # Refuse even a newly appeared target; never overwrite existing files.
        output.mkdir(mode=0o700)
        try: os.replace(complete,output)
        except BaseException:
            output.rmdir()
            raise
    return report


def main(argv=None) -> int:
    argv=list(sys.argv[1:] if argv is None else argv)
    if argv and argv[0]=='manifest':
        p=argparse.ArgumentParser(description='Create a nine-resource local lineage manifest for separate review; no release authority.')
        for name in ('source','input-dir','plan','output'):p.add_argument('--'+name,type=Path,required=True)
        for name in ('plan-sha256','commit','tree'):p.add_argument('--'+name,required=True)
        a=p.parse_args(argv[1:])
        try:report=create_lineage_manifest(a.source,a.input_dir,a.plan,a.plan_sha256,a.commit,a.tree,a.output)
        except (ValueError,OSError,subprocess.SubprocessError) as exc:
            print(json.dumps({'status':'BLOCKED_LOCAL_MANIFEST','reason':str(exc) if type(exc) is ValueError else type(exc).__name__}),file=sys.stderr);return 1
        print(json.dumps(report,sort_keys=True));return 0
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
