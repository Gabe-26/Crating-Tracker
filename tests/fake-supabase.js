(function(){
  const cp = v=>JSON.parse(JSON.stringify(v));
  const PK = {descriptions:'name',materials:'name',employees:'name',entries:'id',recipe_components:'id',work_orders:'id'};
  const db = {descriptions:[],materials:[],employees:[],entries:[],recipe_components:[],work_orders:[]};
  let seq = 0, rcSeq = 0, uuid = 0;
  const pre = window.__preload || {};
  Object.keys(pre).forEach(t=>db[t]=cp(pre[t]));
  if(pre.__seq) seq = pre.__seq;
  rcSeq = Math.max(0,...db.recipe_components.map(r=>r.id));
  const channels = [];
  window.__db = db; window.__failNext = 0; window.__fetchDelay = 0; window.__fetchCalls = 0;
  function emit(table, eventType, row, old){
    channels.forEach(ch=>ch.handlers.filter(h=>h.table===table).forEach(h=>setTimeout(()=>h.cb({eventType, new: row?cp(row):{}, old: old?{[PK[table]]: old[PK[table]]}:{}}), 5)));
  }
  const err = (code,message)=>({data:null,error:{code,message}});
  function defaults(t, r){
    r = cp(r);
    if(t==='entries'){ r.id = r.id || ('uuid-'+(++uuid)); r.created_at = r.created_at || new Date(Date.now()+uuid).toISOString(); r.description = r.description ?? ''; r.employees = r.employees ?? []; }
    if(t==='work_orders'){ r.id = r.id || ('uuid-'+(++uuid)); if(!r.ticket_no) r.ticket_no = String(++seq).padStart(6,'0');
      r.status = r.status || 'open'; r.employees = r.employees || []; r.components = r.components || []; r.due_date = r.due_date ?? null; r.close_date = r.close_date ?? null; r.closed_entry_id = r.closed_entry_id ?? null; r.description = r.description ?? ''; }
    if(t==='recipe_components'){ r.id = ++rcSeq; }
    if(t==='employees'){ r.created_at = new Date().toISOString(); }
    if(t==='materials'){ r.requires_work_order = !!r.requires_work_order; r.sort_order = r.sort_order||0; }
    if(t==='descriptions'){ r.sort_order = r.sort_order||0; r.kind = r.kind || 'cut'; }
    return r;
  }
  function fk(t, r){
    if(t==='materials' && !db.descriptions.some(d=>d.name===r.description)) return true;
    if(t==='recipe_components' && !db.materials.some(m=>m.name===r.material)) return true;
    return false;
  }
  function doInsert(t, rows, ignoreDup){
    const out=[];
    for(const raw of rows){
      const r = defaults(t, raw);
      if(db[t].some(x=>x[PK[t]]===r[PK[t]])){ if(ignoreDup) continue; return err('23505','duplicate key'); }
      if(fk(t,r)) return err('23503','foreign key');
      if(t==='entries' && !(r.qty>0)) return err('23514','check');
      out.push(r);
    }
    out.forEach(r=>{ db[t].push(r); emit(t,'INSERT',r); });
    return {data: cp(out), error: null};
  }
  window.__remote = { insert:(t,rows)=>doInsert(t,rows), update:(t,col,v,vals)=>{ db[t].filter(r=>r[col]===v).forEach(r=>{Object.assign(r,vals); emit(t,'UPDATE',r);}); },
    delete:(t,col,v)=>{ db[t].filter(r=>r[col]===v).forEach(r=>emit(t,'DELETE',null,r)); db[t]=db[t].filter(r=>r[col]!==v); window.__db=db; } };
  function builder(t){
    const st={op:'select', filters:[], range:null, ret:false};
    const b={
      select(){ if(st.op!=='select') st.ret=true; return b; },
      insert(rows){ st.op='insert'; st.rows=Array.isArray(rows)?rows:[rows]; return b; },
      upsert(rows,opts){ st.op=(opts&&opts.ignoreDuplicates)?'insert':'upsert'; st.rows=Array.isArray(rows)?rows:[rows]; st.ignore=opts&&opts.ignoreDuplicates; return b; },
      gte(c,v){ st.filters.push([c,v,'gte']); return b; },
      update(vals){ st.op='update'; st.vals=vals; return b; },
      delete(){ st.op='delete'; return b; },
      eq(c,v){ st.filters.push([c,v]); return b; },
      order(c){ st.order=c; return b; },
      range(a,z){ st.range=[a,z]; return b; },
      then(res,rej){ return exec().then(res,rej); }
    };
    const match = r=>st.filters.every(([c,v,op])=>op==='gte'? r[c]>=v : r[c]===v);
    async function exec(){
      if(st.op==='select'){ window.__fetchCalls++; if(window.__fetchDelay) await new Promise(r=>setTimeout(r,window.__fetchDelay)); }
      if(window.__failNext>0 && st.op!=='select'){ window.__failNext--; return err('NET','network down'); }
      if(st.op==='select'){
        let rows = db[t].filter(match);
        if(st.order) rows = rows.slice().sort((a,b)=> a[st.order]<b[st.order]?-1:a[st.order]>b[st.order]?1:0);
        if(st.range) rows = rows.slice(st.range[0], Math.min(st.range[1]+1, st.range[0]+1000));
        return {data: cp(rows), error:null};
      }
      if(st.op==='insert'){ const r = doInsert(t, st.rows, st.ignore); return st.ret||r.error ? r : {data:null,error:null}; }
      if(st.op==='upsert'){
        for(const raw of st.rows){ const i=db[t].findIndex(x=>x[PK[t]]===raw[PK[t]]); const r=defaults(t, i>-1?{...db[t][i],...raw}:raw);
          if(fk(t,r)) return err('23503','fk'); if(i>-1) db[t][i]=r; else db[t].push(r); }
        return {data:null,error:null};
      }
      if(st.op==='update'){
        const rows = db[t].filter(match);
        if(t==='materials' && st.vals.description && fk(t,{...rows[0],...st.vals})) return err('23503','fk');
        rows.forEach(r=>{ Object.assign(r, cp(st.vals)); emit(t,'UPDATE',r); });
        return {data: st.ret?cp(rows):null, error:null};
      }
      if(st.op==='delete'){
        const gone = db[t].filter(match);
        db[t] = db[t].filter(r=>!match(r));
        gone.forEach(r=>emit(t,'DELETE',null,r));
        if(t==='materials') gone.forEach(m=>{ const rc=db.recipe_components.filter(r=>r.material===m.name); db.recipe_components=db.recipe_components.filter(r=>r.material!==m.name); rc.forEach(r=>emit('recipe_components','DELETE',null,r)); });
        return {data:null,error:null};
      }
    }
    return b;
  }
  const rpcs = {
    close_work_order({p_id,p_qty,p_employees,p_due_date,p_close_date}){
      const wo = db.work_orders.find(w=>w.id===p_id);
      if(!wo) return err('P0001','This work order was deleted on another device.');
      if(wo.status!=='open') return err('P0001',`Work Order #${wo.ticket_no} was already closed on another device.`);
      const m = db.materials.find(x=>x.name===wo.item_code);
      const e = doInsert('entries',[{date:p_close_date,employees:p_employees,material:wo.item_code,description:(m&&m.description)||wo.description||'',qty:p_qty}]).data[0];
      Object.assign(wo,{status:'closed',qty:p_qty,employees:p_employees,due_date:p_due_date,close_date:p_close_date,closed_entry_id:e.id});
      emit('work_orders','UPDATE',wo);
      return {data:cp(wo),error:null};
    },
    merge_employee({p_source,p_target}){
      let n=0;
      db.entries.forEach(e=>{ if(e.employees.includes(p_source)){ e.employees = e.employees.includes(p_target)? e.employees.filter(x=>x!==p_source) : e.employees.map(x=>x===p_source?p_target:x); n++; emit('entries','UPDATE',e);} });
      if(!db.employees.some(x=>x.name===p_target)) doInsert('employees',[{name:p_target}]);
      const g = db.employees.filter(x=>x.name===p_source); db.employees=db.employees.filter(x=>x.name!==p_source); g.forEach(r=>emit('employees','DELETE',null,r));
      return {data:n,error:null};
    }
  };
  // Auth: one shop user whose password is window.__shopPassword (default "Crating2026"). The session
  // is kept in sessionStorage so it survives a page reload, like the real client's localStorage.
  const SHOP_PASSWORD = window.__shopPassword || 'Crating2026';
  let session = JSON.parse(sessionStorage.getItem('fakeSession') || 'null');
  if(!session && window.__initialSession) session = window.__initialSession;
  const saveSession = ()=>sessionStorage.setItem('fakeSession', JSON.stringify(session));
  const authListeners = [];
  const client = {
    from: builder,
    rpc: async (n,a)=>{ if(window.__failNext>0){ window.__failNext--; return err('NET','down'); } return rpcs[n](a); },
    auth: {
      getSession: async()=>({data:{session}}),
      signInWithPassword: async({email,password})=>{
        window.__signIns=(window.__signIns||0)+1;
        if(!email || password!==SHOP_PASSWORD) return {data:{session:null}, error:{status:400, message:'Invalid login credentials'}};
        session={user:{id:'shop', email, is_anonymous:false}}; saveSession(); return {data:{session},error:null};
      },
      signOut: async()=>{ window.__signOuts=(window.__signOuts||0)+1; session=null; saveSession(); authListeners.forEach(cb=>setTimeout(()=>cb('SIGNED_OUT', null),0)); return {error:null}; },
      onAuthStateChange: cb=>{ authListeners.push(cb); return {data:{subscription:{unsubscribe(){}}}}; }
    },
    channel(){ const ch={handlers:[], on(type,f,cb){ ch.handlers.push({table:f.table,cb}); return ch; }, subscribe(cb){ channels.push(ch); setTimeout(()=>cb(window.__noRealtime?'CHANNEL_ERROR':'SUBSCRIBED'),10); return ch; } }; return ch; }
  };
  window.supabase = { createClient: ()=>client };
  window.Chart = function(){ return {destroy(){}}; };
})();
