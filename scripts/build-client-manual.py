from pathlib import Path
import re
from zipfile import ZipFile
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / 'Propel-WMS-Client-User-Manual.docx'

CONTENT = r'''
# 1. Welcome and purpose
Propel Works Management Systems (Propel WMS) is a role-based workspace for coordinating facilities, maintenance requests, procurement, approvals, payment records, preventive maintenance and management reporting. This manual explains how staff should use the platform during a normal working day.
The platform address is https://propelwms.com. Use your own assigned account. Your role determines the portal you enter and which information and actions are available. A missing menu does not necessarily mean a fault: it may belong to another role.
This guide describes the current application workflows. It is a user guide, not an accounting opinion, tax determination or replacement for the client’s internal approval policy. Amounts in finance examples are Nigerian naira (NGN / ₦) and are illustrative only.
## 1.1 What the platform does
- Records maintenance needs against facilities and tracks their progress.
- Connects request information, vendor details, purchase orders, decisions, comments and payment evidence.
- Supports facility budgets, commitments, payment instalments and outstanding balances.
- Provides preventive-maintenance schedules, checklists, assets, incidents and operational reports.
- Attributes supported actions and comments to the signed-in staff member.
## 1.2 Important boundaries
- Recording a payment does not transfer money to a vendor. The authorised banking process takes place outside Propel WMS.
- A comment such as “pay 50% now” is an instruction for review, not a payment transaction or approval by itself.
- Device push notifications require browser support, permission and a configured delivery service. In-app alerts do not require device-notification permission.
- Workflow email is enabled for selected important events, not every status update. Do not rely on email as your primary work queue; delivery also depends on the provider, mailbox controls and remaining allowance.
- Password-reset and invitation emails depend on the authentication email configuration, which is separate from workflow emails.
- This guide does not certify every browser, integration or historical data record. Raise discrepancies rather than creating duplicate records to make a screen look correct.

# 2. Quick start for all staff
1. Open https://propelwms.com in a current browser.
2. Enter your assigned email address and password, then select Sign In.
3. Check that your name and portal are correct. Facility Managers and Technicians should also check their facility context.
4. Review the notification bell and your role’s work queue.
5. Open a record before acting. Read its description, instructions, attachments and previous decisions.
6. Perform only the action you are authorised to perform. Review amounts, dates, facility and supporting evidence before saving.
7. Check for a success message or the updated saved record. An error message means the action must be investigated; do not assume it succeeded.
8. Sign out when using a shared device or finishing work on an untrusted computer.
## 2.1 Working-day expectations
Keep the portal available during working hours and check your queue at the start of the day, after an alert and before ending work. Alerts assist you; they do not replace active queue review. A silent phone, blocked browser notification or poor network connection must not become the only reason an urgent request goes unattended.
## 2.2 Your first login
Confirm your role, personal display name and facility assignments with ICT. If you received an invitation, use the approved setup instructions supplied by your organisation. Do not share a colleague’s account because your own invitation has not arrived. Ask ICT to investigate instead.
Use a unique password. Never place passwords, API keys, banking credentials or one-time codes in request comments, uploaded screenshots or support tickets.

# 3. Roles and responsibilities
| Role | Primary responsibility | Main areas |
| Facility Manager (FM) | Raise clear site requests and maintain operational records | Requests, vendors, assets, PPM, incidents, checklists, petty cash, monthly report |
| Procurement | Review requests and prepare vendor/PO information | Request queue, vendors, purchase orders, SLA scorecard |
| Supervisor | Assess requests and record approval or rejection | Approval queue, recent decisions, site rules, PPM and operational configuration |
| Finance | Control allocations and record payments and evidence | Budgets & categories, payment queue, receipts, reconciliation, treasury and Advanced mode |
| Technician | Carry out assigned work and technical checks | My tasks, technical checks, assigned PPM, assets and job completion |
| Admin / Managing Director (MD) | Review cross-facility performance and exceptional decisions | All requests, audit view, reports, treasury, vendor oversight and management settings |
| ICT Administrator | Manage staff access and supported configuration | Staff access, people, facilities, site rules and checklist builder |
The same portal can have multiple staff accounts. Each person should use a separate named account so actions can be distinguished. The ICT Administrator role is not the same as the MD/Admin business role and should not be treated as unrestricted access to financial and operational records.
## 3.1 Separation of duties
The recommended operating pattern is that FM raises the need, Procurement prepares the purchasing information, Supervisor decides and Finance records payment. Management reviews exceptions and oversight reports. Technical work and completion evidence should be recorded by the assigned operational staff. Follow the organisation’s written delegation policy if a person covers more than one responsibility.

# 4. Navigation, search and screen layout
The sidebar groups the pages for your role. Portal tabs provide an additional way to switch between commonly used sections. On smaller screens, use the menu button to open navigation. Some actions or sections move below the heading rather than remaining beside it.
## 4.1 Global search
1. Select the search field in the top bar.
2. Enter at least two characters from a request number, description, site or vendor name.
3. Select the appropriate result to open the request.
4. If nothing matches, check spelling and access permissions, then use the relevant list page and its filters.
Search is a convenience, not a guarantee that every historical record will appear in a short result list. Keep the full request number when following up.
## 4.2 Facilities and filters
FM and Technician work is facility-scoped. Where you have multiple assigned facilities, use the facility switcher and verify the selected site before creating or updating records. Finance also has facility, year and period controls on its budget workspace. Other pages may have their own facility/status filters; changing a filter on one page does not necessarily change every other page.
## 4.3 Phones and smaller windows
Forms and headers adapt to narrower screens. Navigation tabs may wrap. Wide tables may scroll sideways within their own area so columns remain readable. Swipe within the table to reach columns on the right; do not assume those columns are absent.
Use the device’s normal text scaling where required. If a particular screen is clipped, note the page, device, browser and screen orientation and raise a support ticket. Do not shrink the whole browser to make a form barely readable.

# 5. Understanding the request lifecycle
The normal request route is FM → Procurement → Supervisor → Finance. Management has oversight and an emergency override; the current normal route does not impose an additional mandatory MD approval after Supervisor approval.
| Status | Meaning | Usual next responsibility |
| Request created | FM has submitted a request | Procurement reviews it |
| Procurement review | Request has been accepted for purchasing review | Procurement checks vendor and PO details |
| PO generated | A purchase order has been prepared | Supervisor reviews and decides |
| Supervisor approval | Request is at the supervisory decision stage | Supervisor approves or rejects |
| Payment pending | Request is awaiting Finance payment processing | Finance verifies and records payment |
| Admin approved | Management has used the available approval/override route | Finance reviews the approved exception |
| Paid | The full recorded invoice amount has been settled | Finance completes evidence and reconciliation |
| Rejected | A reviewer declined the request with a reason | FM reviews the reason and corrects/resubmits where appropriate |
| Closed | A closed record where that workflow uses this state | Retain and consult its history |
A status is not a substitute for supporting evidence. Paid does not by itself prove that a bank statement has been checked. Likewise, a purchase order does not prove that work has been completed.
## 5.1 Tracking responsibility
Use the request number in every follow-up. Open the shared request detail to inspect comments and the audit trail. An item leaving an active queue normally means it progressed or was decided; it does not necessarily mean it was deleted.

# 6. Facility Manager: raise a maintenance request
## 6.1 Before starting
Confirm the correct facility, location and asset. Gather the fault description, quote or invoice, photos, vendor details and any existing incident reference. Ask Finance to create the appropriate facility budget category if no suitable active category is available; do not choose an unrelated category simply to submit.
## 6.2 Step-by-step submission
1. Open New request in the FM portal.
2. Enter a short, specific description, for example “AC compressor fault — Floor 2, Unit A”.
3. Add symptoms, operational impact, access instructions and other relevant information.
4. Enter an Internal comment for staff instructions, such as a proposed instalment or a requirement to confirm delivery before payment.
5. Select the category and priority. Use the priority that reflects the operational risk, not simply the desired speed of payment.
6. Enter floor and room/area details. Select the relevant asset when available.
7. Choose the vendor route and supply the necessary directory or one-time vendor information.
8. Enter the quoted amount and upload the invoice/quote and other supporting files where applicable.
9. Link an existing incident if the request relates to one and that option is available.
10. Review the complete form and submit using its final action button.
11. Confirm that a request number and saved record are available in Requests. Keep that number for follow-up.
## 6.3 Vendor selection
For a directory vendor, select the correct registered business. Where the SLA filter is used, it limits the available vendors to matching active facility contracts. A missing vendor may mean the filter or category is wrong, or the contract is not active; investigate rather than inventing a duplicate entry.
For a one-time vendor, enter the name, contact, bank and account details requested by the form and any relevant payment/compliance notes. Confirm account details through the organisation’s approved independent verification process. A comment or bank-detail change in the application is not sufficient evidence to transfer money.
## 6.4 Writing effective internal instructions
Good example: “Proposed first instalment: ₦50,000. Balance only after completion evidence and Supervisor approval.” Avoid ambiguous wording such as “pay half” without an amount, invoice reference or condition. Do not include credentials or sensitive personal information unrelated to the job.
## 6.5 Correcting a rejected request
1. Open the request and read the rejection reason in its history.
2. Correct the information and supply the corrected invoice/quote or additional documents through the available correction controls.
3. Resubmit the request. It returns to Procurement rather than bypassing the review chain.
4. Check the saved status and retain the original request reference instead of raising a duplicate.
Do not delete an existing record to conceal a rejection or an earlier mistake. Escalate changes that are no longer permitted by the workflow.

# 7. Comments, history and accountability
Open the shared request detail from your list, queue or notification. This is the main place to read the complete request context rather than relying on a queue-card preview.
## 7.1 Reading and adding comments
1. Review the FM’s initial internal note and the later comment thread.
2. Enter a clear update, question or instruction in the comment box.
3. Post it once and check that it appears under your name.
4. Use a follow-up comment to clarify a previous message; do not rely on a verbal change that leaves no written record.
The initial FM note may also appear directly in Procurement and Finance queues. A queue preview is not the entire discussion. Staff should open the request before making an approval or payment decision.
## 7.2 Audit trail versus discussion
The discussion records what staff say. The audit trail records supported workflow actions, the actor, time and associated decision comments. Posting “approved” in the discussion does not replace selecting the authorised approval action. Posting “paid” does not replace recording a payment in Finance.
## 7.3 Reviewing prior decisions
Supervisors can consult Your recent decisions below their approval queue. It displays up to 15 recent decisions, with the decision, comment and date, and a way to reopen the request. This is a convenience list, not the complete organisation-wide archive. Use request detail and the authorised management/audit views for broader history.

# 8. Procurement: review requests and purchase orders
## 8.1 Process the request queue
1. Open Request queue in the Procurement portal.
2. Prioritise urgent items and review any FM note shown on the row.
3. Open the request. Read the description, category, location, attachments and comments.
4. Confirm the vendor, quote, amount and purchasing scope. Query missing or inconsistent information in the thread.
5. Accept the request into Procurement review where that action is available.
6. Generate the purchase order only after the purchasing details are ready.
7. Check that the request proceeds to the Supervisor’s review stage and that its history reflects your action.
Procurement should not treat a vendor’s quote as an approval to spend. Follow the formal decision route. Where approved fallback arrangements exist, a Supervisor may cover permitted Procurement functions; this does not remove the need for attribution and review.
## 8.2 Review or edit a purchase order
Open Purchase orders and locate the related request. Where Edit is offered, review the PO number, vendor, amount and description. Save once, then reopen the record to confirm the values. A valid PO requires its identifying number, selected vendor and positive amount.
A PO amendment can affect purchasing and budget information. After a substantive change, inform the approving staff member and Finance through the request thread and obtain any reapproval required by organisational policy. Do not use PO editing to disguise a change after approval or settlement. If editing is unavailable, escalate rather than creating a second payment request.
## 8.3 Vendors and SLA scorecard
Use Vendors to maintain the approved vendor information and inspect onboarding details. Use the SLA scorecard to review service performance in context. Check that the relevant facility, category and agreement are correct before drawing conclusions. Historical performance is supporting information, not a replacement for due diligence or a current quotation.

# 9. Supervisor: approve, reject and review
## 9.1 Approval checklist
Before deciding, verify: business need; facility and location; priority; vendor; quote/invoice; PO scope and value; budget warning; FM instructions; previous comments; and relevant work/completion evidence. If material information is missing, obtain it before approving.
## 9.2 Approve a request
1. Open Approval queue.
2. Open the request for a complete review rather than relying only on summary figures.
3. Select Approve using the available control.
4. Enter an approval comment where prompted. The comment is optional in the current form, but useful restrictions should be written clearly.
5. Confirm the updated status/history. A normal approval forwards the request to Finance as Payment pending.
An approval authorises the next workflow stage. It does not transfer money and does not automatically record a payment.
## 9.3 Reject a request
1. Select Reject for the relevant request.
2. Enter a specific reason. A rejection reason is required.
3. Explain the corrective action, for example “Revised quote required: the PO scope omits installation”.
4. Confirm that the decision appears in history. The FM can address the issue through the correction/resubmission route.
## 9.4 Other Supervisor tools
Site rules, PPM registry, Facilities, People, Technicians and Checklist builder support operational configuration and oversight. Review changes with the affected facility team. These configuration tools do not replace the decision controls in Approval queue.

# 10. Finance: facility budgets and categories
The standard Finance workspace is the primary place to manage facility allocations and approved request payments. Advanced mode provides the separate detailed accounting workspace.
## 10.1 Set the reporting context
Select the Facility, Year and Period before interpreting figures. Full year shows the year context; a month shows the relevant period context. Annual availability and monthly planning figures have different meanings, so read their labels rather than treating every number as a monthly spending limit.
## 10.2 Create or amend a category
1. Open Budgets & categories and select the facility.
2. Select Create category.
3. Enter a meaningful category name.
4. Link the appropriate expense ledger account if the accounting team has supplied the mapping.
5. Choose whether the category is available for new FM requests.
6. Save and verify that it appears for the selected facility.
Use Edit category to amend an existing category. Making a category inactive retains its history while removing it from new-request choices. Avoid creating near-duplicate categories to correct a spelling error or hide an overspend.
## 10.3 Allocate the annual budget
1. Select the correct year.
2. Select Edit budget beside the category.
3. Enter each of the 12 monthly allocations in NGN.
4. Review the annual total, which is the sum of those monthly values.
5. Save changes and check the updated budget table.
Reducing a budget does not erase payments already recorded against it. Monthly allocations pace the annual plan; available annual budget is not simply the selected month’s allocation.
## 10.4 Understand the five key figures
| Figure | Meaning |
| Allocated budget | The allocation shown for the chosen reporting context; the category also has an annual total |
| Committed (open requests) | Unsettled request amounts reserving budget capacity |
| Paid spending | Gross payments recorded against the mapped facility/category |
| Available balance | Annual allocation less relevant paid spending and open commitments |
| Receipts outstanding | Payments in the displayed context still needing supporting receipts |
The same amount should not be counted twice as both settled spending and an unsettled commitment. When an instalment is recorded, the paid portion becomes spending and the remaining unpaid portion stays committed.
## 10.5 Budget example
An annual HVAC allocation of ₦1,200,000 and an open request of ₦200,000 leave ₦1,000,000 available before other activity. After recording a ₦80,000 gross instalment, ₦80,000 is paid spending and ₦120,000 remains committed. Availability is still ₦1,000,000 if nothing else changes.
The platform allows an exceeded budget to show as a negative balance and warning. It is not a guaranteed hard stop on overspending. Management must follow its approval policy when authorising an exception.
Historical paid requests without category mappings may remain visible in the payment register while being excluded from the newer category-budget calculations. Investigate this distinction before concluding that history has disappeared.

# 11. Finance: record full and part payments
## 11.1 Pre-payment checks
Confirm the request is approved for Finance, the correct facility/category is mapped, the invoice and PO agree, vendor banking details have been independently verified, the intended instalment is authorised and the tax treatment is correct. Read the FM note and full thread. Check job-completion evidence when required by policy.
The payment form records a payment already made through the authorised external banking process. It does not execute a bank transfer. Coordinate the recording procedure with the organisation’s bank authorisers to prevent duplicate transfers.
## 11.2 Record a payment
1. Open Payment queue and use the facility filter if needed.
2. Select View request to verify the supporting history.
3. Select Record payment.
4. Confirm the facility budget category. A pre-mapped request category may be locked against changing here.
5. Enter the payment date and choose the appropriate tax treatment.
6. Enter the gross amount settled by this instalment, not automatically the whole invoice amount.
7. Enter a traceable bank/payment reference.
8. Attach the receipt now if available, or use the later receipt-upload route.
9. Review Budget debit, WHT, Net paid and the outstanding balance.
10. Select Record part payment or Confirm paid & debit budget, as appropriate.
11. Check the success message, saved payment information and updated outstanding amount before leaving the page.
The form rejects an amount above the remaining invoice balance. Do not split transactions or alter the invoice value simply to bypass an error; investigate the existing payment history.
## 11.3 WHT example
For a ₦100,000 gross instalment with 5% WHT, the WHT is ₦5,000 and the net paid to the vendor is ₦95,000. The budget debit is the gross ₦100,000. For a ₦200,000 invoice, ₦100,000 remains outstanding after that gross instalment, assuming no earlier payments.
The available tax choices include exempt, 5% WHT and 10% WHT. These are application options, not advice that every transaction qualifies for that rate or exemption. Finance must apply the correct legal and contractual treatment. VAT and broader tax reporting belong to the authorised accounting process; do not infer them from the WHT selector alone.
## 11.4 Recording the next instalment
Reopen the remaining request in Payment queue. Check the earlier amount and remaining due, then record the next actual gross payment with its own date, reference and tax treatment. The instalment amount is editable before saving. Do not record the first instalment again to attach a missing receipt.
## 11.5 Payment evidence
Open Paid requests & receipts (also accessible through Payment register). Filter by facility or use Missing receipts only. Select Upload receipt or Replace receipt for the relevant record and check the resulting evidence link. Accepted receipt types are JPG, PNG, WebP and PDF, with a 10 MB limit.
Attaching a receipt does not create another budget debit. Missing evidence is still an outstanding administrative task even when the request is Paid. For instalment-specific evidence, retain the date/reference in the evidence and confirm that it belongs to the intended payment record; escalate if the current screen does not clearly identify that instalment.

# 12. Finance: reconciliation, petty cash and treasury
## 12.1 Reconcile executed payments
1. Open Reconciliation.
2. Compare each executed payment with the bank statement or approved bank evidence outside the platform.
3. Check amount, payee, date, reference and supporting receipt.
4. Confirm matched items using the available confirmation control.
5. Flag mismatches and record an explanation rather than confirming an uncertain payment.
6. Use Log unlinked debit for an actual bank debit that needs investigation and is not matched to an existing request.
7. Review open exceptions and resolve them through the authorised process before period close.
Reconciliation is not an automatic bank feed. A payment record, receipt and bank-statement match are related but distinct pieces of evidence. Do not create a second request or bank payment merely because a reconciliation entry is unlinked.
## 12.2 Petty cash
FM uses Petty cash to record site expenses and track the remaining float where petty cash is enabled for that facility. Finance uses its Petty cash workspace to review and perform the available approval/top-up actions. Enter a clear purpose, date, amount and receipt evidence requested by the form.
A top-up increases the available float; an expense consumes it. Keep petty-cash expenses separate from vendor payments already recorded through the request-payment route. Reconcile the physical/bank float with recorded entries and escalate discrepancies.
## 12.3 Treasury
Use Treasury ledger for the supported inflow/outflow register and management review. Record the source/purpose, date, amount and reference carefully. Consult the finance policy before creating an additional entry for activity already recorded elsewhere; an operational register is not permission to duplicate an accounting posting.

# 13. Advanced accounting workspace
Advanced mode is intended for trained Finance/accounting staff. Open it from the Finance budget workspace. Return to Standard view or Budgets & categories for the primary facility-finance process. Operational users should not create manual journals to correct something they do not understand.
## 13.1 Main sections
| Section | Typical use |
| Contacts | Maintain accounting customers/vendors and relevant contact details |
| Items | Maintain recurring products/services used on documents |
| Sales | Quotes, sales orders, invoices, receipts, credit notes and recurring invoices |
| Purchases | Bills, payments, expenses, vendor credits and recurring expenses |
| Projects & time | Supported project/time records |
| Banking | Supported bank transaction records and accounting context |
| Accountant | Manual journals and period-locking tools |
| Reports | Financial statements, balances, aging and transaction analysis |
| Activity log | Review supported accounting actions and actor attribution |
| Import / export | Supported structured data import and available exports |
## 13.2 Document procedure
1. Choose the correct document kind; a bill and a payment are not the same event.
2. Enter the counterparty, date, facility, reference and line details requested by that document form.
3. Review totals, tax treatment, accounts and any related source document.
4. Save as a draft or issue/post according to the controls offered and your authority.
5. Open the saved document and verify its number, amount, state and accounting effect.
6. Use the intended conversion, receipt/payment or credit process rather than editing an issued original to conceal a later event.
Quotes and sales orders can be edited while permitted by their state. Converted documents may be locked. Posted accounting documents and journal records have restrictions: correct them through the supported void/reversal/credit procedures, not deletion or rewriting of history.
## 13.3 Manual journals
Choose the date, facility and a clear explanatory memo. Enter debit and credit lines using authorised accounts. Total debits must equal total credits. Review the facility dimension before posting; an intentionally unallocated journal must be understood by the accountant because it affects facility reporting.
A journal is not a substitute for recording an operational request payment through its proper workflow. Do not post the same expense manually when the facility payment has already created its accounting entry.
## 13.4 Reporting and exports
Trial balance shows account debit/credit balances. Profit & loss summarises income and expenses; balance sheet summarises assets, liabilities and equity. Receivables/payables aging shows outstanding customer/vendor balances. Other report areas include account transactions, cash flow, tax summaries, budget vs actual, ratios/equity and vendor-spend analysis where offered.
Always review the date range and facility filter. Drill down to source transactions before treating a surprising balance as an error. A facility-only report and an all-facility report will differ. Unallocated older entries may not appear under the site you expect.
Use the available ledger CSV export for line-level analysis. Store exports securely; they can contain confidential finance information. An export is a point-in-time copy and does not update automatically when the live ledger changes.
## 13.5 Exporting bills and part payments to Zoho Books
Propel records each approved PO as one bill for the full amount. Every instalment, including a part payment, is a payment applied to that bill; it is never a new bill. The bill's balance shows what is still owed and reaches zero when the final payment is recorded. Zoho shows the same thing: one bill per PO, with Balance Due reduced by each payment.
1. Turn on Advanced mode and open Import / export.
2. Under Export for Zoho Books, choose a From date just after your last import, and a To date.
3. Download 1. Bills and import it into Zoho Bills first.
4. Download 2. Payments made and import it into Zoho Payments Made, so each payment matches its bill by Bill Number (the PO number).
5. Open a part-paid bill in Zoho and confirm its Balance Due equals the invoice amount minus the gross amounts applied.
Withholding tax: each payment row shows Amount (cash paid to the vendor), Withholding Tax, and Amount Applied to Bill (the gross total). Map the Withholding Tax column to your Zoho tax setup during the first import and keep that mapping.
Location: Propel facility names differ from Zoho location names such as "Space and Array Ltd - OSD Operation". Choose the correct Zoho location on the import screen.
Existing Zoho records are not changed by Propel. Correct any part payment previously entered as a separate bill manually in Zoho. Bill dates in the export use the PO issue date (Nigeria time); in Propel's own ledger the bill is dated with its first payment so closed periods are never changed.
## 13.6 Closing and corrections
Complete reconciliation, resolve outstanding exceptions, review reporting and use Transaction locking for the intended closing date. The lock is a transaction control, not merely a label. Transactions dated in a closed period may be rejected. Escalate an authorised reopening/correction request to the responsible accounting administrator; do not move a transaction into a different date solely to bypass the lock.
Voids and credits preserve a traceable correction process. Before voiding, identify the original, reason, related receipts/payments and expected reversal effect. Review both the source document and the resulting reports afterwards. Obtain the organisation’s approval for such actions.

# 14. Preventive maintenance, assets and SLAs
## 14.1 Asset register
Use Assets to identify equipment and its facility/location. Search for an existing asset before adding another. Record identifying and maintenance information requested by the form consistently. Link corrective requests to the actual asset where possible so future reviewers can connect incidents, maintenance and spending.
## 14.2 PPM schedule and registry
Planned preventive maintenance (PPM) is scheduled maintenance rather than a reactive fault report. FM reviews the site schedule; Supervisor/Admin manage the registry through their available configuration tools; Technicians consult assigned work.
1. Select the relevant site and reporting period.
2. Review scheduled work, due dates and assignments.
3. Confirm the responsible person knows the job and has access to the equipment/location.
4. Record updates and completion through the available job/checklist controls.
5. Follow up overdue tasks and raise a corrective request where an inspection identifies a fault requiring purchasing or approval.
A due item is not completed merely because a calendar period has passed. Do not record a completion that has not occurred.
## 14.3 Service-level agreements
Use SLA and related vendor tools to inspect the facility/vendor/category agreement and dates. Check the service scope and response expectations. SLA deadlines and breach indicators support escalation but do not prove root cause or automatically authorise payment. Record the actual issue and communications so a reviewer can interpret a breach fairly.

# 15. Checklists, incidents and technician work
## 15.1 Daily and technical checklists
1. Open Checklists or Technical checks for your role.
2. Select the applicable site, template and inspection.
3. Perform the physical checks before recording the answers.
4. Enter pass/fail, rating, number or other response requested for each item.
5. Add comments and flag defects where appropriate.
6. Submit or complete using the page’s final action and confirm the saved result.
Checklist builder is for authorised configuration of inspection items, response types and role applicability. Agree changes with the operational owner rather than silently changing a checklist halfway through an inspection cycle.
## 15.2 Incident procedure
Record the incident in Incidents with an accurate description, location, time and supporting information requested by the form. Take immediate safety action through the organisation’s emergency procedure; do not wait for a portal response if people or property are in danger. Link the incident to a maintenance request where corrective work requires procurement or payment approval.
## 15.3 Technician procedure
Start with My tasks and PPM assigned. Open the job, confirm location/asset, scope, access and instructions, then carry out only authorised work. Record technical checks and completion information through the available task and Job completion controls. Attach appropriate evidence and explain unresolved defects.
Technician views are intended for assigned/permitted work and sites. If a job you are supposed to perform is missing, ask the FM/Supervisor to check assignment and facility access. Do not borrow another technician’s login.
Completion evidence supports review; it is not itself Finance approval or proof of payment. Where the request provides a job-completion evidence upload, confirm the file opens after saving.

# 16. Admin / MD: oversight and exception management
## 16.1 Daily management review
Review the executive dashboard for cross-site request activity, spending, service indicators and exceptions. Open All requests to investigate a specific case. Read the source record before acting on an aggregate warning. Use Audit view for supported action history and Report factory for the available management reporting selections.
The Admin role has management oversight, treasury visibility, vendor analysis and configuration tools. ICT staff access administration and MD business authority are different responsibilities even where some configuration pages overlap.
## 16.2 Emergency override
The shared request screen contains an Admin emergency-bypass route where permitted. It routes the record to Admin approved for Finance handling. Use it only within delegated authority and with a documented reason and supporting evidence. Inform Finance and the responsible operational staff. The override is not a bank transfer and must not be treated as permission to omit payment evidence or reconciliation.
The current ordinary workflow does not require an MD decision after every Supervisor approval. If the client’s policy requires a mandatory additional MD gate, that policy and system configuration must be aligned before relying on it.
## 16.3 Facilities and people
Use Facilities and Site management for the supported facility register and details. Verify budgets, site contacts and operational attributes with the responsible owner. People records and staff login accounts serve different purposes; adding a person to a register does not automatically establish that the person can sign in.

# 17. ICT: staff access and configuration
## 17.1 Invite a staff member
1. Open Staff access / User management from the authorised portal.
2. Choose the invitation action and enter the staff member’s correct name and work email.
3. Select the appropriate role, not simply the broadest available role.
4. Assign the required facility for FM or Technician roles when requested.
5. Submit once and confirm that the account appears in the staff directory.
6. Check delivery of the secure setup invitation through the configured authentication email service. If it does not arrive, investigate delivery rather than publishing a temporary password in a comment.
Invitation delivery depends on authentication-email setup and recipient mailbox controls. The presence of a directory record alone is not proof that a user received the invitation or completed account setup.
## 17.2 Maintain staff access
Review name, email, role, active status and site assignments using the available staff-edit controls. Confirm role changes with management. Deactivate access when authorised by the organisation’s joiner/mover/leaver process. Review acting coverage dates and assignments where those controls are used.
Use personal display names so the audit trail remains intelligible. Account changes should not be used to impersonate another staff member. Refer a compromised account to the responsible administrator immediately.
## 17.3 Password changes and recovery
A successful password save updates the authentication account; future password-based sign-ins should use the new password. A saved browser password can still fill an old value, so check the password manager when troubleshooting a failed login.
Password recovery depends on the email link, permitted redirect and a valid recovery session. The reviewed recovery flow still requires end-to-end verification; do not promise that a link has changed a password until the user completes Save password successfully. If recovery returns only to login, expires or shows an error, contact ICT instead of repeatedly requesting links or sharing credentials.
This manual does not instruct ICT to overwrite a staff member’s password through database editing. Use approved authentication administration and recovery procedures.

# 18. Notifications and live updates
## 18.1 In-app alerts
New eligible notifications can appear as pop-ups while you are signed in. They do not intentionally move your typing focus or refresh the page. Up to three pop-ups are displayed at once; the notification bell is the place to review retained alerts.
Select a pop-up to open its linked record. Opening it saves read status when the server update succeeds. Closing the pop-up dismisses the interruption but does not itself mark the notification read or delete the saved alert. Previously stored notifications do not all pop up again when you log in.
## 18.2 Who receives notifications
Recipients depend on the workflow event and access rules, not simply on who is logged in. Request transitions notify relevant roles and participants according to the existing routing. Comment notifications currently include the requester, previous commenters and Admin recipients, excluding the new comment author. A staff member should not assume every comment is broadcast to every role or every colleague.
If you need a particular person to act, verify that the request is in their queue and follow the organisation’s escalation procedure. Merely adding a comment does not create a new approval step.
## 18.3 Device notifications
Open the bell and use Enable push notifications on this device if offered, then allow the browser permission. Permission is specific to the site and browser/device. Permission granted for an older site address does not automatically transfer to propelwms.com.
On supported iPhones/iPads, web push requires adding the web app to the Home Screen and enabling notifications for that installed app. Device settings, Focus/Do Not Disturb, network conditions and browser support can prevent a visible alert. Device push delivery is still subject to configuration and live verification; keep checking the portal queue.
## 18.4 Email status and allowance
Workflow email is enabled for future approval-stage reviews to active Supervisors and MD/Admin, high/critical new requests to Procurement and MD/Admin, and overdue escalations to Supervisors and MD/Admin. If no Procurement user is active, the urgent-request fallback also includes Supervisors. MD receives the review/oversight alert; this does not create a new mandatory MD approval gate. Routine comments and updates remain portal notifications. Historical requests are not bulk-emailed on activation.
The stated provider allowance is 100 messages per day. It is a ceiling, not a daily target, and one event sent to multiple people consumes multiple messages. The workflow sender caps its provider attempts, including retries, at 80 per UTC day to leave nominal room for account-access emails. Authentication SMTP and other sends are outside that workflow counter, so the remaining allowance must still be monitored. Queued alerts may be delayed, cancelled if no longer relevant, or expire; always consult the live portal queue.
Resend SMTP is configured for authentication invitations and password recovery, with production setup/reset redirects. Provider credentials and domain/SMTP authentication have been checked without sending a test email. Inbox delivery and a complete password-change/login test still require verification using an approved account.
## 18.5 Live updates
The platform uses live data subscriptions for supported records. A healthy connection normally allows changes to appear without a manual reload. This is not a guarantee of instantaneous delivery, offline synchronisation or receipt by every device. If data seems stale, check connectivity, filters and saved state before escalating.

# 19. Reports and end-of-period routines
## 19.1 Facility Manager monthly report
Open Monthly report, select the intended facility/period and complete the available report sections. Cross-check request activity, maintenance, incidents and financial figures against their source records. Review free-text commentary for accuracy and confidentiality. Use the report page’s supported output/share controls; do not assume that changing a filter permanently submits a report.
## 19.2 Management reporting
Report factory and executive dashboards support authorised cross-site review. Check dates, facility filters, whether figures are counts or currency, and whether values represent commitments, actual spending or allocations. Reconcile inconsistent-looking totals by opening the underlying records and checking the definition of each measure.
## 19.3 Suggested month-end checklist
- FM: verify inspection records, PPM completions, incidents, open requests and report commentary.
- Procurement: review unresolved quotes, vendor issues and PO amendments.
- Supervisor: clear or explain pending decisions and document exceptions.
- Finance: reconcile payments, collect missing receipts, review outstanding instalments and investigate unlinked debits.
- Accountant: review ledger balances, facility dimensions, taxes, supporting schedules and the closing date before locking.
- MD/Admin: review overdue work, negative budgets, unresolved exceptions and the management report.
Exported or printed reports are snapshots. Protect client, vendor and financial information and share only with authorised recipients. Never attach raw exports containing unnecessary sensitive information to a general support ticket.

# 20. Troubleshooting and support
| Symptom | Checks and next action |
| Cannot sign in | Check the exact work email, current password, internet connection and saved browser credentials. Ask ICT to check active status and role. |
| Invitation or reset email missing | Check spam/quarantine and the email address. ICT should verify authentication email delivery and redirect configuration. |
| Request not found | Confirm the request number/link, current account and access permissions. Ask the responsible owner before creating a replacement. |
| Missing items in a queue | Check status, facility and other filters. The item may have moved to a later stage; open its request history. |
| Cannot save | Read the exact error; check required fields, amount/date, permissions and connection. Confirm whether the record already saved before retrying. |
| Receipt upload rejected | Use JPG, PNG, WebP or PDF within the 10 MB limit and confirm the file is readable. |
| Budget looks too low | Check annual vs monthly context, open commitments, instalments and the selected facility/year. |
| Payment amount rejected | Compare remaining due and previous instalments; do not try to bypass the overpayment control. |
| Transaction date rejected | Check period locking and escalate to the accountant. Do not falsify the date. |
| Alert does not appear | Review the bell and work queue, network, account, role routing and device permission. Email/device push may not be configured. |
| Screen seems stale | Check connectivity and filters; verify the action saved. If necessary reload after protecting unsaved work, then report recurrence. |
| Phone screen is clipped | Try normal orientation, inspect contained table scrolling and record the page/device/browser for support. |
## 20.1 Raise a useful support ticket
Open Help & support from the top bar. Enter a clear subject, description and the information requested by the form. Include your role, affected facility, request/reference number, page, action attempted, exact error, approximate time and a screenshot with sensitive information removed. State whether other staff are affected and whether the problem blocks an urgent operational action.
Do not include passwords, API keys, full bank credentials or one-time codes. For an urgent safety incident or suspected compromise, use the organisation’s immediate escalation channel as well as the ticket.

# 21. Daily checklists by role
| Role | Start of day | Before finishing |
| FM | Check alerts, urgent requests, inspections and PPM | Confirm submissions saved; update comments, evidence and unresolved defects |
| Procurement | Review new requests and urgent quote/vendor issues | Confirm PO changes and handovers; follow up incomplete purchasing information |
| Supervisor | Review approval queue and exceptions | Ensure decisions and reasons are recorded; inspect outstanding items |
| Finance | Check approved requests, balances and evidence | Verify references/instalments, reconcile executed payments and list missing receipts |
| Technician | Check assigned jobs, location and safety requirements | Record checks/completion evidence and report unfinished work |
| MD/Admin | Review cross-site warnings and exceptions | Follow up escalations, budget exceptions and management reporting |
| ICT | Review access requests and support issues | Confirm authorised access changes and document unresolved delivery/login issues |

# 22. Worked example: request to final evidence
A site needs an AC repair quoted at ₦200,000. The FM selects the correct facility/category, records the fault, uploads the quote and adds a proposed 50% initial instalment instruction. The request receives a reference.
Procurement opens the record, checks vendor/scope, prepares the PO and routes it onward. The Supervisor reviews the full record and approves with a clear condition for the balance. The request reaches Finance.
Finance independently checks the beneficiary and approval. After the authorised external payment, Finance records a ₦100,000 gross first instalment with its date, reference and applicable WHT. If 5% WHT is correct, net paid is ₦95,000 and WHT is ₦5,000. The outstanding gross invoice balance is ₦100,000.
Operational staff record completion evidence. Finance reviews the condition for the second instalment and records the remaining actual gross payment with a separate reference. When the full amount is settled, the request is Paid. Finance attaches any missing receipts and reconciles the executed payments against the bank evidence.
The original request, discussion, decisions and payment information remain the basis for review. No second request is raised merely because there are two instalments, and no extra payment is recorded merely to upload a receipt.

# 23. Glossary
| Term | Plain-language meaning |
| FM | Facility Manager |
| MD | Managing Director / business Admin user |
| ICT | Information and Communication Technology administration |
| PO | Purchase order; a purchasing document, not proof of payment |
| PPM | Planned preventive maintenance |
| SLA | Service-level agreement or the related response/service expectations |
| WHT | Withholding tax; a deduction from vendor net payment where applicable |
| VAT | Value added tax; separate from the WHT selector |
| Gross instalment | Amount of the invoice settled by a payment before WHT deduction |
| Net paid | Gross instalment less applicable WHT |
| Commitment | Amount reserved by an unsettled request |
| Reconciliation | Checking platform records against independent bank/payment evidence |
| Audit trail | Supported actions with actor/time/history information |
| Reversal / credit | A traceable correction, rather than rewriting an issued original |
| Period lock | A control preventing transactions dated in a closed period |
| JCF | Job-completion evidence/form |

# 24. Client onboarding and acceptance checklist
Use this checklist with the implementation/support team before treating every integration as operational. A menu or saved configuration value alone is not evidence of successful end-to-end delivery.
- Confirm each named user can log in to the correct portal with the intended facility access.
- Confirm facility details, active vendors, budget categories and allocations are approved by their owners.
- Run an authorised sample request through FM, Procurement, Supervisor and Finance without duplicating live expenditure.
- Confirm request notes/comments and decision history are visible to the intended participants.
- Confirm a part-payment example, remaining balance, receipt and reconciliation procedure with Finance.
- Confirm the agreed accounting mappings and closing controls with the accountant.
- Verify a new password can be used to sign in and an old password is rejected, using a designated test account and authorised procedure.
- Verify invitation/reset email delivery and recovery redirects separately from workflow email delivery.
- Verify in-app alerts on the intended devices/accounts and live role routing.
- Verify device-push configuration and any email sender/domain before relying on those channels.
- Review the enabled important-email rules, daily allowance monitoring and responsibility for any future changes; retain evidence of the approved activation.
- Agree the support contact, urgent escalation method, training owner and records-retention policy.
This edition is based on the reviewed application screens and workflows. It contains no staff passwords, secret keys or client transaction data. Revisit the guide when approval policies, roles, integrations or screen controls change.

# 25. December 2026 additions
The following capabilities were added after Edition 1.0 and are included for completeness.
## 25.1 Technician dashboard
The technician portal now opens on a work overview: assigned work orders and request links, overdue and upcoming maintenance, today's technical-check progress, and shortcuts to job completion, assets and support. The editable technical checks remain on the same dashboard.
## 25.2 Stacking plan inside the monthly report
For facilities with a registered unit plan (Adunola House and Justitia), the FM monthly report has a Stacking plan tab between Service level agreements and Setup. FMs maintain units, occupants, lettable areas, wings and tenant links there; the printed report carries the current plan automatically.
## 25.3 Report draft recovery and backups
The monthly report writes a local draft on the device as you work. If you log out, the tab closes or a deployment interrupts, reopening the report restores your unsaved work. Use Back up for a downloadable JSON copy (including photos) and Restore to reload it — recommended before Start next month.
## 25.4 Report layout
The printed monthly report is A4 landscape. Report photos print as uniform blocks that fill the photo column, and a divider marks where the company account closes before the petty-cash section.
## 25.5 Delayed job-completion forms
A serviced PPM task missing its job-completion form shows an Attach JCF button so the signed form can be uploaded later without changing the recorded service date or the next-due schedule.
## 25.6 Tenant billing emails
Send rent invoice and Request service charge queue real emails through the platform's email service to every address on the tenant's file — they no longer open your own mail app. The next-due date only advances once the email is queued, and the same period cannot be sent twice.
## 25.7 Full data export (ICT)
ICT → Management → Data export produces a complete copy of the platform on demand: every database table as one CSV per table inside a ZIP, and every stored file (invoices, photos, tenancy agreements, signed forms) in its folder structure with a manifest mapping each file to its record. Restricted to Administrator and ICT Administrator accounts.
## 25.8 Purchase order viewing
Request detail screens now offer View PO (preview) and Download PO (saves the document) to the roles involved in request tracking. Supervisor and other reviewers can view the issued PO; technicians do not see PO documents.
## 25.9 Service Level Agreements wording
"SLA" is written in full as Service Level Agreement(s) across reports, headings and navigation.
'''


def field(paragraph, instruction):
    element = OxmlElement('w:fldSimple')
    element.set(qn('w:instr'), instruction)
    paragraph._p.append(element)


def shade(cell, fill):
    element = OxmlElement('w:shd')
    element.set(qn('w:fill'), fill)
    cell._tc.get_or_add_tcPr().append(element)


def keep_table_header(row):
    repeat = OxmlElement('w:tblHeader')
    row._tr.get_or_add_trPr().append(repeat)


def add_table(document, lines):
    rows = [[value.strip() for value in line.strip('|').split('|')] for line in lines]
    table = document.add_table(rows=1, cols=len(rows[0]))
    table.style = 'Light Shading Accent 1'
    table.autofit = True
    for index, value in enumerate(rows[0]):
        table.rows[0].cells[index].text = value
        shade(table.rows[0].cells[index], '173B32')
        for run in table.rows[0].cells[index].paragraphs[0].runs:
            run.bold = True
            run.font.color.rgb = RGBColor.from_string('FFFFFF')
    keep_table_header(table.rows[0])
    for row in rows[1:]:
        cells = table.add_row().cells
        for index, value in enumerate(row):
            cells[index].text = value
    for row in table.rows:
        for cell in row.cells:
            for paragraph in cell.paragraphs:
                paragraph.paragraph_format.space_after = Pt(5)
                for run in paragraph.runs:
                    run.font.size = Pt(9)
    document.add_paragraph()


document = Document()
section = document.sections[0]
section.page_width = Inches(8.27)
section.page_height = Inches(11.69)
section.top_margin = Inches(0.75)
section.bottom_margin = Inches(0.7)
section.left_margin = Inches(0.8)
section.right_margin = Inches(0.8)
section.different_first_page_header_footer = True
styles = document.styles
for name in ['Normal', 'List Bullet', 'List Number']:
    styles[name].font.name = 'Calibri'
    styles[name].font.size = Pt(10.5)
    styles[name].paragraph_format.space_after = Pt(7)
    styles[name].paragraph_format.line_spacing = 1.12
for name in ['Heading 1', 'Heading 2']:
    styles[name].font.name = 'Calibri'
    styles[name].font.color.rgb = RGBColor.from_string('173B32')
    styles[name].paragraph_format.keep_with_next = True
styles['Heading 1'].font.size = Pt(20)
styles['Heading 1'].paragraph_format.page_break_before = True
styles['Heading 2'].font.size = Pt(13)
header = section.header.paragraphs[0]
header.text = 'PROPEL WORKS MANAGEMENT SYSTEMS  |  CLIENT USER MANUAL'
header.runs[0].font.size = Pt(8)
header.runs[0].font.color.rgb = RGBColor.from_string('66756D')
footer = section.footer.paragraphs[0]
footer.text = 'Client operations guide • Edition 1.0                                             Page '
footer.runs[0].font.size = Pt(8)
field(footer, 'PAGE')
footer.add_run(' of ')
field(footer, 'NUMPAGES')
logo = ROOT / 'public' / 'propel-logo.png'
if logo.exists():
    document.add_picture(str(logo), width=Inches(2.7))
document.add_paragraph('\n')
cover = document.add_paragraph()
run = cover.add_run('PROPEL WORKS\nMANAGEMENT SYSTEMS')
run.bold = True
run.font.size = Pt(30)
run.font.color.rgb = RGBColor.from_string('173B32')
subtitle = document.add_paragraph('CLIENT USER MANUAL')
subtitle.runs[0].font.size = Pt(21)
subtitle.runs[0].font.color.rgb = RGBColor.from_string('73952D')
document.add_paragraph('Practical guidance for facilities, procurement, approvals, finance, technical teams and management.')
document.add_paragraph('Propel Properties & Facilities Services Ltd.\nEdition 1.1 • December 2026 • Operational training and reference\nPlatform: https://propelwms.com')
document.add_paragraph('\n')
document.add_heading('How to use this manual', level=2)
document.add_paragraph('Read Sections 1–5 first, then the guide for your role. Keep Sections 18–24 available for notifications, troubleshooting, daily checks and onboarding acceptance. Menu visibility depends on your assigned access. Integration limitations are stated explicitly so this document does not imply that an unverified service is operational.')
document.add_page_break()
document.add_heading('Contents', level=0)
for line in CONTENT.splitlines():
    if line.startswith('# '):
        document.add_paragraph(line[2:], style='Normal')
document.add_paragraph('In Microsoft Word, use View → Navigation Pane to jump between numbered sections. Headings are structured for navigation and future table-of-contents updates.')
lines = CONTENT.strip().splitlines()
index = 0
while index < len(lines):
    line = lines[index].strip()
    if not line:
        index += 1
        continue
    if line.startswith('|'):
        table_lines = []
        while index < len(lines) and lines[index].strip().startswith('|'):
            table_lines.append(lines[index].strip())
            index += 1
        add_table(document, table_lines)
        continue
    if line.startswith('## '):
        document.add_heading(line[3:], level=2)
    elif line.startswith('# '):
        document.add_heading(line[2:], level=1)
    elif line.startswith('- '):
        document.add_paragraph(line[2:], style='List Bullet')
    elif re.match(r'^\d+\. ', line):
        document.add_paragraph(line)
    else:
        document.add_paragraph(line)
    index += 1
properties = document.core_properties
properties.title = 'Propel Works Management Systems — Client User Manual'
properties.subject = 'Role-based operational procedures and reference'
properties.author = 'Propel Works Management Systems'
properties.keywords = 'facilities, procurement, supervisor, finance, technician, admin, ICT, training'
properties.comments = 'Prepared from reviewed platform workflows. Contains no credentials or live transaction data.'
document.save(OUTPUT)
with ZipFile(OUTPUT) as archive:
    assert archive.testzip() is None
    assert 'word/document.xml' in archive.namelist()
verified = Document(OUTPUT)
assert sum(1 for paragraph in verified.paragraphs if paragraph.style.name == 'Heading 1') == 25
assert len(verified.tables) == 7
print(f'Created {OUTPUT.name}: {len(CONTENT.split()):,} source words; 24 main sections; {len(verified.tables)} tables. DOCX package validation passed.')
