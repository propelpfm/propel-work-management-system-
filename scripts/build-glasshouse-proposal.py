from pathlib import Path
from docx import Document
from docx.shared import Pt, Inches, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH

OUT = Path.home() / 'Downloads' / 'Glasshouse-Facilities-Management-Platform-Proposal.docx'

doc = Document()
for section in doc.sections:
    section.top_margin = Inches(0.9)
    section.bottom_margin = Inches(0.9)
    section.left_margin = Inches(1.0)
    section.right_margin = Inches(1.0)

style = doc.styles['Normal']
style.font.name = 'Calibri'
style.font.size = Pt(11)

GREEN = RGBColor(0x6B, 0x7C, 0x34)
DARK = RGBColor(0x1E, 0x29, 0x3B)

def h(text, level=1):
    p = doc.add_heading(text, level=level)
    for run in p.runs:
        run.font.color.rgb = GREEN if level == 1 else DARK
    return p

def para(text, bold=False, size=11, align=None, space_after=8):
    p = doc.add_paragraph()
    run = p.add_run(text)
    run.bold = bold
    run.font.size = Pt(size)
    if align is not None:
        p.alignment = align
    p.paragraph_format.space_after = Pt(space_after)
    return p

def bullets(items):
    for item in items:
        doc.add_paragraph(item, style='List Bullet')

def rule():
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(4)
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement('w:pBdr')
    bottom = OxmlElement('w:bottom')
    bottom.set(qn('w:val'), 'single'); bottom.set(qn('w:sz'), '6'); bottom.set(qn('w:color'), '6B7C34')
    pBdr.append(bottom); pPr.append(pBdr)

# ---- Cover ----
para('', space_after=120)
p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('GLASSHOUSE'); r.bold = True; r.font.size = Pt(36); r.font.color.rgb = GREEN
p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('Facilities Management & Operations Platform'); r.font.size = Pt(16); r.font.color.rgb = DARK
para('', space_after=12)
p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('Product Proposal'); r.font.size = Pt(13); r.italic = True
para('', space_after=180)
p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('Propel Properties & Facilities Services Ltd.'); r.font.size = Pt(11)
p = doc.add_paragraph(); p.alignment = WD_ALIGN_PARAGRAPH.CENTER
r = p.add_run('November 2026'); r.font.size = Pt(10); r.font.color.rgb = RGBColor(0x64, 0x74, 0x8B)
doc.add_page_break()

# ---- Executive summary ----
h('1. Executive Summary')
para('Glasshouse is a purpose-built facilities management platform designed for organisations that operate one or more buildings and need maintenance, vendors, budgets and staff activity to run through a single, auditable system rather than phone calls, paper forms and scattered spreadsheets.')
para('Every action on the platform is tied to a named staff member and a specific facility. Maintenance requests move through a controlled workflow — from the Facility Manager, through procurement and supervision, to payment — with each step recorded, timestamped and attributable. Nothing happens anonymously, and nothing disappears.')
para('The platform is live and in daily use. It is accessed through any modern browser at https://propelwms.com and can also be installed on phones and tablets as a progressive web app.')

h('2. The Problem It Solves')
bullets([
    'Requests raised by phone or WhatsApp with no record of who asked for what, when, or at what cost.',
    'Vendor payments without a clear audit trail connecting the request, the approval and the payment evidence.',
    'Facility budgets tracked in spreadsheets that nobody else can see, so overspending is discovered too late.',
    'Preventive maintenance that depends on memory — servicing dates are missed and contracts lapse unnoticed.',
    'Paper checklists and forms that are filled, filed and never looked at again.',
    'No single view of what is happening across multiple buildings for supervisors and management.',
])
para('Glasshouse replaces all of this with one system where every facility has its own budget, its own vendors, its own maintenance schedule and its own history.', bold=True)

h('3. What Glasshouse Does')
h('3.1 Maintenance Request Workflow', 2)
para('Facility Managers log requests against their building — description, photos, floor/location, priority and the relevant budget line. The request moves through a defined chain: procurement reviews and issues a purchase order, the supervisor approves, and finance records payment with evidence. Every request carries a stable reference (PRP-…) and every purchase order its own number (PO-…) — both traceable end to end.')
h('3.2 Facility Budgets & Financial Control', 2)
para('Each facility has its own budget structured in two levels: parent categories owned by Finance (HVAC, Power & Energy, Water & Sewage, Security, Personnel, etc.) and operational line items underneath them (e.g. HVC-01 Planned Maintenance, HVC-02 Repairs & Consumables). Line items carry their own monthly allocations which roll up automatically into the parent category total. Committed requests reduce the available balance in real time; payments move spend to the ledger. WHT treatment, part-payments, receipts and an accounting ledger are built in.')
h('3.3 Staff Advances — Petty Cash & Utilities Float', 2)
para('Two separate floats are tracked per facility: petty cash for sundry expenses, and a utilities advance for money sent to an FM’s account to pay electricity, water and similar bills. Finance disburses, the FM logs each bill payment, and the outstanding balance per facility is always visible — eliminating the need to register staff as “vendors”.')
h('3.4 Preventive Maintenance (PPM)', 2)
para('A full PPM registry tracks every scheduled service with its frequency, vendor, contract dates and next-due date using Nigerian time. Dashboards show countdowns and traffic-light status; overdue items surface automatically. Work orders are generated on the company’s own letterheaded template.')
h('3.5 Digital Forms & Checklists', 2)
para('The company’s standard forms — permit to work, hot works, delivery checklists, generator/UPS/HVAC inspections, stock bin cards, expense approvals and more — are digitised inside the platform. Staff fill them in-app on any device; a letterheaded document is generated automatically and the submission is stored against the facility. Job completion certificates are produced directly from submitted job records, pre-filled with everything the system already knows.')
h('3.6 Incidents & Compliance', 2)
para('Incidents are logged against facilities with severity, photos, narrative sections matching the company report template, and digital signatures. Signed reports are versioned and immutable — once co-signed by the FM and Supervisor, history cannot be rewritten.')
h('3.7 Vendors, Procurement & SLAs', 2)
para('A vendor register holds contact, banking and performance data. Procurement onboards vendors, issues POs and tracks scorecards. Client-reporting SLAs are monitored with start/expiry dates and colour status.')
h('3.8 Assets, Tenancy & Reporting', 2)
para('An asset register per facility supports document attachments and CSV export. A tenancy register tracks units, occupants, rents and service charges. Monthly management reports are generated with contents pages and page numbering — ready to send to landlords and clients.')

h('4. Built for Real Organisational Roles')
para('Glasshouse is not one screen for everyone. Each role gets its own portal, queue and permissions:')
bullets([
    'Facility Manager — raises requests, manages their site, petty cash and utilities float, checklists, incidents and the monthly report.',
    'Technician — receives tasks, completes technical checklists and submits job-completion certificates.',
    'Procurement — manages vendors, purchase orders and SLA scorecards.',
    'Supervisor — approves requests, monitors PPM and budgets across all facilities, manages site rules and staff.',
    'Finance — owns budgets and allocations, the payment queue, WHT, receipts, reconciliation and the full accounting ledger.',
    'Admin / ICT — user management, facilities setup, audit log and platform configuration.',
])
para('Where an FM covers more than one building, facility switching keeps every figure, list and permission scoped to the selected site.')

h('5. Trust, Audit & Data Integrity')
bullets([
    'Every write is attributed to a named user; audit trails and activity logs are retained.',
    'Paid financial details are immutable — recorded payments cannot be edited or quietly deleted.',
    'Signed incident reports are versioned and tamper-proof.',
    'Row-level security in the database enforces facility scoping — staff only see their own buildings’ data.',
    'Deactivating a category, vendor or record preserves history rather than erasing it.',
])

h('6. Why Glasshouse over Generic Tools')
bullets([
    'It models how facilities teams actually work — floats, advances, WHT, purchase orders, letterheaded documents — rather than forcing a generic task tracker onto the problem.',
    'Two-level budgeting matches the real finance model: Finance controls category money; FMs transact at line-item detail.',
    'It is deployed, proven and maintained — not a proposal for software that has yet to be built.',
    'Fully responsive on desktop, tablet and phone, installable as an app, with Nigeria-timezone reporting throughout.',
])

h('7. Technical Snapshot')
bullets([
    'Cloud-hosted web application; works in any modern browser at propelwms.com.',
    'Installable progressive web app (PWA) for Android, iOS and desktop.',
    'Secure per-user accounts with role-based access control and row-level data security.',
    'Real-time updates — dashboards and queues refresh live as records change.',
    'No on-premise servers required; managed cloud database with backups.',
])

h('8. Getting Started')
para('Onboarding is straightforward: facilities are created, staff are invited by email and assigned roles and sites, and existing vendors and budget categories are loaded. Because the taxonomy, forms and report templates already mirror the operating model of a working facilities company, most teams are productive on day one.')
para('To arrange a walkthrough or discuss how Glasshouse maps to your own facilities and approval structure, please contact the team.', space_after=4)

rule()
para('GLASSHOUSE — Facilities Management & Operations Platform · propelwms.com', size=9, align=WD_ALIGN_PARAGRAPH.CENTER)
para('Propel Properties & Facilities Services Ltd.', size=9, align=WD_ALIGN_PARAGRAPH.CENTER)

doc.save(OUT)
print(f'Saved: {OUT}')
