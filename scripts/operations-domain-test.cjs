const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { addDays, format, parseISO } = require('date-fns');
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  if (file.endsWith('.json')) return require(file);
  const module = { exports: {} }; cache.set(file, module);
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const localRequire = value => value.startsWith('.') ? load(path.resolve(path.dirname(file), value) + (path.extname(value) ? '' : '.ts')) : require(value);
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename: file })(localRequire, module, module.exports);
  return module.exports;
}
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };
const lib = name => load(path.resolve(__dirname, `../src/lib/${name}.ts`));
const { snapshotSLAs, slaExpiry } = lib('slaReporting');
const { ppmCalendarEntries, calendarEntryState } = lib('ppmCalendar');
const { assetRegistryCsv } = lib('assetRegistry');
const { incidentDocument } = lib('incidentDocument');
const { seed, reportHtml } = load(path.resolve(__dirname, '../src/pages/fm/report/model.ts'));
const today = '2026-11-13';
for (const [days, colour] of [[-1, 'text-red-700'], [0, 'text-amber-700'], [60, 'text-amber-700'], [61, 'text-emerald-700']]) {
  const result = slaExpiry(format(addDays(parseISO(today), days), 'yyyy-MM-dd'), today);
  check(result.days === days && result.className === colour, `SLA ${days}-day colour boundary`);
}
check(slaExpiry('', today).days === null && slaExpiry('bad', today).days === null, 'Missing and invalid SLA dates are not green');
const slas = snapshotSLAs([{ id: 'sla-a', siteId: 'alpha', vendorId: 'vendor', category: 'Lift', startDate: '2026-01-01', expiryDate: '2026-12-01' }, { id: 'sla-b', siteId: 'beta', vendorId: 'vendor', category: 'Other' }], [{ id: 'vendor', name: '<script>Vendor</script>' }], 'alpha');
check(slas.length === 1 && slas[0].id === 'sla-a', 'Client SLA snapshot is facility-scoped');
const report = seed('Alpha', 'FM', '2026-11'); report.slas = slas; report.slaAsOf = today;
const reportOutput = reportHtml(report, {});
check(reportOutput.includes('SLAs') && reportOutput.includes('Expiration date') && reportOutput.includes('#a16207'), 'Client report HTML includes SLA columns and printable expiry colour');
check(reportOutput.includes('&lt;script&gt;Vendor') && !reportOutput.includes('<script>Vendor'), 'SLA vendor names are escaped in client output');
check(reportHtml(seed('Legacy', 'FM', '2026-10'), {}).includes('No SLA agreements recorded'), 'Legacy report payloads remain printable');
const schedule = { id: 'a', siteId: 'alpha', title: 'Lift', status: 'completed', nextDueDate: '2026-12-01', lastCompletedDate: '2026-11-01', serviceHistory: ['2026-11-01', '2026-11-01'], planDates: ['2026-12-01', '2026-02-30', '2027-01-01'], frequencyMonths: 1 };
const entries = ppmCalendarEntries([schedule], 2026);
check(entries.length === 2, 'Calendar deduplicates recorded dates and excludes invalid/out-of-year dates');
check(entries.find(entry => entry.date === '2026-12-01').kind === 'planned', 'A completed previous cycle does not mark the future visit completed');
check(entries.find(entry => entry.date === '2026-11-01').kind === 'completed', 'Actual completion history is retained');
check(ppmCalendarEntries([{ ...schedule, planDates: [], serviceHistory: [], lastCompletedDate: '', nextDueDate: '2028-02-29' }], 2028).length === 1, 'Leap-day calendars work');
const due = { date: '2026-11-13', schedule, kind: 'planned' };
check(calendarEntryState(due, new Date('2026-11-12T23:30:00Z')) === 'due', 'Calendar countdown follows Nigeria midnight');
check(calendarEntryState({ ...due, kind: 'completed' }, new Date('2026-12-01T00:00:00Z')) === 'completed', 'Completed calendar visits never become overdue');
check(ppmCalendarEntries([{ ...schedule, planDates: [], serviceHistory: [], lastCompletedDate: '' }], 2026).length === 1, 'Frequency never fabricates future visits');
const asset = { id: 'asset', siteId: 'alpha', name: '=2+3', category: 'Generator, "A"', shelfLifeMonths: 0, maintenanceHistory: [{ description: 'Repair' }], totalRepairCost: 1000, installationDate: '2026-01-01', lastRepairDate: '', status: 'operational' };
const csv = assetRegistryCsv([asset, { ...asset, id: 'hidden', siteId: 'beta', name: 'Foreign asset' }], { id: 'alpha', name: 'Alpha' });
check(csv.startsWith('\uFEFF') && csv.includes("\"'=2+3\""), 'CSV supports Excel UTF-8 and neutralises formula cells');
check(csv.includes('"Generator, ""A"""') && !csv.includes('Foreign asset'), 'CSV quotes data and excludes other facilities');
check(csv.includes('"0"') && csv.includes('Maintenance history (JSON)'), 'Zero shelf life and full maintenance history are exported');
const doc = incidentDocument({ incident: { id: 'inc', title: '<script>bad</script>', description: 'Test', location_detail: 'Gym', assessment: 'Damaged cable', sequence_of_events: 'Breaker tripped', resolution_notes: 'Quote requested', security_measures: 'Area isolated', created_at: '2026-11-12T23:30:00Z', attachments: [{ name: 'Unsafe', url: 'javascript:alert(1)' }, { name: 'cable.jpg', url: 'https://files.example/cable.jpg?token=1' }, { name: 'report.pdf', url: 'https://files.example/report.pdf' }] }, site_name: 'Alpha', site_address: 'Address', reporter_name: 'FM' }, 1, []);
check(doc.includes('Propel Properties') && doc.includes('Awaiting Supervisor') && doc.includes('WAT'), 'Incident output has company letterhead, signing state and Nigeria timestamps');
check(!doc.includes('<script>bad') && !doc.includes('href="javascript:'), 'Incident output escapes content and rejects executable attachment links');
check(doc.includes('Not signed') && !doc.includes('Supervisor co-signed</p>'), 'Unsigned reports never imply completed co-signature');
for (const heading of ['SITE LOCATION:', 'Details', 'Date and time', 'Location', 'Description of the Incident', 'Assessment of Damages', 'The Sequence of Events', 'Follow-Up Actions', 'Security Measures Taken', 'Picture Section', 'Reported By']) {
  check(doc.includes(heading), `Incident output follows the company template — ${heading}`);
}
check(doc.includes('Damaged cable') && doc.includes('Area isolated'), 'Incident narrative fields are rendered');
check(doc.includes('src="https://files.example/cable.jpg?token=1"') && doc.includes('cable.jpg</figcaption>'), 'Photographs render inline in the Picture Section');
check(!doc.includes('src="javascript:') && doc.includes('report.pdf</a>'), 'Executable images are dropped and document attachments remain linked');
const { jobCompletionCertificate } = lib('jobCompletionCertificate');
const cert = jobCompletionCertificate({ reference: 'JCF-1', task: 'Pump <b>service</b>', siteName: 'Alpha', siteAddress: 'Address', jobLocation: 'Basement', workUndertaken: 'Seals replaced', startedAt: '2026-11-12T08:00:00Z', finishedAt: '2026-11-13T10:30:00Z', contractorName: 'Tech One', fmName: 'FM Two' });
for (const heading of ['CERTIFICATE OF JOB COMPLETION', 'PRP/CJC/ADN', 'PROJECT / TASK', 'LOCATION OF THE JOB DONE', 'WORK UNDERTAKEN', 'DATE &amp; TIME STARTED', 'DATE &amp; TIME FINISHED', 'WORK SIGNED OFF AS COMPLETED', "FM'S COMMENT"]) {
  check(cert.includes(heading), `Job completion certificate follows the company template — ${heading}`);
}
check(cert.includes('Pump &lt;b&gt;service') && !cert.includes('<b>service</b>'), 'Certificate escapes task content');
check(cert.includes('Tech One') && cert.includes('FM Two'), 'Certificate records contractor and FM names');
const { FORM_SCHEMAS, FORM_SCHEMA_MAP } = lib('formSchemas');
const { formDocument } = lib('formDocument');
check(FORM_SCHEMAS.length === 17, 'All 17 fillable company forms are digitised');
check(FORM_SCHEMAS.every(s => s.key && s.title && s.meta.length && s.sections.length && s.signatures.length), 'Every schema has meta, sections and sign-off blocks');
const ptw = FORM_SCHEMA_MAP.get('permit-to-work');
const ptwDoc = formDocument(ptw, { meta: { location: '<b>Site</b>', date: '2026-11-14' }, sections: { 0: { originatingUnit: 'FM', summary: 'Roof repairs' }, 3: { safetyConfirmed: 'yes', safetyOfficer: 'Guard' }, 4: { contractorName: 'Vendor A' } } }, { submittedBy: 'FM User', submittedAt: '2026-11-14T09:00:00Z' });
check(ptwDoc.includes('PERMIT TO WORK') && ptwDoc.includes('PART A: WORK REQUEST') && ptwDoc.includes('Facilities Manager approval'), 'Permit to work follows template sections');
check(ptwDoc.includes('Yes ☒') && ptwDoc.includes('&lt;b&gt;Site&lt;/b&gt;'), 'Form output ticks confirmed boxes and escapes content');
const gen = FORM_SCHEMA_MAP.get('generator-checklist');
const genDoc = formDocument(gen, { meta: { plant: 'GEN-1', date: '2026-11-14' }, sections: { 0: [{ mark: 'yes', detail: 'Clean' }, { mark: 'no', detail: 'Tighten' }] } }, { submittedBy: 'Tech', submittedAt: '2026-11-14T09:00:00Z' });
check(genDoc.includes('☒ Yes') && genDoc.includes('☐ Yes') && genDoc.includes('Tighten'), 'Checklist marks and readings render');
console.log(`PASS: ${checks} SLA snapshots/colours, PPM dates, registry CSV and incident-document checks (${process.env.TZ || 'system timezone'}). Pure fixtures only.`);
