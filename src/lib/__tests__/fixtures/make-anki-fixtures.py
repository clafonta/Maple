import os, struct, sys, tempfile, zlib
from anki.collection import Collection, ExportAnkiPackageOptions

def png(w, h, rgb):
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b'')

out = sys.argv[1]
d = tempfile.mkdtemp()
col = Collection(os.path.join(d, 'c.anki2'))
col.media.write_data('flag.png', png(30, 20, (0, 35, 149)))
col.media.write_data('map.png', png(20, 20, (200, 30, 30)))
verbs = col.decks.id('Spanish::Verbs')
geo = col.decks.id('Geography')
def add(model, deck, fields, tags=''):
    n = col.new_note(col.models.by_name(model))
    for k, v in fields.items():
        n[k] = v
    n.tags = tags.split()
    col.add_note(n, deck)
add('Basic', verbs, {'Front': 'hablar', 'Back': 'to speak'}, 'verbs spanish')
add('Basic', verbs, {'Front': '<div>line one</div><div>two&nbsp;&amp; more</div>[sound:a.mp3]', 'Back': 'x<br>y'})
add('Basic (and reversed card)', geo, {'Front': '<img src="flag.png">', 'Back': 'France<br><img src="map.png">'}, 'flags')
add('Cloze', geo, {'Text': '{{c1::Madrid}} is the capital of {{c2::Spain}}', 'Back Extra': '<b>Europe</b>'})
add('Basic (optional reversed card)', geo, {'Front': 'uno', 'Back': 'one', 'Add Reverse': ''})
add('Basic (optional reversed card)', geo, {'Front': 'dos', 'Back': 'two', 'Add Reverse': 'y'})
for legacy in (False, True):
    opts = ExportAnkiPackageOptions(with_scheduling=False, with_deck_configs=False, with_media=True, legacy=legacy)
    path = os.path.join(out, 'legacy.apkg' if legacy else 'modern.apkg')
    col.export_anki_package(out_path=path, options=opts, limit=None)
    print(path, os.path.getsize(path))
col.close()
