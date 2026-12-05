import type { CellValue } from 'exceljs';

export function parseFinanceCsv(text: string): {headers:string[];rows:string[][]} {
  const rows:string[][]=[];let row:string[]=[],field='',quoted=false,closed=false;
  const cell=()=>{row.push(field);field='';closed=false;};
  const line=()=>{cell();if(row.some(v=>v.trim()))rows.push(row);row=[];};
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;}
    else if(c===',')cell();
    else if(c==='\n'||c==='\r'){line();if(c==='\r'&&text[i+1]==='\n')i++;}
    else if(c==='"'){if(field||closed)throw new Error('Malformed CSV quotes. Export comma-delimited UTF-8 CSV.');quoted=true;}
    else if(closed){if(!/\s/.test(c))throw new Error('Unexpected characters after a quoted CSV value.');}
    else field+=c;
  }
  if(quoted)throw new Error('CSV contains an unterminated quoted field.');
  if(field||row.length||closed)line();
  return {headers:rows[0]??[],rows:rows.slice(1)};
}

export async function readFinanceImportFile(file:File){
  if(!/\.(csv|xlsx)$/i.test(file.name)||file.size>10*1024*1024)throw new Error('Use CSV/.xlsx files up to 10 MB. Save .xls as .xlsx.');
  const data=/\.xlsx$/i.test(file.name)?await readFinanceWorkbook(file):parseFinanceCsv((await file.text()).replace(/^\uFEFF/,''));
  if(!data.headers.length||!data.rows.length||data.rows.length>20000||data.headers.length>100)throw new Error('Use one header row and 1–20,000 data rows, up to 100 columns.');
  if([...data.headers,...data.rows.flat()].some(v=>v.includes('\u0000')||v.includes('\uFFFD')))throw new Error('Invalid encoding: re-export UTF-8 CSV or .xlsx.');
  return data;
}

export async function readFinanceWorkbook(file: File) {
  if (file.size > 10 * 1024 * 1024) throw new Error('Workbook must be smaller than 10 MB.');
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const populated = book.worksheets.filter(s => s.actualRowCount > 0);
  if (populated.length > 1) throw new Error('Workbook has multiple populated worksheets. Export the intended worksheet as a separate file so no sheets are silently omitted.');
  const sheet = populated[0];
  if (!sheet) throw new Error('Workbook has no populated worksheet.');
  if (sheet.rowCount > 20000 || sheet.columnCount > 100) throw new Error('Limit the worksheet to 20,000 rows and 100 columns.');
  const text = (value: CellValue): string => {
    if (value === null || value === undefined) return '';
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if (typeof value === 'object') {
      if ('formula' in value || 'sharedFormula' in value) throw new Error('Import values only: replace formulas with their values before uploading.');
      if ('richText' in value) return value.richText.map(r => r.text).join('');
      if ('text' in value) return value.text;
      throw new Error('Workbook contains an unsupported cell value.');
    }
    return String(value);
  };
  const rows: string[][] = [];
  sheet.eachRow(row => {
    const values = Array.from({ length: sheet.columnCount }, (_, i) => {
      const cell = row.getCell(i + 1);
      if (typeof cell.value === 'number' && (!Number.isFinite(cell.value) || Math.abs(cell.value) > Number.MAX_SAFE_INTEGER)) throw new Error('Unsafe numeric cell: store long identifiers as text and check source precision.');
      if (typeof cell.value === 'number' && Number.isInteger(cell.value) && cell.value >= 0 && /^0{2,}$/.test(cell.numFmt)) return String(cell.value).padStart(cell.numFmt.length, '0');
      return text(cell.value);
    });
    if (values.some(v => v.trim())) rows.push(values);
  });
  return { headers: rows[0] ?? [], rows: rows.slice(1) };
}

export async function downloadFinanceWorkbook(name: string, headers: string[], rows: (string | number | undefined)[][], details?: Record<string, string>) {
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  const sheet = book.addWorksheet('Data');
  sheet.addRow(headers);
  rows.forEach(row => sheet.addRow(row.map(value => value ?? '')));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  sheet.columns.forEach(column => { column.width = 24; });
  if (details) {
    const context = book.addWorksheet('Export details');
    context.addRow(['Field', 'Value']);
    Object.entries(details).forEach(row => context.addRow(row));
    context.columns.forEach(column => { column.width = 40; });
  }
  const buffer = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name.replace(/\.(csv|xlsx)$/i, '') + '.xlsx';
  link.click();
  URL.revokeObjectURL(url);
}
