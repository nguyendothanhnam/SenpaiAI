from copy import deepcopy
from types import SimpleNamespace
import re

import pytest

from app.services.bundled_grammar import load_catalog
from app.services.grammar_localization import lesson_language, localize_lesson, translation_index


def row_data(source):
    return {key: deepcopy(source[key]) for key in ('meaning', 'formation', 'usage_notes', 'examples', 'common_errors', 'comparisons')}


@pytest.mark.parametrize('level', ['N5', 'N4', 'N3', 'N2', 'N1'])
def test_every_bundled_lesson_has_offline_vi_meaning_notes_and_all_examples(level, monkeypatch):
    import socket
    monkeypatch.setattr(socket, 'create_connection', lambda *a, **kw: pytest.fail('Translations must work offline'))
    index = translation_index()
    for source in load_catalog():
        if source['jlpt_level'] != level:
            continue
        before = row_data(source)
        result = localize_lesson(SimpleNamespace(source_key=source['source_key']), before, 'vi')
        assert result['content_language'] == 'vi'
        assert result['translation_method'] == 'offline_machine'
        for field in ('meaning', 'formation', 'usage_notes'):
            if source[field]:
                assert result[field] == index[source[field]]
                assert result[field].strip()
                # The translater must preserve every original Japanese span exactly.
                for japanese in re.findall(r'[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+', source[field]):
                    assert japanese in result[field]
        assert len(result['examples']) == len(source['examples'])
        assert all(example.get('vi', '').strip() for example in result['examples'])
        assert [e['ja'] for e in result['examples']] == [e['ja'] for e in source['examples']]
        assert [e['en'] for e in result['examples']] == [e['en'] for e in source['examples']]
        assert before == row_data(source)  # no mutation of stored English source


def test_english_legacy_custom_and_edited_values_are_preserved():
    source = load_catalog()[0]
    data = row_data(source)
    row = SimpleNamespace(source_key=source['source_key'])
    assert localize_lesson(row, data, 'en') is data
    assert localize_lesson(SimpleNamespace(source_key='custom'), data, 'vi') is data
    data['meaning'] = 'A teacher has edited this explanation.'
    data['examples'][0]['en'] = 'A teacher has edited this example.'
    result = localize_lesson(row, data, 'vi')
    assert result['meaning'] == data['meaning']
    assert 'vi' not in result['examples'][0]
    data['examples'][0]['vi'] = 'Nghĩa đã được giáo viên duyệt.'
    assert localize_lesson(row, data, 'vi')['examples'][0]['vi'] == data['examples'][0]['vi']


def test_language_selection_preserves_old_clients_and_uses_preference():
    assert lesson_language(None, SimpleNamespace(ui_language=None)) == 'en'
    assert lesson_language(None, SimpleNamespace(ui_language='vi')) == 'vi'
    assert lesson_language('en', SimpleNamespace(ui_language='vi')) == 'en'


def test_grammar_notation_and_reported_examples_use_curated_vietnamese():
    index = translation_index()
    assert index['Noun A + では、 + Subject + Predicate B'] == 'Danh từ A + では、 + Chủ ngữ + Vị ngữ B'
    assert index['Which do you like, apples or oranges?'] == 'Bạn thích táo hay quýt hơn?'
    assert index['Yesterday was cold. But today it\'s warm.'] == 'Hôm qua trời lạnh. Nhưng hôm nay trời ấm.'
    assert index['He is smart. In addition, he is also good at sports.'] == 'Anh ấy thông minh. Hơn nữa, anh ấy còn giỏi thể thao.'
    assert index['Verb-casual + ことにしている'] == 'Động từ (thể thường) + ことにしている'
    assert index['This movie may be interesting, but it is a bit too long.'] == 'Bộ phim này đúng là hay, nhưng hơi dài quá.'
    for row in load_catalog():
        assert not re.search(r'\b(Noun|Verb|Adjective|Subject|Predicate|Clause)\b', index[row['formation']], re.I)
