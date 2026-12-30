"""Unknown-character lookup using existing dictionary and local KanjiVG components."""
from collections import Counter
from functools import lru_cache
import unicodedata
import xml.etree.ElementTree as ET
from .kanjivg_service import svg_path_for_kanji,KANJIVG_SOURCE


def folded(value):
    return ''.join(c for c in unicodedata.normalize('NFD',str(value).casefold().replace('đ','d')) if not unicodedata.combining(c))


def kana(value):
    text=unicodedata.normalize('NFKC',str(value))
    return ''.join(chr(ord(c)-0x60) if 0x30a1<=ord(c)<=0x30f6 else c for c in text if c not in '.- ')


@lru_cache(maxsize=1)
def components():
    from .kanji_dictionary_service import kanji_dictionary_service
    entries,_=kanji_dictionary_service.list_entries(limit=10000)
    result={}
    for entry in entries:
        path=svg_path_for_kanji(entry['kanji'])
        if not path.is_file():continue
        try:
            values={value for element in ET.parse(path).iter() for key,value in element.attrib.items()
                if key in ('{http://kanjivg.tagaini.net}element','{http://kanjivg.tagaini.net}original') and len(value)==1}
            result[entry['kanji']]=values
        except (OSError,ET.ParseError):continue
    return result


def filters():
    counts=Counter(value for values in components().values() for value in values)
    return {'components':[{'value':value,'count':count} for value,count in sorted(counts.items(),key=lambda row:(-row[1],row[0]))],
        'coverage':len(components()),**KANJIVG_SOURCE}


def matches(entry,query,mode):
    if not query:return True
    if mode=='reading':return any(kana(query) in kana(value) for value in [*entry.get('onyomi',[]),*entry.get('kunyomi',[])])
    if mode=='meaning':return any(folded(query) in folded(entry.get(key,'')) for key in ('meaning_vi','meaning','meaning_en'))
    return query in entry['kanji'] or matches(entry,query,'reading') or matches(entry,query,'meaning') or any(
        folded(query) in folded(value) for example in entry.get('examples',[]) for value in example.values())
