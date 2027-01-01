"""Build numbered contact sheets from local PNG exports; no network calls."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageOps

HERE = Path(__file__).resolve().parent


def main():
    manifest = json.loads((HERE / 'manifest.json').read_text(encoding='utf-8'))
    figures = sorted(manifest['figures'].items(), key=lambda row: tuple(map(int, row[0].split('.'))))
    title_font = ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf', 26)
    body_font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 20)
    for offset in range(0, len(figures), 6):
        sheet = Image.new('RGB', (1900, 2250), '#e9edf2')
        draw = ImageDraw.Draw(sheet)
        names = []
        for index, (number, row) in enumerate(figures[offset:offset + 6]):
            filename = row.get('exports', {}).get('png', {}).get('verified_file')
            if not filename:
                continue
            x, y = 20 + (index % 2) * 940, 20 + (index // 2) * 740
            draw.rounded_rectangle((x, y, x + 920, y + 720), radius=12, fill='white')
            draw.text((x + 20, y + 12), 'Hình ' + number, font=title_font, fill='#111827')
            title = row['title']
            if len(title) > 68:
                title = title[:65] + '...'
            draw.text((x + 20, y + 52), title, font=body_font, fill='#374151')
            with Image.open(HERE / filename) as image:
                preview = ImageOps.contain(image.convert('RGB'), (880, 600))
                sheet.paste(preview, (x + 20 + (880 - preview.width) // 2, y + 98 + (600 - preview.height) // 2))
            names.append(number)
        filename = 'review-assets-' + str(offset // 6 + 1) + '.png'
        sheet.save(HERE / filename)
        print(filename, ', '.join(names))


if __name__ == '__main__':
    main()
