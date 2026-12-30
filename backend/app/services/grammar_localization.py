"""Read-only, offline translations for the pinned public grammar catalog.

Never overwrite an edited/custom lesson with a translation of different source text.
English remains available via language=en. No model/network is used on a request.
"""
from functools import lru_cache
import json
from pathlib import Path

from .bundled_grammar import catalog_index


@lru_cache(maxsize=1)
def translation_index():
    path = Path(__file__).resolve().parents[1] / 'data/grammar_vi.json'
    data = json.loads(path.read_text(encoding='utf-8'))
    if data['schema_version'] != 1:
        raise ValueError('Unsupported grammar translation schema')
    overrides = json.loads(path.with_name('grammar_vi_overrides.json').read_text(encoding='utf-8'))
    return {**data['translations'], **overrides}


def localize_lesson(row, data, language):
    if language != 'vi':
        return data
    original = catalog_index().get(row.source_key)
    if not original:
        return data
    translations = translation_index()
    result = dict(data)
    translated = False
    for field in ('meaning', 'formation', 'usage_notes'):
        value = data.get(field)
        if value and value == original.get(field) and value in translations:
            result[field] = translations[value]
            translated = True
    for field in ('common_errors', 'comparisons'):
        if field in data and data[field] == original.get(field):
            result[field] = [translations.get(value, value) for value in data[field]]
    def example_vi(example):
        nonlocal translated
        if not example or example.get('vi'):
            return example
        if any(example.get('ja') == value['ja'] and example.get('en') == value.get('en') for value in original['examples']):
            value = translations.get(example.get('en'))
            if value:
                translated = True
                return {**example, 'vi': value}
        return example
    if 'example' in data:
        result['example'] = example_vi(data['example'])
    if 'examples' in data:
        result['examples'] = [example_vi(example) for example in data['examples'] or []]
    if translated:
        result.update(content_language='vi', translation_method='offline_machine')
    return result


def lesson_language(language, user):
    return language or (getattr(user, 'ui_language', None) or 'en')
