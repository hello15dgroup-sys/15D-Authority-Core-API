const VERSION = "3.1.0";
const SESSION_TTL_MINUTES = 30;
const MAX_BODY_BYTES = 16 * 1024;
const encoder = new TextEncoder();

const PILLARS = ["PERMITS","AIRCRAFT","CREW","FUEL","PAYMENT","AUTHORITY","INFORMATION"];
const STATUSES = ["UNKNOWN","SUBMITTED","PENDING","CONFIRMED","VERIFIED","REJECTED","EXPIRED","BLOCKED"];
const SOURCES = ["DOCUMENT_INTELLIGENCE","OPERATOR","GROUND_INTELLIGENCE","BANK_SETTLEMENT","AIRPORT_AUTHORITY","PIC","MAINTENANCE","SYSTEM","MANUAL_REVIEW"];

class ApiError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
const uuid = () => crypto.randomUUID();
const safeText = (v, max = 160) => typeof v === "string" && v.trim() && v.trim().length <= max && !/[\u0000-\u001f]/.test(v) ? v.trim() : null;
function reply(request, env, requestId, status, body) {
  const headers = new Headers({
    "Content-Type":"application/json; charset=utf-8",
    "Cache-Control":"no-store, max-age=0",
    "Pragma":"no-cache",
    "X-Request-ID":requestId,
    "X-Authority-API-Version":VERSION,
    "Vary":"Origin"
  });
  const origin = request.headers.get("Origin");
  const allowed = String(env.ALLOWED_ORIGINS || "").split(",").map(x=>x.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Request-ID");
    headers.set("Access-Control-Max-Age", "86400");
  }
  return new Response(status === 204 ? null : JSON.stringify(body), {status, headers});
}
function ok(req, env, rid, data, status=200) {
  return reply(req, env, rid, status, {success:true, version:VERSION, data, request_id:rid});
}
function fail(req, env, rid, status, code, message) {
  return reply(req, env, rid, status, {success:false, version:VERSION, error:{code,message}, request_id:rid});
}
function base64(bytes) {
  let binary=""; for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
}
async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,"0")).join("");
}
async function readBody(req) {
  const declared = Number(req.headers.get("Content-Length") || 0);
  if (declared > MAX_BODY_BYTES) throw new ApiError("AUTHORITY_BODY_TOO_LARGE","Request body is too large.",413);
  const raw = await req.text();
  if (encoder.encode(raw).length > MAX_BODY_BYTES) throw new ApiError("AUTHORITY_BODY_TOO_LARGE","Request body is too large.",413);
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); } catch { throw new ApiError("AUTHORITY_INVALID_JSON","Request body must be valid JSON."); }
}
function requiredString(value, field, max=1000) {
  if (typeof value !== "string" || !value.trim() || value.length > max) throw new ApiError("AUTHORITY_INVALID_"+field.toUpperCase(), field+" is required.");
  return value.trim();
}
function requiredNumber(value, field) {
  const n=Number(value); if (!Number.isFinite(n) || n<=0) throw new ApiError("AUTHORITY_INVALID_"+field.toUpperCase(), field+" must be a positive number.");
  return n;
}
async function db(env, path, init={}) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) throw new ApiError("AUTHORITY_DATABASE_CONFIGURATION_ERROR","Authority database is not configured.",503);
  const headers = new Headers(init.headers);
  headers.set("apikey",env.SUPABASE_SERVICE_ROLE_KEY);
  headers.set("Authorization","Bearer "+env.SUPABASE_SERVICE_ROLE_KEY);
  headers.set("Accept","application/json");
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type","application/json");
  let res;
  try {
    res = await fetch(env.SUPABASE_URL.replace(/\/+$/,"")+"/rest/v1/"+path,{...init,headers});
  } catch (error) {
    console.error("Authority database network failure",{path});
    throw new ApiError("AUTHORITY_DATABASE_UNAVAILABLE","Authority database is temporarily unavailable.",503);
  }
  const raw=await res.text(); let data=null;
  if (raw) { try { data=JSON.parse(raw); } catch { data=raw; } }
  if (!res.ok) {
    console.error("Authority database request failed",{status:res.status,path,db_code:data?.code || null});
    if (res.status===400 && /AUTHORITY_INVALID_MISSION_ID/.test(String(data?.message || data?.details || ""))) throw new ApiError("AUTHORITY_MISSION_NOT_FOUND","No mission matches the supplied mission identifier.",404);
    if (res.status===404) throw new ApiError("AUTHORITY_RECORD_NOT_FOUND","The requested record was not found.",404);
    if (res.status===429 || res.status>=500) throw new ApiError("AUTHORITY_DATABASE_UNAVAILABLE","Authority database is temporarily unavailable.",503);
    throw new ApiError("AUTHORITY_DATABASE_OPERATION_FAILED","Authority database operation failed.",500);
  }
  return data;
}
async function rpc(env, name, args) {
  return db(env,"rpc/"+name,{method:"POST",body:JSON.stringify(args)});
}

/**
 * Canonical mission contract:
 * missions.id is TEXT; missions.mission_uuid is UUID.
 * Every external identifier (text mission ID or UUID) is resolved through
 * resolve_mission_id(p_identifier) and every downstream operation uses the
 * returned canonical TEXT missions.id. No endpoint assumes a path value is a UUID.
 */
async function resolveMissionId(env, supplied) {
  const identifier=safeText(supplied,160);
  if (!identifier) throw new ApiError("AUTHORITY_INVALID_MISSION_ID","A valid mission identifier is required.");
  let canonical;
  try { canonical=await rpc(env,"resolve_mission_id",{p_identifier:identifier}); }
  catch (e) {
    if (e instanceof ApiError && (e.status===404 || e.code==="AUTHORITY_MISSION_NOT_FOUND")) throw e;
    throw new ApiError("AUTHORITY_MISSION_ID_RESOLUTION_FAILED","Mission identifier could not be resolved.",503);
  }
  if (typeof canonical !== "string" || !canonical.trim()) {
    throw new ApiError("AUTHORITY_MISSION_NOT_FOUND","No mission matches the supplied mission identifier.",404);
  }
  return canonical.trim();
}
async function getAuthority(env) {
  const role = env.AUTHORITY_ADMIN_ROLE || "strategic_lead";
  const q = new URLSearchParams({select:"id,email,full_name,role",role:"eq."+role,limit:"2"});
  const rows=await db(env,"admin?"+q);
  if (!Array.isArray(rows) || rows.length!==1) throw new ApiError("AUTHORITY_IDENTITY_CONFIGURATION_ERROR","Exactly one registered Strategic Authority identity must be configured.",503);
  return rows[0];
}
function decodeBase64(value) {
  const normalized=value.replace(/-/g,"+").replace(/_/g,"/");
  const binary=atob(normalized); return Uint8Array.from(binary,c=>c.charCodeAt(0));
}
async function verifyPassword(password, stored) {
  if (typeof password!=="string" || typeof stored!=="string") return false;
  const p=stored.split("$"); if (p.length!==4 || p[0]!=="pbkdf2") return false;
  const iterations=Number(p[1]); if (!Number.isInteger(iterations)||iterations<100000||iterations>2000000) return false;
  try {
    const salt=decodeBase64(p[2]), expected=decodeBase64(p[3]);
    if (salt.length<16 || expected.length!==32) return false;
    const key=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveBits"]);
    const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations,hash:"SHA-256"},key,256);
    const actual=new Uint8Array(bits); let diff=0;
    for(let i=0;i<actual.length;i++) diff|=actual[i]^expected[i];
    return diff===0;
  } catch { return false; }
}
async function createSession(env, actor) {
  const token=base64(crypto.getRandomValues(new Uint8Array(32)));
  const now=new Date(), expires=new Date(now.getTime()+SESSION_TTL_MINUTES*60000);
  const sessionId=uuid(), tokenHash=await sha256Hex(token);
  await db(env,"strategic_authority_sessions",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({
    session_id:sessionId,token_hash:tokenHash,actor_id:actor.id,
    created_at:now.toISOString(),expires_at:expires.toISOString(),last_seen_at:now.toISOString()
  })});
  return {token,sessionId,expiresAt:expires.toISOString()};
}
async function authenticate(req,env) {
  const token=(req.headers.get("Authorization")||"").match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token || token.length<32) throw new ApiError("AUTHORITY_UNAUTHORIZED","A valid Authority bearer token is required.",401);
  const q=new URLSearchParams({select:"session_id,actor_id,expires_at,revoked_at",token_hash:"eq."+await sha256Hex(token),limit:"1"});
  const rows=await db(env,"strategic_authority_sessions?"+q);
  const session=rows?.[0];
  if (!session || session.revoked_at || Date.parse(session.expires_at)<=Date.now()) throw new ApiError("AUTHORITY_SESSION_EXPIRED","The Authority session is invalid or expired.",401);
  const aq=new URLSearchParams({select:"id,email,full_name,role",id:"eq."+session.actor_id,role:"eq."+(env.AUTHORITY_ADMIN_ROLE||"strategic_lead"),limit:"1"});
  const actors=await db(env,"admin?"+aq);
  const actor=actors?.[0];
  if (!actor) throw new ApiError("AUTHORITY_ACCESS_DENIED","This identity is not authorised for Strategic Authority access.",403);
  await db(env,"strategic_authority_sessions?session_id=eq."+encodeURIComponent(session.session_id),{
    method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({last_seen_at:new Date().toISOString()})
  });
  return {sessionId:session.session_id,actor};
}
async function audit(env,actor,action,missionId,details,rid,targetType="mission",targetId=missionId) {
  await db(env,"strategic_authority_audit",{
    method:"POST",
    headers:{Prefer:"return=minimal"},
    body:JSON.stringify({
      actor_id:String(actor.id),
      mission_id:missionId||null,
      action,
      target_type:targetType,
      target_id:targetId||null,
      previous_state:{},
      new_state:details||{},
      reason:typeof details?.reason==="string"?details.reason:null,
      request_id:rid
    })
  });
}
async function missionQuery(env, table, missionId, extra={}) {
  const q=new URLSearchParams({select:"*",mission_id:"eq."+missionId,...extra});
  return db(env,table+"?"+q);
}
async function missionDetail(env, identifier) {
  const id=await resolveMissionId(env,identifier);
  const q=new URLSearchParams({select:"*",id:"eq."+id,limit:"1"});
  const missions=await db(env,"missions?"+q);
  if (!missions?.length) throw new ApiError("AUTHORITY_MISSION_NOT_FOUND","Mission was not found.",404);
  const [assurance,documents]=await Promise.all([
    missionQuery(env,"mission_assurance_evidence",id,{order:"created_at.desc"}),
    missionQuery(env,"mission_documents",id,{order:"created_at.desc"})
  ]);
  return {mission:missions[0],assurance:assurance||[],documents:documents||[]};
}
async function missionPayments(env,identifier) {
  const id=await resolveMissionId(env,identifier);
  const [transactions,verifications,financialEvents]=await Promise.all([
    missionQuery(env,"payment_transactions",id,{order:"created_at.desc"}),
    missionQuery(env,"payment_verifications",id,{order:"created_at.desc"}),
    missionQuery(env,"mission_financial_events",id,{order:"created_at.desc"})
  ]);
  return {mission_id:id,transactions:transactions||[],verifications:verifications||[],financial_events:financialEvents||[]};
}
async function missionAssurance(env,identifier) {
  const id=await resolveMissionId(env,identifier);
  return {mission_id:id,evidence:await missionQuery(env,"mission_assurance_evidence",id,{order:"created_at.desc"})||[]};
}
async function missionAudit(env,identifier) {
  const id=await resolveMissionId(env,identifier);
  const [authority,pivots]=await Promise.all([
    missionQuery(env,"strategic_authority_audit",id,{order:"created_at.desc"}),
    missionQuery(env,"mission_pivot_events",id,{order:"evaluated_at.desc"})
  ]);
  return {mission_id:id,authority_audit:authority||[],pivot_events:pivots||[]};
}
async function listMissions(env,url) {
  const limit=Math.min(100,Math.max(1,Number(url.searchParams.get("limit")||50)));
  const offset=Math.max(0,Number(url.searchParams.get("offset")||0));
  const q=new URLSearchParams({select:"*",order:"created_at.desc",limit:String(limit),offset:String(offset)});
  const status=url.searchParams.get("status"); if(status) q.set("status","eq."+status);
  const rows=await db(env,"missions?"+q);
  return {missions:rows||[],limit,offset};
}
async function settlementQueue(env) {
  const q=new URLSearchParams({
    select:"id,title,cur,amount_raw,amount_formatted,status,type,created_at,mission_id,bank_evidence_id",
    type:"eq.INBOUND",order:"created_at.desc",limit:"100"
  });
  const transactions=await db(env,"payment_transactions?"+q);
  const evidenceIds=[...new Set((transactions||[]).map(x=>x.bank_evidence_id).filter(Boolean))];
  let bankEvidence=[];
  if(evidenceIds.length) {
    const eq=new URLSearchParams({
      select:"id,provider_code,external_transaction_id,provider_reference,bank_reference,source_bank_name,source_account_name,source_account_number_masked,destination_bank_name,destination_account_number_masked,amount,currency,transaction_status,initiated_at,occurred_at,settled_at,payload_hash",
      id:"in.("+evidenceIds.join(",")+")",transaction_status:"eq.SETTLED"
    });
    bankEvidence=await db(env,"bank_transaction_evidence?"+eq);
  }
  const missionSelect="id,mission_uuid,client_name,client_email,status,payment_status,payment_verified,payment_verified_at,gross_client_quote,estimated_lower,estimated_upper,created_at";
  const unverifiedQ=new URLSearchParams({
    select:missionSelect,payment_verified:"eq.false",order:"created_at.desc",limit:"100"
  });
  const unverified=await db(env,"missions?"+unverifiedQ);
  const linkedRefs=[...new Set((transactions||[]).map(x=>x.mission_id).filter(Boolean).map(String))];
  const resolved=await Promise.all(linkedRefs.map(async ref=>{
    try {
      const canonical=await resolveMissionId(env,ref);
      const mq=new URLSearchParams({select:missionSelect,id:"eq."+canonical,limit:"1"});
      const rows=await db(env,"missions?"+mq);
      return {mission:rows?.[0]||null,unresolved:null};
    } catch(error) {
      if (error instanceof ApiError && error.status===404) return {mission:null,unresolved:ref};
      throw error;
    }
  }));
  const byId=new Map();
  for(const mission of [...(unverified||[]),...resolved.map(x=>x.mission).filter(Boolean)]) byId.set(String(mission.id),mission);
  return {
    transactions:transactions||[],
    bank_evidence:bankEvidence||[],
    missions:[...byId.values()],
    unresolved_mission_ids:resolved.map(x=>x.unresolved).filter(Boolean)
  };
}

async function login(req,env,rid) {
  const body=await readBody(req);
  const password=typeof body==="string"?body:body?.password;
  if(typeof password!=="string"||!password||password.length>1024) throw new ApiError("AUTHORITY_INVALID_PASSWORD","A valid password is required.");
  const actor=await getAuthority(env);
  if(!await verifyPassword(password,env.AUTHORITY_OPERATIONAL_PASSWORD_HASH)) throw new ApiError("AUTHORITY_INVALID_CREDENTIALS","Invalid Strategic Authority credentials.",401);
  const session=await createSession(env,actor);
  return ok(req,env,rid,{token:session.token,session_id:session.sessionId,expires_at:session.expiresAt,expires_in_seconds:SESSION_TTL_MINUTES*60,authority:{id:actor.id,name:actor.full_name,email:actor.email,role:actor.role}});
}
async function handle(req,env) {
  const rid=req.headers.get("X-Request-ID")||uuid();
  const url=new URL(req.url), path=url.pathname.replace(/\/+$/,"")||"/", method=req.method.toUpperCase();
  if(method==="OPTIONS") return reply(req,env,rid,204,{});
  if(method==="GET"&&path==="/health") return ok(req,env,rid,{service:"15D Wings Strategic Authority Core API",status:"healthy",version:VERSION,timestamp:new Date().toISOString()});
  if(method==="POST"&&path==="/v1/authority/login") {
    try{return await login(req,env,rid);}catch(e){return fail(req,env,rid,e.status||500,e.code||"AUTHORITY_LOGIN_FAILED",e.message||"Login failed.");}
  }
  if(method==="POST"&&path==="/v1/authority/logout") {
    try { const auth=await authenticate(req,env); await db(env,"strategic_authority_sessions?session_id=eq."+encodeURIComponent(auth.sessionId),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({revoked_at:new Date().toISOString(),revoke_reason:"USER_LOGOUT"})}); return ok(req,env,rid,{message:"Strategic Authority session revoked."}); }
    catch(e){return fail(req,env,rid,e.status||500,e.code||"AUTHORITY_LOGOUT_FAILED",e.message||"Logout failed.");}
  }
  let auth;
  try { auth=await authenticate(req,env); }
  catch(e){return fail(req,env,rid,e.status||500,e.code||"AUTHORITY_AUTHENTICATION_FAILED",e.message||"Authentication failed.");}
  try {
    if(method==="GET"&&path==="/v1/authority/settlements") return ok(req,env,rid,await settlementQueue(env));
    if(method==="GET"&&path==="/v1/authority/missions") return ok(req,env,rid,await listMissions(env,url));
    if(method==="POST"&&path==="/v1/authority/settlements/verify") {
      const body=await readBody(req), id=await resolveMissionId(env,requiredString(body.mission_id,"mission_id",160));
      const evidence=requiredString(body.bank_evidence_id,"bank_evidence_id",80);
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(evidence)) throw new ApiError("AUTHORITY_INVALID_BANK_EVIDENCE_ID","Bank evidence identifier must be a UUID.");
      const amount=requiredNumber(body.actual_settled_amount,"actual_settled_amount");
      const result=await rpc(env,"verify_strategic_authority_settlement",{p_mission_id:id,p_bank_evidence_id:evidence,p_actual_settled_amount:amount});
      return ok(req,env,rid,{verification:result,message:"Bank settlement verification submitted."});
    }
    const match=path.match(/^\/v1\/authority\/missions\/([^/]+)(?:\/(payments\/manual-settlement|payments|assurance|readiness|audit))?$/);
    if(match) {
      let identifier; try{identifier=decodeURIComponent(match[1]);}catch{throw new ApiError("AUTHORITY_INVALID_MISSION_ID","Mission identifier is malformed.");}
      if(method==="GET"&&!match[2]) return ok(req,env,rid,await missionDetail(env,identifier));
      if(method==="GET"&&match[2]==="payments") return ok(req,env,rid,await missionPayments(env,identifier));
      if(method==="GET"&&match[2]==="assurance") return ok(req,env,rid,await missionAssurance(env,identifier));
      if(method==="GET"&&match[2]==="audit") return ok(req,env,rid,await missionAudit(env,identifier));
      if(method==="GET"&&match[2]==="readiness") {
        const id=await resolveMissionId(env,identifier);
        return ok(req,env,rid,{mission_id:id,readiness:{status:"NOT_COMPUTED",code:"AUTHORITY_READINESS_ENGINE_NOT_CONFIGURED",explanation:"No authoritative readiness RPC is installed in the connected database. No readiness or activation approval is inferred."},activation_authorized:false});
      }
      if(method==="POST"&&match[2]==="assurance") {
        const id=await resolveMissionId(env,identifier), body=await readBody(req);
        if(!PILLARS.includes(body.pillar)||!STATUSES.includes(body.status)||!SOURCES.includes(body.source_type)) throw new ApiError("AUTHORITY_INVALID_ASSURANCE_INPUT","Pillar, status or source type is not supported.");
        const source=requiredString(body.source_reference,"source_reference",1000), reason=requiredString(body.reason,"reason",2000);
        if(body.evidence_payload!==undefined && (!body.evidence_payload || typeof body.evidence_payload!=="object" || Array.isArray(body.evidence_payload))) throw new ApiError("AUTHORITY_INVALID_EVIDENCE_PAYLOAD","Evidence payload must be a JSON object.");
        let validUntil=null; if(body.valid_until){const d=new Date(body.valid_until);if(!Number.isFinite(d.getTime())||d.getTime()<=Date.now())throw new ApiError("AUTHORITY_INVALID_VALIDITY_PERIOD","Validity date must be in the future.");validUntil=d.toISOString();}
        const inserted=await db(env,"mission_assurance_evidence",{
          method:"POST",
          headers:{Prefer:"return=representation"},
          body:JSON.stringify({
            mission_id:id,pillar:body.pillar,evidence_type:"STRATEGIC_AUTHORITY_REVIEW",
            evidence_status:body.status,source_type:body.source_type,source_reference:source,
            observed_at:new Date().toISOString(),valid_until:validUntil,verified_by:String(auth.actor.id),
            idempotency_key:uuid(),
            evidence_payload:{...(body.evidence_payload||{}),reason,request_id:rid}
          })
        });
        const evidence=inserted?.[0]||null;
        if(!evidence) throw new ApiError("AUTHORITY_ASSURANCE_WRITE_FAILED","Assurance evidence was not returned after insertion.",503);
        await audit(env,auth.actor,"MISSION_ASSURANCE_RECORDED",id,{
          pillar:body.pillar,status:body.status,source_type:body.source_type,
          source_reference:source,reason,target_id:evidence.id
        },rid,"mission_assurance_evidence",String(evidence.id));
        return ok(req,env,rid,{assurance:evidence,message:"Operational assurance decision recorded."},201);
      }
      if(method==="POST"&&match[2]==="payments/manual-settlement") {
        const id=await resolveMissionId(env,identifier), b=await readBody(req);
        const currency=String(b.currency||"").toUpperCase(), original=requiredNumber(b.original_amount,"original_amount"), usd=requiredNumber(b.usd_equivalent,"usd_equivalent"), fx=requiredNumber(b.fx_rate,"fx_rate");
        const ref=requiredString(b.settlement_reference,"settlement_reference",250), evidence=requiredString(b.evidence_reference,"evidence_reference",1000), reason=requiredString(b.reason,"reason",2000), key=requiredString(b.idempotency_key,"idempotency_key",128), fxSource=requiredString(b.fx_rate_source,"fx_rate_source",500);
        const settled=new Date(b.settled_at);
        if(!["USD","NGN"].includes(currency)||b.fx_confirmed!==true||!Number.isFinite(settled.getTime())||settled.getTime()>Date.now()+300000) throw new ApiError("AUTHORITY_INVALID_MANUAL_SETTLEMENT_INPUT","Manual settlement details are invalid.");
        if((currency==="USD"&&(fx!==1||Math.abs(original-usd)>0.01))||(currency==="NGN"&&Math.abs(Number((original/fx).toFixed(2))-usd)>0.01)) throw new ApiError("AUTHORITY_FX_CALCULATION_MISMATCH","The FX conversion does not reconcile.");
        const result=await rpc(env,"authority_manual_settlement",{p_mission_id:id,p_actor_id:auth.actor.id,p_currency:currency,p_original_amount:original,p_usd_equivalent:usd,p_fx_rate:fx,p_fx_rate_source:fxSource,p_fx_confirmed:true,p_settlement_reference:ref,p_evidence_reference:evidence,p_settled_at:settled.toISOString(),p_reason:reason,p_idempotency_key:key});
        return ok(req,env,rid,{settlement:result,message:"Manual settlement submitted for authoritative database processing.",mission_activation:false},201);
      }
    }
    return fail(req,env,rid,404,"AUTHORITY_ROUTE_NOT_FOUND","The requested Authority endpoint does not exist.");
  } catch(e) {
    console.error("Authority Core operation failed",{request_id:rid,code:e.code||"INTERNAL_ERROR",message:e.message});
    return fail(req,env,rid,e.status||500,e.code||"AUTHORITY_INTERNAL_ERROR",e.message||"The request could not be completed.");
  }
}
export default { fetch: handle };
export { resolveMissionId };
