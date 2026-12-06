const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({ headless: true, executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--no-sandbox'] });
  const calls = {};
  let failTable = '';
  const rows = {
    fin_accounts: Array.from({length:1205},(_,i)=>({id:'a'+String(i).padStart(5,'0'),code:String(i).padStart(5,'0'),name:'Account '+i,type:'Expense',parent_id:null,locked:false})),
    fin_journal_entries: [{id:'e1',no:'MJ-1',source:'journal',date:'2026-01-01',status:'published',created_by:'Finance',created_at:'2026-01-01T12:00:00Z',attachments:[]}],
    fin_journal_lines: [{id:'l1',entry_id:'e1',account_id:'a00001',debit:'123.45',credit:'0',site_id:'SITE-OSD'}],
    fin_documents: [{id:'d1',kind:'bill',no:'B-1',date:'2026-01-01',status:'paid',total:'123.45',paid:'123.45',payload:{}}],
    fin_activity: Array.from({length:1205},(_,i)=>({id:'h'+String(i).padStart(5,'0'),at:'2026-01-01T12:00:00Z',actor:'Finance',action:'Test activity'})),
    sites:[{id:'SITE-OSD',name:'OSD'}],
  };
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', request=>{
      const url=new URL(request.url());
      if (url.origin==='http://127.0.0.1:5173') return request.continue();
      const headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,OPTIONS'};
      if(request.method()==='OPTIONS') return request.respond({status:204,headers});
      if(request.method()!=='GET') return request.respond({status:403,headers,contentType:'application/json',body:JSON.stringify({message:'Writes blocked by test'})});
      const table=url.pathname.split('/').pop();
      if (!(table in rows)) return request.respond({status:200,headers,contentType:'application/json',body:'[]'});
      calls[table]=(calls[table]||0)+1;
      if(table===failTable) return request.respond({status:500,headers,contentType:'application/json',body:JSON.stringify({message:'Simulated export failure'})});
      const after=(url.searchParams.get('id')||'').replace(/^gt\./,'');
      const result=rows[table].filter(r=>!after||r.id>after).slice(0,37);
      return request.respond({status:200,headers,contentType:'application/json',body:JSON.stringify(result)});
    });
    await page.goto('http://127.0.0.1:5173/',{waitUntil:'networkidle0'});
    const result=await page.evaluate(async()=>{
      const {fetchAccountingAuditData}=await import('/src/lib/db.ts');
      const data=await fetchAccountingAuditData();
      return {accounts:data.accounts.length,activity:data.activity.length,last:data.accounts.at(-1).code,line:data.lines[0],doc:data.documents[0]};
    });
    assert.equal(result.accounts,1205);
    assert.equal(result.activity,1205);
    assert.equal(result.last,'01204');
    assert.equal(result.line.entryId,'e1');
    assert.equal(result.line.debit,123.45);
    assert.equal(result.doc.paid,123.45);
    assert.ok(calls.fin_accounts>30);
    failTable='fin_activity';
    const failure=await page.evaluate(async()=>{try{const {fetchAccountingAuditData}=await import('/src/lib/db.ts');await fetchAccountingAuditData();return '';}catch(e){return e.message;}});
    assert.match(failure,/Simulated export failure/);
    console.log('PASS: full audit data fetch exceeds 1,000 rows and activity cache limits, survives server page caps below requested limit, preserves codes/numeric mappings and rejects incomplete exports. All remote traffic mocked.');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
