"""Text of a task file, every XML part included (headers, footnotes, comments, cell strings), standard library only."""
import email, email.policy, html, io, pathlib, re, zipfile


def text(path):
    p = pathlib.Path(path)
    return from_bytes(p.name, p.read_bytes())


def from_bytes(name, data):
    ext = pathlib.Path(name).suffix.lower()
    if ext in (".docx", ".xlsx", ".pptx"):
        z = zipfile.ZipFile(io.BytesIO(data))
        out = []
        for n in sorted(z.namelist()):
            if n.endswith(".xml") and n.split("/")[0] in ("word", "xl", "ppt"):
                x = z.read(n).decode("utf-8", "replace")
                x = re.sub(r"</(w:p|a:p|si|row)>|<w:br[^>]*/>", "\n", x)
                x = re.sub(r"<w:tab[^>]*/>|</(w:tc|c)>", " ", x)
                out.append(html.unescape(re.sub(r"<[^>]+>", "", x)))
            elif "/embeddings/" in n:
                raise ValueError(f"{name} embeds {n}; its text cannot be searched")
        return "\n".join(out)
    if ext == ".eml":
        msg = email.message_from_bytes(data, policy=email.policy.default)
        out = [f"{k}: {v}" for k, v in msg.items()]
        for part in msg.walk():
            if part.is_multipart():
                continue
            if part.get_filename():
                out.append(from_bytes(part.get_filename(), part.get_payload(decode=True)))
            elif part.get_content_maintype() == "text":
                out.append(part.get_content())
        return "\n".join(out)
    if ext in (".json", ".txt", ".md"):
        return data.decode("utf-8")
    raise ValueError(f"{name}: no reader for {ext}; skip this task or add one")
