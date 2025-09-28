// Netlify Function – Asseco ERP demo API (in-memory)
const CORS = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Content-Type, Authorization, X-Roles, X-User" };

// --- DB (in-memory demo) ---
let DB = {
  so: [{ id:"SO-1001", customerId:"ACME", date:"2025-09-23", status:"Nowe", totalNet:12000, currency:"PLN", lines:[{sku:"A-100", qty:10, price:1200}] }],
  po: [{ id:"PO-2001", supplierId:"SteelWorks", eta:"2025-10-01", status:"Nowe", totalNet:4500, currency:"PLN", lines:[{sku:"A-100", qty:100, price:45}] }],
  mo: [{ id:"MO-3001", sku:"A-100", planQty:100, doneQty:40, line:"L1", due:"2025-10-05", status:"Plan" }],
  stock: [{ sku:"A-100", name:"Obudowa", qtyOnHand:180, qtyReserved:20, loc:"A1" }],
  invcSales:[{ id:"FVS-2025/001", counterpart:"Globex", date:"2025-09-23", amount:153750, currency:"PLN", status:"Wystawiona", lines:[{sku:"A-100", qty:10, price:12000}] }],
  invcPurch:[{ id:"FVP-2025/011", counterpart:"SteelWorks", date:"2025-09-21", amount:45123, currency:"PLN", status:"Do płatności", lines:[{sku:"A-100", qty:100, price:451.23}] }],
  mov:[{ id:"MM-001", docNo:"WZ/2025/0001", type:"WZ", sku:"A-100", qty:10, date:"2025-09-24", ref:"SO-1001" }],
  ncr:[{ id:"NCR-01", area:"Montaz", desc:"Rysa", status:"Otwarte" }],
  wo:[{ id:"WO-01", machine:"Wiertarka-1", type:"PM", due:"2025-10-02", status:"Zaplanowane" }],
  emp:[{ id:"E-01", name:"Jan Kowalski", dept:"PROD", role:"Operator", shift:"A" }],
  leads:[{ id:"L-01", customer:"Contoso", stage:"Prospect", value:50000, owner:"BD" }],
  files:{}
};
let AUDIT = [];

// --- CFG ---
let CFG = {
  payments:{ iban:"PL00 0000 0000 0000 0000 0000 0000", terms:"przelew 14 dni" },
  numbering:{ WZ:"WZ/{YYYY}/{####}", PZ:"PZ/{YYYY}/{####}", FVS:"FV/{YYYY}/{####}", FVP:"FVP/{YYYY}/{####}" }
};
CFG.branding = { company: "ASSECO ERP" };

let SEQ = { year: new Date().getFullYear(), wz:1, pz:1, fvs:1, fvp:1 };
function pad(n,w){ n=String(n); return n.length>=w? n : '0'.repeat(w-n.length)+n; }
function y(){ return (new Date()).getFullYear(); }
function nextNo(kind){
  if(SEQ.year!==y()){ SEQ={ year:y(), wz:1, pz:1, fvs:1, fvp:1 }; }
  const map={WZ:'wz',PZ:'pz',FVS:'fvs',FVP:'fvp'}; const seqKey=map[kind]||'wz';
  const n=SEQ[seqKey]++; const mask=(CFG.numbering&&CFG.numbering[kind])||`${kind}/{YYYY}/{####}`;
  return mask.replace('{YYYY}', String(SEQ.year)).replace('{####}', pad(n,4));
}

// --- Helpers ---
function json(status, data, extra={}){ return { statusCode: status, headers:{ "Content-Type":"application/json", ...CORS, ...extra }, body: JSON.stringify(data) }; }
function problem(status, title, detail=""){ return { statusCode: status, headers:{ "Content-Type":"application/problem+json", ...CORS }, body: JSON.stringify({ title, status, detail }) }; }
function list(a){ return json(200, a); }
function create(a, payload, prefix){
  const id = payload.id || `${prefix}-${1000 + a.length + 1}`;
  const obj = { id, ...payload }; a.push(obj); return json(201, obj);
}
function findById(arr, id){ return arr.findIndex(x => String(x.id)===String(id)); }
function updateItem(arr, id, patch){ const i=findById(arr,id); if(i<0) return null; arr[i] = { ...arr[i], ...patch }; return arr[i]; }
function deleteItem(arr, id){ const i=findById(arr,id); if(i<0) return false; arr.splice(i,1); return true; }

function parseRoles(event, context){
  try{
    if(context && context.clientContext && context.clientContext.user){
      const u = context.clientContext.user;
      const roles = (u.app_metadata&&u.app_metadata.roles) || (u.user_metadata&&u.user_metadata.roles) || [];
      if(Array.isArray(roles)&&roles.length) return roles;
    }
  }catch(_){}
  const xr = (event.headers && (event.headers['x-roles']||event.headers['X-Roles'])) || "";
  let roles = xr? xr.split(',').map(s=>s.trim()).filter(Boolean) : [];
  return roles.length? roles : ['Viewer'];
}
function hasRole(roles, allowed){ return roles.some(r=> allowed.includes(r) || r==='Admin'); }
function guard(event, allowed, context){
  const roles = parseRoles(event, context);
  if(!hasRole(roles, allowed)) return problem(403, "Forbidden", "Required role: "+allowed.join('|'));
  return null;
}
function actor(event, context){
  const roles = parseRoles(event, context);
  const user = (event.headers && (event.headers['x-user']||event.headers['X-User'])) || 'demo@local';
  return { user, roles };
}
function logAudit(event, payload){
  const { user, roles } = actor(event, this.context||{});
  AUDIT.push({ ts:new Date().toISOString(), user, roles, ...payload });
  if(AUDIT.length>1000) AUDIT.shift();
}
function diffObjects(before, after){
  const d={}; if(!before||!after) return d;
  const keys = Array.from(new Set(Object.keys(before).concat(Object.keys(after))));
  keys.forEach(k=>{ const a=before[k], b=after[k]; if(JSON.stringify(a)!==JSON.stringify(b)) d[k]={from:a,to:b}; });
  return d;
}
function simplePdf(text){
  const esc = s => s.replace(/\\/g,'\\\\').replace(/\\(/g,'\\(').replace(/\\)/g,'\\)');
  const body = `BT /F1 12 Tf 72 800 Td (${esc(text)}) Tj ET`;
  const header = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
`;
  const stream = `4 0 obj << /Length ${body.length} >> stream
${body}
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000010 00000 n 
0000000060 00000 n 
0000000114 00000 n 
0000000000 00000 n 
0000000000 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
0
%%EOF`;
  return Buffer.from(header+stream, 'utf8').toString('base64');
}

// EPC payload (simplified)
function epcPayload({iban, amount, name, remittance, currency='PLN'}){
  const amt = `${currency}${Number(amount||0).toFixed(2)}`;
  const nm  = (name||'').slice(0,70);
  const rem = (remittance||'').slice(0,140);
  return `BCD
001
1
SCT

${nm}
${iban}
${amt}
${rem}`;
}

// Handler
exports.handler = async (event, context) => {
  const method = event.httpMethod;
  const path = (event.path || "").replace(/^\\/\\.netlify\\/functions\\/api/, '').replace(/^\\/api/, '') || '/';
  if(method==='OPTIONS') return { statusCode:200, headers:{ ...CORS }, body:'' };

  // Health
  if(path === "/health" && method === "GET"){
    const ent = { so:DB.so.length, po:DB.po.length, mo:DB.mo.length, stock:DB.stock.length, invSales:DB.invcSales.length, invPurch:DB.invcPurch.length };
    return json(200, { ok:true, time:new Date().toISOString(), entities: ent });
  }

  // SALES
  if(path === "/sales/orders" && method === "GET"){ const g=guard(event, ["Sales","Viewer"], context); if(g) return g; return list(DB.so); }
  if(path === "/sales/orders" && method === "POST"){ const g=guard(event, ["Sales"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); return create(DB.so, payload, "SO"); }
  if(path.startsWith("/sales/orders/") && method === "PATCH"){ const g=guard(event, ["Sales"], context); if(g) return g; const id=path.split('/').pop(); const body=JSON.parse(event.body||"{}"); const before=DB.so[findById(DB.so,id)]; const u=updateItem(DB.so,id,body); if(u) logAudit(event,{entity:'SalesOrder',id,action:'update',before,after:u,diff:diffObjects(before,u)}); return u? json(200,u) : problem(404,'Not Found'); }
  if(path.startsWith("/sales/orders/") && method === "DELETE"){ const g=guard(event, ["Sales"], context); if(g) return g; const id=path.split('/').pop(); const before=DB.so[findById(DB.so,id)]; const ok=deleteItem(DB.so,id); if(ok) logAudit(event,{entity:'SalesOrder',id,action:'delete',before,after:null}); return ok? {statusCode:204,headers:CORS,body:''} : problem(404,'Not Found'); }

  // PURCHASES
  if(path === "/purchases/orders" && method === "GET"){ const g=guard(event, ["Planner","Warehouse","Viewer"], context); if(g) return g; return list(DB.po); }
  if(path === "/purchases/orders" && method === "POST"){ const g=guard(event, ["Planner","Warehouse"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); return create(DB.po, payload, "PO"); }
  if(path.startsWith("/purchases/orders/") && method === "PATCH"){ const g=guard(event, ["Planner","Warehouse"], context); if(g) return g; const id=path.split('/').pop(); const body=JSON.parse(event.body||"{}"); const before=DB.po[findById(DB.po,id)]; const u=updateItem(DB.po,id,body); if(u) logAudit(event,{entity:'PurchaseOrder',id,action:'update',before,after:u,diff:diffObjects(before,u)}); return u? json(200,u) : problem(404,'Not Found'); }
  if(path.startsWith("/purchases/orders/") && method === "DELETE"){ const g=guard(event, ["Planner","Warehouse"], context); if(g) return g; const id=path.split('/').pop(); const before=DB.po[findById(DB.po,id)]; const ok=deleteItem(DB.po,id); if(ok) logAudit(event,{entity:'PurchaseOrder',id,action:'delete',before,after:null}); return ok? {statusCode:204,headers:CORS,body:''} : problem(404,'Not Found'); }

  // PRODUCTION MO
  if(path === "/production/mo" && method === "GET"){ const g=guard(event, ["Production","Planner","Viewer"], context); if(g) return g; return list(DB.mo); }
  if(path === "/production/mo" && method === "POST"){ const g=guard(event, ["Production","Planner"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); return create(DB.mo, payload, "MO"); }
  if(path.startsWith("/production/mo/") && method === "PATCH"){ const g=guard(event, ["Production","Planner"], context); if(g) return g; const id=path.split('/').pop(); const body=JSON.parse(event.body||"{}"); const before=DB.mo[findById(DB.mo,id)]; const u=updateItem(DB.mo,id,body); if(u) logAudit(event,{entity:'MO',id,action:'update',before,after:u,diff:diffObjects(before,u)}); return u? json(200,u) : problem(404,'Not Found'); }
  if(path.startsWith("/production/mo/") && method === "DELETE"){ const g=guard(event, ["Production","Planner"], context); if(g) return g; const id=path.split('/').pop(); const before=DB.mo[findById(DB.mo,id)]; const ok=deleteItem(DB.mo,id); if(ok) logAudit(event,{entity:'MO',id,action:'delete',before,after:null}); return ok? {statusCode:204,headers:CORS,body:''} : problem(404,'Not Found'); }

  // INVENTORY
  if(path === "/inventory" && method === "GET"){ const g=guard(event, ["Warehouse","Planner","Viewer"], context); if(g) return g; return list(DB.stock); }
  if(path === "/inventory/movements" && method === "GET"){ const g=guard(event, ["Warehouse","Planner","Viewer"], context); if(g) return g; return list(DB.mov); }
  if(path === "/inventory/movements" && method === "POST"){ const g=guard(event, ["Warehouse"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); payload.docNo = payload.docNo || nextNo(payload.type==='WZ'?'WZ':'PZ'); return create(DB.mov, payload, "MM"); }

  // MRP
  if(path === "/mrp/run" && method === "POST"){ const g=guard(event, ["Planner"], context); if(g) return g; const res = DB.stock.filter(s=> (s.qtyOnHand - (s.qtyReserved||0))<50).map((s,i)=>({ type:'Zakup', refId:`PO-SUG-${i+1}`, sku:s.sku, qty:100, due: new Date(Date.now()+3*86400000).toISOString().slice(0,10), source:'MRP' })); return json(200,res); }

  // QUALITY / MAINT
  if(path === "/quality/ncr" && method === "GET"){ const g=guard(event, ["QA","Viewer"], context); if(g) return g; return list(DB.ncr); }
  if(path === "/quality/ncr" && method === "POST"){ const g=guard(event, ["QA"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); return create(DB.ncr, payload, "NCR"); }
  if(path.startsWith("/quality/ncr/") && method === "PATCH"){ const g=guard(event, ["QA"], context); if(g) return g; const id=path.split('/').pop(); const body=JSON.parse(event.body||"{}"); const before=DB.ncr[findById(DB.ncr,id)]; const u=updateItem(DB.ncr,id,body); if(u) logAudit(event,{entity:'NCR',id,action:'update',before,after:u}); return u? json(200,u) : problem(404,'Not Found'); }
  if(path.startsWith("/quality/ncr/") && method === "DELETE"){ const g=guard(event, ["QA"], context); if(g) return g; const id=path.split('/').pop(); const ok=deleteItem(DB.ncr,id); return ok? {statusCode:204,headers:CORS,body:''} : problem(404,'Not Found'); }

  if(path === "/maintenance/wo" && method === "GET"){ const g=guard(event, ["Maintenance","Viewer"], context); if(g) return g; return list(DB.wo); }
  if(path === "/maintenance/wo" && method === "POST"){ const g=guard(event, ["Maintenance"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); return create(DB.wo, payload, "WO"); }

  // FINANCE
  if(path === "/finance/invoices/sales" && method === "GET"){ const g=guard(event, ["Finance","Viewer"], context); if(g) return g; return list(DB.invcSales); }
  if(path === "/finance/invoices/sales" && method === "POST"){ const g=guard(event, ["Finance"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); payload.docNo = payload.docNo || nextNo('FVS'); return create(DB.invcSales, payload, "FVS"); }
  if(path.startsWith("/finance/invoices/sales/") && method === "PATCH"){ const g=guard(event, ["Finance"], context); if(g) return g; const id=path.split('/').pop(); const body=JSON.parse(event.body||"{}"); const before=DB.invcSales[findById(DB.invcSales,id)]; const u=updateItem(DB.invcSales,id,body); if(u) logAudit(event,{entity:'InvoiceSales',id,action:'update',before,after:u}); return u? json(200,u) : problem(404,'Not Found'); }
  if(path.startsWith("/finance/invoices/sales/") && method === "DELETE"){ const g=guard(event, ["Finance"], context); if(g) return g; const id=path.split('/').pop(); const ok=deleteItem(DB.invcSales,id); return ok? {statusCode:204,headers:CORS,body:''} : problem(404,'Not Found'); }

  if(path === "/finance/invoices/purchases" && method === "GET"){ const g=guard(event, ["Finance","Viewer"], context); if(g) return g; return list(DB.invcPurch); }
  if(path === "/finance/invoices/purchases" && method === "POST"){ const g=guard(event, ["Finance"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); payload.docNo = payload.docNo || nextNo('FVP'); return create(DB.invcPurch, payload, "FVP"); }

  // HR / CRM
  if(path === "/hr/employees" && method === "GET"){ const g=guard(event, ["HR","Viewer"], context); if(g) return g; return list(DB.emp); }
  if(path === "/hr/employees" && method === "POST"){ const g=guard(event, ["HR"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); return create(DB.emp, payload, "E"); }

  if(path === "/crm/leads" && method === "GET"){ const g=guard(event, ["Sales","Viewer"], context); if(g) return g; return list(DB.leads); }
  if(path === "/crm/leads" && method === "POST"){ const g=guard(event, ["Sales"], context); if(g) return g; const payload=JSON.parse(event.body||"{}"); return create(DB.leads, payload, "L"); }

  // AUDIT
  if(path === "/audit" && method === "GET"){ const g=guard(event, ["Admin","Viewer"], context); if(g) return g; return json(200, AUDIT.slice(-200).reverse()); }

  // CONFIG
  if(path === "/config/payments" && method === "GET"){ const g=guard(event, ["Admin","Finance","Viewer"], context); if(g) return g; return json(200, CFG.payments); }
  if(path === "/config/payments" && method === "POST"){ const g=guard(event, ["Admin","Finance"], context); if(g) return g; const body=JSON.parse(event.body||"{}"); CFG.payments={...CFG.payments,...body}; return json(200, CFG.payments); }

  // FILES (demo base64)
  if(path === "/files" && method === "POST"){
    const payload = event.isBase64Encoded ? event.body : Buffer.from(event.body||'', 'utf8').toString('base64');
    const id = 'F-'+Math.random().toString(36).slice(2,8);
    DB.files[id] = { id, name:'file.bin', type:'application/octet-stream', dataB64:payload, ts:new Date().toISOString() };
    return json(201, { id, url:`/api/files/${id}` }, { Location:`/api/files/${id}` });
  }
  if(path.startsWith("/files/") && method === "GET"){
    const id = path.split('/').pop(); const f = DB.files[id]; if(!f) return problem(404,'Not Found');
    return { statusCode:200, headers:{ "Content-Type": f.type, "Content-Disposition": `inline; filename="${f.name}"`, ...CORS }, body:f.dataB64, isBase64Encoded:true };
  }

  // DOCUMENTS (PDF simple)
  if(path.startsWith("/documents/invoice/") && method === "GET"){
    const id = decodeURIComponent(path.split('/').pop());
    const inv = DB.invcSales.concat(DB.invcPurch).find(x=>x.id===id);
    if(!inv) return problem(404,'Not Found');
    const iban = (CFG.payments&&CFG.payments.iban)||'';
    const text = `Faktura: ${inv.id}\\nNr: ${inv.docNo||''}\\nKontrahent: ${inv.counterpart}\\nData: ${inv.date}\\nKwota: ${inv.amount} ${inv.currency}\\nStatus: ${inv.status}\\nIBAN: ${iban}`;
    const b64 = simplePdf(text);
    return { statusCode:200, headers:{ "Content-Type":"application/pdf", "Content-Disposition": `inline; filename="${id}.pdf"`, ...CORS }, body:b64, isBase64Encoded:true };
  }
  if(path.startsWith("/documents/movement/") && method === "GET"){
    const id = decodeURIComponent(path.split('/').pop());
    const mm = DB.mov.find(x=>x.id===id);
    if(!mm) return problem(404,'Not Found');
    const text = `Dokument: ${mm.id}\\nNr: ${mm.docNo||''}\\nTyp: ${mm.type}\\nSKU: ${mm.sku}\\nIlość: ${mm.qty}\\nData: ${mm.date}\\nRef: ${mm.ref||''}`;
    const b64 = simplePdf(text);
    return { statusCode:200, headers:{ "Content-Type":"application/pdf", "Content-Disposition": `inline; filename="${id}.pdf"`, ...CORS }, body:b64, isBase64Encoded:true };
  }
  if(path.startsWith("/documents/mo/") && method === "GET"){
    const id = decodeURIComponent(path.split('/').pop());
    const mo = DB.mo.find(x=>x.id===id);
    if(!mo) return problem(404,'Not Found');
    const text = `Zlecenie: ${mo.id}\\nSKU: ${mo.sku}\\nPlan: ${mo.planQty}\\nWykonano: ${mo.doneQty}\\nLinia: ${mo.line||''}\\nTermin: ${mo.due||''}\\nStatus: ${mo.status}`;
    const b64 = simplePdf(text);
    return { statusCode:200, headers:{ "Content-Type":"application/pdf", "Content-Disposition": `inline; filename="${id}.pdf"`, ...CORS }, body:b64, isBase64Encoded:true };
  }

  return problem(404, "Not Found", path);
};