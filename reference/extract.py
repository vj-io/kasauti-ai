"""Extract plain text from LAB source docs (docx/xlsx/eml) into segment lists. Deterministic, no LLM."""
import sys, re, json, email, os
from email import policy

def docx_text(path):
    import docx
    d = docx.Document(path)
    out = []
    # paragraphs and tables in document order
    from docx.oxml.ns import qn
    body = d.element.body
    for child in body.iterchildren():
        if child.tag == qn('w:p'):
            t = ''.join(n.text or '' for n in child.iter(qn('w:t')))
            if t.strip(): out.append(t.strip())
        elif child.tag == qn('w:tbl'):
            for row in child.iter(qn('w:tr')):
                cells = []
                for c in row.iter(qn('w:tc')):
                    ct = ' '.join((''.join(n.text or '' for n in p.iter(qn('w:t')))).strip() for p in c.iter(qn('w:p')))
                    cells.append(ct.strip())
                line = ' | '.join(x for x in cells if x)
                if line.strip(): out.append(line)
    return out

def xlsx_text(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, data_only=True)
    out = []
    for ws in wb.worksheets:
        for row in ws.iter_rows(values_only=True):
            cells = [str(c).strip() for c in row if c is not None and str(c).strip()]
            if cells: out.append(f"[{ws.title}] " + ' | '.join(cells))
    return out

def eml_text(path):
    with open(path, 'rb') as f:
        m = email.message_from_binary_file(f, policy=policy.default)
    out = [f"{k}: {v}" for k, v in m.items() if k.lower() in ('from','to','cc','subject','date')]
    body = m.get_body(preferencelist=('plain','html'))
    if body:
        txt = body.get_content()
        out += [l.strip() for l in txt.splitlines() if l.strip()]
    return out

def extract(path):
    ext = os.path.splitext(path)[1].lower()
    if ext == '.docx': return docx_text(path)
    if ext == '.xlsx': return xlsx_text(path)
    if ext == '.eml': return eml_text(path)
    return [l.strip() for l in open(path, encoding='utf-8', errors='replace').read().splitlines() if l.strip()]

SENT = re.compile(r'(?<=[.;:])\s+(?=[A-Z(\["“])')
def segments(paras, max_len=600):
    """Split paragraphs into clause-level segments; keep short paragraphs intact."""
    segs = []
    for p in paras:
        if len(p) <= max_len:
            segs.append(p); continue
        parts = SENT.split(p)
        buf = ''
        for s in parts:
            if len(buf) + len(s) < max_len: buf = (buf + ' ' + s).strip()
            else:
                if buf: segs.append(buf)
                buf = s
        if buf: segs.append(buf)
    return segs

if __name__ == '__main__':
    d = sys.argv[1]
    res = {}
    for fn in sorted(os.listdir(d)):
        paras = extract(os.path.join(d, fn))
        res[fn] = segments(paras)
        print(fn, 'paras', len(paras), 'segments', len(res[fn]), 'chars', sum(len(x) for x in paras), file=sys.stderr)
    json.dump(res, open(sys.argv[2], 'w'), indent=1)
