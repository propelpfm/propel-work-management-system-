#!/usr/bin/env python3
"""GlassHouse — delivered-beyond-contract list PDF."""
from pathlib import Path
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import (SimpleDocTemplate, Paragraph, Spacer, HRFlowable)

OUT = Path.home() / 'Downloads' / 'GlassHouse-Delivered-Beyond-Contract.pdf'
INK = HexColor('#1a1f2e'); MUT = HexColor('#5b6472'); BRAND = HexColor('#5a7a3c'); LINE = HexColor('#dfe3e8')

S = {
 'title': ParagraphStyle('t', fontName='Helvetica-Bold', fontSize=19, leading=24, textColor=INK),
 'sub': ParagraphStyle('s', fontName='Helvetica', fontSize=10, leading=14.5, textColor=MUT),
 'h': ParagraphStyle('h', fontName='Helvetica-Bold', fontSize=11, leading=14.5, textColor=BRAND, spaceBefore=12, spaceAfter=3),
 'body': ParagraphStyle('b', fontName='Helvetica', fontSize=9.5, leading=13.5, textColor=INK),
 'bullet': ParagraphStyle('bl', fontName='Helvetica', fontSize=9.3, leading=13, leftIndent=10, textColor=INK, spaceAfter=1.5),
 'note': ParagraphStyle('n', fontName='Helvetica-Oblique', fontSize=8.8, leading=12.5, textColor=MUT),
}
def B(t): return Paragraph(f'• {t}', S['bullet'])
def P(t, s='body'): return Paragraph(t, S[s])

doc = SimpleDocTemplate(str(OUT), pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=16*mm, bottomMargin=16*mm,
                        title='GlassHouse — Delivered Beyond Contracted Scope', author='Starnet Communications')
E = []
E.append(P('GlassHouse ERP Platform', 'title'))
E.append(Spacer(1, 1.5*mm))
E.append(P('Functionality delivered beyond the contracted scope', 'body'))
E.append(P('Starnet Communications Limited · Propel Properties and Facilities Services Limited<br/>'
           'Reference: Software Development, Deployment and Maintenance Agreement · November 2026', 'sub'))
E.append(Spacer(1, 3*mm)); E.append(HRFlowable(width='100%', color=LINE, thickness=0.7)); E.append(Spacer(1, 2.5*mm))
E.append(P('The Agreement defines its scope in Schedule 1 and states that anything not expressly listed there is '
           'outside scope and chargeable. The items below are not in Schedule 1 — they were designed, built and '
           'deployed at no additional cost, as a show of good faith.', 'body'))

groups = [
 ('Full double-entry accounting suite', [
   'Complete general ledger — every business document posts balanced journal lines; balances derive from posted entries.',
   'Chart of accounts with parent / sub-account hierarchy; editable code, name, type and parent; safe deletion guards.',
   'Sales documents: quotes, sales orders, invoices, receipts and credit notes.',
   'Purchase documents: bills (mandatory vendor / subject / invoice-reference validation), payments, expenses and vendor credits.',
   'Projects & timesheets: billable-hour tracking converting to invoices.',
   'Customers, vendors and items/services registers inside finance.',
   'VAT input/output and withholding-tax handling on documents, including WHT posting accounts.',
   'Depreciation posting and foreign-currency adjustment journals.']),
 ('Journal controls & approval workflow', [
   'Two finance levels — CFO and junior accountant: anything an accountant posts waits as "pending approval" and never reaches the ledger until a CFO approves it; the CFO can approve or return it with a reason.',
   'Journal evidence attachments (PDF / images) on each entry.',
   'Reversal journals: one click mirrors every debit and credit, with a chosen posting date and optional deferred publication for locked periods.',
   'Recurring journals, recurring invoices and recurring expenses.',
   'Per-module transaction locks — Sales, Purchases, Banking and Accounts locked independently by date.',
   'Unique searchable transaction IDs on every document and journal for audit tracing.']),
 ('Financial reporting', [
   'Zoho-style grouped statements: Trial Balance, Profit & Loss and Balance Sheet list every account under its category, sub-accounts under their parent, with totals per category, per group and overall.',
   'General Ledger summary: every account with Debit / Credit / Balance and per-category totals.',
   'Account transaction drill-down, receivables and payables ageing, cash-flow statement, ratios & equity view, VAT & WHT summary, budget-vs-actual.',
   'Nigerian amount formatting (thousands / millions separators, two-decimal kobo).',
   'Excel and CSV export of ledgers, journals and reports for auditors, with transaction numbers.']),
 ('Self-service data migration & imports', [
   'Bulk imports with downloadable templates: chart of accounts (incl. parent links), customers/vendors, items, journals, budgets, bank statements and opening balances — CSV and Excel (.xlsx).',
   'Linked document migration: invoices, bills, payments and credits imported together with references, allocations and outstanding balances preserved — without duplicating ledger entries.',
   'Import preflight validating account codes and mappings before anything is written; customised Zoho export formats supported.',
   'Opening-balance import reviewed as a draft journal before publishing.',
   'Selective finance-data reset for test cycles, with typed confirmation and activity logging — preserving posted history elsewhere.']),
 ('New environments, roles & modules', [
   'ICT administration portal: staff onboarding, user management, facilities and site settings, system overview — a seventh environment beyond the six contracted.',
   'Storage monitor (ICT-only): live database and file-storage usage, percentage and remaining capacity against the hosting plan, usage breakdown and upgrade warnings.',
   'Technician portal: personal task queue, technical checklists, job-completion capture with before/after photos.',
   'Support-ticket system with queues for ICT.',
   'Forms & templates library: company letterhead forms digitised, fillable in-app, submissions stored.',
   'Multi-zone checklist builder shared across FM, Supervisor, Admin and ICT, with activation and custom items.',
   'Finance administrative requests: a private channel for finance-raised operational requests.',
   'In-app notifications: live alerts across roles.']),
 ('Vendor management extras', [
   'Finance access to the shared vendor register — finance can create vendors, complete missing details, and see RC numbers, TIN and bank details for tax payments.',
   'Finance-defined custom vendor fields (mandatory or optional), applied across FM, procurement and finance forms.',
   'Automatic sync of every registered vendor into finance contacts so bills can be raised against them.',
   'Vendor scorecards, SLA expiry tracking, one-off vendor history and document attachments.']),
 ('Tenancy, facilities & operations extras', [
   'Unit-level tenancy registry on top of the contracted tenancy agreement repository.',
   'Incident report output matching the company template (location detail, assessment, sequence of events, security measures) plus signature capture.',
   'Asset documents repository and expiry tracking.',
   'PPM monitoring dashboard with colour-coded countdowns (Nigeria-time) and due-soon alerts.',
   'Facility selector with date-limited acting-coverage rules preserved across sessions.',
   'Monthly FM report generation.',
   'Automatic photo compression on upload to control storage growth.']),
 ('Reliability & controls extras', [
   'Stable request and PO reference integrity — issued numbers are locked and audit-trailed; resubmissions reuse the same PO.',
   'PPM schedule archiving that preserves service history instead of hard deletion.',
   'Bank reconciliation workspace in finance.',
   'Responsive layouts verified across phone, tablet and desktop widths, with Nigeria (Africa/Lagos) date handling throughout.']),
]
for title, items in groups:
    E.append(P(title, 'h'))
    for it in items: E.append(B(it))
E.append(Spacer(1, 4*mm))
E.append(HRFlowable(width='100%', color=LINE, thickness=0.7)); E.append(Spacer(1, 2*mm))
E.append(P('Prepared by Starnet Communications. Clause and schedule references are to the Software Development, '
           'Deployment and Maintenance Agreement executed 28 September 2026.', 'note'))

def footer(canvas, d):
    canvas.saveState(); canvas.setFont('Helvetica', 7.5); canvas.setFillColor(MUT)
    canvas.drawString(18*mm, 9*mm, 'GlassHouse ERP — delivered beyond contracted scope · November 2026')
    canvas.drawRightString(A4[0]-18*mm, 9*mm, f'Page {canvas.getPageNumber()}')
    canvas.restoreState()

doc.build(E, onFirstPage=footer, onLaterPages=footer)
print('Wrote', OUT)
