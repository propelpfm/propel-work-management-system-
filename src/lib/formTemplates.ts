export interface FormTemplate {
  title: string;
  file: string;
  category: string;
  format: 'Word' | 'Excel' | 'PDF';
  /** Key of the digitised in-app version (see formSchemas). */
  formKey?: string;
  /** Set when the document is generated elsewhere in the app rather than filled on paper. */
  inAppNote?: string;
  note?: string;
}

export const FORM_TEMPLATES: FormTemplate[] = [
  { title: 'Permit to work', file: 'permit-to-work.docx', category: 'Permits & safety', format: 'Word', formKey: 'permit-to-work' },
  { title: 'Safe work permit — hot works', file: 'safe-work-permit-hot-works.doc', category: 'Permits & safety', format: 'Word', formKey: 'safe-work-permit' },
  { title: 'Permission to take out items', file: 'permission-to-take-out-items.docx', category: 'Permits & safety', format: 'Word', formKey: 'permission-items' },
  { title: 'Incident report (completed example)', file: 'incident-report-example.docx', category: 'Permits & safety', format: 'Word', inAppNote: 'Generate signed incident reports from the Incidents page', note: 'Reference layout used by the in-app incident report' },
  { title: 'Work order', file: 'work-order.docx', category: 'Work orders & completion', format: 'Word', inAppNote: 'Generated in-app from the PPM schedule' },
  { title: 'Certificate of job completion', file: 'certificate-of-job-completion.docx', category: 'Work orders & completion', format: 'Word', inAppNote: 'Generated in-app after a job completion submission' },
  { title: 'Certificate of job completion (printable)', file: 'certificate-of-job-completion.pdf', category: 'Work orders & completion', format: 'PDF', inAppNote: 'Generated in-app after a job completion submission' },
  { title: 'General delivery form', file: 'general-delivery-form.docx', category: 'Deliveries & receiving', format: 'Word', formKey: 'delivery-form' },
  { title: 'Diesel delivery checklist', file: 'diesel-delivery-checklist.docx', category: 'Deliveries & receiving', format: 'Word', formKey: 'diesel-delivery' },
  { title: 'Diesel delivery procedure', file: 'diesel-delivery-procedure.pdf', category: 'Deliveries & receiving', format: 'PDF', note: 'Reference procedure — read before a diesel delivery' },
  { title: 'Generator checklist', file: 'generator-checklist.xlsx', category: 'Maintenance & inspection', format: 'Excel', formKey: 'generator-checklist' },
  { title: 'UPS checklist', file: 'ups-checklist.xlsx', category: 'Maintenance & inspection', format: 'Excel', formKey: 'ups-checklist' },
  { title: 'HVAC checklist', file: 'hvac-checklist.xlsx', category: 'Maintenance & inspection', format: 'Excel', formKey: 'hvac-checklist' },
  { title: 'Split-unit maintenance checklist', file: 'split-unit-maintenance-checklist.docx', category: 'Maintenance & inspection', format: 'Word', formKey: 'split-unit-maintenance' },
  { title: 'Sump pump checklist', file: 'sump-pump-checklist.docx', category: 'Maintenance & inspection', format: 'Word', formKey: 'sump-pump' },
  { title: 'Building light inspection', file: 'building-light-inspection.docx', category: 'Maintenance & inspection', format: 'Word', formKey: 'light-inspection' },
  { title: 'Toilet cleaning checklist', file: 'toilet-cleaning-checklist.xlsx', category: 'Soft services', format: 'Excel', formKey: 'toilet-cleaning' },
  { title: 'Cleaning monthly stock checklist', file: 'cleaning-monthly-stock-checklist.docx', category: 'Soft services', format: 'Word', formKey: 'cleaning-stock' },
  { title: 'Horticultural monthly assessment', file: 'horticultural-monthly-assessment.docx', category: 'Soft services', format: 'Word', formKey: 'horticultural' },
  { title: 'Stock bin card for consumables', file: 'stock-bin-card-consumables.xlsx', category: 'Stock & stores', format: 'Excel', formKey: 'stock-bin-card' },
  { title: 'Expense approval request', file: 'expense-approval-request-form.docx', category: 'Approvals & finance', format: 'Word', formKey: 'expense-approval' },
  { title: 'Contract requisition form', file: 'contract-requisition-form.docx', category: 'Approvals & finance', format: 'Word', formKey: 'contract-requisition' },
];

export const formUrl = (template: FormTemplate) => `/forms/${template.file}`;
