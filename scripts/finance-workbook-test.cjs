const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { Workbook } = require('exceljs');
const source = fs.readFileSync(path.join(__dirname, '../src/lib/financeWorkbook.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
const api = {};
new Function('require', 'exports', compiled)(require, api);

(async () => {
  let blob;
  let fileName;
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  URL.createObjectURL = value => { blob = value; return 'blob:test'; };
  URL.revokeObjectURL = () => {};
  global.document = { createElement: () => ({ set download(value) { fileName = value; }, click() {} }) };
  try {
    const headers = ['Account Code', 'Account Name', 'Account Type', 'Parent Account Code'];
    const rows = [['06010', 'Repairs & maintenance', 'Expense', '06000'], ['06000', 'Maintenance', 'Expense', ''], ['06100', '=literal-not-formula', 'Expense', '06000']];
    await api.downloadFinanceWorkbook('accounts.csv', headers, rows);
    assert.equal(fileName, 'accounts.xlsx');
    const parsed = await api.readFinanceWorkbook(new File([blob], fileName));
    assert.deepEqual(parsed, { headers, rows });
    const book = new Workbook();
    book.addWorksheet('Empty');
    const sheet = book.addWorksheet('Journals');
    sheet.addRow(['Journal Date', 'Journal Number', 'Debit']);
    sheet.addRow([new Date('2026-11-20T00:00:00Z'), 'MJ-001', 1234.56]);
    const dateFile = new File([await book.xlsx.writeBuffer()], 'journals.xlsx');
    assert.deepEqual((await api.readFinanceWorkbook(dateFile)).rows, [['2026-11-20', 'MJ-001', '1234.56']]);
    sheet.getCell('C2').value = { formula: '1+1', result: 2 };
    await assert.rejects(api.readFinanceWorkbook(new File([await book.xlsx.writeBuffer()], 'formulas.xlsx')), /values only/);
    await assert.rejects(api.readFinanceWorkbook(new File(['invalid'], 'invalid.xlsx')));
    await assert.rejects(api.readFinanceWorkbook(new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'large.xlsx')), /10 MB/);
    const formatted = new Workbook();
    const codes = formatted.addWorksheet('Accounts'); codes.addRow(['Account Code']);codes.addRow([123]);codes.getCell('A2').numFmt='000000';
    assert.deepEqual((await api.readFinanceWorkbook(new File([await formatted.xlsx.writeBuffer()],'codes.xlsx'))).rows,[['000123']]);
    formatted.addWorksheet('Other populated sheet').addRow(['Other data']);
    await assert.rejects(api.readFinanceWorkbook(new File([await formatted.xlsx.writeBuffer()],'ambiguous.xlsx')),/multiple populated worksheets/);
    const unsafe = new Workbook();unsafe.addWorksheet('Data').addRows([['Account Code'],[1e17]]);
    await assert.rejects(api.readFinanceWorkbook(new File([await unsafe.xlsx.writeBuffer()],'unsafe.xlsx')),/Unsafe numeric cell/);
    console.log('PASS: Excel round-trip, leading-zero codes, literal strings, dates/numbers, first populated sheet, formula rejection, invalid files and size limit.');
  } finally {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    delete global.document;
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
