import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import worker from "./phase3-r2-input-api.mjs";
const data=new Map(), secret="x".repeat(32);
const bucket={
 async put(key,body,options){
  if(data.has(key)&&options.onlyIf.etagDoesNotMatch==="*")return null;
  const bytes=await new Response(body).arrayBuffer();data.set(key,bytes);return {key};
 },
 async get(key){return data.has(key)?{body:data.get(key)}:null},
 async head(key){return data.has(key)?{key}:null},
 async list({prefix}){return {objects:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false}}
};
const env={SHADOW:bucket,PHASE3_KEY:secret};
async function call(path,method="GET",body=null,auth=secret){
 const headers={"x-phase3-key":auth};
 if(body!==null)headers["content-length"]=String(Buffer.byteLength(body));
 return worker.fetch(new Request("https://test/"+path,{method,headers,...(body!==null?{body}:{})}),env);
}
const day="2026-12-16",hash="a".repeat(64),object="phase3/objects/"+day+"/"+hash+".json.gz";
assert.equal((await call(object,"PUT","blob","wrong")).status,404);
assert.equal((await call("phase2/predictions/foo","PUT","blob")).status,404);
const m={schema:1,origin:"independent_cloudflare",engine_commit:"9e1629ff437d120aec7a691cad25fad3aa748948",venue:"omura",date:day,race:12,objects:{}};
for(const k of ["morning.json","pre.json","direct.json","exhibition.json","original_exhibition.json"])m.objects[k]={key:object,sha256:hash,bytes:4};
const body=JSON.stringify(m),id=createHash("sha256").update(body).digest("hex"),job="phase3/jobs/"+day+"/omura/12/"+id+".json";
assert.equal((await call(job,"PUT",body)).status,409);
assert.equal((await call(object,"PUT","blob")).status,201);
assert.equal((await call(object,"PUT","altered")).status,409);
assert.equal(await (await call(object)).text(),"blob");
assert.equal((await call(job,"PUT",body+" ")).status,422);
assert.equal((await call(job,"PUT",body)).status,201);
assert.equal((await call(job,"PUT",body)).status,409);
assert.deepEqual((await (await call("jobs?date="+day)).json()).jobs,[job]);
assert.equal((await call("phase3/predictions/"+day+"/foo","PUT","x")).status,404);
const wakamatsu={...m,venue:"wakamatsu"};
const wb=JSON.stringify(wakamatsu),wid=createHash("sha256").update(wb).digest("hex");
assert.equal((await call("phase3/jobs/"+day+"/wakamatsu/12/"+wid+".json","PUT",wb)).status,422);
console.log("phase3 R2 input transport contract: 12 assertions passed");
