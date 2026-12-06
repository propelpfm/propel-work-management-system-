const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
function load(name) {
  const source = fs.readFileSync(path.join(__dirname, '../src/lib', name + '.ts'), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const localRequire = (id) => id.startsWith('./') ? load(id.slice(2)) : require(id);
  const api = {}; new Function('require', 'exports', compiled)(localRequire, api); return api;
}
const { auditExport, auditCsv } = load('accountingAudit');
const { exactImportAccount, importMoney, validImportDate, importAccountType } = load('financeImportValidation');
const data = {
  accounts: [
    {id:'cash',code:'0010',name:'Bank',type:'Bank',locked:true},
    {id:'income',code:'4000',name:'Fees',type:'Income',locked:false},
    {id:'expense',code:'06010',name:'Repairs',type:'Expense',parentId:'parent',locked:false},
    {id:'parent',code:'06000',name:'Maintenance',type:'Expense',locked:false},
  ],
  entries: [],lines: [],documents: [{id:'doc',siteId:'B',kind:'bill',date:'2026-01-04',no:'B-1',status:'paid',total:10,paid:10}],
  activity: [{id:'a1',actor:'Finance',action:'Closed period',at:'2026-01-31T23:30:00Z'}],
  sites: [{id:'A',name:'Facility A'},{id:'B',name:'Facility B'}],
};
function entry(id,date,amount,account,status='published',siteId='A') {
  data.entries.push({id,no:'MJ-'+id,date,status,source:'journal',createdBy:'Finance',createdAt:date,attachments: [{name:'receipt.pdf',path:'finance/private.pdf'}]});
  data.lines.push({id:id+'a',entryId:id,accountId:'cash',debit:account==='income'?amount:0,credit:account==='income'?0:amount,siteId});
  data.lines.push({id:id+'b',entryId:id,accountId:account,debit:account==='income'?0:amount,credit:account==='income'?amount:0,siteId});
}
entry('opening','2025-12-31',50,'income');
entry('jan','2026-01-02',100,'income');
entry('repair','2026-01-03',20,'expense');
entry('fallback','2026-01-04',10,'expense','published',undefined);
data.lines.filter(l=>l.entryId==='fallback').forEach(l=>{delete l.siteId;});
data.entries.find(e=>e.id==='fallback').sourceId='doc';
entry('feb','2026-02-01',30,'income');
entry('draft','2026-01-05',999,'expense','draft');
entry('void','2026-01-06',888,'expense','void');
const filter={from:'2026-01-01',to:'2026-01-31',siteId:'',status:'published'};
const run=(kind,overrides={})=>auditExport(kind,data,{...filter,...overrides});
assert.equal(run('accounts').rows.find(r=>r[0]==='06010')[3],'06000');
assert.equal(run('journals').rows.length,6);
assert.equal(run('journals',{status:'all'}).rows.length,10);
assert.equal(run('journals',{siteId:'B'}).rows.length,2);
assert.equal(run('journals',{siteId:'A'}).rows.length,4);
const ledger=run('ledger').rows;
assert.equal(ledger.find(r=>r[0]==='0010'&&r[3]==='Opening balance')[8],50);
assert.equal(ledger.find(r=>r[0]==='0010'&&r[3]==='Closing balance')[8],120);
const trial=run('trial').rows;
assert.deepEqual(trial.at(-1).slice(3),[150,150]);
assert.deepEqual(run('trial',{from:'2026-01-15'}).rows,trial);
const pl=run('pl',{to:'2026-02-28'});
assert.deepEqual(pl.headers.slice(2),['2026-01','2026-02','Total']);
assert.deepEqual(pl.rows.at(-1).slice(1),['Net Profit / Loss',70,30,100]);
assert.deepEqual(run('pl',{siteId:'A'}).rows.at(-1).slice(2),[80,80]);
// Grouped layout: sub-account indented under its parent, parent and category totals listed separately.
const plLabels=pl.rows.map(r=>r[1]);
assert.ok(plLabels.includes('Operating Income') && plLabels.includes('Total for Operating Income'));
assert.ok(plLabels.includes('        Repairs'),'sub-account indented under parent');
assert.deepEqual(pl.rows.find(r=>r[1].trim()==='Total for Maintenance').slice(2),[30,0,30]);
assert.deepEqual(pl.rows.find(r=>r[1]==='Gross Profit').slice(2),[100,30,130]);
const bs=run('bs').rows;
assert.equal(bs.at(-1)[2],0);
assert.equal(run('bs',{from:'2026-01-15'}).rows.at(-1)[2],0);
assert.equal(bs.find(r=>r[1].trim()==='Total for Bank')[2],120);
assert.equal(bs.find(r=>r[1]==='Total for Assets')[2],120);
assert.equal(bs.find(r=>r[1]==='Total for Liabilities & Equity')[2],120);
assert.equal(run('documents',{siteId:'B'}).rows.length,1);
assert.equal(run('evidence').rows.length,3);
assert.equal(run('evidence').rows[0][3],'finance/private.pdf');
assert.equal(run('activity').rows.length,0);
assert.equal(run('activity',{from:'2026-02-01',to:'2026-02-01'}).rows.length,1);
assert.throws(()=>run('activity',{siteId:'A'}),/organisation-wide/);
assert.throws(()=>run('journals',{from:'2026-02-01'}),/Start date/);
assert.throws(()=>run('pl',{from:'2000-01-01',to:'2026-12-31'}),/10 years/);
assert.throws(()=>run('pl',{from:''}),/both start and end/);
assert.equal(importAccountType(' income '),'Income');
assert.equal(importAccountType('Wrong account type'),undefined);
const csv=auditCsv(['Code','Memo','Amount'],[['0010','=SUM(1,1)',-2],['06010','quote" and\nnewline',3]]);
assert.ok(csv.startsWith('\uFEFF"Code"'));
assert.ok(csv.includes('"\'=SUM(1,1)"'));
assert.ok(csv.includes('"-2"'));
assert.ok(csv.includes('quote"" and\nnewline'));
assert.equal(exactImportAccount('0010',data.accounts),'cash');
assert.equal(exactImportAccount('10',data.accounts),undefined);
assert.equal(exactImportAccount('Bank extra',data.accounts),undefined);
assert.equal(exactImportAccount('repairs',[...data.accounts,{id:'duplicate',code:'Z',name:'Repairs'}]),undefined);
assert.equal(importMoney('1,234.56'),1234.56);
for(const value of ['-100','(100)','NaN','12,34','10.123','NGN 100','=10']) assert.ok(Number.isNaN(importMoney(value)),value);
assert.equal(importMoney(''),0);
assert.ok(validImportDate('2024-02-29'));
for(const value of ['2026-02-29','2026-13-01','01/02/2026','']) assert.equal(validImportDate(value),false,value);
console.log('PASS: audit export periods, facility scope, opening/closing balances, trial balance, monthly P&L, balance sheet, evidence, Lagos activity dates, CSV safety and strict import validation (local only).');
