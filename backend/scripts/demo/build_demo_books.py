"""Builds the two original demo books (PDF) loaded by DemoSeed. Deterministic: run it again to rewrite them.
Needs reportlab (pip install reportlab). Output: src/main/resources/demo-content/books/"""
from pathlib import Path
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

OUT = Path(__file__).resolve().parents[2] / "src" / "main" / "resources" / "demo-content" / "books"
OUT.mkdir(parents=True, exist_ok=True)
GREEN, GOLD, MUTED, PALE = map(HexColor, ["#2f4a3e", "#b9802b", "#6b7068", "#eee9dc"])
ss = getSampleStyleSheet()
H1 = ParagraphStyle("H1", parent=ss["Title"], textColor=GREEN, fontSize=26, leading=32, spaceAfter=10)
H2 = ParagraphStyle("H2", parent=ss["Heading2"], textColor=GREEN, fontSize=15, spaceBefore=16, spaceAfter=8)
BODY = ParagraphStyle("B", parent=ss["BodyText"], fontSize=11, leading=17)
NOTE = ParagraphStyle("N", parent=BODY, textColor=MUTED, fontSize=9.5)

def build(name, title, subtitle, sections):
    def footer(c, d):
        c.saveState(); c.setFillColor(MUTED); c.setFont("Helvetica", 8)
        c.drawString(20 * mm, 12 * mm, "Sample Prep Demo - original sample material")
        c.drawRightString(190 * mm, 12 * mm, f"Page {d.page}"); c.restoreState()
    doc = SimpleDocTemplate(str(OUT / name), pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm,
                            topMargin=20 * mm, bottomMargin=22 * mm, title=title, author="Sample Prep Demo", invariant=1)
    story = [Spacer(1, 40 * mm), Paragraph(title, H1), Paragraph(subtitle, BODY), Spacer(1, 8 * mm),
             Paragraph("Original sample material written for the Sample Prep Demo.", NOTE), PageBreak()]
    for i, (heading, paras, table) in enumerate(sections):
        story.append(Paragraph(heading, H2))
        for p in paras: story += [Paragraph(p, BODY), Spacer(1, 3 * mm)]
        if table:
            t = Table(table, hAlign="LEFT", colWidths=[60 * mm, 100 * mm])
            t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), GREEN), ("TEXTCOLOR", (0, 0), (-1, 0), HexColor("#ffffff")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [HexColor("#ffffff"), PALE]), ("GRID", (0, 0), (-1, -1), 0.4, MUTED),
                ("PADDING", (0, 0), (-1, -1), 6)]))
            story.append(t)
        if i % 2 == 1 and i < len(sections) - 1: story.append(PageBreak())
    doc.build(story, onFirstPage=footer, onLaterPages=footer)

build("algebra-practice-pack.pdf", "Algebra Practice Pack", "Key ideas, worked patterns and habits for SAT algebra", [
    ("1. Linear equations", ["Isolate the variable by doing the same operation on both sides. Check by substituting back: a wrong answer usually fails the check immediately.",
        "Watch for equations with no solution (both sides simplify to different constants) and infinitely many solutions (both sides simplify to the same expression)."],
        [["Pattern", "What to do"], ["ax + b = c", "Subtract b, divide by a"], ["Variables on both sides", "Collect variables on one side first"], ["Fractions", "Multiply every term by the common denominator"]]),
    ("2. Systems of equations", ["Use substitution when one variable is already isolated, and elimination when the coefficients line up. A system has one solution when the lines have different slopes, none when slopes match but intercepts differ."], None),
    ("3. Linear functions", ["In y = mx + b, m is the rate of change and b is the starting value. Translate every word problem into these two numbers before computing anything."],
        [["Words", "Meaning"], ["per hour, each, every", "Slope m"], ["initial, flat fee, to start", "Intercept b"], ["parallel lines", "Equal slopes"]]),
    ("4. Habits that save points", ["Underline what the question actually asks for. Write the unit next to each number. Eliminate impossible answers before calculating. If you are stuck for more than two minutes, mark the question and move on."], None),
])
build("study-planning-guide.pdf", "Study Planning Guide", "A calm eight-week plan for your digital SAT preparation", [
    ("Week 1-2: Baseline", ["Take one full practice test under real timing. Do not review it yet. The goal is an honest starting point, not a good score."],
        [["Step", "Why"], ["Full timed test", "Measures stamina and pacing"], ["Sort mistakes", "Concept, careless or time pressure"]]),
    ("Week 3-5: Build", ["Work through one topic per day from the question bank. Read every explanation, including for questions you got right. Keep an error notebook and retry each mistake after three days."], None),
    ("Week 6-7: Simulate", ["Take a practice test each weekend, then spend an equal amount of time reviewing it. Practice with the calculator window so it feels natural on test day."],
        [["Day", "Plan"], ["Saturday", "Full practice test"], ["Sunday", "Review and error notebook"], ["Weekdays", "Short topic drills"]]),
    ("Week 8: Taper", ["Light review only. Sleep, a short walk and a calm morning beat a last-minute cram. Check your device, charger and ID the night before."], None),
])
print("wrote", sorted(p.name for p in OUT.glob("*.pdf")))
