// A bounded observer run by the existing shadow bootstrap when all free Cron slots are occupied.
import {tick,VENUES} from "./phase3-shadow-control.mjs";
const account=process.env.CF_ACCOUNT,token=process.env.CF_TOKEN;
if(!/^[a-f0-9]{32}$/.test(account||"")||!token)throw Error("missing shadow credentials");
const base="https://api.cloudflare.com/client/v4/accounts/"+account+"/r2/buckets/kyotei-cloudflare-shadow/objects";
const auth={Authorization:"Bearer "+token};
const allowed=key=>/^phase3\/control\/v1\/(?:plans\/\d{4}-\d{2}-\d{2}\.json|progress\/\d{4}-\d{2}-\d{2}\/(?:ashiya|omura|wakamatsu)\.json)$/.test(key);
const keyurl=key=>base+"/"+key.split("/").map(encodeURIComponent).join("/");
async function req(url,opts={}){return fetch(url,{...opts,headers:{...auth,...opts.headers},redirect:"error",signal:AbortSignal.timeout(15000)});}
const shadow={
 async get(key){if(!allowed(key))throw Error("control read scope");const r=await req(keyurl(key));if(r.status===404)return null;if(!r.ok)throw Error("R2 GET HTTP "+r.status);const body=await r.text();return {json:async()=>JSON.parse(body),text:async()=>body};},
 async put(key,body){if(!allowed(key)||!key.includes("/progress/"))throw Error("control write scope");const r=await req(keyurl(key),{method:"PUT",body,headers:{"Content-Type":"application/json"}});if(!r.ok)throw Error("R2 PUT HTTP "+r.status);},
 async list({prefix,limit}){if(!prefix.startsWith("phase3/")||prefix.includes("..")||limit!==1000)throw Error("control list scope");const r=await req(base+"?"+new URLSearchParams({prefix,per_page:String(limit)}));if(!r.ok)throw Error("R2 LIST HTTP "+r.status);const j=await r.json();if(!j.success||!Array.isArray(j.result)||j.result.some(x=>typeof x.key!=="string"||!x.key.startsWith(prefix)))throw Error("R2 LIST identity");return {objects:j.result,truncated:j.result_info?.is_truncated===true||j.result.length>=limit};}
};
const now=Date.now();let failures=0;
for(const v of VENUES){
 try{const r=await tick({SHADOW:shadow},now,v);console.log(JSON.stringify(r));}
 catch(e){failures++;console.error(v,"control observation failed:",String(e).slice(0,140));}
}
if(failures)process.exitCode=1;
