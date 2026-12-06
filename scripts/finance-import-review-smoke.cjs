const assert=require('node:assert/strict');
const puppeteer=require('puppeteer');
(async()=>{
  const browser=await puppeteer.launch({headless:true,executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--no-sandbox']});
  try{
    const page=await browser.newPage();
    page.on('pageerror',error=>console.error('Browser error:',error.message));
    page.on('dialog',async dialog=>{console.error('Browser dialog:',dialog.message());await dialog.dismiss();});
    await page.setRequestInterception(true);
    page.on('request',request=>new URL(request.url()).hostname.endsWith('supabase.co')?request.abort():request.continue());
    await page.goto('http://127.0.0.1:5173/login',{waitUntil:'domcontentloaded',timeout:90000});
    await page.waitForSelector('input[type="email"]',{timeout:90000});
    await page.evaluate(async()=>{
      const urls=performance.getEntriesByType('resource').map(r=>r.name);
      const load=async name=>{const m=await import(urls.find(url=>url.includes('/'+name+'.js?')));return m.default??m;};
      const React=await load('react'),dom=await load('react-dom_client');
      const {useStore}=await import(urls.find(url=>url.includes('/src/store/useStore.ts')));
      const {supabase}=await import(urls.find(url=>url.includes('/src/lib/supabase.ts')));
      const Component=(await import('/src/pages/finance/FinImport.tsx')).default;
      const accounts=[{id:'cash',code:'0010',name:'Bank',type:'Bank',locked:false},{id:'expense',code:'6000',name:'Maintenance',type:'Expense',locked:false}];
      window.fixtures={fin_accounts:accounts,fin_contacts:[],fin_items:[],fin_journal_entries:[],sites:[{id:'OSD',name:'OSD'}]};
      window.writes=[];window.readLocks=0;window.failNo='';
      supabase.from=table=>{
        let after='';
        const q={select(){return this;},order(){return this;},limit(){return this;},gt(_key,value){after=value;return this;},
          then(ok,fail){return Promise.resolve({data:(window.fixtures[table]??[]).filter(r=>!after||r.id>after),error:null}).then(ok,fail);}};
        return q;
      };
      supabase.rpc=async(name,args)=>{
        if(name==='fin_section_locked_until'){window.readLocks++;return {data:null,error:null};}
        window.writes.push({name,args});
        if(args.p_no===window.failNo)return {data:null,error:{message:'Simulated record failure'}};
        if(name!=='post_journal')throw new Error('Unexpected RPC write '+name);
        const id='journal'+window.writes.length;
        window.fixtures.fin_journal_entries.push({id,no:args.p_no,date:args.p_date,status:args.p_status,source:args.p_source});
        return {data:id,error:null};
      };
      supabase.channel=()=>({on(){return this;},subscribe(){return this;}});
      supabase.removeChannel=async()=>{};
      useStore.setState({currentUser:{id:'finance',role:'finance',name:'Finance fixture',active:true},sites:window.fixtures.sites,finAccounts:accounts,finJournalEntries:[],finJournalLines:[],finDocuments:[],finContacts:[],finItems:[],requests:[],vendors:[]});
      document.getElementById('root').style.display='none';
      const host=document.createElement('div');host.id='import-review-test';host.style.cssText='max-width:100%;padding:12px;box-sizing:border-box';document.body.append(host);
      const Router=await load('react-router-dom');
      dom.createRoot(host).render(React.createElement(Router.MemoryRouter,null,React.createElement(Component)));
    });
    await page.waitForFunction(()=>document.querySelector('#import-review-test')?.innerText.includes('Reviewed Zoho'));
    const csv=(no='MJ-1',credit='100')=>'Journal Date,Journal Number,Account Code,Debit,Credit,Description,Department\n2026-11-01,'+no+',6000,100,0,Repair,Engineering\n2026-11-01,'+no+',0010,0,'+credit+',Cash,Engineering';
    const upload=async text=>{
      await page.$eval('#import-review-test input[type=file]',(input,text)=>{const transfer=new DataTransfer();transfer.items.add(new File([text],'Company_Accounting_Export_Customised_Manual_Journals_2026_11_journals.csv',{type:'text/csv'}));input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));},text);
      await page.waitForFunction(()=>document.querySelector('#import-review-test')?.innerText.toLowerCase().includes('column mapping'));
    };
    const button=async prefix=>page.$$eval('#import-review-test button',(buttons,prefix)=>{const b=buttons.find(b=>b.textContent.trim().startsWith(prefix));if(!b||b.disabled)throw new Error('Button unavailable: '+prefix);b.click();},prefix);
    const disabled=()=>page.$$eval('#import-review-test button',buttons=>buttons.find(b=>b.textContent.trim()==='Import journal entries').disabled);
    const resolveExtra=async()=>page.$$eval('#import-review-test label',labels=>{const label=labels.find(l=>l.textContent.startsWith('Unmapped #7:'));const select=label.querySelector('select');select.value='description';select.dispatchEvent(new Event('change',{bubbles:true}));});
    const validate=async()=>{await button('Validate entire file');await page.waitForFunction(()=>document.querySelector('#import-review-test')?.innerText.includes('review warnings'));};
    const confirm=async()=>page.$$eval('#import-review-test label',labels=>labels.find(l=>l.textContent.startsWith('I have retained')).querySelector('input').click());
    await upload(csv());assert.equal(await disabled(),true);
    await validate();assert.match(await page.$eval('#import-review-test',el=>el.innerText),/Choose what to do with unmapped/);
    assert.equal(await page.evaluate(()=>window.writes.length),0);
    await resolveExtra();await validate();
    assert.match(await page.$eval('#import-review-test',el=>el.innerText),/0 errors/);
    assert.equal(await disabled(),true);await confirm();assert.equal(await disabled(),false);
    for(const width of [320,390,768,1440]){await page.setViewport({width,height:1000});const layout=await page.$eval('#import-review-test',host=>({ok:host.scrollWidth<=host.clientWidth+1,offenders:[host,...host.querySelectorAll('*')].filter(el=>el.scrollWidth>el.clientWidth+1&&!el.parentElement.closest('.overflow-x-auto,.tbl-wrap,.table-scroll')).map(el=>({tag:el.tagName,cls:el.className,text:el.textContent.slice(0,60),width:el.getBoundingClientRect().width,client:el.clientWidth,scroll:el.scrollWidth,right:el.getBoundingClientRect().right,whiteSpace:getComputedStyle(el).whiteSpace})).slice(0,15)}));assert.ok(layout.ok,'Loaded import form overflow at '+width+': '+JSON.stringify(layout.offenders));}
    await page.$$eval('#import-review-test label',labels=>{const s=labels.find(l=>l.textContent.startsWith('Source date format')).querySelector('select');s.value='dmy';s.dispatchEvent(new Event('change',{bubbles:true}));});
    assert.equal(await disabled(),true);
    await validate();await confirm();await button('Import journal entries');
    await page.waitForFunction(()=>document.querySelector('#import-review-test')?.innerText.includes('1 imported'));
    const saved=await page.evaluate(()=>window.writes[0]);
    assert.equal(saved.args.p_status,'draft');assert.equal(saved.args.p_lines[0].dr,100);assert.equal(saved.args.p_lines[1].accountId,'cash');assert.match(saved.args.p_lines[0].memo,/Department: Engineering/);
    assert.equal(await disabled(),true);
    await upload(csv());await resolveExtra();await validate();
    assert.match(await page.$eval('#import-review-test',el=>el.innerText),/already exists/);
    assert.equal(await page.evaluate(()=>window.writes.length),1);
    await upload(csv('MJ-2','99'));await resolveExtra();await validate();
    assert.match(await page.$eval('#import-review-test',el=>el.innerText),/not balanced/);
    assert.equal(await page.evaluate(()=>window.writes.length),1);
    await upload(csv('MJ-2')+'\n'+csv('MJ-3').split('\n').slice(1).join('\n'));await resolveExtra();await validate();await confirm();
    await page.evaluate(()=>{window.failNo='MJ-3';});
    await button('Import journal entries');
    await page.waitForFunction(()=>document.querySelector('#import-review-test')?.innerText.includes('Earlier successful records remain saved'));
    assert.match(await page.$eval('#import-review-test',el=>el.innerText),/1 imported.*1 skipped/s);
    assert.equal(await disabled(),true);
    assert.equal(await page.evaluate(()=>window.fixtures.fin_journal_entries.length),2);
    assert.ok(await page.evaluate(()=>window.readLocks>=8));
    console.log('PASS: actual import UI blocks writes before full-file review/acknowledgement, invalidates changed settings, revalidates fresh data, preserves custom text, imports drafts, blocks repeats/unbalanced files and reports partial runtime failure. All database calls mocked.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
