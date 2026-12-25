# Oracle: Python's own email package renders each message the way eml_text() in the reference does.
import email, json, sys
from email import policy
from email.message import EmailMessage


def eml_text(raw):
    m = email.message_from_bytes(raw, policy=policy.default)
    out = [f"{k}: {v}" for k, v in m.items() if k.lower() in ('from', 'to', 'cc', 'subject', 'date')]
    body = m.get_body(preferencelist=('plain', 'html'))
    if body:
        out += [l.strip() for l in body.get_content().splitlines() if l.strip()]
    return out


cases = {}


def head(n, v):
    cases[f"{n}: {v}"] = f"{n}: {v}\r\n\r\nbody\r\n".encode()


for v in ['Marcus Roth <m@h.com>; Elena Vasquez <e@h.com>;\r\n Michael Torres <mt@a.com>', 'A <a@b.c>; B <b@b.c>, C <c@b.c>',
          'a@b.c; d@e.f', 'a@b.c, d@e.f', '"Smith, John" <j@s.com>, "Jane Roe" <r@s.com>', 'Derek R. Liu <d@x.com>',
          'undisclosed-recipients:;', 'Team: A <a@b.c>, b@b.c;', '=?utf-8?q?J=C3=BCrgen_M?= <j@m.de>', '=?utf-8?q?Roe=2C_Jane?= <j@m.de>',
          'Jürgen M <j@m.de>', 'John (Johnny) Doe <a@b.c>', 'a@b.c (Joe)', '"O\'Brien" <o@b.c>', "O'Brien <o@b.c>", '', '<a@b.c>',
          'A <a@b.c>,, B <b@b.c>', '"John \\"J\\" D" <j@d.e>', 'John  Doe   <a@b.c>', 'X <a@b.c> junk', '"Roe" "Jane" <a@b.c>',
          'not an address', 'Foo [Ext] <a@b.c>', 'A.B. Corp, Inc. <x@y.z>', '"a b"@c.d', 'mailto:a@b.c', 'Foo@Bar <a@b.c>']:
    head('To', v)
for v in ['Fri, 4 Apr 2025 09:17:00 GMT', 'Fri, 4 Apr 2025 9:17:00 +0530 (IST)', 'garbage', '4 Apr 2025 09:17 EST', 'Fri, 04 Apr 2025 09:17:00',
          '2025-04-04 09:17:00', 'Mon, 31 Feb 2025 10:00:00 +0000', 'Fri, 4 Apr 25 09:17:00 -0400', 'Mon, 4 Apr 2025 09:17:00 CEST',
          'Fri, 4 April 2025 09:17:00 +0000', '']:
    head('Date', v)
for v in ['=?utf-8?q?A?= =?utf-8?q?B?= c', '=?iso-8859-1?B?SvxyZ2Vu?=  two  spaces', 'x =?utf-8?Q?=E2=80=94?= y', 'a\tb', 'trail  \r\n   more',
          '=?utf-8?q?broken', '=?utf-8?q?a_b?=c', 'plain', '\r\n folded start']:
    head('Subject', v)


def msg(name, f):
    m = EmailMessage()
    m['From'] = 'A <a@b.c>'
    m['Subject'] = 'Größe — test'
    f(m)
    cases[name] = m.as_bytes()


def plain(m):
    m.set_content('Line one\n\nZweite Zeile: 5 €\n')


def alt(m):
    plain(m)
    m.add_alternative('<p>html</p>', subtype='html')


def att(m):
    alt(m)
    m.add_attachment(b'%PDF', maintype='application', subtype='pdf', filename='a b.pdf')
    m.add_attachment('attached text', filename='n.txt')


def fwd(m):
    plain(m)
    i = EmailMessage()
    i['Subject'] = 'inner'
    i.set_content('inner body')
    m.add_attachment(i)


def b64(m):
    m.set_content('Lang – ' * 80, cte='base64')


def rel(m):
    m.set_content('text part')
    m.add_alternative('<img src="cid:x">', subtype='html')
    m.get_payload()[1].add_related(b'GIF', 'image', 'gif', cid='<x>')


for n, f in dict(plain=plain, alternative=alt, attachments=att, forwarded=fwd, base64=b64, related=rel).items():
    msg(n, f)
cases['latin1'] = 'From: a@b.c\nContent-Type: text/plain; charset=iso-8859-1\nContent-Transfer-Encoding: 8bit\n\nGrün 5 £\n'.encode('latin-1')
cases['quoted boundary, preamble'] = (b'From: a@b.c\nContent-Type: multipart/mixed;\n boundary="b=1"\n\npreamble\n--b=1\nContent-Type: text/plain\n\n'
                                      b'first\n--b=1\nContent-Type: text/plain\n\nsecond\n--b=1--\nepilogue\n')
cases['no headers'] = b'just some text\nmore\n'
cases['form feed'] = 'From: a@b.c\nContent-Type: text/plain; charset=utf-8\n\none\x0ctwo\u2028three\n'.encode()
print(json.dumps({"python": sys.version.split()[0],
                  "cases": [dict(name=k, message=v.decode('latin-1'), lines=eml_text(v)) for k, v in cases.items()]}, indent=1))
