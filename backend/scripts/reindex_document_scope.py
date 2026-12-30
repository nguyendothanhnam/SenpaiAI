"""Reconcile legacy vector metadata with SQL, preserving embeddings; no network.

Run with backend stopped. Default is check-only; --apply writes atomically.
"""
import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def reconcile(records, documents):
    result = {}
    for key, record in records.items():
        metadata = dict(record.get('metadata', {}))
        doc = documents.get(str(metadata.get('document_id', record.get('document_id', ''))))
        if doc is None:
            continue  # deleted/orphaned chunks must never be searchable
        metadata.update(scope=doc.scope, user_id=doc.user_id)
        result[key] = {**record, 'metadata': metadata}
    return result


def main():
    from app.core.database import SessionLocal
    from app.core.config import settings
    from app.models.database import Document, User
    from app.services.cv_service import IT_TECHNICAL_KNOWLEDGE_CORPUS
    from types import SimpleNamespace
    import re
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    path = Path(settings.chroma_persist_directory) / 'knowledge_vectors.json'
    original_bytes = path.read_bytes()
    original = json.loads(original_bytes)
    with SessionLocal() as db:
        documents = {str(d.id): d for d in db.query(Document)}
        # These established vector-only sources are outside the SQL library.
        for source in IT_TECHNICAL_KNOWLEDGE_CORPUS:
            documents[str(source['id'])] = SimpleNamespace(scope='system', user_id=None)
        users = {row[0] for row in db.query(User.id)}
        for record in original.values():
            key = str(record.get('metadata', {}).get('document_id', record.get('document_id', '')))
            match = re.fullmatch(r'user_(\d+)_cv_(profile|project_\d+|raw_experience)', key)
            if match and int(match[1]) in users:
                documents[key] = SimpleNamespace(scope='personal', user_id=int(match[1]))
        result = reconcile(original, documents)
    print(json.dumps({'old_chunks': len(original), 'new_chunks': len(result), 'changed': result != original, 'apply': args.apply}))
    if args.apply and result != original:
        backup = path.with_suffix('.json.before-scope')
        if not backup.exists():
            backup.write_bytes(original_bytes)
        temp = path.with_suffix('.json.scope.tmp')
        temp.write_text(json.dumps(result, ensure_ascii=False), encoding='utf-8')
        if path.read_bytes() != original_bytes:
            temp.unlink()
            raise RuntimeError('Index changed concurrently; stop backend before applying')
        os.replace(temp, path)


if __name__ == '__main__':
    main()
