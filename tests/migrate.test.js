// Browser test: runs the page in headless Chromium (Playwright) against tests/fake-supabase.js.
// Usage: node tests/migrate.test.js
const { chromium } = require('playwright'); const fs=require('fs');
const mig=fs.readFileSync(require('path').join(__dirname,'..','migrate.html'),'utf8'); const app=fs.readFileSync(require('path').join(__dirname,'..','index.html'),'utf8');
const fakeSb=fs.readFileSync(__dirname+'/fake-supabase.js','utf8'); const fakeFs=fs.readFileSync(__dirname+'/fake-firestore.js','utf8');
const E=(id,date,emps,qty,mat='MISC')=>({id,date,employees:emps,material:mat,description:'d',qty});
const fsDocs={
  descriptions:{data:['FOR FENCES AND GATE','CRATING','MISC']},
  materials:{data:[{name:"4' NEW",description:'FOR FENCES AND GATE'},{name:'GATE SKID',description:'NEW CAT FROM MATERIAL',requiresWorkOrder:true},{name:"4' NEW",description:'CRATING'},{name:'NODESC'}]},
  employees:{data:['JOSE','JUAN','JOSE',' PABLO ']},
  entries:{data:[E('1733700000000-abcde','2026-12-01',['JOSE'],5),E('1733700000001-x','2026-12-02',['JUAN','JOSE'],3),E('1733700000001-x','2026-12-02',['JUAN','JOSE'],3),E('bad1','',['JOSE'],2),E('bad2','2026-12-03',[],4),E('bad3','2026-12-03',['JOSE'],0),{date:'2026-12-04',employees:'PABLO',material:'MISC',qty:'6'}]},
  'entries-2026-11':{data:[E('m1','2026-11-05',['JOSE'],10)]},
  legacyEntriesBackup:{data:[E('should-not-copy','2026-01-01',['X'],99)]},
  recipes:{data:{'GATE SKID':[{itemCode:'2X4',itemDescription:'b',uom:'EA',qtyPerUnit:2},{itemCode:'',qtyPerUnit:1}],'GONE':[{itemCode:'Q',qtyPerUnit:1}]}},
  workorders:{data:[{id:'w1',ticketNo:'000001',itemCode:'GATE SKID',description:'',qty:10,employees:['JOSE'],workTicketDate:'2026-12-01',startDate:'2026-12-01',dueDate:'2026-12-05',components:[{itemCode:'2X4',itemDescription:'b',uom:'EA',qtyActual:20}],status:'closed',createdAt:'2026-12-01',closeDate:'2026-12-05',closedEntryId:'1733700000000-abcde'},
                    {id:'w2',ticketNo:'000002',itemCode:'GATE SKID',qty:4,employees:[],workTicketDate:'2026-12-06',startDate:'',dueDate:null,components:[],status:'open',createdAt:'2026-12-06',closeDate:null,closedEntryId:'nope'}]},
  ticketCounter:{next:5}
};
(async()=>{ const b=await chromium.launch(); const errs=[];
  async function page(html, init, initArg){ const p=await b.newPage(); p.on('pageerror',e=>errs.push(e.message)); p.on('dialog',d=>d.accept());
    await p.addInitScript(init, initArg);
    await p.route('**/*', r=>{ const u=r.request().url();
      if(u.startsWith('http://app.test/')) return r.fulfill({contentType:'text/html',body:html});
      if(u.includes('firebase-app-compat')) return r.fulfill({contentType:'text/javascript',body:fakeFs});
      if(u.includes('supabase-js')) return r.fulfill({contentType:'text/javascript',body:fakeSb});
      return r.fulfill({contentType:'text/javascript',body:''}); });
    await p.goto('http://app.test/'); return p; }
  const p = await page(mig, d=>{ window.__fsDocs=d; }, fsDocs);
  await p.click('#read-btn'); await p.waitForSelector('#copy-btn:not([disabled])');
  console.log('READ:\n'+(await p.innerText('#read-result')));
  await p.click('#copy-btn'); await p.waitForFunction(()=>/match|failed/.test(document.getElementById('copy-result').innerText));
  console.log('COPY:\n'+(await p.innerText('#copy-result')));
  // run twice: must stay identical
  await p.click('#copy-btn'); await p.waitForTimeout(500); console.log('RERUN OK:', /Everything matches/.test(await p.innerText('#copy-result')));
  const db = await p.evaluate(()=>window.__db);
  console.log('WO rows:', JSON.stringify(db.work_orders.map(w=>[w.ticket_no,w.status,w.closed_entry_id,w.start_date])));
  console.log('created_at from id:', db.entries.find(e=>e.id==='1733700000000-abcde').created_at);
  // load the migrated data into the new app
  const pre = {...db, __seq: 4};
  const a = await page(app, d=>{ window.__preload=d; }, pre);
  await a.fill('#lock-passcode','Crating2026'); await a.click('text=Unlock'); await a.waitForSelector('#app-shell',{state:'visible'});
  await a.evaluate(()=>switchTab('workorders')); await a.waitForTimeout(100);
  console.log('APP:', JSON.stringify(await a.evaluate(()=>({entries:entries.length, open: document.getElementById('wo-open-wrap').innerText.includes('000002'), closed: document.getElementById('wo-closed-wrap').innerText.includes('000001'), materials: materials.map(m=>m.name+'>'+m.description), recipes})) ));
  await a.selectOption('#wo-item-code','GATE SKID'); await a.fill('#wo-qty','1'); await a.evaluate(()=>createWorkOrder()); await a.waitForTimeout(100);
  console.log('next ticket after setval(4):', await a.evaluate(()=>__db.work_orders.map(w=>w.ticket_no).join()));
  console.log('errors:', JSON.stringify(errs)); await b.close(); })();
