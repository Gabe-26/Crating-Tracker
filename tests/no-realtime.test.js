// Browser test: runs the page in headless Chromium (Playwright) against tests/fake-supabase.js.
// Usage: node tests/no-realtime.test.js
const { chromium } = require('playwright'); const fs=require('fs');
const path=require('path'); const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'); const fake=fs.readFileSync(__dirname+'/fake-supabase.js','utf8');
(async()=>{ const b=await chromium.launch(); const p=await b.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.addInitScript(()=>{ window.__noRealtime=true; window.__preload={descriptions:[{name:'MISC',sort_order:1}],employees:[{name:'JOSE'}]}; });
  await p.route('**/*', r=>{ const u=r.request().url();
    if(u.startsWith('http://app.test/')) return r.fulfill({contentType:'text/html',body:html});
    if(u.includes('supabase-js')) return r.fulfill({contentType:'text/javascript',body:fake});
    return r.fulfill({contentType:'text/javascript',body:''}); });
  await p.goto('http://app.test/'); await p.fill('#lock-passcode','Crating2026'); await p.click('text=Unlock');
  const t0=Date.now(); await p.waitForSelector('#app-shell',{state:'visible',timeout:15000});
  console.log(JSON.stringify({openedAfterMs: Date.now()-t0, toast: await p.textContent('#toast'), errs})); await b.close(); })();
