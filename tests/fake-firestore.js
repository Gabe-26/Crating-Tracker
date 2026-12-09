(function(){
  const docs = window.__fsDocs;
  const db = { collection(){ return { get: async()=>({ docs: Object.keys(docs).map(id=>({id, data:()=>JSON.parse(JSON.stringify(docs[id]))})) }) }; } };
  const fs = ()=>db;
  window.firebase = { initializeApp(){}, auth:()=>({signInAnonymously:async()=>({})}), firestore: fs };
})();
