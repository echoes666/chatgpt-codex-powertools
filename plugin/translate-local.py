"""One-shot local translation. Only fixed, hash-checked OPUS data; no model code."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import site
import sys


def engine():
    # No .pth startup or plug-in discovery, and no heavy model-conversion backends.
    roots = [Path(p) for p in site.getsitepackages() + [site.getusersitepackages()]]
    native = next(p / 'ctranslate2' for p in roots if (p / 'ctranslate2' / 'ctranslate2.dll').is_file())
    tokenizer = next(p for p in roots if (p / 'sentencepiece' / '__init__.py').is_file())
    sys.path.append(str(tokenizer))
    with os.add_dll_directory(str(native)):
        spec = importlib.util.spec_from_file_location('_ext', next(native.glob('_ext.*.pyd')))
        library = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(library)
    import sentencepiece
    return library.Translator, sentencepiece.SentencePieceProcessor


def translate(job):
    pair = job.get('pair')
    texts = job.get('pieces')
    if pair not in ('en_zh', 'zh_en') or not isinstance(texts, list) or not 1 <= len(texts) <= 128:
        raise ValueError()
    if any(not isinstance(s, str) or len(s) > 600 for s in texts) or sum(map(len, texts)) > 16000:
        raise ValueError()
    folder = Path(sys.argv[1]).resolve(strict=True) / pair
    hashes = json.loads(Path(__file__).with_name('language-hashes.json').read_text(encoding='utf8'))[pair]
    for member, expected in hashes.items():
        source = folder / member
        if source.is_symlink() or not source.resolve(strict=True).is_relative_to(folder):
            raise ValueError()
        with source.open('rb') as handle:
            if hashlib.file_digest(handle, 'sha256').hexdigest() != expected:
                raise ValueError()
    Translator, Tokenizer = engine()
    sp = Tokenizer(model_file=str(folder / 'sentencepiece.model'))
    runner = Translator(str(folder / 'model'), device='cpu', compute_type='int8', inter_threads=1, intra_threads=2)
    tokens = [sp.encode(text, out_type=str) for text in texts]
    if any(len(t) > 512 for t in tokens):
        raise ValueError()
    translated = runner.translate_batch(tokens, beam_size=3, max_decoding_length=600, max_batch_size=8)
    return [''.join(r.hypotheses[0]).replace('\u2581', ' ').strip() for r in translated]


if __name__ == '__main__':
    try:
        request = json.loads(sys.stdin.buffer.read(196608).decode('utf8'))
        result = translate(request)
        if len(result) != len(request['pieces']) or any(not line for line in result):
            raise ValueError()
        sys.stdout.write(json.dumps({'text': result}, ensure_ascii=True))
    except Exception:
        sys.stdout.write('{"error":"LOCAL_LANGUAGE"}')
        sys.exit(2)
