// Browser test: runs the page in headless Chromium (Playwright) against tests/fake-supabase.js.
// Usage: node tests/app.test.js
const { chromium } = require('playwright'); const fs=require('fs');
const path=require('path'); const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'); const fake=fs.readFileSync(__dirname+'/fake-supabase.js','utf8');
const ents=[]; for(let i=0;i<2500;i++) ents.push({id:'e'+String(i).padStart(5,'0'),date:'2026-'+String(1+i%12).padStart(2,'0')+'-10',employees:[i%3?'JOSE':'JUAN'],material:"4' NEW",description:'FOR FENCES AND GATE',qty:1,created_at:'2026-01-01T00:00:00Z'});
const preload={ descriptions:[{name:'FOR FENCES AND GATE',sort_order:1},{name:'CRATING',sort_order:2},{name:'MISC',sort_order:3}],
  materials:[{name:"4' NEW",description:'FOR FENCES AND GATE',requires_work_order:false,sort_order:1},{name:'GATE SKID',description:'CRATING',requires_work_order:true,sort_order:2}],
  employees:['JOSE','JUAN','JOSEPH','PABLO'].map(name=>({name})), entries:ents,
  recipe_components:[{id:1,material:'GATE SKID',item_code:'2X4',item_description:'board',uom:'EA',qty_per_unit:2}], work_orders:[], __seq:41 };
(async()=>{ const b=await chromium.launch(); const p=await b.newPage(); const errs=[];
  p.on('pageerror',e=>errs.push(e.message)); p.on('console',m=>{ if(m.type()==='error' && !/network down|NET|down/.test(m.text())) errs.push('console: '+m.text()); }); p.on('dialog',d=>d.accept());
  await p.addInitScript(pl=>{ window.__preload=pl; window.__fetchDelay=150; }, preload);
  await p.route('**/*', r=>{ const u=r.request().url();
    if(u.startsWith('http://app.test/')) return r.fulfill({contentType:'text/html',body:html});
    if(u.includes('supabase-js')) return r.fulfill({contentType:'text/javascript',body:fake});
    return r.fulfill({contentType:'text/javascript',body:''}); });
  await p.goto('http://app.test/'); await p.fill('#lock-passcode','Crating2026'); await p.click('text=Unlock');
  // a remote device inserts while our initial load is in flight
  await p.waitForTimeout(60);
  await p.evaluate(()=>__remote.insert('entries',[{date:'2026-12-08',employees:['PABLO'],material:'MISC',description:'during load',qty:2}]));
  await p.waitForSelector('#app-shell',{state:'visible'}); await p.waitForTimeout(100); await p.evaluate(()=>{window.__fetchDelay=0;});
  const R={}; const ev=(f,a)=>p.evaluate(f,a); const wait=()=>p.waitForTimeout(80);
  R.loadedAllPages = await ev(()=>entries.length===2501);
  R.heldEventKept = await ev(()=>entries.some(e=>e.description==='during load'));
  R.noEmployeeUi = await ev(()=>!document.getElementById('f-emp1') && !document.getElementById('co-emp1') && !document.getElementById('d-employee') && !document.getElementById('manage-employees-wrap') && !document.getElementById('chart-employee') && typeof employees==='undefined');
  R.woMaterialHiddenFromEntry = await ev(()=>![...document.querySelectorAll('#f-material option')].some(o=>o.value==='GATE SKID'));

  // add entry: the form lives in a pop-up opened from the page header
  R.entryModalHidden = await ev(()=>!document.getElementById('entry-modal').classList.contains('show'));
  await p.click('#page-actions >> text=Log production');
  R.entryModalOpens = await ev(()=>document.getElementById('entry-modal').classList.contains('show'));
  await p.selectOption('#f-material',"4' NEW"); await p.fill('#f-date','2026-12-09'); await p.fill('#f-qty','7');
  await p.click('#entry-submit-btn'); await wait();
  R.entryModalClosedAfterAdd = await ev(()=>!document.getElementById('entry-modal').classList.contains('show'));
  R.added = await ev(()=>__db.entries.some(e=>e.qty===7 && Array.isArray(e.employees) && e.employees.length===0 && e.description==='FOR FENCES AND GATE'));
  R.recentTopIsNew = await ev(()=>document.querySelector('#recent-entries-wrap tbody tr td:nth-child(4)').textContent.trim());
  R.recentNoEmployeeColumn = await ev(()=>!document.getElementById('recent-entries-wrap').textContent.includes('PABLO'));
  R.toastAdd = await p.textContent('#toast');

  // remote device adds an entry -> appears live
  await ev(()=>__remote.insert('entries',[{date:'2026-12-09',employees:['JUAN'],material:'MISC',description:'remote',qty:3}])); await wait();
  R.liveInsert = await ev(()=>entries.some(e=>e.description==='remote'));

  // remote adds a material while I've picked selections -> my form keeps them
  await ev(()=>openEntryModal());
  await p.selectOption('#f-material',"4' NEW"); await p.fill('#f-qty','5');
  await ev(()=>__remote.insert('materials',[{name:'ZZ NEW',description:'CRATING',requires_work_order:false,sort_order:9}])); await wait();
  R.formKept = await ev(()=>[document.getElementById('f-material').value, document.getElementById('f-qty').value].join('|'));
  R.newMatInDropdown = await ev(()=>[...document.querySelectorAll('#f-material option')].some(o=>o.value==='ZZ NEW'));

  // failed save keeps input
  await ev(()=>{ window.__failNext=1; }); await p.click('#entry-submit-btn'); await wait();
  R.failToast = await p.textContent('#toast'); R.failKeptQty = await p.inputValue('#f-qty');
  R.failKeptModalOpen = await ev(()=>document.getElementById('entry-modal').classList.contains('show'));
  await p.keyboard.press('Escape');
  R.escapeClosesAndClears = await ev(()=>!document.getElementById('entry-modal').classList.contains('show') && document.getElementById('f-qty').value==='');

  // edit entry, and edit one deleted elsewhere
  const myId = await ev(()=>__db.entries.find(e=>e.qty===7).id);
  await ev(id=>editEntry(id), myId);
  R.editOpensModal = await ev(()=>document.getElementById('entry-modal').classList.contains('show') && document.getElementById('entry-modal-title').textContent==='Edit entry' && document.getElementById('entry-submit-btn').textContent==='Save changes');
  await p.fill('#f-qty','8'); await p.click('#entry-submit-btn'); await wait();
  R.edited = await ev(id=>__db.entries.find(e=>e.id===id).qty===8 && entries.find(e=>e.id===id).qty===8, myId);
  await ev(()=>editEntry('e00002')); await p.fill('#f-qty','6'); await p.click('#entry-submit-btn'); await wait();
  R.editKeepsOldNames = await ev(()=>{ const e=__db.entries.find(x=>x.id==='e00002'); return e.qty===6 && e.employees.join()==='JOSE'; });
  await ev(id=>editEntry(id), 'e00001'); await ev(()=>__remote.delete('entries','id','e00001')); await wait();
  await p.fill('#f-qty','9'); await p.click('#entry-submit-btn'); await wait();
  R.editDeletedMsg = await p.textContent('#toast');
  R.editDeletedNotRecreated = await ev(()=>!__db.entries.some(e=>e.id==='e00001'));

  // delete
  await ev(id=>deleteEntry(id), myId); await wait();
  R.deleted = await ev(id=>!__db.entries.some(e=>e.id===id) && !entries.some(e=>e.id===id), myId);

  // work orders
  await ev(()=>switchTab('workorders')); await p.selectOption('#wo-item-code','GATE SKID'); await p.fill('#wo-qty','10');
  await ev(()=>updateWorkOrderComponentsPreview()); await ev(()=>createWorkOrder()); await wait();
  R.woCreated = await ev(()=>__db.work_orders.map(w=>w.ticket_no+':'+w.components[0].qtyActual).join());
  R.woToast = await p.textContent('#toast');
  const woId = await ev(()=>__db.work_orders[0].id);
  await ev(id=>closeWorkOrder(id), woId); await p.fill('#co-qty','9');
  await ev(()=>confirmCloseWorkOrder()); await wait();
  R.woClosed = await ev(()=>{ const w=__db.work_orders[0]; const e=__db.entries.find(x=>x.id===w.closed_entry_id); return w.status==='closed' && e && e.qty===9 && entries.some(x=>x.id===e.id) && e.description==='CRATING' && e.employees.length===0; });
  R.closedListed = await ev(()=>document.getElementById('wo-closed-wrap').textContent.includes('000042'));
  // second ticket closed elsewhere first
  await p.selectOption('#wo-item-code','GATE SKID'); await p.fill('#wo-qty','3'); await ev(()=>createWorkOrder()); await wait();
  const wo2 = await ev(()=>__db.work_orders[1].id); const nBefore = await ev(()=>__db.entries.length);
  await ev(id=>closeWorkOrder(id), wo2); await ev(id=>__remote.update('work_orders','id',id,{status:'closed'}), wo2);
  await ev(()=>confirmCloseWorkOrder()); await wait();
  R.dupCloseRefused = (await ev(()=>__db.entries.length))===nBefore; R.dupToast = await p.textContent('#toast');
  R.modalClosed = await ev(()=>!document.getElementById('closeout-modal').classList.contains('show'));

  // manage: materials, recipes
  await ev(()=>switchTab('manage'));
  await p.fill('#m-new-material','pallet x'); await p.fill('#m-new-material-desc','new cat'); await ev(()=>addMaterial()); await wait();
  R.matAdded = await ev(()=>materials.some(m=>m.name==='PALLET X' && m.description==='NEW CAT') && descriptions.includes('NEW CAT') && [...document.querySelectorAll('#f-material optgroup')].some(g=>g.label==='NEW CAT'));
  await ev(()=>toggleWorkOrderFlag(encodeURIComponent('PALLET X'), true)); await wait();
  R.flag = await ev(()=>__db.materials.find(m=>m.name==='PALLET X').requires_work_order===true);
  await ev(()=>{ document.getElementById('recipe-material-select').value='PALLET X'; renderRecipeEditor(); });
  await p.fill('#r-new-item-code','NAIL'); await p.fill('#r-new-qty','4'); await ev(()=>addRecipeComponent()); await wait();
  R.recipeAdded = await ev(()=>(recipes['PALLET X']||[]).length===1 && document.getElementById('recipe-editor-wrap').textContent.includes('NAIL'));
  await ev(()=>deleteRecipeComponent(recipes['PALLET X'][0].id)); await wait();
  R.recipeDeleted = await ev(()=>!(recipes['PALLET X']||[]).length && !__db.recipe_components.some(r=>r.material==='PALLET X'));
  await ev(()=>deleteMaterial(encodeURIComponent('GATE SKID'))); await wait();
  R.matDeleteCascade = await ev(()=>!recipes['GATE SKID'] && !materials.some(m=>m.name==='GATE SKID'));

  // CSV import
  await p.setInputFiles('#csv-file',{name:'x.csv',mimeType:'text/csv',buffer:Buffer.from('EMPLOYEES,DESCRIPTION,Date,MATERIAL,QTY\nJOSE,CRATING,"Dec 1, 2026",4\' NEW,5\n,,2026-12-02,unknown thing,2\nbad,,,,\n')});
  await p.waitForTimeout(300);
  R.csv = await p.textContent('#import-summary');
  R.csvSaved = await ev(()=>__db.entries.filter(e=>e.qty===5&&e.date==='2026-12-01'&&e.employees.length===0).length + __db.entries.filter(e=>e.material==='MISC'&&e.qty===2&&e.date==='2026-12-02').length);
  await p.setInputFiles('#csv-file',{name:'y.csv',mimeType:'text/csv',buffer:Buffer.from('Date,QTY,MATERIAL\n2026-12-03,11,4\' NEW\n')});
  await p.waitForTimeout(300);
  R.csvNoEmployeeColumn = await ev(()=>__db.entries.some(e=>e.qty===11&&e.date==='2026-12-03'&&e.material==="4' NEW"));

  // dashboard
  await ev(()=>switchTab('dashboard')); await wait();
  R.dash = await ev(()=>getFilteredEntries().length===entries.length && document.getElementById('totals-material').textContent.length>0 && document.getElementById('summary-cards').textContent.includes('Materials made'));
  // cut material vs skids: CRATING becomes skids on the Manage tab
  await ev(()=>switchTab('manage'));
  R.kindsListed = await ev(()=>document.getElementById('manage-kinds-wrap').querySelectorAll('select.kind-select').length===descriptions.length);
  await ev(()=>setDescriptionKind(encodeURIComponent('CRATING'),'skid')); await wait();
  R.kindSaved = await ev(()=>__db.descriptions.find(d=>d.name==='CRATING').kind==='skid' && descriptionKinds['CRATING']==='skid');
  await ev(()=>switchTab('entry'));
  R.recentCutOnly = await ev(()=>{ const t=document.getElementById('recent-entries-wrap').textContent; return !t.includes('CRATING') && t.includes("4' NEW"); });
  await p.click('#recent-kind-switch >> text=Skids'); await wait();
  R.recentSkidsOnly = await ev(()=>{ const t=document.getElementById('recent-entries-wrap').textContent; return t.includes('GATE SKID') && !t.includes("4' NEW") && document.getElementById('hero').textContent.includes('skid'); });
  await ev(()=>setEntryKind('cut'));
  await ev(()=>switchTab('dashboard')); await wait();
  R.dashCutExcludesSkids = await ev(()=>getFilteredEntries().every(e=>e.description!=='CRATING') && getFilteredEntries().length>0);
  await p.click('#page-actions >> text=Skids'); await wait();
  R.dashSkids = await ev(()=>{ const f=getFilteredEntries(); return f.length>0 && f.every(e=>e.description==='CRATING') && [...document.querySelectorAll('#d-description option')].map(o=>o.value).join()===',CRATING' && document.getElementById('summary-cards').textContent.includes('Total skids'); });
  // another device switches a description back -> this one follows live
  await ev(()=>__remote.update('descriptions','name','CRATING',{kind:'cut'})); await wait();
  R.kindLiveUpdate = await ev(()=>descriptionKinds['CRATING']==='cut' && getFilteredEntries().length===0);
  await ev(()=>setDashboardKind('cut'));
  R.signIns = await ev(()=>window.__signIns);
  R.errors=errs; console.log(JSON.stringify(R,null,1)); await b.close(); })();
