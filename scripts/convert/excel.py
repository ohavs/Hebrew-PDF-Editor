"""excel.py <folder with truth.json> <folder of the Excel files> [how many mistakes to show]
How many of the cells that documents.cjs made are in their place, and how many sums are numbers"""
import datetime, json, re, sys, unicodedata
import openpyxl

src, made = sys.argv[1:3]
show = int(sys.argv[3]) if len(sys.argv) > 3 else 0
flat = lambda s: re.sub(r'\s+', ' ', unicodedata.normalize('NFKC', str(s))).strip()
SUM = re.compile(r'^[₪$€]?\s?-?(\d{1,3}(,\d{3})+|\d{1,8})(\.\d+)?\s?[₪$€%]?$')
total = {'tables': [0, 0], 'cells': [0, 0], 'sums are numbers': [0, 0], 'the same sum': [0, 0], 'one from many': [0, 0], 'text': [0, 0]}
bad = []


def add(kind, ok, say=''):
    total[kind][1] += 1
    total[kind][0] += bool(ok)
    if not ok:
        bad.append(f'{kind:17}{say}')


for n, doc in enumerate(json.load(open(f'{src}/truth.json'))):
    try:
        book = openpyxl.load_workbook(f'{made}/d{n}.xlsx', rich_text=False)
    except FileNotFoundError:
        continue
    everything = flat(' '.join(str(c.value) for s in book for r in s.iter_rows() for c in r if c.value is not None))
    from_ = {s.title: 1 for s in book}
    for b in doc['blocks']:
        if b['kind'] in ('text', 'heading', 'item') and b.get('text'):
            add('text', flat(b['text'])[:40] in everything, f'd{n} {flat(b["text"])[:60]}')
        if b['kind'] != 'table':
            continue
        head, at = flat(b['rows'][0][0]), None
        for s in book:
            for r in s.iter_rows(min_row=from_[s.title]):
                if at is None and r[0].value is not None and flat(r[0].value) == head and (len(b['rows'][0]) < 2 or flat(b['rows'][0][1]) in [flat(c.value) for c in r]):
                    at = (s, r[0].row)
        add('tables', at, f'd{n} {head}')
        if not at:
            for row in b['rows']:
                for t in row: t is None or add('cells', False, f'd{n} no table')
            continue
        s, top = at
        from_[s.title] = top + len(b['rows'])
        merged = {(m.min_row - top, m.min_col - 1): (m.max_row - m.min_row + 1, m.max_col - m.min_col + 1) for m in s.merged_cells.ranges}
        for r, c, rows, cols in b['cells']:
            t = b['rows'][r][c]
            v = s.cell(top + r, c + 1).value
            t = flat(t)
            day = re.match(r'^(\d{1,2})/(\d{1,2})/(\d{4})$', t)
            if day and isinstance(v, datetime.datetime):
                add('cells', (v.day, v.month, v.year) == tuple(map(int, day.groups())), f'd{n} {t!r} came as {v!r}')
                continue
            number = SUM.match(t) and not re.match(r'^0\d', t)
            if number:
                add('sums are numbers', isinstance(v, (int, float)), f'd{n} {t!r} came as {v!r}')
                if isinstance(v, (int, float)):
                    want = float(re.sub(r'[^\d.-]', '', t)) / (100 if '%' in t else 1)
                    add('the same sum', abs(want - v) < 1e-9, f'd{n} {t!r} came as {v!r}')
                    add('cells', True)
                    continue
            add('cells', flat('' if v is None else v) == t, f'd{n} ({r},{c}) {t!r} came as {v!r}')
            if rows > 1 or cols > 1:
                add('one from many', merged.get((r, c)) == (rows, cols), f'd{n} {t!r} {rows}x{cols} came as {merged.get((r, c))}')
print(' | '.join(f'{k} {a}/{b}' for k, (a, b) in total.items()))
print('\n'.join(bad[:show]))
