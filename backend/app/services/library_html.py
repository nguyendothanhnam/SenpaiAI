"""Conservative structure-based extraction. Selected content is always a draft."""
import re
from bs4 import BeautifulSoup
from .library_extract import clean_text, error

JAPANESE = re.compile(r'[\u3040-\u30ff\u3400-\u9fff]')
NOISE = re.compile(r'(?:^|[-_\s])(ads?|advert\w*|sidebar|cookie|social|share|subscribe|breadcrumb|promo)(?:$|[-_\s])', re.I)
GRAMMAR = re.compile(r'文法|grammar|ngữ pháp|mẫu câu|pattern|[〜～]', re.I)


def extract_page(html, url, document_type='lesson', mode='full'):
    soup = BeautifulSoup(html or '', 'html.parser')
    title = soup.find('meta', property='og:title')
    title = title.get('content', '') if title else soup.title.get_text(' ', strip=True) if soup.title else ''
    for node in list(soup.select('script,style,noscript,iframe,svg,canvas,form,nav,header,footer,aside,button,input,[hidden],[aria-hidden="true"]')):
        if node.name == 'header' and node.find_parent(['article', 'main']):
            continue
        if node.parent: node.decompose()
    for node in list(soup.find_all(attrs={'class':NOISE})) + list(soup.find_all(attrs={'id':NOISE})):
        if node.parent: node.decompose()
    candidates = soup.select('article,main,[role="main"],.entry-content,.post-content')
    root = max(candidates, key=lambda node:len(node.get_text(' ', strip=True)), default=soup.body or soup)
    full = clean_text(root.get_text('\n', strip=True))
    if not full:
        error('library_url_empty')
    # Common challenge/JS shells should not be saved as study material.
    if len(full) < 1500 and re.search(r'just a moment|verify (?:you are|that you are) human|enable javascript|access denied|captcha', full, re.I):
        error('library_url_denied', 403)
    if mode == 'full' or document_type not in ('vocabulary', 'kanji', 'grammar'):
        return clean_text(title), full, []
    rows = []
    if document_type in ('vocabulary', 'kanji'):
        for tr in root.select('tr'):
            cells = tr.find_all('td', recursive=False)
            values = [cell.get_text(' ', strip=True) for cell in cells]
            if len(values) >= 2 and JAPANESE.search(values[0]) and len(values[0]) <= 80 and any(values[1:]):
                rows.append(' | '.join(values))
        for dt in root.select('dt'):
            dd = dt.find_next_sibling('dd')
            word = dt.get_text(' ', strip=True)
            if dd and JAPANESE.search(word) and len(word) <= 80:
                rows.append(f'{word} — {dd.get_text(" ", strip=True)}')
        for node in root.select('li,p'):
            value = node.get_text(' ', strip=True)
            pair = re.split(r'\s*[：:=–—]\s*|\s+-\s+', value, maxsplit=1)
            if len(pair) == 2 and 0 < len(pair[0]) <= 80 and len(value) <= 300 and JAPANESE.search(pair[0]) and pair[1]:
                rows.append(value)
    else:
        for heading in root.select('h1,h2,h3,h4,h5,h6'):
            name = heading.get_text(' ', strip=True)
            if not GRAMMAR.search(name):
                continue
            section = [name]
            parent = heading.parent
            block = parent if parent.name == 'header' or 'mw-heading' in parent.get('class', []) else heading
            for sibling in block.next_siblings:
                if getattr(sibling, 'name', '') in ('h1','h2','h3','h4','h5','h6') or (hasattr(sibling, 'find') and sibling.find(['h1','h2','h3','h4','h5','h6'])):
                    break
                if hasattr(sibling, 'get_text'):
                    content = sibling.get_text(' ', strip=True)
                    if content: section.append(content)
            if len(section) > 1 and JAPANESE.search(' '.join(section)):
                rows.append('\n'.join(section))
        for tr in root.select('tr'):
            cells = [cell.get_text(' ', strip=True) for cell in tr.find_all('td', recursive=False)]
            if len(cells) >= 2 and GRAMMAR.search(cells[0]) and JAPANESE.search(' '.join(cells)):
                rows.append(' | '.join(cells))
    content = clean_text('\n\n'.join(dict.fromkeys(row for row in rows if row.strip())))
    if not content:
        error('library_url_no_matches')
    return clean_text(title), content, ['library_rule_extract']
