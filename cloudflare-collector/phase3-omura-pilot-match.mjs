// Pure correlation: only a newly stored R2 record from a healthy five-Worker run is handed off.
export const roles=["p","c","card","start","conditions"];
export function makeMatcher(date){
 const good=Object.fromEntries(roles.map(r=>[r,new Set()])),fresh=new Map();
 const runPattern=new RegExp("^"+date.replaceAll("-","\\-")+"/([1-9]|1[0-2])/(\\d{13})$");
 return function accept(role,outcome,cpuTime,records){
   if(!roles.includes(role)||outcome!=="ok"||!Number.isFinite(cpuTime)||cpuTime<0||cpuTime>10)return null;
   for(const m of records){
     for(const r of role==="p"?m.runs??[]:[m]){
       const id=["card","start","conditions"].includes(role)?r.id:r.run_id;
       const match=typeof id==="string"?id.match(runPattern):null;
       if(!match)continue;
       const race=Number(match[1]);
       if(["p","c"].includes(role)&&(r.readback!==true||r.race!==race||!["stored_evidence","existing_evidence"].includes(r.state)))continue;
       good[role].add(id);
       if(role==="c"&&r.state==="stored_evidence"){
         const prefix="phase3/source-captures/"+date+"/omura/"+String(race).padStart(2,"0")+"/";
         if(typeof r.key==="string"&&r.key.startsWith(prefix)&&/^[a-f0-9]{64}\.json$/.test(r.key.slice(prefix.length)))
           fresh.set(id,{run_id:id,date,race,key:r.key,sha256:r.key.slice(prefix.length,-5)});
       }
     }
   }
   const matched=[...good.p].filter(id=>roles.every(r=>good[r].has(id)));
   if(matched.length<2)return null;
   return matched.map(id=>fresh.get(id)).filter(Boolean).sort((a,b)=>Number(b.run_id.split("/")[2])-Number(a.run_id.split("/")[2]))[0]??null;
 };
}
