"""Rebuild documentation diagrams with UML-MCP (stdlib HTTP; Pillow for PNG).

python docs/diagrams/render_uml_mcp.py --catalog
python docs/diagrams/render_uml_mcp.py --validate
python docs/diagrams/render_uml_mcp.py --render --batch-size 4
python docs/diagrams/render_uml_mcp.py --render --only 3.1 4.9

Only diagram DSL is sent, never the report, environment files or learner data.
All local writes are confined to this documentation directory.
"""
import argparse
import base64
import hashlib
from io import BytesIO
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

DIRECTORY = Path(__file__).resolve().parent
REPORT = DIRECTORY.parent / 'bao-cao-pttk.md'
MANIFEST = DIRECTORY / 'manifest.json'
ENDPOINT = 'https://uml-mcp.vercel.app/mcp'


class Client:
    def __init__(self, endpoint=ENDPOINT):
        self.endpoint = endpoint
        self.headers = {'Accept': 'application/json, text/event-stream', 'Content-Type': 'application/json'}
        self.counter = 0
        initialized = self.rpc('initialize', {'protocolVersion': '2024-11-05', 'capabilities': {},
            'clientInfo': {'name': 'senpaiai-documentation', 'version': '1.0'}})
        self.server_info = initialized.get('serverInfo', {})
        self.rpc('notifications/initialized', {}, notification=True)

    def rpc(self, method, params, notification=False):
        payload = {'jsonrpc': '2.0', 'method': method, 'params': params}
        if not notification:
            self.counter += 1
            payload['id'] = self.counter
        request = urllib.request.Request(self.endpoint, json.dumps(payload, ensure_ascii=False).encode('utf-8'), self.headers)
        with urllib.request.urlopen(request, timeout=150) as response:
            if response.headers.get('Mcp-Session-Id'):
                self.headers['Mcp-Session-Id'] = response.headers['Mcp-Session-Id']
            body = response.read().decode('utf-8')
            if not body:
                return {}
            if 'text/event-stream' in response.headers.get('Content-Type', ''):
                events = [json.loads(line[6:]) for line in body.splitlines() if line.startswith('data: ')]
                reply = next((value for value in reversed(events) if 'result' in value or 'error' in value), {})
            else:
                reply = json.loads(body)
        if 'error' in reply:
            raise RuntimeError(json.dumps(reply['error'], ensure_ascii=False))
        return reply.get('result', {})

    def call(self, name, arguments):
        for attempt in range(3):
            result = self.rpc('tools/call', {'name': name, 'arguments': arguments})
            if result.get('structuredContent') is not None:
                return result['structuredContent']
            for block in result.get('content', []):
                if block.get('type') == 'text':
                    try:
                        return json.loads(block['text'])
                    except (ValueError, KeyError):
                        pass
            diagnostic = ' '.join(block.get('text', '') for block in result.get('content', []) if block.get('type') == 'text')
            if attempt < 2:
                time.sleep(attempt + 1)
        raise RuntimeError('MCP did not return structured JSON: ' + name + ': ' + diagnostic[:1400])


def diagrams():
    source = REPORT.read_text(encoding='utf-8')
    records = []
    pattern = r'\*\*Hình (\d+\.\d+)\. ([^\n]+?)\*\*(.*?)```mermaid\s*\n(.*?)\n```'
    for match in re.finditer(pattern, source, re.S):
        number, title, explanation, code = match.groups()
        code = code.strip() + '\n'
        records.append({'figure': number, 'title': title.rstrip('.'), 'code': code,
                        'sha256': hashlib.sha256(code.encode('utf-8')).hexdigest()})
    count = len(re.findall(r'^```mermaid\s*$', source, re.M))
    if len(records) != count or len({r['figure'] for r in records}) != count:
        raise ValueError('Every Mermaid diagram must have one unique numbered caption')
    return records


def save_manifest(manifest):
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def download(result, extension, client, record):
    url = result.get('url')
    if not url or not url.startswith('https://'):
        raise ValueError('No full HTTPS render URL was returned; inline previews are not full exports')
    request = urllib.request.Request(url, headers={'User-Agent': 'SenpaiAI-Documentation/1.0',
        'Accept': 'image/svg+xml' if extension == 'svg' else 'image/png'})
    method = 'render_url'
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            data, mime = response.read(), response.headers.get_content_type()
    except urllib.error.HTTPError as exc:
        if exc.code != 403:
            raise
        # Documented full export: avoids mistaking bounded inline previews for files.
        method = 'mcp_chunked_download'
        args = {'diagram_type': 'mermaid', 'code': record['code'], 'output_format': extension, 'offset': 0}
        first = client.call('download_diagram', args)
        if 'chunk' not in first or first.get('offset') != 0:
            raise ValueError('Invalid first MCP download chunk')
        digest, mime = first['sha256'], first['mime_type']
        step = first['next_offset']
        if step <= 0:
            raise ValueError('MCP download did not advance')
        def follow(offset):
            part = client.call('download_diagram', {**args, 'offset': offset, 'sha256': digest})
            if part.get('offset') != offset or part.get('sha256') != digest or not part.get('chunk'):
                raise ValueError('MCP chunk offset/digest mismatch')
            return part['chunk']
        with ThreadPoolExecutor(max_workers=4) as pool:
            chunks = [first['chunk']] + list(pool.map(follow, range(step, first['total'], step)))
        data = base64.b64decode(''.join(chunks), validate=True)
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('Full export digest did not match')
    remote_sha256 = hashlib.sha256(data).hexdigest()
    if extension == 'svg':
        root = ET.fromstring(data)
        if root.tag.rsplit('}', 1)[-1] != 'svg':
            raise ValueError('Export is not SVG')
        for node in root.iter():
            if node.tag.rsplit('}', 1)[-1] in {'script', 'foreignObject'}:
                raise ValueError('SVG must contain portable text, not scripts/foreignObject')
            for key, value in node.attrib.items():
                if key.rsplit('}', 1)[-1].lower().startswith('on') or value.strip().lower().startswith('javascript:'):
                    raise ValueError('Unsafe SVG attribute')
        labels = [''.join(n.itertext()).strip() for n in root.iter() if n.tag.rsplit('}', 1)[-1] == 'text']
        if not any(labels):
            raise ValueError('SVG has no visible text labels')
        metadata = {'viewBox': root.get('viewBox'), 'width': root.get('width'), 'height': root.get('height'), 'text_labels': len(labels)}
        # Opaque paper background keeps black connectors visible in dark viewers.
        x, y, width, height = (root.get('viewBox') or '0 0 100 100').split()
        root.insert(0, ET.Element('{http://www.w3.org/2000/svg}rect', {
            'x': x, 'y': y, 'width': width, 'height': height,
            'fill': '#ffffff', 'data-document-background': 'true'}))
        ET.register_namespace('', 'http://www.w3.org/2000/svg')
        data = ET.tostring(root, encoding='utf-8', xml_declaration=True)
    else:
        if not data.startswith(b'\x89PNG\r\n\x1a\n'):
            raise ValueError('Export is not PNG')
        metadata = {'width': int.from_bytes(data[16:20], 'big'), 'height': int.from_bytes(data[20:24], 'big')}
        from PIL import Image
        with Image.open(BytesIO(data)) as image:
            foreground = image.convert('RGBA')
            background = Image.new('RGBA', foreground.size, 'white')
            background.alpha_composite(foreground)
            output = BytesIO()
            background.convert('RGB').save(output, format='PNG')
            data = output.getvalue()
    return data, {'normalization': 'white_background', 'remote_sha256': remote_sha256,
        'download_method': method, 'mime_type': mime, 'bytes': len(data),
        'sha256': hashlib.sha256(data).hexdigest(), **metadata}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--catalog', action='store_true')
    parser.add_argument('--prepare', action='store_true')
    parser.add_argument('--validate', action='store_true')
    parser.add_argument('--render', action='store_true')
    parser.add_argument('--only', nargs='+')
    parser.add_argument('--batch-size', type=int, default=4, choices=range(1, 11))
    parser.add_argument('--endpoint', default=ENDPOINT)
    args = parser.parse_args()
    if args.prepare:
        import runpy
        runpy.run_path(str(DIRECTORY / 'update_report.py'))['prepare']()
    client = Client(args.endpoint)
    catalog = client.call('list_diagram_types', {'query': 'mermaid', 'output_format': 'svg'})
    if args.catalog:
        print(json.dumps({'server': client.server_info, 'catalog': catalog}, ensure_ascii=False, indent=2))
    if not args.validate and not args.render:
        return
    if 'mermaid' not in catalog:
        raise RuntimeError('Live catalog does not list Mermaid SVG support')
    records = diagrams()
    if args.only:
        records = [row for row in records if row['figure'] in args.only]
    manifest = json.loads(MANIFEST.read_text(encoding='utf-8')) if MANIFEST.exists() else {'figures': {}}
    manifest.update({'endpoint': args.endpoint, 'server': client.server_info,
        'updated_at': datetime.now(timezone.utc).isoformat(), 'catalog': catalog})
    for record in records:
        key = record['figure']
        previous = manifest['figures'].get(key, {})
        if previous.get('source_sha256') != record['sha256']:
            previous = {}
        item = {**previous, 'title': record['title'], 'source_sha256': record['sha256'], 'diagram_type': 'mermaid'}
        manifest['figures'][key] = item
        source_path = DIRECTORY / ('hinh-' + key.replace('.', '-') + '.mmd')
        source_path.write_text(record['code'], encoding='utf-8')
        item['source_file'] = source_path.name
        item['source_file_sha256'] = hashlib.sha256(source_path.read_bytes()).hexdigest()
        if not item.get('validation', {}).get('valid'):
            item['validation'] = client.call('validate_uml', {'diagram_type': 'mermaid', 'code': record['code'], 'output_format': 'svg', 'strict': True})
            save_manifest(manifest)
        print('VALIDATE', key, item['validation'].get('valid'), json.dumps(item['validation'].get('errors', []), ensure_ascii=False), flush=True)
    if args.render:
        jobs = [(record, fmt) for record in records if manifest['figures'][record['figure']].get('validation', {}).get('valid') for fmt in ['svg', 'png'] if not manifest['figures'][record['figure']].get('exports', {}).get(fmt, {}).get('verified_file') or manifest['figures'][record['figure']].get('exports', {}).get(fmt, {}).get('normalization') != 'white_background']
        for offset in range(0, len(jobs), args.batch_size):
            batch = jobs[offset:offset + args.batch_size]
            result = client.call('generate_uml_batch', {'items': [{'diagram_type': 'mermaid', 'code': record['code'], 'output_format': fmt} for record, fmt in batch]})
            indexed = {item['index']: item for item in result.get('results', [])}
            for index, (record, fmt) in enumerate(batch):
                key = record['figure']
                reply = indexed.get(index, {'success': False, 'error': 'Batch item missing'})
                item = manifest['figures'][key]
                export = {k: reply.get(k) for k in ['success', 'error', 'error_detail', 'url', 'playground', 'mime_type', 'attempts', 'fallback_used', 'render_ms'] if k in reply}
                try:
                    if reply.get('success') is not True or reply.get('error'):
                        raise RuntimeError(reply.get('error') or 'Renderer did not report success')
                    data, metadata = download(reply, fmt, client, record)
                    path = DIRECTORY / ('hinh-' + key.replace('.', '-') + '.' + fmt)
                    path.write_bytes(data)
                    export.update(metadata, verified_file=path.name)
                except Exception as exc:
                    export['download_error'] = str(exc)
                item.setdefault('exports', {})[fmt] = export
                print('RENDER', key, fmt, export.get('verified_file') or export.get('download_error'), flush=True)
            save_manifest(manifest)
    failed = [r['figure'] for r in records if not manifest['figures'][r['figure']].get('validation', {}).get('valid') or args.render and any(not manifest['figures'][r['figure']].get('exports', {}).get(fmt, {}).get('verified_file') for fmt in ['svg', 'png'])]
    print(json.dumps({'checked': len(records), 'failed': failed, 'manifest': str(MANIFEST)}, ensure_ascii=False), flush=True)
    if failed:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
