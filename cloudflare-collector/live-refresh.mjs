// Shadow orchestration contract; deploy schedule refresh separately from collector.
import {collectNationalDeadlines} from "./national-deadlines.mjs";
import {reconcileSchedule,selectAfterRefresh} from "./dynamic-deadlines.mjs";
const terminal=s=>["finished","cancelled","postponed"].includes(s);
export async function refreshLiveJob(previous,{fetchSchedule=collectNationalDeadlines,clock=()=>new Date()}={}){
 if(!previous?.venue||!previous?.date||!Array.isArray(previous.deadlines)||previous.deadlines.length!==12)throw Error("missing schedule baseline");
 try{
  const latest=await fetchSchedule(previous.venue,previous.date);
  // A schedule-only source cannot revoke a separately verified terminal status.
  if(latest?.verified===true&&latest.terminal_status_verified===false&&Array.isArray(latest.deadlines)&&latest.deadlines.length===12){
   latest.deadlines=latest.deadlines.map(r=>{
    const old=previous.deadlines.find(x=>x.race===r.race);
    return terminal(old?.status)?{...r,status:old.status}:r;
   });
  }
  const result=reconcileSchedule(previous,latest);
  if(!result.accepted)return {schedule:previous,job:{action:"refresh_only",reason:"schedule_rejected"},accepted:false};
  const changes=result.schedule.deadlines.filter(r=>previous.deadlines.find(x=>x.race===r.race)?.deadline!==r.deadline).map(r=>({race:r.race,previous:previous.deadlines.find(x=>x.race===r.race).deadline,current:r.deadline}));
  const job=selectAfterRefresh(result.schedule,clock(),{refreshSucceeded:true});
  return {schedule:result.schedule,job,changes,accepted:true};
 }catch(e){return {schedule:previous,job:{action:"refresh_only",reason:"schedule_fetch_failed"},accepted:false,error:String(e)};}
}
// Recheck immediately before a separate collector invocation, and again before saving.
export function canCollect(job,now=new Date()){
 if(job?.action!=="collect"||!Number.isInteger(job.race_no)||job.race_no<1||job.race_no>12||!/^\d{4}-\d{2}-\d{2}$/.test(job.date)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(job.deadline))return false;
 const until=Date.parse(job.date+"T"+job.deadline+":00+09:00")-now.getTime();
 return until>0&&until<=45*60*1000;
}
