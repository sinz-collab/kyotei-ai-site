// Shadow-only dynamic deadline management. No network or production writes here.
const supported=new Set(["toda","wakamatsu","fukuoka","ashiya","karatsu","shimonoseki","omura"]);
const minute=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s??"")?Number(s.slice(0,2))*60+Number(s.slice(3)):null;
const terminal=s=>["finished","cancelled","postponed"].includes(s);
function validRows(rows){
 return Array.isArray(rows)&&rows.length===12&&rows.every((r,i)=>r.race===i+1&&minute(r.deadline)!==null&&(!r.status||["pending","closed","finished","cancelled","postponed"].includes(r.status)))&&rows.every((r,i)=>!i||minute(r.deadline)>minute(rows[i-1].deadline));
}
export function reconcileSchedule(previous,latest){
 if(!latest||latest.date!==previous.date||latest.venue!==previous.venue||latest.verified!==true||!validRows(latest.deadlines)||!Number.isFinite(Date.parse(latest.fetched_at))||Date.parse(latest.fetched_at)<Date.parse(previous.fetched_at??"1970-01-01"))return {schedule:previous,accepted:false};
 if(previous.deadlines.some((r,i)=>terminal(r.status)&&latest.deadlines[i].status!==r.status))return {schedule:previous,accepted:false};
 return {schedule:{...latest,deadlines:latest.deadlines.map(r=>({...r}))},accepted:true};
}
export function planRefresh(manifest,now,schedules={}){
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 const hhmm=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Tokyo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(now);
 if(manifest?.date!==date||!Array.isArray(manifest.venues))throw Error("manifest identity mismatch");
 const jobs=[],skipped=[],m=minute(hhmm);
 for(const v of manifest.venues){
  const venue=v.venue??v.slug;
  if(!supported.has(venue)||v.open!==true||v.date!==date)continue;
  const prev=schedules[venue],base={venue,date,deadlines:v.deadlines,fetched_at:manifest.updatedAt};
  const s=prev?reconcileSchedule(base,prev).schedule:base;
  if(!validRows(s.deadlines)){skipped.push({venue,reason:"schedule_unverified"});continue;}
  if(s.deadlines.every(r=>terminal(r.status))){skipped.push({venue,reason:"all_terminal"});continue;}
  if(m<minute(s.deadlines[0].deadline)-45){skipped.push({venue,reason:"outside_window"});continue;}
  // Until all races are explicitly terminal, refresh even after the last old deadline.
  jobs.push({venue,date,action:"refresh_schedule"});
 }
 return {date,hhmm,jobs,skipped};
}
export function selectAfterRefresh(schedule,now,{refreshSucceeded=false}={}){
 if(!refreshSucceeded||schedule?.verified!==true||!validRows(schedule.deadlines))return {action:"refresh_only",reason:"latest_schedule_unverified"};
 const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tokyo",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
 if(schedule.date!==date)return {action:"refresh_only",reason:"date_mismatch"};
 const m=minute(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Tokyo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(now));
 const next=schedule.deadlines.find(r=>!terminal(r.status)&&r.status!=="closed"&&minute(r.deadline)>m);
 if(!next)return {action:"refresh_only",reason:"await_terminal_or_revision"};
 if(minute(next.deadline)-m>45)return {action:"refresh_only",reason:"outside_window"};
 return {action:"collect",venue:schedule.venue,date,race_no:next.race,deadline:next.deadline};
}
