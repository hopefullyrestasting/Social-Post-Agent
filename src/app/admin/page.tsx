"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import IDMark from "@/components/idesign/id-mark";
import { MessageDialog, ThemePicker } from "@/components/admin/dialogs";
import { adminTheme, avatarTint, initials } from "@/components/admin/theme";
import { IDESIGN_STUDIO_CONFIG } from "@/lib/al-rahma/brand-core";

type Tenant = { id:string; label:string|null; status:string; expires_at:number|null; brand_locked:number; locked_brand_name:string|null; locked_industry:string|null; theme_id:string|null; total_products:number; generated_products:number; generation:{state:"running"|"cooldown"|"idle";inFlightUntil:number|null;lastGenerationAt:number|null;retryAfterSeconds:number;stuck:boolean}; subscription_start:number|null; renews_at:number|null; last_amount_cents:number|null; last_currency:string|null; };
type Health = { tenants:{total:number;active:number;revoked:number;expired:number};products:{total:number;generated:number;remaining:number} };
type TenantsResponse = { tenants:Tenant[] };
type IssuedTenant = { id:string; access_key:string; label:string|null; expires_at:number; plan:string; quota_total:number; locale:string; };
const STUDIO_URL = IDESIGN_STUDIO_CONFIG.dashboardUrl;
const clock = (seconds:number|null)=>seconds?new Date(seconds*1000).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}):"";
const ago = (seconds:number|null)=>{if(!seconds)return "never";const mins=Math.max(0,Math.round((Date.now()/1000-seconds)/60));if(mins<1)return "just now";if(mins<60)return mins+" min ago";const hours=Math.round(mins/60);if(hours<24)return hours+" h ago";return Math.round(hours/24)+" d ago";};
const ADMIN_KEY_STORAGE = "social-post-agent-admin-key";
const REMEMBER_KEY_STORAGE = "social-post-agent-remember-admin-key";

export default function AdminPage() {
 const [key,setKey]=useState(""); const [health,setHealth]=useState<Health|null>(null); const [tenants,setTenants]=useState<Tenant[]>([]); const [query,setQuery]=useState(""); const [status,setStatus]=useState(""); const [error,setError]=useState("");
 const [clientLabel,setClientLabel]=useState(""); const [clientEmail,setClientEmail]=useState(""); const [plan,setPlan]=useState("annual"); const [expiresInDays,setExpiresInDays]=useState(365); const [quotaTotal,setQuotaTotal]=useState(0); const [locale,setLocale]=useState("en");
 const [generating,setGenerating]=useState(false); const [issued,setIssued]=useState<IssuedTenant|null>(null); const [copied,setCopied]=useState(false);
 const [showKey,setShowKey]=useState(false); const [rememberKey,setRememberKey]=useState(false);
 const [expandedIds,setExpandedIds]=useState<Set<string>>(()=>new Set()); const [messageTenant,setMessageTenant]=useState<Tenant|null>(null); const [themeTenantId,setThemeTenantId]=useState<string|null>(null);
 const customersRef=useRef<HTMLElement|null>(null);
 const headers=useMemo(()=>({"X-Admin-Key":key}),[key]);
 const load=useCallback(async()=>{ if(!key.trim()){setHealth(null);setTenants([]);setError("");return;} setError(""); try { const [h,t]=await Promise.all([fetch("/api/admin/health",{headers}),fetch("/api/admin/tenants?limit=50&q="+encodeURIComponent(query)+"&status="+encodeURIComponent(status),{headers})]); const rejected=[h,t].find(response=>!response.ok);if(rejected){if(rejected.status===401||rejected.status===403)throw new Error("Admin key rejected. Check the key and try again.");if(rejected.status===503)throw new Error("Admin access is not configured on the server. Set ADMIN_API_KEY in Cloudflare Pages.");throw new Error("Admin data could not be loaded. Try again.");}setHealth((await h.json()) as Health);setTenants(((await t.json()) as TenantsResponse).tenants); } catch(e){setError(e instanceof Error?e.message:"Unable to load admin data.");} },[key,headers,query,status]);
 useEffect(()=>{queueMicrotask(()=>{try{if(localStorage.getItem(REMEMBER_KEY_STORAGE)==="true"){setRememberKey(true);setKey(localStorage.getItem(ADMIN_KEY_STORAGE)??"");}}catch{setError("Browser storage is unavailable. You can still enter the admin key for this session.");}});},[]);
 useEffect(()=>{queueMicrotask(()=>{void load();});},[load]);
 const updateKey=(value:string)=>{setKey(value);setError("");try{if(rememberKey&&value.trim())localStorage.setItem(ADMIN_KEY_STORAGE,value.trim());else localStorage.removeItem(ADMIN_KEY_STORAGE);}catch{setError("Could not update browser storage. The key remains available for this session.");}};
 const toggleRemember=(enabled:boolean)=>{setRememberKey(enabled);try{if(enabled){localStorage.setItem(REMEMBER_KEY_STORAGE,"true");if(key.trim())localStorage.setItem(ADMIN_KEY_STORAGE,key.trim());}else{localStorage.removeItem(REMEMBER_KEY_STORAGE);localStorage.removeItem(ADMIN_KEY_STORAGE);}}catch{setRememberKey(false);setError("Could not access browser storage. The key will not be remembered.");}};
 const lockAndClearKey=()=>{setKey("");setRememberKey(false);setShowKey(false);setHealth(null);setTenants([]);setIssued(null);setError("");try{localStorage.removeItem(ADMIN_KEY_STORAGE);localStorage.removeItem(REMEMBER_KEY_STORAGE);}catch{setError("The key was cleared for this session, but browser storage could not be cleared.");}};
 const [actionStatus,setActionStatus]=useState(""); const [busyId,setBusyId]=useState("");
 const action=async(tenantId:string,action:string,statusOverride?:string,confirmText?:string|null,payload?:{message?:string;themeId?:string|null})=>{ const confirmation=confirmText??(action==="reset_brand_lock"?"Reset this client's brand lock? The activation key will remain valid and the client will be able to choose and lock a brand again.":"Confirm support action: "+action+"?"); if(confirmText!==null&&!confirm(confirmation)) return false; setError("");setActionStatus("");setBusyId(tenantId); const response=await fetch("/api/admin/support",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({tenantId,action,...(statusOverride?{status:statusOverride}:{}),...payload})}); let result:{success?:boolean;error?:string}|null=null;try{result=await response.json() as {success?:boolean;error?:string};}catch{} if(!response.ok||!result?.success){setBusyId("");setError(result?.error||"Support action failed.");return false;} setActionStatus(action==="reset_brand_lock"?"Brand lock reset. The activation key remains valid and can re-lock to a brand.":action==="send_notice"?"Message sent.":action==="set_theme"?"Theme updated.":statusOverride==="revoked"?"Customer suspended. Access stops on their next request.":statusOverride==="active"?"Customer activated. Access is restored immediately.":"Support action completed."); setBusyId(""); void load(); return true; };
 const toggleExpanded=(tenantId:string)=>setExpandedIds(current=>{const next=new Set(current);if(next.has(tenantId))next.delete(tenantId);else next.add(tenantId);return next;});
 const allExpanded=tenants.length>0&&tenants.every(tenant=>expandedIds.has(tenant.id));
 const toggleAll=()=>setExpandedIds(allExpanded?new Set():new Set(tenants.map(tenant=>tenant.id)));
 const toggleStatus=(value:string)=>setStatus(current=>current===value?"":value);
 const scrollToCustomers=()=>customersRef.current?.scrollIntoView({behavior:"smooth",block:"start"});
 const generate=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();setError("");setIssued(null);setCopied(false);setGenerating(true);try{const response=await fetch("/api/admin/provision",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({label:clientLabel,client_email:clientEmail,plan,expires_in_days:expiresInDays,quota_total:quotaTotal,locale})});const result=await response.json() as {success?:boolean;error?:string;issued?:IssuedTenant[]};if(!response.ok||!result.success||!result.issued?.[0])throw new Error(result.error||"Unable to generate client key.");setIssued(result.issued[0]);void load();}catch(caught){setError(caught instanceof Error?caught.message:"Unable to generate client key.");}finally{setGenerating(false);}};
 const copyKey=async(includeLink=false)=>{if(!issued)return;try{await navigator.clipboard.writeText(includeLink?`${issued.access_key}\n${STUDIO_URL}`:issued.access_key);setCopied(true);setError("");}catch{setError("Could not copy to clipboard. Select and copy the key manually.");}};
 const statusBanner=error?{message:error,background:"#fef2f2",color:"#991b1b",border:"#fecaca"}:!key.trim()?{message:"Enter your admin key to unlock tenant management and key generation.",background:"#eff6ff",color:"#1e40af",border:"#bfdbfe"}:null;
 return <main dir="ltr" style={{minHeight:"100vh",background:"#fff",color:"#102a5c",fontFamily:"Arial, sans-serif",padding:24}}>
  <header style={{display:"flex",justifyContent:"space-between",alignItems:"center",borderBottom:"2px solid #2563EB",paddingBottom:18}}>
   <div><IDMark size={30} small /><span style={{marginLeft:10,fontWeight:700}}>Owner Admin & Support</span><small style={{display:"block",color:"#2563EB"}}>{IDESIGN_STUDIO_CONFIG.websiteLabel} · {IDESIGN_STUDIO_CONFIG.email} · {IDESIGN_STUDIO_CONFIG.phoneLabel}</small></div>
   <div style={{display:"grid",gap:8}}>
    <label>Admin key <span style={{display:"inline-flex",marginLeft:8}}><input type={showKey?"text":"password"} autoComplete="off" value={key} onChange={e=>updateKey(e.target.value)} placeholder="Enter your Cloudflare admin key" style={{padding:8,border:"1px solid #2563EB"}} /><button type="button" onClick={()=>setShowKey(value=>!value)} aria-label={showKey?"Hide admin key":"Show admin key"} style={{padding:"0 10px",border:"1px solid #2563EB"}}>{showKey?"Hide":"Show"}</button></span></label>
    <div style={{display:"flex",gap:14,alignItems:"center",flexWrap:"wrap"}}>
     <label style={{fontSize:13}}><input type="checkbox" checked={rememberKey} onChange={e=>toggleRemember(e.target.checked)} /> Remember in this browser</label>
     <button type="button" onClick={lockAndClearKey} style={{padding:"6px 10px",border:"1px solid #94a3b8",borderRadius:6}}>Lock / Clear Key</button>
    </div>
   </div>
  </header>
  {statusBanner&&<p role="status" aria-live="polite" style={{padding:12,border:`1px solid ${statusBanner.border}`,borderRadius:8,background:statusBanner.background,color:statusBanner.color}}>{statusBanner.message}</p>}
  {actionStatus&&<p role="status" aria-live="polite" style={{padding:12,border:"1px solid #86efac",borderRadius:8,background:"#f0fdf4",color:"#166534"}}>{actionStatus}</p>}
  <section style={{maxWidth:900,margin:"24px 0",padding:20,border:"1px solid #bfdbfe",borderRadius:12}}>
   <h2 style={{margin:"0 0 16px",fontSize:20,fontWeight:700}}>Generate Client Key</h2>
   <form onSubmit={generate} style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:12}}>
    <label>Client / label<input required maxLength={120} value={clientLabel} onChange={e=>setClientLabel(e.target.value)} style={{display:"block",width:"100%",padding:8,border:"1px solid #bfdbfe"}} /></label>
    <label>Client email<input type="email" maxLength={254} value={clientEmail} onChange={e=>setClientEmail(e.target.value)} style={{display:"block",width:"100%",padding:8,border:"1px solid #bfdbfe"}} /></label>
    <label>Plan<input required maxLength={40} pattern="[A-Za-z0-9_-]+" value={plan} onChange={e=>setPlan(e.target.value)} style={{display:"block",width:"100%",padding:8,border:"1px solid #bfdbfe"}} /></label>
    <label>Expires in days<input type="number" min={1} max={3650} required value={expiresInDays} onChange={e=>setExpiresInDays(Number(e.target.value))} style={{display:"block",width:"100%",padding:8,border:"1px solid #bfdbfe"}} /></label>
    <label>Quota (0 = unlimited)<input type="number" min={0} max={1000000000} required value={quotaTotal} onChange={e=>setQuotaTotal(Number(e.target.value))} style={{display:"block",width:"100%",padding:8,border:"1px solid #bfdbfe"}} /></label>
    <label>Default locale<select value={locale} onChange={e=>setLocale(e.target.value)} style={{display:"block",width:"100%",padding:8,border:"1px solid #bfdbfe"}}><option value="en">English (LTR)</option><option value="ar">العربية (RTL)</option></select></label>
    <button type="submit" disabled={generating||!key.trim()||!!error} style={{alignSelf:"end",padding:"10px 16px",borderRadius:8,background:"#1D4ED8",color:"#fff",fontWeight:700,opacity:generating||!key.trim()||!!error?0.6:1}}>{generating?"Generating…":"Generate Client Key"}</button>
   </form>
   {issued&&<div role="status" aria-live="polite" style={{marginTop:18,padding:18,border:"2px solid #16a34a",borderRadius:10,background:"#f0fdf4"}}>
    <strong style={{fontSize:18}}>Client key created — copy it now.</strong>
    <p style={{margin:"8px 0",fontSize:16,fontWeight:700}}>{issued.label||"Client"}</p>
    <p style={{margin:"8px 0"}}>Plan: {issued.plan} · Quota: {issued.quota_total===0?"Unlimited":issued.quota_total} · Locale: {issued.locale.toUpperCase()}</p>
    <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
     <code style={{overflowWrap:"anywhere",padding:12,fontSize:16,fontWeight:700,background:"#fff",border:"1px solid #86efac"}}>{issued.access_key}</code>
     <button type="button" onClick={()=>void copyKey()} style={{padding:"10px 14px",border:"1px solid #16a34a",borderRadius:6,fontWeight:700}}>{copied?"Copied":"Copy Key"}</button>
     <button type="button" onClick={()=>void copyKey(true)} style={{padding:"10px 14px",border:"1px solid #16a34a",borderRadius:6,fontWeight:700}}>Copy Key + Link</button>
    </div>
    <p style={{marginBottom:0,fontWeight:600}}>Studio: <a href={STUDIO_URL} target="_blank" rel="noreferrer" style={{color:"#1D4ED8",textDecoration:"underline"}}>{STUDIO_URL}</a></p>
   </div>}
  </section>
  {health && <section aria-label="Customer summary" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:10,margin:"24px 0"}}>{[
   {label:"Active tenants",value:health.tenants.active,filter:"active"},
   {label:"Expired / revoked",value:health.tenants.expired+health.tenants.revoked,filter:"revoked"},
   {label:"Products",value:health.products.total},
   {label:"Generated",value:health.products.generated},
   {label:"Remaining",value:health.products.remaining}
  ].map(tile=><button type="button" key={tile.label} onClick={()=>tile.filter?toggleStatus(tile.filter):scrollToCustomers()} aria-pressed={tile.filter?status===tile.filter:undefined} style={{textAlign:"left",border:"1px solid "+(tile.filter&&status===tile.filter?"#1D4ED8":"#bfdbfe"),boxShadow:tile.filter&&status===tile.filter?"0 0 0 2px #dbeafe":"none",borderRadius:10,padding:14,minWidth:0,background:"#fff",color:"#102a5c",cursor:"pointer"}}><small>{tile.label}</small><strong style={{display:"block",fontSize:25,color:"#1D4ED8"}}>{tile.value}</strong></button>)}</section>}
  <section ref={customersRef} style={{scrollMarginTop:16}}>
   <div style={{display:"flex",gap:8,marginBottom:14,alignItems:"center",flexWrap:"wrap"}}>
    <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search label, brand or industry" style={{flex:"1 1 220px",minWidth:0,padding:"9px 11px",border:"1px solid #bfdbfe",borderRadius:8}} />
    <button type="button" onClick={()=>void load()} style={{padding:"9px 13px",border:"1px solid #bfdbfe",borderRadius:8,background:"#fff"}}>Search</button>
    <div role="group" aria-label="Filter customers by status" style={{display:"flex",gap:4,padding:3,border:"1px solid #dbeafe",borderRadius:9,background:"#f8fafc"}}>
     {[{label:"All",value:""},{label:"Active",value:"active"},{label:"Revoked",value:"revoked"}].map(option=><button type="button" key={option.value||"all"} aria-pressed={status===option.value} onClick={()=>setStatus(option.value)} style={{padding:"6px 10px",border:0,borderRadius:6,background:status===option.value?"#1D4ED8":"transparent",color:status===option.value?"#fff":"#475569",fontWeight:status===option.value?700:500}}>{option.label}</button>)}
    </div>
    <button type="button" onClick={toggleAll} style={{padding:"7px 4px",border:0,background:"transparent",color:"#1D4ED8",fontSize:13,textDecoration:"underline",whiteSpace:"nowrap"}}>{allExpanded?"Collapse all":"Expand all"}</button>
   </div>
  </section>
  <section aria-label="Customers" style={{display:"grid",gap:10}}>
   {tenants.map(t=>{const expanded=expandedIds.has(t.id);const customerName=t.locked_brand_name||t.label||"Untitled";const tint=avatarTint(t.id);const theme=adminTheme(t.theme_id);const generation=t.generation;const generationLabel=generation.stuck?"Stuck":generation.state==="running"?"Generating":generation.state==="cooldown"?"Cooling down":"Idle";return <article key={t.id} style={{border:"1px solid #dbeafe",borderRadius:12,background:"#fff",boxShadow:"0 1px 3px rgba(16,42,92,.06)"}}>
    <div style={{display:"flex",alignItems:"center",gap:10,padding:"12px 14px"}}>
     <span aria-hidden="true" style={{display:"grid",placeItems:"center",width:38,height:38,flex:"0 0 38px",borderRadius:"50%",background:tint.background,color:tint.color,fontSize:13,fontWeight:700}}>{initials(customerName,t.label||"")}</span>
     <div style={{minWidth:0,flex:1}}><strong dir="auto" style={{display:"block",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",fontSize:14}}>{customerName}</strong>{t.label&&t.locked_brand_name&&t.label!==t.locked_brand_name?<small dir="auto" style={{display:"block",color:"#64748b",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{t.label}</small>:null}</div>
     <span style={{padding:"4px 9px",borderRadius:999,fontSize:11,fontWeight:700,border:"1px solid "+(t.status==="active"?"#86efac":"#fca5a5"),background:t.status==="active"?"#f0fdf4":"#fef2f2",color:t.status==="active"?"#166534":"#991b1b",whiteSpace:"nowrap"}}>{t.status==="active"?"Active":"Suspended"}</span>
     <button type="button" aria-expanded={expanded} aria-label={(expanded?"Collapse":"Expand")+" details for "+customerName} onClick={()=>toggleExpanded(t.id)} style={{display:"grid",placeItems:"center",width:32,height:32,flex:"0 0 32px",border:"1px solid #dbeafe",borderRadius:8,background:"#fff",color:"#1D4ED8",fontSize:18,lineHeight:1}}>{expanded?"⌃":"⌄"}</button>
    </div>
    {expanded&&<div style={{borderTop:"1px solid #eaf0fb",padding:"14px"}}>
     <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(135px,1fr))",gap:12}}>
      <div><small style={{display:"block",color:"#64748b"}}>Brand</small><span dir="auto">{t.locked_brand_name||"Not locked"}</span>{t.locked_industry?<small dir="auto" style={{display:"block",color:"#64748b"}}>{t.locked_industry}</small>:null}</div>
      <div><small style={{display:"block",color:"#64748b"}}>Renewal</small><span>{t.renews_at?new Date(t.renews_at*1000).toLocaleDateString():"—"}</span></div>
      <div><small style={{display:"block",color:"#64748b"}}>Amount paid</small><span style={{color:"#166534",fontWeight:600}}>{t.last_amount_cents!==null?(t.last_currency||"USD")+" "+(t.last_amount_cents/100).toFixed(2):"—"}</span></div>
      <div><small style={{display:"block",color:"#64748b"}}>Started</small><span>{t.subscription_start?new Date(t.subscription_start*1000).toLocaleDateString():"—"}</span></div>
      <div><small style={{display:"block",color:"#64748b"}}>Products</small><span>{t.generated_products}/{t.total_products} generated</span></div>
      <div><small style={{display:"block",color:"#64748b"}}>Generation</small><span>{generationLabel}{generation.state==="running"&&generation.inFlightUntil?" until "+clock(generation.inFlightUntil):""}</span><small style={{display:"block",color:"#64748b"}}>Last: {ago(generation.lastGenerationAt)}</small></div>
      <div style={{position:"relative"}}><small style={{display:"block",color:"#64748b"}}>Theme</small><button type="button" onClick={()=>setThemeTenantId(themeTenantId===t.id?null:t.id)} style={{display:"inline-flex",alignItems:"center",gap:6,padding:0,border:0,background:"transparent",color:"#1D4ED8",fontWeight:600,cursor:"pointer"}}>{theme?<><span aria-hidden="true" style={{width:9,height:9,borderRadius:"50%",background:theme.dot}} />{theme.name}</>:"Set theme"}</button>{themeTenantId===t.id&&<ThemePicker name={customerName} current={t.theme_id} busy={busyId===t.id} onClose={()=>setThemeTenantId(null)} onPick={async themeId=>{if(await action(t.id,"set_theme",undefined,null,{themeId}))setThemeTenantId(null);}} />}</div>
     </div>
     <div style={{display:"flex",alignItems:"center",gap:7,flexWrap:"wrap",marginTop:16,paddingTop:12,borderTop:"1px solid #eaf0fb"}}>
      <button type="button" disabled={busyId===t.id} onClick={()=>setMessageTenant(t)} style={{padding:"7px 11px",borderRadius:7,border:"1px solid #bfdbfe",background:"#eff6ff",color:"#1D4ED8",fontWeight:600}}>Message</button>
      <button type="button" disabled={busyId===t.id} onClick={()=>void action(t.id,"set_status",t.status==="active"?"revoked":"active",(t.status==="active"?"Suspend ":"Activate ")+(t.label||"this customer")+(t.status==="active"?"? They lose access immediately. You can turn them back on at any time.":"? Access is restored immediately."))} style={{padding:"7px 11px",borderRadius:7,fontSize:13,fontWeight:700,border:"1px solid "+(t.status==="active"?"#dc2626":"#16a34a"),background:t.status==="active"?"#fff":"#16a34a",color:t.status==="active"?"#b91c1c":"#fff",opacity:busyId===t.id?0.6:1}}>{busyId===t.id?"...":t.status==="active"?"Suspend":"Activate"}</button>
      <button type="button" disabled={busyId===t.id} onClick={()=>void action(t.id,"reset_queue",undefined,"Reset the queue for "+(t.label||"this customer")+"? Every product becomes eligible again, so already-posted products can come back around.")} style={{padding:"7px 11px",borderRadius:7,fontSize:12,fontWeight:600,border:"1px solid #cbd5e1",background:"#fff",color:"#334155"}}>Reset queue</button>
      <button type="button" disabled={!t.brand_locked||busyId===t.id} onClick={()=>void action(t.id,"unlock_brand",undefined,"Unlock the brand for "+(t.label||"this customer")+"? Nothing is deleted. They can pick and lock a new brand, and their current brand details stay on file.")} title={!t.brand_locked?"Brand is already unlocked":"Opens the brand without deleting anything"} style={{padding:"7px 11px",borderRadius:7,fontSize:12,fontWeight:600,border:"1px solid #1d4ed8",background:"#fff",color:"#1d4ed8",opacity:!t.brand_locked||busyId===t.id?0.5:1}}>Unlock brand</button>
      <button type="button" disabled={busyId===t.id} onClick={()=>{const n=t.label||"this customer";if(!confirm("Reset the brand for "+n+"?\n\nThis permanently deletes their brand name, industry, logo, description, currency, language and contact details. Their products and their key are not touched."))return;void action(t.id,"reset_brand_lock",undefined,"This cannot be undone. Reset the brand for "+n+" now?");}} style={{padding:"7px 11px",borderRadius:7,fontSize:12,fontWeight:700,border:"1px solid #b91c1c",background:"#b91c1c",color:"#fff",opacity:busyId===t.id?0.6:1}}>Reset brand</button>
      {generation.state!=="idle"&&<button type="button" disabled={busyId===t.id} onClick={()=>void action(t.id,"clear_generation_lease",undefined,"Clear the generation lease for "+(t.label||"this customer")+"? Only if a generation is stuck. If one is really running, two generations could overlap.")} style={{padding:"7px 11px",fontSize:12,borderRadius:7,border:"1px solid #cbd5e1",background:"#fff"}}>Clear generation</button>}
     </div>
    </div>}
   </article>})}
  </section>
  {messageTenant&&<MessageDialog name={messageTenant.label||messageTenant.locked_brand_name||"this customer"} busy={busyId===messageTenant.id} onCancel={()=>setMessageTenant(null)} onSend={async message=>{if(await action(messageTenant.id,"send_notice",undefined,null,{message}))setMessageTenant(null);}} />}
 </main>;
}
