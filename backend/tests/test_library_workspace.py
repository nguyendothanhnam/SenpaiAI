import gzip
import socket
from datetime import datetime, timedelta, timezone
from email.message import Message
from types import SimpleNamespace
from concurrent.futures import TimeoutError

import pytest
from fastapi import HTTPException
from app.models.database import Document
from app.models.schemas import DocumentCreate
from app.services.library_service import library_service
from app.services.library_html import extract_page
from app.services import library_extract as fetcher
from app.services.vector_db import chroma_service
from test_document_scope_sessions import env


def test_all_sorts_stable_across_pages_and_scopes(env):
    db, users, shared, private, client, active = env
    now = datetime.now(timezone.utc)
    shared.title = 'Áo'; shared.created_at = now - timedelta(days=2)
    private[0].title = 'Zoo'; private[0].created_at = now
    private[1].title = 'Hidden'
    db.commit()
    for sort, expected in [('alphabetical',['Áo','Zoo']),('alphabetical_desc',['Zoo','Áo']),('oldest',['Áo','Zoo']),('newest',['Zoo','Áo'])]:
        pages = [client.get('/api/library/documents',params={'sort':sort,'limit':1,'offset':i}).json() for i in range(2)]
        assert [page['items'][0]['title'] for page in pages] == expected
        assert all(page['total'] == 2 for page in pages)
    assert client.get('/api/library/documents',params={'sort':'arbitrary'}).status_code == 422


def test_modes_and_exact_tags_never_mix_title_content_or_accounts(env, monkeypatch):
    db, users, shared, private, client, active = env
    shared.title = 'needle 100%'; shared.content = 'A shared lesson'; shared.tags = ['tag', 'second']
    private[0].title = 'My notes'; private[0].content = 'needle in body'; private[0].tags=['tagged','second']
    private[1].title = 'needle private'; private[1].tags=['other-secret']
    db.commit()
    search=lambda **kwargs:client.post('/api/library/search',json={'query':'needle',**kwargs}).json()
    assert [row['id'] for row in search(mode='title')['results']] == [shared.id]
    assert [row['id'] for row in search(mode='content')['results']] == [private[0].id]
    assert client.get('/api/library/documents',params={'tag':'tag'}).json()['total'] == 1
    assert client.get('/api/library/documents',params={'tag':'second'}).json()['total'] == 2
    assert client.get('/api/library/documents',params={'tag':'other-secret'}).json()['total'] == 0
    assert len(client.post('/api/library/search',json={'query':'100%','mode':'title'}).json()['results']) == 1
    assert search(mode='content',tag='tag')['total'] == 0
    monkeypatch.setattr(chroma_service,'search_documents',lambda **kwargs:[])
    assert search(mode='semantic')['fallback_used'] is True
    assert search(mode='title')['fallback_used'] is False


def test_semantic_sort_and_total_apply_before_pagination(env, monkeypatch):
    db, users, shared, private, client, active = env
    shared.title='Alpha'; private[0].title='Zulu'; db.commit()
    monkeypatch.setattr(chroma_service,'search_documents',lambda **kwargs:[
        {'metadata':{'document_id':str(private[0].id)},'similarity_score':.9},
        {'metadata':{'document_id':str(shared.id)},'similarity_score':.6},
        {'metadata':{'document_id':str(private[1].id)},'similarity_score':1}])
    result=client.post('/api/library/search',json={'query':'topic','sort':'alphabetical','limit':1}).json()
    assert result['total']==2 and result['results'][0]['id']==shared.id
    result=client.post('/api/library/search',json={'query':'topic','sort':'relevance','limit':1,'offset':1}).json()
    assert result['results'][0]['id']==shared.id


def test_personal_copy_keeps_own_tags_and_does_not_search_hidden_translation(env):
    db, users, shared, private, client, active=env
    from app.services.library_localization import catalog
    source, english=next(iter(catalog().values()))
    document=library_service.create_document(db,DocumentCreate(title=source['title'],content=source['content'],document_type=source['document_type'],tags=['Thẻ riêng']),user_id=users[0].id)
    shown=client.get(f'/api/library/documents/{document.id}',params={'language':'en'}).json()
    assert shown['tags']==['Thẻ riêng'] and shown['title']==source['title']
    if english['title'] != source['title']:
        result=client.post('/api/library/search',params={'language':'en'},json={'query':english['title'],'mode':'title'}).json()
        assert document.id not in {row['id'] for row in result['results']}


def test_personal_tag_creation_limits_and_suggestions(env):
    db, users, shared, private, client, active = env
    payload={'title':'Custom notes','content':'日本語 notes','document_type':'grammar','tags':[' Work ', 'Work', 'Học riêng']}
    created=client.post('/api/library/documents',json=payload)
    assert created.status_code==201 and created.json()['tags']==['Work','Học riêng']
    own=client.get('/api/library/categories',params={'scope':'mine'}).json()
    assert 'Work' in own['personal_tags'] and 'Học riêng' in own['tags']
    assert client.put(f"/api/library/documents/{created.json()['id']}",json={'tags':None}).json()['tags']==[]
    active[0]=users[1]
    assert 'Work' not in client.get('/api/library/categories').json()['tags']
    for tags in [['x'*41], [f'tag{i}' for i in range(11)]]:
        assert client.post('/api/library/documents',json={**payload,'tags':tags}).status_code==422
    for i in range(10):
        db.add(Document(title=f'tags{i}',content='notes',document_type='lesson',scope='personal',user_id=users[1].id,tags=[f'used{i*10+j}' for j in range(10)]))
    db.commit()
    assert client.post('/api/library/documents',json={**payload,'tags':['new-tag']}).json()['detail']=='library_personal_tag_limit'


def test_grammar_suggestions_are_relevant_complete_and_authorized(env):
    db, users, shared, private, client, active=env
    for i in range(31):
        db.add(Document(title=f'Grammar {i:02}',content='〜は〜です: topic marker',document_type='grammar',scope='personal',user_id=users[0].id))
    db.add_all([
        Document(title='Other private grammar',content='〜は〜です',document_type='grammar',scope='personal',user_id=users[1].id),
        Document(title='Listening',content='〜は〜です',document_type='lesson'),
        Document(title='Unrelated grammar',content='接続詞',document_type='grammar')])
    db.commit()
    pages=[client.post('/api/library/grammar-suggestions',json={'query':'','patterns':['〜は〜です'],'limit':24,'offset':offset}).json() for offset in [0,24]]
    items=[item for page in pages for item in page['items']]
    assert pages[0]['total']==31 and len(items)==31
    assert all(item['is_mine'] and item['document_type']=='grammar' for item in items)
    assert client.post('/api/library/grammar-suggestions',json={'query':'unrelated words'}).json()['total']==0


VOCAB='''<html><title>Từ vựng 日本語</title><nav>Menu</nav><main><div class="ads">BUY NOW</div><table><tr><th>Từ</th><th>Nghĩa</th></tr><tr><td>猫（ねこ）</td><td>con mèo</td></tr><tr><td>水</td><td>nước</td></tr></table><p>Bài quảng cáo không liên quan</p></main><footer>Footer</footer></html>'''
GRAMMAR='''<article><header><h1>文法 ～は～です</h1></header><p>Mẫu câu chủ đề.</p><h2>Ngữ pháp ～に</h2><p>Ví dụ: 学校に行きます。</p><p>Đi đến trường.</p><h2>Tin khác</h2><p>Quảng cáo unrelated</p></article>'''


@pytest.mark.parametrize('html,kind,expected,excluded',[(VOCAB,'vocabulary','con mèo','quảng cáo'),(GRAMMAR,'grammar','学校に行きます','Quảng cáo')])
def test_structured_extraction_is_editable_text_without_unrelated_content(html,kind,expected,excluded):
    title,content,warnings=extract_page(html,'https://example.com',kind,'selected')
    assert expected in content and excluded not in content and warnings==['library_rule_extract']
    assert 'BUY NOW' not in content


def test_short_static_japanese_and_vietnamese_pages_and_full_override():
    for text in ['日本語の短い記事です。','Một bài học tiếng Việt ngắn.']:
        assert text in extract_page(f'<article><p>{text}</p></article>','https://example.com')[1]
    assert 'Bài quảng cáo' in extract_page(VOCAB,'https://example.com','vocabulary','full')[1]
    with pytest.raises(HTTPException) as exc:extract_page('<main><p>普通の記事</p></main>','https://example.com','vocabulary','selected')
    assert exc.value.detail=='library_url_no_matches'
    with pytest.raises(HTTPException) as exc:extract_page('<main>Just a moment. Verify you are human</main>','https://example.com')
    assert exc.value.detail=='library_url_denied'


def test_wrapped_grammar_headings_keep_explanations_and_do_not_return_only_a_heading():
    html='<main><div class="mw-heading"><h2>文法</h2></div><p>助詞 は: 主題を示します。</p><div class="mw-heading"><h2>その他</h2></div><p>unrelated</p></main>'
    content=extract_page(html,'https://example.com','grammar','selected')[1]
    assert '主題' in content and 'unrelated' not in content
    with pytest.raises(HTTPException):extract_page('<main><h2>文法</h2></main>','https://example.com','grammar','selected')


def transport(monkeypatch, body=b'plain text', status=200, headers=None, failure=None):
    monkeypatch.setattr(socket,'getaddrinfo',lambda *a,**k:[(socket.AF_INET,socket.SOCK_STREAM,6,'',('93.184.216.34',443))])
    message=Message()
    for key,value in (headers or {'Content-Type':'text/html; charset=utf-8'}).items():message[key]=value
    class Connection:
        sock=None
        def __init__(self,*args):self.sent=False
        def request(self,*args,**kwargs):pass
        def getresponse(self):
            if failure:raise failure
            return SimpleNamespace(status=status,headers=message,getheader=lambda key,default=None:message.get(key,default),read1=self.read)
        def read(self,size):
            if self.sent:return b''
            self.sent=True;return body
        def close(self):pass
    monkeypatch.setattr(fetcher,'PinnedHTTPS',Connection)


@pytest.mark.parametrize('status,code',[(403,'library_url_denied'),(429,'library_url_denied'),(404,'library_url_not_found'),(503,'library_url_upstream')])
def test_blocked_missing_and_upstream_pages_have_specific_errors(monkeypatch,status,code):
    transport(monkeypatch,status=status)
    with pytest.raises(HTTPException) as exc:fetcher.fetch_public('https://example.com')
    assert exc.value.detail==code


def test_slow_page_and_dns_have_bounded_failures(monkeypatch):
    transport(monkeypatch,failure=socket.timeout())
    with pytest.raises(HTTPException) as exc:fetcher.fetch_public('https://example.com')
    assert exc.value.detail=='library_url_timeout'
    monkeypatch.setattr(fetcher,'_resolvers',SimpleNamespace(submit=lambda *a,**k:SimpleNamespace(result=lambda **k:(_ for _ in ()).throw(TimeoutError()),cancel=lambda:None)))
    with pytest.raises(HTTPException) as exc:fetcher.fetch_public('https://example.com')
    assert exc.value.detail=='library_url_timeout'


def test_compression_meta_charset_size_and_internal_redirect_protection(monkeypatch):
    html='<meta charset="shift_jis"><main>日本語の単語</main>'
    transport(monkeypatch,gzip.compress(html.encode('cp932')),headers={'Content-Type':'text/html','Content-Encoding':'gzip'})
    assert '日本語' in fetcher.fetch_public('https://example.com')[0]
    transport(monkeypatch,gzip.compress(b'a'*(fetcher.MAX_PAGE_BYTES+1)),headers={'Content-Type':'text/html','Content-Encoding':'gzip'})
    with pytest.raises(HTTPException) as exc:fetcher.fetch_public('https://example.com')
    assert exc.value.detail=='library_page_too_large'
    transport(monkeypatch,status=302,headers={'Location':'http://127.0.0.1/secret'})
    def addresses(host,*args,**kwargs):return [(socket.AF_INET,socket.SOCK_STREAM,6,'',('127.0.0.1' if host=='127.0.0.1' else '93.184.216.34',80))]
    monkeypatch.setattr(socket,'getaddrinfo',addresses)
    with pytest.raises(HTTPException) as exc:fetcher.fetch_public('https://example.com')
    assert exc.value.detail=='library_url_blocked'
