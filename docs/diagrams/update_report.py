"""Prepare Mermaid for portable UML-MCP rendering; link verified local exports.

Run --prepare before rendering, --publish only after all exports succeeded.
The application source and existing report appendices are not rewritten.
"""
import argparse
import hashlib
import html
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPORT = HERE.parent / 'bao-cao-pttk.md'
STYLE = '%%{init: {"theme":"neutral","htmlLabels":false,"flowchart":{"htmlLabels":false},"themeVariables":{"background":"#ffffff","fontFamily":"Arial, sans-serif","primaryTextColor":"#111827","lineColor":"#475569"}}}%%'
PATTERN = re.compile(r'(\*\*Hình (\d+\.\d+)\. ([^\n]+?)\*\*)(.*?)(```mermaid\s*\n)(.*?)(\n```)', re.S)


def prepare():
    source = REPORT.read_text(encoding='utf-8')
    def rewrite(match):
        code = re.sub(r'^%%\{init:.*?\}%%\s*\n', '', match[6], count=1).strip()
        return match[1] + match[4] + match[5] + STYLE + '\n' + code + match[7]
    REPORT.write_text(PATTERN.sub(rewrite, source), encoding='utf-8')


def publish():
    manifest = json.loads((HERE / 'manifest.json').read_text(encoding='utf-8'))
    source = REPORT.read_text(encoding='utf-8')
    gallery = []
    def rewrite(match):
        number, title, code = match[2], match[3].rstrip('.'), match[6].strip() + '\n'
        row = manifest['figures'][number]
        row['source_file_sha256'] = hashlib.sha256((HERE / row['source_file']).read_bytes()).hexdigest()
        if hashlib.sha256(code.encode('utf-8')).hexdigest() != row['source_sha256']:
            raise ValueError('Stale diagram: ' + number)
        for fmt in ['svg', 'png']:
            artifact = row['exports'][fmt]
            path = HERE / artifact['verified_file']
            if hashlib.sha256(path.read_bytes()).hexdigest() != artifact['sha256']:
                raise ValueError('Export checksum mismatch: ' + number + ' ' + fmt)
        base = 'hinh-' + number.replace('.', '-')
        # Keep original explanation and Mermaid in the report, but collapse source.
        explanation = re.sub(r'\n!\[.*?\n<details>.*?<summary>.*?</summary>\s*', '\n', match[4], flags=re.S).rstrip()
        image = '\n\n![Hình ' + number + '. ' + title + '](diagrams/' + base + '.svg)\n\n'
        links = '[SVG](diagrams/' + base + '.svg) · [PNG](diagrams/' + base + '.png) · [Mã Mermaid](diagrams/' + base + '.mmd)\n\n'
        gallery.append((number, title, base))
        return match[1] + explanation + image + links + '<details>\n<summary>Xem mã Mermaid của Hình ' + number + '</summary>\n\n' + match[5] + match[6] + match[7] + '\n\n</details>'
    source = PATTERN.sub(rewrite, source)
    source = re.sub(r'(</details>\s*){2,}', '</details>\n\n', source)
    REPORT.write_text(source, encoding='utf-8')
    cards = []
    for number, title, base in gallery:
        png = manifest['figures'][number]['exports']['png']
        orientation = 'portrait' if png['height'] > png['width'] else 'landscape'
        cards.append('<section class="' + orientation + '" id="hinh-' + number + '"><h2>Hình ' + number + '. ' + html.escape(title) + '</h2>'
            '<p><a href="' + base + '.svg">SVG toàn kích thước</a> · <a href="' + base + '.png">PNG</a> · <a href="' + base + '.mmd">Mermaid</a></p>'
            '<a href="' + base + '.svg"><img loading="lazy" src="' + base + '.svg" alt="' + html.escape(title, quote=True) + '"></a></section>')
    navigation = ' '.join('<a href="#hinh-' + n + '">' + n + '</a>' for n, _, _ in gallery)
    page = '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    page += '<title>SenpaiAI — Bộ biểu đồ PTTK</title><style>body{font:16px/1.6 Arial,sans-serif;margin:0;color:#172033;background:#f3f5f8}header,main{max-width:1400px;margin:auto;padding:24px}nav{display:flex;gap:12px;flex-wrap:wrap}a{color:#174a85}section{background:white;border:1px solid #d9e0e8;border-radius:12px;margin:24px 0;padding:24px;break-inside:avoid}h2{font-size:20px}img{display:block;max-width:100%;height:auto;margin:auto}p{color:#475569}@media print{body{background:white}header{padding:0}nav{display:none}section{border:0;border-radius:0;page-break-before:always;padding:0}img{max-height:240mm}a{color:#172033}}@page{size:A4 landscape;margin:14mm}</style>'
    page += '<style>@page portrait{size:A4 portrait;margin:12mm}@page landscape{size:A4 landscape;margin:12mm}@media print{section.portrait{page:portrait}section.landscape{page:landscape}section.portrait img{max-height:240mm;max-width:180mm}section.landscape img{max-height:155mm;max-width:270mm}}</style>'
    page += '<header><h1>Bộ biểu đồ phân tích thiết kế SenpaiAI</h1><p>' + str(len(gallery)) + ' hình — SVG/PNG đã render qua UML-MCP. Bấm ảnh để mở toàn kích thước. Mã Mermaid là nguồn chỉnh sửa; nội dung dựa trên repo. Không đồng nhất render sơ đồ với kiểm thử ứng dụng.</p><nav>' + navigation + '</nav></header><main>' + ''.join(cards) + '</main></html>'
    (HERE / 'index.html').write_text(page, encoding='utf-8')
    (HERE / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('Published', len(gallery), 'figures in report and offline gallery')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prepare', action='store_true')
    parser.add_argument('--publish', action='store_true')
    args = parser.parse_args()
    if args.prepare:
        prepare()
    if args.publish:
        publish()
