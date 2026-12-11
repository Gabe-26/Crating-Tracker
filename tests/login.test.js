// Browser test: the shared shop login on the lock screen, against tests/fake-supabase.js.
// Usage: node tests/login.test.js
const { chromium } = require('playwright'); const fs=require('fs'); const path=require('path');
const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'); const fake=fs.readFileSync(__dirname+'/fake-supabase.js','utf8');
const preload={ descriptions:[{name:'MISC',sort_order:1}], employees:[{name:'JOSE'}] };
(async()=>{ const b=await chromium.launch(); const R={}; const errs=[];
  async function open(initialSession){
    const p=await b.newPage(); p.on('pageerror',e=>errs.push(e.message));
    await p.addInitScript(([pl,s])=>{ window.__preload=pl; window.__initialSession=s; }, [preload, initialSession]);
    await p.route('**/*', r=>{ const u=r.request().url();
      if(u.startsWith('http://app.test/')) return r.fulfill({contentType:'text/html',body:html});
      if(u.includes('supabase-js')) return r.fulfill({contentType:'text/javascript',body:fake});
      return r.fulfill({contentType:'text/javascript',body:''}); });
    await p.goto('http://app.test/'); await p.waitForTimeout(150); return p; }
  const visible = (p,sel)=>p.evaluate(s=>getComputedStyle(document.querySelector(s)).display!=='none', sel);

  // 1. No session: lock screen; wrong passcode refused; right passcode opens the app
  let p = await open(null);
  R.lockShown = await visible(p,'#lock-screen');
  R.passcodeNotInPage = !html.includes('Crating2026');
  await p.fill('#lock-passcode','wrong'); await p.click('text=Unlock'); await p.waitForTimeout(150);
  R.wrongRefused = (await visible(p,'#lock-screen')) && (await p.textContent('#lock-error'))==='Incorrect passcode.' && await visible(p,'#lock-error');
  await p.fill('#lock-passcode','Crating2026'); await p.keyboard.press('Enter');
  await p.waitForSelector('#app-shell',{state:'visible',timeout:5000});
  R.rightOpens = !(await visible(p,'#lock-screen')) && await p.evaluate(()=>descriptions.join()==='MISC');
  // 2. Reload: stays signed in, no passcode needed
  await p.reload(); await p.waitForSelector('#app-shell',{state:'visible',timeout:5000});
  R.rememberedAfterReload = !(await visible(p,'#lock-screen'));
  // 3. Signed out while open (e.g. passcode changed): back to the lock screen
  await p.evaluate(()=>sb.auth.signOut()); await p.waitForTimeout(400);
  R.signOutReturnsToLock = await visible(p,'#lock-screen');
  await p.close();

  // 4. Leftover anonymous sign-in from the old version: signed out, lock screen shown
  p = await open({user:{id:'anon', is_anonymous:true}});
  R.anonSignedOut = await p.evaluate(()=>window.__signOuts===1);
  R.anonGetsLock = await visible(p,'#lock-screen') && !(await visible(p,'#app-shell'));
  await p.close();

  R.errors = errs; console.log(JSON.stringify(R,null,1)); await b.close(); })();
