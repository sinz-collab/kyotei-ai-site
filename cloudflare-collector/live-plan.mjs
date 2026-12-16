// Shadow scheduling and preservation only. Does not publish or write production.
const supported=new Set(["toda","wakamatsu","fukuoka","ashiya","karatsu","shimonoseki","omura"]);
const minutes=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s??"")?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
export function planLive(manifest,now){
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const hhmm=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Tokyo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(now);
 const minute=minutes(hhmm);
 if(manifest?.date!==date||!Array.isArray(manifest.venues)||minute===null)throw Error("schedule identity mismatch");
 const jobs=[],skipped=[];
 for(const v of manifest.venues){
  const venue=v.venue??v.slug;
  if(!supported.has(venue))continue;
  if(v.date!==date||v.open!==true){skipped.push({venue,reason:"closed_or_unverified"});continue;}
  const deadlines=(v.deadlines??[]).map(d=>({race:d.race,deadline:d.deadline,minute:minutes(d.deadline)}));
  if(deadlines.length!==12||deadlines.some(d=>d.minute===null)||deadlines.map(d=>d.race).sort((a,b)=>a-b).join(",")!=="1,2,3,4,5,6,7,8,9,10,11,12"||deadlines.some((d,i)=>i>0&&d.minute<=deadlines[i-1].minute)){skipped.push({venue,reason:"schedule_unverified"});continue;}
  // Start at 25 minutes before first deadline. Only upcoming races; no post-deadline exhibition polling.
  const next=deadlines.find(d=>d.minute>minute);
  if(!next){skipped.push({venue,reason:"all_deadlines_passed"});continue;}
  if(next.minute-minute>25){skipped.push({venue,reason:"outside_window"});continue;}
  jobs.push({venue,date,race_no:next.race,deadline:next.deadline});
 }
 return {date,hhmm,jobs,skipped};
}
export function preserveComplete(previous,candidate){
 const valid=d=>d?.complete===true&&Array.isArray(d?.data?.entries)&&d.data.entries.length===6&&d.data.entries.map(x=>x.lane).sort((a,b)=>a-b).join(",")==="1,2,3,4,5,6";
 if(previous&&candidate&&["venue","date","race_no"].some(k=>previous[k]!==candidate[k]))throw Error("snapshot identity mismatch");
 if(!valid(candidate))return {snapshot:valid(previous)?previous:null,accepted:false,reason:"incomplete_candidate"};
 const old=previous?.fetched_at?Date.parse(previous.fetched_at):NaN,stamp=Date.parse(candidate.fetched_at??"");
 if(!Number.isFinite(stamp)||Number.isFinite(old)&&stamp<old)return {snapshot:valid(previous)?previous:null,accepted:false,reason:"invalid_or_older_timestamp"};
 return {snapshot:candidate,accepted:true,reason:"complete_candidate"};
}
