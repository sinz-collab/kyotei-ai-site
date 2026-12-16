// Validation-only R2 input transport. No predictions or production writes.
// Python verifies uncompressed SHA-256 and all identity/cutoff constraints.
const venues = "ashiya biwako fukuoka heiwajima karatsu kiryu naruto omura shimonoseki toda tokoname wakamatsu".split(" ");
const date = "[0-9]{4}-[0-9]{2}-[0-9]{2}";
const digest = "[a-f0-9]{64}";
const objectPattern = new RegExp("^phase3/objects/("+date+")/("+digest+")\\.json\\.gz$");
const jobPattern = new RegExp("^phase3/jobs/("+date+")/("+venues.join("|")+")/(0[1-9]|1[0-2])/("+digest+")\\.json$");
const datePattern = new RegExp("^"+date+"$");
const output = (v,status=200)=>Response.json(v,{status,headers:{"cache-control":"no-store"}});
const bytesToHex = bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
const PIN = "9e1629ff437d120aec7a691cad25fad3aa748948";

export default {
 async fetch(req,env) {
  // No query-string secrets. No public route.
  const supplied=req.headers.get("x-phase3-key");
  if(typeof env.PHASE3_KEY!=="string" || env.PHASE3_KEY.length<32 || supplied!==env.PHASE3_KEY) return output({error:"not_found"},404);
  const url=new URL(req.url), bucket=env.SHADOW;
  if(url.pathname==="/jobs" && req.method==="GET"){
   const day=url.searchParams.get("date");
   if(!datePattern.test(day||""))return output({error:"invalid_date"},400);
   const cursor=url.searchParams.get("cursor");
   const page=await bucket.list({prefix:"phase3/jobs/"+day+"/",limit:500,...(cursor?{cursor}:{})});
   return output({jobs:page.objects.filter(x=>jobPattern.test(x.key)).map(x=>x.key),cursor:page.truncated?page.cursor:null});
  }
  const key=url.pathname.slice(1);
  const obj=key.match(objectPattern), job=key.match(jobPattern);
  if(!obj&&!job) return output({error:"not_found"},404);
  if(req.method==="GET"){
   const stored=await bucket.get(key);
   if(!stored)return output({error:"not_found"},404);
   return new Response(stored.body,{headers:{"content-type":job?"application/json":"application/gzip","cache-control":"no-store"}});
  }
  if(req.method!=="PUT")return output({error:"method_not_allowed"},405);
  const len=Number(req.headers.get("content-length"));
  if(!/^[0-9]+$/.test(req.headers.get("content-length")||"")||len<1||len>(job?32768:8388608))return output({error:"invalid_content_length"},413);
  let body;
  if(job){
   body=await req.arrayBuffer();
   if(body.byteLength!==len||bytesToHex(await crypto.subtle.digest("SHA-256",body))!==job[4])return output({error:"manifest_hash_mismatch"},422);
   let m;
   try{m=JSON.parse(new TextDecoder().decode(body))}catch{return output({error:"invalid_manifest"},422)}
   if(m.date!==job[1]||m.venue!==job[2]||String(m.race).padStart(2,"0")!==job[3]||
      m.engine_commit!==PIN||m.schema!==1||m.origin!=="independent_cloudflare")return output({error:"invalid_manifest_identity"},422);
   // Reject manifest publication before every referenced object exists.
   const names=Object.keys(m.objects||{});
   const required=["morning.json","pre.json","direct.json","exhibition.json","original_exhibition.json"];
   if(m.venue==="wakamatsu") required.push("tide.json");
   const allowed=new Set([...required,"odds.json","status.json"]);
   if(!required.every(n=>names.includes(n))||names.some(n=>!allowed.has(n)))return output({error:"invalid_object_set"},422);
   for(const name of names){
    const d=m.objects[name], match=typeof d?.key==="string"?d.key.match(objectPattern):null;
    if(!match||match[1]!==m.date||match[2]!==d.sha256||!Number.isInteger(d.bytes)||d.bytes<1||d.bytes>67108864)return output({error:"invalid_object_reference"},422);
   }
   const refs=[...new Set(names.map(n=>m.objects[n].key))];
   const existing=await Promise.all(refs.map(k=>bucket.head(k)));
   if(existing.some(x=>!x))return output({error:"missing_object"},409);
  }else{
   // Request body streams straight to R2, avoiding decompression under Worker CPU limit.
   // Exact decompressed content is verified by the Python reader before execution.
   body=req.body;
  }
  const saved=await bucket.put(key,body,{onlyIf:{etagDoesNotMatch:"*"},httpMetadata:{contentType:job?"application/json":"application/gzip"}});
  if(!saved)return output({state:"exists",key},409);
  return output({state:"stored",key},201);
 }
};
