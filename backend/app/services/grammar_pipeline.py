"""Bounded, dictionary-first analysis. Unknown input spans are retained, never invented."""
import asyncio,json,logging,re,time
from collections import OrderedDict
from copy import deepcopy
from functools import lru_cache
from pathlib import Path
from pykakasi import kakasi
from ..core.config import settings
from .grammar_analyzer import deterministic_grammar_analysis,grounded_model_analysis,prose_matches_language
from .grammar_grounded import grounded_patterns
from .kanji_dictionary_service import kanji_dictionary_service
from .ai_gateway import use_fallback
from .ai_quota import AiPolicyError

log=logging.getLogger('uvicorn.error.grammar.metrics')
LEVELS=['N5','N4','N3','N2','N1']
CACHE=OrderedDict()
BASE_CACHE=OrderedDict()
LEXICON=None;LEXICON_AT=0

@lru_cache(maxsize=4096)
def reading(text):
    return ''.join(item['hira']for item in reader().convert(text))

@lru_cache(maxsize=1)
def reader():return kakasi()

@lru_cache(maxsize=1)
def kanji_levels():
    return {e['kanji']:e.get('jlpt')for e in kanji_dictionary_service.list_entries(limit=10000)[0]}

def lexicon():
    global LEXICON,LEXICON_AT
    if LEXICON is not None and time.monotonic()-LEXICON_AT<60:return LEXICON
    from .grammar_reviewed import NOUNS,TIMES,SUBJECTS,VERBS,CATEGORIES,TOPICS,ADJECTIVES,FREQUENCIES
    values={}
    def add(term,vi,en,level=None,pos=None,read=None,source='reviewed_rules'):
        item={'lemma':term,'meaning_vi':vi,'meaning_en':en,'jlpt_level':level,'part_of_speech':pos,'reading':read,'source':source}
        values[term]=item
        # Kana aliases retain dictionary meaning but readings can be ambiguous.
        if read and read!=term:values.setdefault(read,item)
    for group,pos in [(NOUNS,'noun'),(TIMES,'adverb'),(SUBJECTS,'pronoun'),(CATEGORIES,'noun'),(TOPICS,'noun'),(ADJECTIVES,'adjective'),(FREQUENCIES,'adverb'),(VERBS,'verb')]:
        for term,data in group.items():add(term,data[0],data[1],'N5' if group in (NOUNS,TIMES,SUBJECTS,VERBS) else None,pos,reading(term))
    from .grammar_analyzer import COMMON_VOCAB
    for key,row in COMMON_VOCAB.items():add(key,row['meaning'],None,row['jlpt_level'],None,reading(key))
    # Reviewed verb stems already in the app; dictionary forms retain that source.
    for stem,lemma in {'行き':'行く','帰り':'帰る','読み':'読む','飲み':'飲む','食べ':'食べる','来':'来る','見':'見る','勉強し':'勉強する'}.items():
        add(lemma,VERBS[stem][0],VERBS[stem][1],'N5','verb',reading(lemma))
    path=Path(__file__).resolve().parents[3]/'shared-games/catalog.json'
    if path.is_file():
        for row in json.loads(path.read_text(encoding='utf-8')).get('words',[]):
            add(row['word'],row.get('meaning'),None,row['level'],None,row.get('reading'),'bundled_dictionary')
    try:
        from ..core.database import SessionLocal
        from ..models.database import Vocabulary
        with SessionLocal() as db:
            for row in db.query(Vocabulary).limit(50000):
                add(row.japanese_word,row.meaning,row.meaning_en,row.jlpt_level,row.part_of_speech,row.reading,'dictionary')
    except Exception as exc:log.warning('dictionary_unavailable type=%s',type(exc).__name__)
    # Conservative inflection candidates; the UI keeps their source and estimated reading.
    endings={'う':('い','った','って','わない'),'く':('き','いた','いて','かない'),'ぐ':('ぎ','いだ','いで','がない'),'す':('し','した','して','さない'),'つ':('ち','った','って','たない'),'ぬ':('に','んだ','んで','なない'),'ぶ':('び','んだ','んで','ばない'),'む':('み','んだ','んで','まない'),'る':('り','った','って','らない')}
    for word,entry in list(values.items()):
        if not word or word[-1] not in endings or entry.get('part_of_speech') not in ('verb',None):continue
        forms=[word[:-1]+suffix for suffix in endings[word[-1]]]
        if word.endswith(('える','いる','食べる','見る','来る')):forms += [word[:-1]+suffix for suffix in ('','た','て','ない','られる')]
        if word=='行く':forms += ['行った','行って']
        for form in forms:
            values.setdefault(form,{**entry,'lemma':entry['lemma'],'reading':None,'source':'inflection_candidate'})
    # Function words are explicit rule tokens, never claimed to be dictionary entries.
    for term in ['ませんでした','なければなりません','ことができます','ではない','でした','ました','ません','ます','です','たい','つもり','から','ので','まで','だけ','では','には','ても','て','で','は','が','を','に','へ','と','の','も','か','ね','よ','し']:
        values.setdefault(term,{'lemma':term,'meaning_vi':None,'meaning_en':None,'jlpt_level':None,'part_of_speech':'function','reading':term,'source':'rule'})
    for form,_,_,_ in EXTRA:values.setdefault(form,{'lemma':form,'reading':form,'source':'rule','part_of_speech':'function'})
    LEXICON=values;LEXICON_AT=time.monotonic();return values

def rule_tokens(text,language):
    bank=lexicon();starts={}
    for key in bank:starts.setdefault(key[0],[]).append(key)
    for choices in starts.values():choices.sort(key=len,reverse=True)
    rows=[];i=0
    while i<len(text):
        if re.match(r'[\s。、！？!?「」『』（）(),.：:;；]',text[i]):i+=1;continue
        term=next((v for v in starts.get(text[i],[]) if text.startswith(v,i)),None)
        begin=i
        if term:
            i+=len(term);entry=bank[term]
        else:
            i+=1
            # Preserve an entire unknown script run, stopping at a known boundary.
            kind=lambda c:'latin' if re.match(r'[A-Za-z0-9_]',c) else 'han' if re.match(r'[一-龯]',c) else 'kana' if re.match(r'[ぁ-ヿー]',c) else 'other'
            while i<len(text) and kind(text[i])==kind(text[begin]) and text[i] not in '。、！？' and not any(text.startswith(v,i)for v in starts.get(text[i],[])):i+=1
            term=text[begin:i];entry={}
        known=bool(entry and entry.get('source')!='rule')
        rows.append({'term':term,'start':begin,'end':i,'lemma':entry.get('lemma'),
            'reading':entry.get('reading') or reading(term),'reading_source':'dictionary' if entry.get('source') in ('dictionary','bundled_dictionary') and entry.get('reading') else 'estimated',
            'part_of_speech':entry.get('part_of_speech'),'meaning':entry.get('meaning_en' if language=='en' else 'meaning_vi') or '',
            'jlpt_level':entry.get('jlpt_level'),'dictionary_found':known,'source':entry.get('source','unknown')})
    return rows

@lru_cache(maxsize=1)
def morphology():
    from janome.tokenizer import Tokenizer
    return Tokenizer()

def tokens(text,language):
    bank=lexicon();result=[];cursor=0
    try:
        for token in morphology().tokenize(text):
            surface=token.surface
            start=text.find(surface,cursor)
            if start<0:raise ValueError('token_alignment')
            cursor=start+len(surface)
            pos=token.part_of_speech.split(',')[0]
            if pos=='記号' or surface.isspace():continue
            lemma=token.base_form if token.base_form!='*' else surface
            entry=bank.get(lemma) or bank.get(surface) or {}
            function=pos in ('助詞','助動詞')
            meaning=entry.get('meaning_en' if language=='en' else 'meaning_vi') or ''
            result.append({'term':surface,'start':start,'end':cursor,'lemma':lemma,
                'reading':token.reading if token.reading!='*' else reading(surface),
                'reading_source':'morphology' if token.reading!='*' else 'estimated',
                'part_of_speech':{'名詞':'noun','動詞':'verb','形容詞':'adjective','副詞':'adverb','助詞':'particle','助動詞':'auxiliary','連体詞':'determiner','感動詞':'interjection','接続詞':'conjunction'}.get(pos,pos),
                'meaning':meaning,'jlpt_level':entry.get('jlpt_level'),
                'dictionary_found':bool(meaning), 'source':entry.get('source','rule' if function else 'unknown'),
                'morphology_source':'Janome/IPADIC'})
        return result
    except Exception as exc:
        log.warning('morphology_fallback type=%s',type(exc).__name__)
        return rule_tokens(text,language)

EXTRA=[('わけではない','N3','Không hẳn là; không có nghĩa là.','Does not mean that; not necessarily.'),('によって','N3','Tùy theo hoặc do; cần ngữ cảnh.','Depending on, or by; context is required.'),('に違いない','N3','Suy đoán chắc chắn của người nói.','The speaker expresses a strong inference.'),('うちに','N3','Trong khi trạng thái còn tiếp diễn.','While a state still holds.'),('ばかり','N3','Chỉ/toàn; nghĩa phụ thuộc cấu trúc.','Only or nothing but; structure affects meaning.'),('にもかかわらず','N3','Mặc dù.','Despite.'),('べき','N3','Nên làm theo nhận định.','Should; a judgment of what ought to be done.'),('だけでなく','N3','Không chỉ mà còn.','Not only, but also.')]

def patterns(text,language):
    points=grounded_patterns(text,language)
    for form,level,vi,en in EXTRA:
        if form=='うちに' and not re.search(r'[いるたな]うちに',text):continue
        if form in text:points.append({'pattern':form,'evidence':form,'jlpt_level':level,'explanation':en if language=='en' else vi,'example':text})
    if re.search(r'(?<=[一-龯ぁ-ん])です',text) and not any('です'in p['evidence']for p in points):
        points.append({'pattern':'です','evidence':'です','jlpt_level':'N5','explanation':'Đuôi câu lịch sự sau danh từ hoặc tính từ; nghĩa cụ thể tùy cấu trúc.' if language=='vi' else 'Polite ending after a noun or adjective; its role depends on the structure.','example':text})
    return points

def base_analysis(text,language,vocab=None,points=None,timings=None):
    assembly=time.perf_counter()
    vocab=tokens(text,language) if vocab is None else vocab
    points=patterns(text,language) if points is None else points
    dictionary=kanji_levels()
    kanji=[{'term':c,'jlpt_level':dictionary.get(c)}for c in dict.fromkeys(re.findall(r'[一-龯]',text))]
    rank=lambda level:LEVELS.index(level)+1 if level in LEVELS else 0
    factors=[]
    for category,rows in [('vocabulary',vocab),('kanji',kanji),('grammar',points)]:
        known=[{'term':row.get('term',row.get('pattern')),'level':row['jlpt_level']}for row in rows if row.get('jlpt_level') in LEVELS]
        factors.append({'factor':category,'rank':max([rank(v['level'])for v in known] or [0]),'evidence':known})
    # Hardest observed item dominates; long input adds at most 0.8/10, not an invented JLPT label.
    maximum=max([f['rank']for f in factors] or [0]);length_bonus=min(.8,len(vocab)/100)
    score=round(min(10,maximum*2-1+length_bonus),2) if maximum else 0
    reviewed=deterministic_grammar_analysis(text,response_language=language)
    if reviewed and not re.search(r'私|わたし|彼|田中',text):
        # Existing simple templates assumed an omitted first-person subject.
        reviewed=deepcopy(reviewed)
        reviewed['sentence_meaning']=re.sub(r'\b(?:Tôi|tôi|I|my)\b\s*','',reviewed.get('sentence_meaning') or '').strip()
    result={'text':text,'jlpt_level':LEVELS[maximum-1] if maximum else 'unknown','difficulty_score':score,'vocabulary':vocab,'grammar_patterns':points,'grammar_points':points,
        'sentence_meaning':reviewed.get('sentence_meaning') if reviewed else None,'translation':None,'suggestions':[],
        'analysis_status':'partial','analysis_note':None,'analysis_source':'rules','ai_status':'pending',
        'difficulty_details':{'formula':'known_max_rank ? min(10, 2 × known_max_rank − 1 + min(0.8, token_count / 100)) : unknown','factors':factors,'token_count':len(vocab),'length_bonus':length_bonus,'unknown_tokens':sum(not v['dictionary_found'] and v['source']!='rule'for v in vocab),'provisional':True},
        'translation_check':{'status':'reviewed_template' if reviewed and reviewed.get('sentence_meaning') else 'unavailable','confidence':'medium' if reviewed and reviewed.get('sentence_meaning') else 'unknown','issues':[]},
        'timings_ms':timings or {}}
    result['timings_ms']['difficulty_and_template']=round((time.perf_counter()-assembly)*1000,2)
    return result

def translation_issues(text,translation,language):
    issues=[]
    # These forms contain negative morphology but express positive necessity/certainty.
    ordinary=re.sub(r'なければ(?:ならない|なりません)|なくては(?:いけない|いけません)|に違いない','',text)
    if re.search(r'ません|ない|なかった',ordinary) and not re.search(r"không|chưa|chẳng|\bnot\b|never|n't",translation,re.I):issues.append('negation')
    if re.search(r'なければ(?:ならない|なりません)|なくては(?:いけない|いけません)',text) and (
        not re.search(r'phải|cần|must|have to|need',translation,re.I) or re.search(r'không (?:cần|phải)|must not|do not (?:need|have)',translation,re.I)):
        issues.append('obligation')
    if any(p['pattern']=='Vたい'for p in grounded_patterns(text,language)) and not re.search(r'muốn|mong|want|wish',translation,re.I):issues.append('desire')
    if set(re.findall(r'\d+',translation))-set(re.findall(r'\d+',text)):issues.append('added_number')
    if set(re.findall(r'\d+',text))-set(re.findall(r'\d+',translation)):issues.append('missing_number')
    if len(translation)>max(200,len(text)*12):issues.append('expansion')
    if re.search(r'\b(?:Tôi|tôi|I|my)\b',translation) and not re.search(r'私|わたし|僕|ぼく|俺',text):issues.append('added_subject')
    return issues

def novel_translation_content(text,translation,vocabulary,language):
    """Conservative lexical gate, not semantic proof; valid synonyms can be withheld."""
    words=lambda value:set(re.findall(r'[^\W\d_]+',value.lower()))
    allowed=set().union(*(words(row['meaning'])for row in vocabulary)) if vocabulary else set()
    allowed.update(words('là của và hoặc với bằng ở trên trong để' if language=='vi' else 'a an the is are am of and or with by at on in to as'))
    operators=[(r'ません|ない|なかった','không chưa chẳng','not no never'),(r'ました|だった|ていた','đã','did was were'),
        (r'ている|ています|でいる|でいます','đang','be being'),(r'明日|つもり','sẽ định','will intend'),
        (r'たい|たくない|たかった','muốn mong','want wish'),(r'ことができ','có thể khả năng','can able could'),
        (r'なければ|なくては','phải cần','must have need'),(r'ください','xin hãy vui lòng','please')]
    for regex,vi,en in operators:
        if re.search(regex,text):allowed.update(words(vi if language=='vi' else en))
    return bool(words(translation)-allowed)

async def analyze(service,text,language,stage='full'):
    begin=time.perf_counter();key=(text,language,'pipeline-v1');now=time.monotonic()
    use_cache = "analysis_grammar" not in settings.ai_external_features
    cached=CACHE.get(key) if use_cache else None
    if cached and now-cached[0]<settings.grammar_analysis_cache_seconds:
        result=deepcopy(cached[1]);result['timings_ms']={'cache_hit':True,'total':round((time.perf_counter()-begin)*1000,2)}
        log.info('grammar_stage stage=cache timings=%s',result['timings_ms']);return result
    base=BASE_CACHE.get(key) if use_cache else None
    if base and now-base[0]<60:
        result=deepcopy(base[1]);result['timings_ms']={'tokenize_dictionary':0,'patterns':0,'base_cache_hit':True}
    else:
        async def timed(name,fn):
            tick=time.perf_counter();value=await asyncio.to_thread(fn,text,language)
            return value,(name,round((time.perf_counter()-tick)*1000,2))
        try:
            (vocab,t1),(points,t2)=await asyncio.wait_for(asyncio.gather(timed('tokenize_dictionary',tokens),timed('patterns',patterns)),timeout=settings.grammar_analysis_rules_seconds)
            result=await asyncio.to_thread(base_analysis,text,language,vocab,points,dict([t1,t2]))
            if use_cache:
                BASE_CACHE[key]=(now,deepcopy(result));BASE_CACHE.move_to_end(key)
                while len(BASE_CACHE)>256:BASE_CACHE.popitem(last=False)
        except asyncio.TimeoutError:
            spans=[{'term':m.group(),'start':m.start(),'end':m.end(),'lemma':None,'reading':'','reading_source':'unavailable','part_of_speech':None,'meaning':'','jlpt_level':None,'dictionary_found':False,'source':'unknown'}for m in re.finditer(r'\S+',text)]
            result=base_analysis(text,language,spans,patterns(text,language),{'rules_timeout':True})
            result.update(analysis_source='rules_limited',ai_status='rules_timeout',sentence_meaning=None,analysis_status='partial')
    if stage=='rules':
        result['timings_ms']['total']=round((time.perf_counter()-begin)*1000,2);log.info('grammar_stage stage=rules timings=%s',result['timings_ms']);return result
    tick=time.perf_counter()
    result['timings_ms'].update(ai_generation=0,translation_validation=0)
    if result['analysis_source']=='rules_limited':
        result['ai_status']='rules_timeout'
    elif result['sentence_meaning']:
        result['ai_status']='not_needed'
    elif len(text)>1000:
        result['ai_status']='long_input'
    else:
        try:
            async def generate():
                if service.provider=='ollama':return await service.service.analyze_grammar(text,response_language=language)
                from langchain_core.messages import SystemMessage,HumanMessage
                from .ai_gateway import gateway
                response=await gateway.openai(service.grammar_llm, [[SystemMessage(content='Translate Japanese faithfully into '+language+'. JSON with sentence_meaning and optionally at most 2 grammar_patterns (pattern, literal input evidence, localized explanation). Do not invent missing context or assign levels.'),HumanMessage(content=json.dumps({'sentence':text},ensure_ascii=False))]])
                return json.loads(response.generations[0][0].text.strip())
            raw=await asyncio.wait_for(generate(),timeout=settings.grammar_analysis_ai_seconds)
            result['timings_ms']['ai_generation']=round((time.perf_counter()-tick)*1000,2)
            validation=time.perf_counter()
            if not isinstance(raw,dict) or not isinstance(raw.get('sentence_meaning'),str):raise ValueError('format')
            # Existing language and grounded-form semantic checks remain in force.
            checked=grounded_model_analysis(text,raw,language)
            # Keep the previous AI grammar capability, but require input evidence
            # and distinguish suggestions from rule-verified grading evidence.
            candidates=raw.get('grammar_patterns')
            for candidate in candidates[:2] if isinstance(candidates,list) else []:
                if not isinstance(candidate,dict):continue
                evidence=candidate.get('evidence');pattern=candidate.get('pattern');explanation=candidate.get('explanation')
                if not all(isinstance(v,str) and v.strip()for v in (evidence,pattern,explanation)):continue
                if evidence not in text or len(pattern)>120 or len(explanation)>500 or not prose_matches_language(explanation,language):continue
                if not any(p['pattern']==pattern for p in checked['grammar_patterns']):continue
                if any(p['pattern']==pattern for p in result['grammar_patterns']):continue
                result['grammar_patterns'].append({'pattern':pattern,'evidence':evidence,'explanation':explanation,'example':text,'jlpt_level':None,'source':'ai_unreviewed'})
            result['grammar_points']=deepcopy(result['grammar_patterns'])
            meaning=checked.get('sentence_meaning') or ''
            issues=translation_issues(text,meaning,language)
            if not prose_matches_language(meaning,language):issues.append('unverified')
            stop={'a','the','an','to','of','in','on','is','be','and','có','là','của','một','những','các','được','và','đến','ấy'}
            translated=set(re.findall(r'[^\W\d_]+',meaning.lower()))
            for word in result['vocabulary']:
                if word['part_of_speech'] not in ('noun','verb','adjective','adverb','pronoun') or not word['meaning']:continue
                gloss=set(re.findall(r'[^\W\d_]+',word['meaning'].lower()))-stop
                if gloss and not gloss.intersection(translated):
                    issues.append('dictionary_mismatch');break
            if not meaning:issues.append('unverified')
            if novel_translation_content(text,meaning,result['vocabulary'],language):issues.append('added_content')
            # Do not display AI translations whose source contains unresolved words.
            if result['difficulty_details']['unknown_tokens']:issues.append('unknown_words')
            issues=list(dict.fromkeys(issues))
            result['translation_check']={'status':'rejected' if issues else 'automatic','confidence':'unknown' if issues else 'low','issues':issues}
            if not issues:result['sentence_meaning']=meaning
            result['ai_status']='rejected' if issues else 'complete'
            result['timings_ms']['translation_validation']=round((time.perf_counter()-validation)*1000,2)
        except AiPolicyError as exc:
            use_fallback(exc)
            result['ai_status']='unavailable'
            result['timings_ms']['ai_generation']=round((time.perf_counter()-tick)*1000,2)
            # A denial depends on this user and must never poison the shared cache.
            result['analysis_status']='partial'
            return result
        except asyncio.TimeoutError:
            result['ai_status']='timeout';result['timings_ms']['ai_generation']=round((time.perf_counter()-tick)*1000,2)
        except Exception as exc:
            result['ai_status']='unavailable';result['timings_ms']['ai_generation']=round((time.perf_counter()-tick)*1000,2)
            log.warning('grammar_ai_failed type=%s',type(exc).__name__)
    result['analysis_status']='complete' if result['sentence_meaning'] else 'partial'
    result['timings_ms'].update(ai=round((time.perf_counter()-tick)*1000,2),total=round((time.perf_counter()-begin)*1000,2),cache_hit=False)
    log.info('grammar_stage stage=full ai_status=%s timings=%s',result['ai_status'],result['timings_ms'])
    # Short fallback TTL allows recovery; no sentence text is written to logs.
    if use_cache:
        CACHE[key]=(now if result['ai_status'] in ('complete','not_needed') else now-settings.grammar_analysis_cache_seconds+5,deepcopy(result));CACHE.move_to_end(key)
        while len(CACHE)>256:CACHE.popitem(last=False)
    return result
