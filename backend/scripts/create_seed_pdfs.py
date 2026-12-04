from pathlib import Path
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak

ROOT = Path(__file__).resolve().parents[2]
UPLOADS = ROOT / "backend" / "local-data" / "uploads"
OUTPUT = ROOT / "output" / "pdf"
UPLOADS.mkdir(parents=True, exist_ok=True)
OUTPUT.mkdir(parents=True, exist_ok=True)

NAVY, BLUE, MUTED, PALE = map(HexColor, ["#17243D", "#345EE8", "#74809A", "#EEF1FF"])
styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="TitleBlue", parent=styles["Title"], textColor=NAVY, fontSize=25, leading=30, spaceAfter=12))
styles.add(ParagraphStyle(name="Intro", parent=styles["BodyText"], textColor=MUTED, fontSize=10, leading=16))
styles.add(ParagraphStyle(name="Section", parent=styles["Heading2"], textColor=BLUE, fontSize=14, spaceBefore=15, spaceAfter=8))

def header_footer(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(NAVY); canvas.rect(0, A4[1]-18*mm, A4[0], 18*mm, fill=1, stroke=0)
    canvas.setFillColor(HexColor("#FFFFFF")); canvas.setFont("Helvetica-Bold", 10); canvas.drawString(18*mm, A4[1]-11*mm, "SAMPLE PREP DEMO")
    canvas.setFillColor(MUTED); canvas.setFont("Helvetica", 8); canvas.drawRightString(A4[0]-18*mm, 10*mm, f"Page {doc.page}")
    canvas.restoreState()

def build(name, title, intro, sections):
    target = OUTPUT / name
    doc = SimpleDocTemplate(str(target), pagesize=A4, rightMargin=18*mm, leftMargin=18*mm, topMargin=28*mm, bottomMargin=18*mm)
    story=[Paragraph(title, styles["TitleBlue"]), Paragraph(intro, styles["Intro"]), Spacer(1, 5*mm)]
    for heading, rows in sections:
        story.append(Paragraph(heading, styles["Section"]))
        table=Table([[str(i+1), Paragraph(text, styles["BodyText"]), ""] for i,text in enumerate(rows)], colWidths=[10*mm,135*mm,20*mm], repeatRows=0)
        table.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),HexColor("#F8F9FC")),("GRID",(0,0),(-1,-1),.4,HexColor("#DDE2EC")),("TEXTCOLOR",(0,0),(0,-1),BLUE),("ALIGN",(-1,0),(-1,-1),"CENTER"),("VALIGN",(0,0),(-1,-1),"MIDDLE"),("BOTTOMPADDING",(0,0),(-1,-1),9),("TOPPADDING",(0,0),(-1,-1),9)]))
        story.extend([table, Spacer(1,4*mm)])
    doc.build(story,onFirstPage=header_footer,onLaterPages=header_footer)
    (UPLOADS / name).write_bytes(target.read_bytes())

build("sat-algebra-practice.pdf","SAT Algebra Practice Pack","Practice set for group tuition. Show all working and upload your completed pages through Unlock-ED.",[("Linear equations",["Solve 3x + 7 = 28.","If 2y - 5 = 17, find y.","Rewrite 4(x + 2) = 3x + 19 and solve for x."]),("Advanced algebra",["Factor x^2 - 7x + 12.","Solve x^2 + 5x - 24 = 0.","A function f(x)=2x^2-3x+1. Find f(4)."]),("Reflection",["Which question was most difficult and why?","Write one question to discuss at the next lesson."])])
build("essay-planning-guide.pdf","Essay Planning Guide","A reusable planning sheet for admissions and academic writing sessions.",[("Before writing",["State the prompt in your own words.","Write a one-sentence central argument.","List three pieces of supporting evidence."]),("Paragraph plan",["Introduction: context, focus and thesis.","Body 1: strongest reason with evidence.","Body 2: development or contrast.","Conclusion: insight without repetition."]),("Final review",["Check structure and transitions.","Replace vague claims with evidence.","Proofread spelling, grammar and punctuation."])])
