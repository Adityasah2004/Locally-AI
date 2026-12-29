"""Word and Excel files made without any office program, and the text of OpenDocument files."""
import csv
import io
import re
import xml.etree.ElementTree as ET
import zipfile
from html import escape
from html.parser import HTMLParser

XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
BAD = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")


def _t(s):
    return escape(BAD.sub("", s), quote=True)


def _zip(files):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        for n, s in files.items():
            z.writestr(n, XML + s)
    return b.getvalue()


def _package(parts, main, extra_types=""):
    over = "".join(f'<Override PartName="/{n}" ContentType="application/vnd.openxmlformats-officedocument.{t}+xml"/>' for n, t in parts)
    return {"[Content_Types].xml": f'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>{over}</Types>',
            "_rels/.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{REL}/officeDocument" Target="{main}"/></Relationships>'}


class _Doc(HTMLParser):
    """The tags the canvas makes: headings, paragraphs, lists, tables, quotes, code, bold, italic, links."""
    def __init__(self):
        super().__init__()
        self.out, self.runs, self.style, self.links = [], [], [""], []
        self.b = self.i = self.code = self.pre = self.skip = self.quote = 0
        self.lists, self.item, self.link, self.nums = [], "", None, 0
        self.tables = []

    def para(self, force=False):
        if self.runs or force:
            p = self.item
            if not p and self.style[-1]:
                p = f'<w:pStyle w:val="{self.style[-1]}"/>'
            elif not p and self.pre:
                p = '<w:pStyle w:val="Code"/>'
            elif not p and self.quote:
                p = '<w:pStyle w:val="Quote"/>'
            x = f"<w:p>{'<w:pPr>' + p + '</w:pPr>' if p else ''}{''.join(self.runs)}</w:p>"
            (self.tables[-1]["cell"] if self.tables and self.tables[-1]["cell"] is not None else self.out).append(x)
            if self.item:                                    # what follows in the same point is only indented
                self.item = f'<w:ind w:left="{720 * max(1, len(self.lists))}"/>'
        self.runs = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("style", "script", "title", "head"):
            self.skip += tag != "head"
        elif re.fullmatch("h[1-6]", tag):
            self.para()
            self.style.append(f"Heading{min(int(tag[1]), 4)}")
        elif tag in ("p", "div"):
            self.para()
        elif tag == "blockquote":
            self.para()
            self.quote += 1
        elif tag in ("ul", "ol"):
            self.para()
            if tag == "ol":
                self.nums += 1
            self.lists.append(self.nums + 1 if tag == "ol" else 1)
        elif tag == "li":
            self.para()
            n = self.lists[-1] if self.lists else 1
            self.item = f'<w:numPr><w:ilvl w:val="{min(8, max(0, len(self.lists) - 1))}"/><w:numId w:val="{n}"/></w:numPr>'
        elif tag in ("b", "strong", "th"):
            self.b += 1
        elif tag in ("i", "em"):
            self.i += 1
        elif tag == "pre":
            self.para()
            self.pre += 1
        elif tag == "code":
            self.code += 1
        elif tag == "br":
            self.runs.append("<w:r><w:br/></w:r>")
        elif tag == "hr":
            self.para()
            self.out.append('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr></w:pPr></w:p>')
        elif tag == "a" and re.match("https?://|mailto:", a.get("href") or ""):
            self.links.append(a["href"])
            self.link = len(self.links)
        elif tag == "input" and a.get("type") == "checkbox":
            self.text("☑ " if "checked" in a else "☐ ")
        if tag == "table":
            self.para()
            self.tables.append({"rows": [], "cell": None})
        elif tag == "tr" and self.tables:
            self.tables[-1]["rows"].append([])
        elif tag in ("td", "th") and self.tables:
            self.runs = []
            self.tables[-1]["cell"] = []

    def handle_endtag(self, tag):
        if tag in ("style", "script", "title"):
            self.skip = max(0, self.skip - 1)
        elif re.fullmatch("h[1-6]", tag):
            self.para()
            if len(self.style) > 1:
                self.style.pop()
        elif tag in ("p", "div"):
            self.para()
        elif tag == "blockquote":
            self.para()
            self.quote = max(0, self.quote - 1)
        elif tag == "li":
            self.para()
            self.item = ""
        elif tag in ("ul", "ol"):
            self.para()
            self.item = ""
            if self.lists:
                self.lists.pop()
        elif tag in ("i", "em"):
            self.i = max(0, self.i - 1)
        elif tag == "pre":
            self.para()
            self.pre = max(0, self.pre - 1)
        elif tag == "code":
            self.code = max(0, self.code - 1)
        elif tag == "a":
            self.link = None
        if tag in ("td", "th") and self.tables and self.tables[-1]["rows"]:
            t = self.tables[-1]
            self.para(force=not t["cell"])
            t["rows"][-1].append("".join(t["cell"] or ["<w:p/>"]))
            t["cell"] = None
        if tag in ("b", "strong", "th"):
            self.b = max(0, self.b - 1)
        if tag == "table" and self.tables:
            rows = [r for r in self.tables.pop()["rows"] if r]
            n = max(map(len, rows), default=0)
            if n:
                line = "".join(f'<w:{s} w:val="single" w:sz="4" w:space="0" w:color="999999"/>' for s in ("top", "left", "bottom", "right", "insideH", "insideV"))
                w = 9000 // n
                body = "".join("<w:tr>" + "".join(f'<w:tc><w:tcPr><w:tcW w:w="{w}" w:type="dxa"/></w:tcPr>{c}</w:tc>' for c in r + ["<w:p/>"] * (n - len(r))) + "</w:tr>" for r in rows)
                x = f'<w:tbl><w:tblPr><w:tblW w:w="{w * n}" w:type="dxa"/><w:tblBorders>{line}</w:tblBorders></w:tblPr><w:tblGrid>{f"<w:gridCol w:w=\"{w}\"/>" * n}</w:tblGrid>{body}</w:tbl><w:p/>'
                (self.tables[-1]["cell"] if self.tables and self.tables[-1]["cell"] is not None else self.out).append(x)

    def handle_data(self, d):
        if not self.skip:
            self.text(d)

    def text(self, d):
        if not self.pre:
            d = re.sub(r"\s+", " ", d)
            if d == " " and not self.runs or not d:
                return
        p = ("<w:b/>" if self.b else "") + ("<w:i/>" if self.i else "")
        if self.code or self.pre:
            p = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' + p
        if self.link:
            p += '<w:color w:val="1155CC"/><w:u w:val="single"/>'
        r = "<w:r><w:br/></w:r>".join(f'<w:r>{"<w:rPr>" + p + "</w:rPr>" if p else ""}<w:t xml:space="preserve">{_t(x)}</w:t></w:r>' for x in d.strip("\n").split("\n")) if self.pre else f'<w:r>{"<w:rPr>" + p + "</w:rPr>" if p else ""}<w:t xml:space="preserve">{_t(d)}</w:t></w:r>'
        self.runs.append(f'<w:hyperlink r:id="link{self.link}">{r}</w:hyperlink>' if self.link else r)


def docx(html):
    d = _Doc()
    d.feed(html)
    d.close()
    d.para()
    heads = "".join(f'<w:style w:type="paragraph" w:styleId="Heading{n}"><w:name w:val="heading {n}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="{b}" w:after="80"/><w:outlineLvl w:val="{n - 1}"/></w:pPr><w:rPr><w:b/><w:sz w:val="{s}"/></w:rPr></w:style>' for n, b, s in ((1, 360, 36), (2, 280, 28), (3, 220, 24), (4, 180, 22)))
    styles = f'''<w:styles {W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>{heads}<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="480"/></w:pPr><w:rPr><w:color w:val="555555"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style></w:styles>'''
    lvl = lambda f, t: "".join(f'<w:lvl w:ilvl="{i}"><w:start w:val="1"/><w:numFmt w:val="{f}"/><w:lvlText w:val="{t(i)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="{720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>' for i in range(9))
    nums = f'<w:numbering {W}><w:abstractNum w:abstractNumId="0">{lvl("bullet", lambda i: "•")}</w:abstractNum><w:abstractNum w:abstractNumId="1">{lvl("decimal", lambda i: f"%{i + 1}.")}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' + "".join(f'<w:num w:numId="{n + 1}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>' for n in range(1, d.nums + 1)) + "</w:numbering>"
    rels = f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{REL}/styles" Target="styles.xml"/><Relationship Id="rId2" Type="{REL}/numbering" Target="numbering.xml"/>' + "".join(f'<Relationship Id="link{i}" Type="{REL}/hyperlink" Target="{_t(u)}" TargetMode="External"/>' for i, u in enumerate(d.links, 1)) + "</Relationships>"
    body = "".join(d.out) or "<w:p/>"
    return _zip({**_package([("word/document.xml", "wordprocessingml.document.main"), ("word/styles.xml", "wordprocessingml.styles"), ("word/numbering.xml", "wordprocessingml.numbering")], "word/document.xml"),
                 "word/document.xml": f'<w:document {W}><w:body>{body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>',
                 "word/styles.xml": styles, "word/numbering.xml": nums, "word/_rels/document.xml.rels": rels})


def _col(n):
    s = ""
    while n >= 0:
        s, n = chr(65 + n % 26) + s, n // 26 - 1
    return s


def xlsx(text):
    rows, width, out = list(csv.reader(io.StringIO(text))), {}, []
    for r, cells in enumerate(rows, 1):
        x = ""
        for c, v in enumerate(cells):
            width[c] = min(60, max(width.get(c, 8), len(v) + 2))
            at, st = f"{_col(c)}{r}", ' s="1"' if r == 1 else ""
            if re.fullmatch(r"-?(0|[1-9]\d{0,14})(\.\d+)?", v):          # 007 and very long numbers stay text
                x += f'<c r="{at}"{st}><v>{v}</v></c>'
            elif v:
                x += f'<c r="{at}"{st} t="inlineStr"><is><t xml:space="preserve">{_t(v)}</t></is></c>'
        out.append(f'<row r="{r}">{x}</row>')
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    cols = "".join(f'<col min="{c + 1}" max="{c + 1}" width="{w}" customWidth="1"/>' for c, w in sorted(width.items()))
    return _zip({**_package([("xl/workbook.xml", "spreadsheetml.sheet.main"), ("xl/worksheets/sheet1.xml", "spreadsheetml.worksheet"), ("xl/styles.xml", "spreadsheetml.styles")], "xl/workbook.xml"),
                 "xl/workbook.xml": f'<workbook xmlns="{ns}" xmlns:r="{REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
                 "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{REL}/styles" Target="styles.xml"/></Relationships>',
                 "xl/styles.xml": f'<styleSheet xmlns="{ns}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>',
                 "xl/worksheets/sheet1.xml": f'<worksheet xmlns="{ns}">{"<cols>" + cols + "</cols>" if cols else ""}<sheetData>{"".join(out)}</sheetData></worksheet>'})


def opendocument(z):
    """The text of .odt, .ods and .odp files."""
    if z.getinfo("content.xml").file_size > 60_000_000:
        raise ValueError("this file is too large")
    data = z.read("content.xml")
    if b"<!DOCTYPE" in data[:2000]:
        raise ValueError("this file can't be read")
    out, name = [], lambda e: e.tag.rsplit("}", 1)[-1]

    def words(e):
        s = e.text or ""
        for c in e:
            n = name(c)
            s += " " * int(next((v for k, v in c.attrib.items() if k.endswith("}c")), 1)) if n == "s" else "\t" if n == "tab" else "\n" if n == "line-break" else "" if n == "annotation" else words(c)
            s += c.tail or ""
        return s

    def walk(e):
        n = name(e)
        if n in ("p", "h"):
            out.append(("#" * int(next((v for k, v in e.attrib.items() if k.endswith("outline-level")), 1)) + " " if n == "h" else "") + words(e))
        elif n == "table-row":
            cells = []
            for c in e:
                if name(c) in ("table-cell", "covered-table-cell"):
                    many = int(next((v for k, v in c.attrib.items() if k.endswith("number-columns-repeated")), 1))
                    t = " ".join(words(p) for p in c if name(p) == "p")
                    cells += [t] * (many if t or many < 20 else 0)
            if any(cells):
                out.append("\t".join(cells).rstrip())
        elif n == "page":
            out.append("\n--- slide ---")
            for c in e:
                walk(c)
        else:
            for c in e:
                walk(c)
    walk(ET.fromstring(data))
    return "\n".join(out)
