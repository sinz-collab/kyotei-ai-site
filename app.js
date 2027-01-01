const DEFAULT_DATA_BASES = ["./cloudflare-data"];
const DATA_BASES = (Array.isArray(window.KYOTEI_DATA_BASES) && window.KYOTEI_DATA_BASES.length
  ? window.KYOTEI_DATA_BASES
  : (window.KYOTEI_DATA_BASE ? [window.KYOTEI_DATA_BASE] : DEFAULT_DATA_BASES)
).map((base) => String(base).replace(/\/$/, ""));
const LIVE_DATA_BASES = (
  Array.isArray(window.KYOTEI_LIVE_DATA_BASES) && window.KYOTEI_LIVE_DATA_BASES.length
    ? window.KYOTEI_LIVE_DATA_BASES
    : DATA_BASES.map((base) => `${base}/live`)
).map((base) => String(base).replace(/\/$/, ""));
const SITE_BUILD = "20261230-phase3-ashiya-slit-bundled";

// Display-only port of Omura independent evaluator, 2026-12-07 candidate.
// No writes to the race, prediction, fly probabilities, or ticket data.
const ShadowAshiyaSlit = (function() {
  "use strict";
  const N=50, GRADE={A1:100,A2:72,B1:44,B2:24};
  const RANKS=[[90,"S+"],[80,"S"],[70,"S-"],[65,"A+"],[59,"A"],[55,"A-"],[45,"B+"],[40,"B"],[35,"B-"],[29,"C+"],[24,"C"],[0,"C-"]];
  const num=(v,d=null)=>{
    if(v===null||v===undefined||typeof v==="boolean") return d;
    const t=String(v).replace(/[%着]/g,"").trim();
    if(!t||t==="-"||t==="－") return d;
    const n=Number(t);return Number.isFinite(n)?n:d;
  };
  const clamp=(v,lo=0,hi=100)=>Math.max(lo,Math.min(hi,v));
  const round=(v,d=2)=>Number(v.toFixed(d));
  const mean=(a,d=N)=>a.length?a.reduce((x,y)=>x+y,0)/a.length:d;
  const weight=a=>a.length?a.reduce((s,[v,w])=>s+(v??N)*w,0)/a.reduce((s,[,w])=>s+w,0):N;
  const sigmoid=v=>1/(1+Math.exp(-clamp(v,-20,20)));
  const rate=(v,lo,hi)=>num(v)===null?null:clamp((num(v)-lo)*100/Math.max(.001,hi-lo));
  const ratio=v=>num(v)===null?null:num(v)>1?num(v)/100:num(v);
  const validSt=v=>v!==null&&v>=0&&v<=.4;
  const validOrder=a=>Array.isArray(a)&&a.length===6&&a.map(Number).sort((a,b)=>a-b).join(",")==="1,2,3,4,5,6";
  const dayNumber=(v,eventDay)=>v==="初日"?1:v==="最終日"?eventDay:num(String(v??"").match(/\d+/)?.[0]);
  function meeting(r,course,day,raceNo) {
    // Season groups, when supplied, are restricted to earlier days/races.
    const runs=Array.isArray(r.season_groups)?r.season_groups.flatMap(g=>{
      const dayNo=dayNumber(g.day,day);
      if(dayNo===null||dayNo>day)return [];
      return (g.runs||[]).filter(x=>dayNo<day||(num(String(x.race??"").match(/\d+/)?.[0],Infinity)<raceNo));
    }):(r.season_runs||[]);
    const starts=runs.map(x=>num(x.st)).filter(validSt);
    const finishes=runs.map(x=>num(x.finish)).filter(v=>v!==null&&v>=1&&v<=6);
    const normal=num(r.avg_st), official=r.official_course_st_3m||{}, recent=r.recent_course_6m_by_course?.[course]||{};
    let cs=null, count=0;
    if((num(official.course,course)||course)===course){cs=num(official.average_st);count=num(official.starts,0);}
    if(cs===null){cs=num(recent.average_st);count=num(recent.starts,0);}
    const parts=[];
    if(normal!==null)parts.push([normal,1]);
    if(cs!==null)parts.push([cs,.35+.65*count/(count+6)]);
    const base=parts.length?weight(parts):null, ms=starts.length?mean(starts):null;
    const mw=day<=1||!starts.length?0:base===null?1:starts.length/(starts.length+4);
    const fused=mw===0?base:mw===1?ms:base*(1-mw)+ms*mw;
    return {fusedSt:fused,formScore:round(mean(finishes.map(v=>({1:100,2:82,3:66,4:48,5:32,6:18})[v])))};
  }
  function aptitude(r,course) {
    const row=r.recent_course_6m_by_course?.[course]||r.recent_course_6m||{}, starts=num(row.starts,0);
    const a=num(row.aptitude_score), w=ratio(row.win_rate), t=ratio(row.top3_rate), parts=[];
    if(a!==null)parts.push([a,.45]);if(w!==null)parts.push([clamp(w*180+25),.25]);if(t!==null)parts.push([clamp(t*100),.30]);
    return parts.length?N+(weight(parts)-N)*starts/(starts+8):null;
  }
  function technique(r,course) {
    const rates=(course===1?[r.boaters_escape_rate]:course===2?[r.boaters_sashi_rate,r.boaters_makuri_rate]:[r.boaters_makuri_rate,r.boaters_makuri_sashi_rate]).map(v=>num(v)).filter(v=>v!==null);
    const row=r.recent_course_6m_by_course?.[course]||{}, k=row.kimarite||{}, starts=num(row.starts,0);
    if(starts>0){
      const wins=course===1?num(k["逃げ"],0):course===2?num(k["差し"],0)+num(k["まくり"],0):num(k["まくり"],0)+num(k["まくり差し"],0);
      rates.push(wins/starts*100);
    }
    return rates.length?clamp(mean(rates)*2.5):null;
  }
  function motor(r) {
    const m=r.motor_recent||{}, parts=[[rate(m.top2_rate,15,55),.35],[rate(m.top3_rate,30,75),.25],[rate(r.motor_2,20,50),.25],[rate(r.motor_3,35,70),.15]];
    return parts.some(([v])=>v!==null)?weight(parts):null;
  }
  function entryMap(rows){return Object.fromEntries((rows||[]).filter(r=>Number(r.lane)>=1&&Number(r.lane)<=6).map(r=>[Number(r.lane),r]));}
  function ranks(rows,key) {
    const valid=Object.entries(rows).map(([l,r])=>[num(r[key]),Number(l)]).filter(([v])=>v!==null).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
    return Object.fromEntries(valid.map(([,l],i)=>[l,100-i*100/Math.max(1,valid.length-1)]));
  }
  function preDeadlineFinal(payload,race) {
    const final=race.predictionFinal||race.prediction;
    const live=race.live;
    if(!live||!final||!(final.phase==="final"||final.finalPredictionStatus==="complete")) return false;
    const date=payload.date, deadline=race.deadline, stamp=final.liveInput?.fetchedAt||final.generatedAt;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date||"")||!/^\d{1,2}:\d{2}$/.test(deadline||"")||!stamp)return false;
    const cutoff=Date.parse(date+"T"+deadline.padStart(5,"0")+":00+09:00"), fetched=Date.parse(stamp);
    return Number.isFinite(cutoff)&&Number.isFinite(fetched)&&fetched<cutoff&&fetched>=Date.parse(date+"T00:00:00+09:00")&&validOrder(live.actual_entry)&&Object.keys(entryMap(live.exhibition?.entries)).length===6;
  }
  const ALL=[1,2,3,4,5,6];
  const SUPPORTED=["karatsu","kiryu","toda","fukuoka","tokoname","heiwajima","naruto","ashiya"];
  const sameLanes=(a,b)=>Array.isArray(a)&&a.length===b.length&&a.map(Number).sort((x,y)=>x-y).join(",")===b.slice().sort((x,y)=>x-y).join(",");
  function validDocument(payload,race,doc) {
    if(!doc||doc.date!==payload.date||!SUPPORTED.includes(payload.venueId)||doc.venue!==payload.venueId||Number(doc.race_no)!==Number(race.race)||!["partial","complete","withdrawal"].includes(doc.status)||!doc.data)return false;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(payload.date||"")||!/^\d{1,2}:\d{2}$/.test(race.deadline||""))return false;
    const cutoff=Date.parse(payload.date+"T"+race.deadline.padStart(5,"0")+":00+09:00"), fetched=Date.parse(doc.fetched_at);
    return Number.isFinite(cutoff)&&Number.isFinite(fetched)&&fetched<cutoff&&fetched>=Date.parse(payload.date+"T00:00:00+09:00");
  }
  function withdrawal(payload,race,docs={}) {
    const direct=validDocument(payload,race,docs?.direct)?docs.direct.data:null;
    const ex=validDocument(payload,race,docs?.exhibition)?docs.exhibition.data:null;
    const orig=validDocument(payload,race,docs?.original_exhibition)?docs.original_exhibition.data:null;
    const source=race.racers||race.entries||[];
    const marked=[...source.filter(r=>r.withdrawn===true).map(r=>Number(r.lane)),...(direct?.racers||[]).filter(r=>r.withdrawn===true).map(r=>Number(r.lane))];
    const explicit=[...(Array.isArray(race.withdrawals)?race.withdrawals:[]),...(Array.isArray(direct?.withdrawals)?direct.withdrawals:[])].map(Number).filter(n=>ALL.includes(n));
    const flagged=[...new Set(marked.filter(n=>ALL.includes(n)))];
    // Structured per-boat flags are authoritative. The parser's text flags are
    // accepted only when corroborated by exactly five official active entries.
    const confirmed=flagged.length?flagged:[...new Set(explicit)].filter(n=>{
      if(Array.isArray(race.withdrawals)&&race.withdrawals.map(Number).includes(n))return true;
      const active=ALL.filter(l=>l!==n);
      const validRows=(ex?.entries||[]).filter(r=>num(r.start_time)!==null||num(r.exhibition_time)!==null).map(r=>Number(r.lane));
      return sameLanes(direct?.actual_entry,active)||sameLanes(validRows,active);
    });
    if(confirmed.length!==1)return confirmed.length?{unsupported:true}:null;
    const lane=confirmed[0],active=ALL.filter(l=>l!==lane);
    const directOrder=(direct?.actual_entry||[]).map(Number).filter(l=>l!==lane);
    const exhibitionRows=(ex?.entries||[]).filter(r=>Number(r.lane)!==lane);
    const exhibitionOrder=exhibitionRows.slice().sort((a,b)=>Number(a.exhibition_course)-Number(b.exhibition_course)).map(r=>Number(r.lane));
    const courses=exhibitionRows.map(r=>num(r.exhibition_course)).filter(v=>v!==null);
    const exactEx=sameLanes(exhibitionOrder,active)&&courses.length===5&&new Set(courses).size===5&&courses.every(v=>Number.isInteger(v)&&v>=1&&v<=6);
    const order=exactEx?exhibitionOrder:sameLanes(directOrder,active)?directOrder:active;
    const final=Boolean(direct&&ex&&exactEx&&exhibitionRows.some(r=>num(r.start_time)!==null||num(r.exhibition_time)!==null));
    return {lane,order,final,live:final?{weather:direct,exhibition:{entries:exhibitionRows},original:{entries:(orig?.entries||[]).filter(r=>Number(r.lane)!==lane)}}:{}};
  }
  // Kiryu uses half-lap; Toda, Fukuoka and Tokoname use full-lap.
  // Use only the independent, timestamped pre-close LIVE documents.
  function independentLiveDocuments(payload,race,docs={}) {
    const live=race.live||{}, stamps=live.sourceFetchedAt||race.predictionFinal?.liveInput?.fetchedAt||{};
    const embedded={direct:live.direct,exhibition:live.exhibition,original_exhibition:live.original_exhibition};
    const selected={};
    for(const kind of Object.keys(embedded)){
      const raw=docs?.[kind], fallback=embedded[kind]?{date:payload.date,venue:payload.venueId,race_no:race.race,status:"partial",fetched_at:stamps[kind],data:embedded[kind]}:null;
      const options=[raw,fallback].filter(doc=>validDocument(payload,race,doc)).sort((a,b)=>Date.parse(b.fetched_at)-Date.parse(a.fetched_at));
      if(options.length)selected[kind]=options[0];
    }
    return selected;
  }
  function independentLive(docs) {
    const direct=docs.direct?.data, ex=docs.exhibition?.data, original=docs.original_exhibition?.data;
    if(!direct||!ex||!validOrder(direct.actual_entry)||!validOrder((ex.entries||[]).map(r=>r.lane)))return null;
    const orderByEx=ex.entries.slice().sort((a,b)=>Number(a.exhibition_course)-Number(b.exhibition_course)).map(r=>Number(r.lane));
    const order=validOrder(ex.entries.map(r=>r.exhibition_course))?orderByEx:direct.actual_entry.map(Number);
    return {actual_entry:order,weather:direct,exhibition:ex,original_exhibition:original||{entries:[]}};
  }
  function evaluate(payload,race,docs={}) {
    if(!SUPPORTED.includes(payload?.venueId)||!race)return null;
    const venue=payload.venueId, scope=venue+"_display_only", modelVersion=venue+"_attack_independent_v1_trial_"+(venue==="ashiya"?"20261228":venue==="naruto"?"20261228":venue==="heiwajima"?"20261227":venue==="tokoname"?"20261225":"20261224");
    const rawLiveVenue=["kiryu","toda","fukuoka","tokoname","heiwajima","naruto","ashiya"].includes(venue);
    if(rawLiveVenue)docs=independentLiveDocuments(payload,race,docs);
    const absence=withdrawal(payload,race,docs);
    if(absence?.unsupported)return null;
    const withdrawnLane=absence?.lane??null;
    const racers=(race.racers||race.entries||[]).filter(r=>Number(r.lane)!==withdrawnLane);
    const unavailable=()=>withdrawnLane?{status:"incomplete",scope,stage:absence.final?"final":"morning",modelVersion,withdrawnLane,entryOrder:[...absence.order,withdrawnLane],boats:absence.order.map((lane,i)=>({lane,entryCourse:i+1})),pairComparisonCount:10,pairComparisons:[],headFlyProbability:null,completeFlyProbability:null,primaryAttacker:null,linkedAttacker:null,lane1Defense:null,lane1Survival:null}:null;
    if(withdrawnLane?!sameLanes(racers.map(r=>r.lane),absence.order):!validOrder(racers.map(r=>r.lane)))return unavailable();
    const rawLive=rawLiveVenue?independentLive(docs):null;
    const final=absence?absence.final:rawLiveVenue?Boolean(rawLive):preDeadlineFinal(payload,race);
    const live=absence?absence.live:rawLiveVenue?(rawLive||{}):final?race.live:{};
    const order=absence?absence.order:final?live.actual_entry.map(Number):racers.map(r=>Number(r.lane)).sort((a,b)=>a-b);
    const day=num(race.eventDay??payload.eventDay,1), raceNo=num(race.race,0);
    const boats={}, components={};
    for(const r of racers){
      const lane=Number(r.lane), entryCourse=order.indexOf(lane)+1, st=meeting(r,entryCourse,day,raceNo);
      const c={nationalAbility:rate(r.nat_win,3,8),grade:GRADE[r.class||r.grade]??null,courseAptitude:aptitude(r,entryCourse),technique:technique(r,entryCourse),start:validSt(st.fusedSt)?clamp(50+(.17-st.fusedSt)*300):null,meetingForm:st.formScore,motor:motor(r)};
      // Missing components must not become neutral scores or hide other boats.
      const scoreWhenKnown=parts=>parts.every(([v])=>v!==null)?round(weight(parts)):null;
      const attack=scoreWhenKnown([[c.nationalAbility,.18],[c.grade,.10],[c.courseAptitude,.16],[c.technique,.19],[c.start,.17],[c.meetingForm,.08],[c.motor,.12]]);
      const wall=scoreWhenKnown([[c.start,.30],[c.nationalAbility,.20],[c.grade,.12],[c.courseAptitude,.16],[c.meetingForm,.10],[c.motor,.12]]);
      components[lane]=Object.fromEntries(Object.entries(c).map(([k,v])=>[k,v===null?null:round(v)]));
      const score=components[lane].motor;
      boats[lane]={lane,entryCourse,stFusion:{fusedSt:validSt(st.fusedSt)?st.fusedSt:null},attack,wall,motorPower:score===null?{available:false,score:null,grade:null}:{available:true,score,grade:RANKS.find(([threshold])=>score>=threshold)?.[1],source:venue+"_omura_independent_port"}};
    }
    if(final){
      const ex=entryMap(live.exhibition?.entries), orig=entryMap((live.original_exhibition||live.original)?.entries);
      const straight=ranks(orig,"straight_time"), turn=ranks(orig,"turn_time"), lap=ranks(orig,venue==="kiryu"?"half_lap_time":"lap_time"), exhibition=ranks(ex,"exhibition_time");
      const w=live.weather||live.direct||{}, env=clamp((num(w.wind_speed,0)-3)*4+(num(w.wave_height,0)-3)*2,0,24);
      for(const b of Object.values(boats)){
        const l=b.lane, shown=num(ex[l]?.start_time), fused=b.stFusion.fusedSt;
        const ss=fused===null||shown===null||shown<-.2||shown>.4?N:clamp(N+(fused-shown)*220);
        const composite=weight([[ss,.28],[straight[l],.24],[turn[l],.20],[lap[l],.18],[exhibition[l],.10]]);
        const delta=round(clamp((composite-N)*.12+(b.entryCourse>=3?env*.08:b.entryCourse===1?-env*.08:0),-8,8));
        if(b.attack!==null)b.attack=round(clamp(b.attack+delta));if(b.wall!==null)b.wall=round(clamp(b.wall+delta*.55));
      }
    }
    const pairs=[];
    for(let i=0;i<order.length;i++)for(let j=i+1;j<order.length;j++){
      const insideLane=order[i],outsideLane=order[j];
      const a=boats[outsideLane].attack,w=boats[insideLane].wall;
      const edge=a===null||w===null?null:a-w;
      pairs.push({insideLane,insideCourse:i+1,outsideLane,outsideCourse:j+1,attackWallEdge:edge===null?null:round(edge),outsideAdvantage:edge===null?null:round(sigmoid(edge/12)*100)});
    }
    const partial=Object.values(boats).some(b=>b.attack===null||b.wall===null);
    const candidates=[];
    if(!partial)for(const lane of order){
      if(lane===1||(withdrawnLane===1&&boats[lane].entryCourse===1))continue;
      const b=boats[lane],c=components[lane],idx=b.entryCourse-1;
      const breakthrough=mean(order.slice(0,idx).map(l=>sigmoid((b.attack-boats[l].wall)/12)*100));
      const linked=order.slice(idx+1).map(l=>[l,weight([[boats[l].attack,.55],[clamp(100-Math.abs(components[l].start-c.start)),.45]])]).filter(([,s])=>s>=50).sort((a,b)=>b[1]-a[1]);
      const linkage=mean(linked.map(([,s])=>s));
      const strength=weight([[b.attack,.48],[breakthrough,.38],[linkage,.14]]);
      Object.assign(b,{breakthrough:round(breakthrough),linkage:round(linkage),candidateStrength:round(strength),linkedLanes:linked.map(([l])=>l)});
      candidates.push([strength,lane]);
    }
    candidates.sort((a,b)=>b[0]-a[0]||b[1]-a[1]);
    const primary=candidates.length?boats[candidates[0][1]]:null,c=components[1],r=racers.find(r=>Number(r.lane)===1);
    let defense=null,survival=null,head=null,complete=null;
    if(withdrawnLane!==1&&[c.nationalAbility,c.grade,c.courseAptitude,c.start,c.motor].every(v=>v!==null)&&(!partial||num(r.boaters_escape_rate)!==null)){
    const vulnerability=mean([num(r.boaters_sashare_rate,20)||20,num(r.boaters_makurare_rate,15)||15,num(r.boaters_makurare_zashi_rate,15)||15]);
    defense=clamp(weight([[c.nationalAbility,.16],[c.grade,.10],[c.courseAptitude,.18],[c.start,.17],[rate(r.boaters_escape_rate,30,75),.17],[c.meetingForm,.10],[c.motor,.12]])-Math.max(0,vulnerability-20)*.35);
    if(primary){
    const wallChain=mean(order.slice(1,primary.entryCourse-1).map(l=>boats[l].wall));
    survival=weight([[defense,.70],[wallChain,.30]]); const pressure=primary.candidateStrength;
    head=sigmoid(-.90+(pressure-defense)/18+(N-wallChain)/90)*100;
    complete=Math.min(head,head*sigmoid(-1.25+(pressure-survival)/22));
    }
    }
    return {status:partial?"partial":"complete",scope,stage:final?"final":"morning",modelVersion,estimateStatus:"provisional_unverified_coefficients",headFlyProbability:head===null?null:round(head,1),completeFlyProbability:complete===null?null:round(complete,1),primaryAttacker:primary?.lane??null,linkedAttacker:primary?.linkedLanes[0]??null,lane1Defense:defense===null?null:round(defense,1),lane1Survival:survival===null?null:round(survival,1),withdrawnLane,entryOrder:withdrawnLane?[...order,withdrawnLane]:order,pairComparisonCount:pairs.length,pairComparisons:pairs,boats:order.map(l=>boats[l])};
  }
  return {evaluate,validDocument};
})();







let manifest = null;
let currentPayload = null;
let currentVenueSlug = "";
let currentRaceNo = 1;
let currentPane = "entry";
let currentPredictionAvailable = true;
let ticketMode = "ai";
let liveRefreshTimer = null;
let currentVenuePayloadFreshness = null;
const betBuilderStates = new Map();
let topClockTimer = null;

const $ = (id) => document.getElementById(id);
const missingMark = () => ["naruto", "kiryu"].includes(currentVenueSlug) ? "—" : "-";
const safe = (v, fallback) => (
  v === undefined || v === null || v === ""
    ? (fallback === undefined ? missingMark() : fallback)
    : v
);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const firstValue = (...values) => values.find((v) => v !== undefined && v !== null && v !== "");
const yen = (v) => safe(v);
const num = (v, fallback = 0) => {
  const n = Number(String(v ?? "").replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) ? n : fallback;
};
const rateNum = (v) => num(v, -1);
const pctInt = (v) => {
  const n = num(v, NaN);
  return Number.isFinite(n) ? `${Math.round(n)}%` : "-";
};
const pct1 = (v) => {
  const n = num(v, NaN);
  return Number.isFinite(n) ? `${n.toFixed(1)}%` : "-";
};
function ticketProbabilityText(ticket, isFlyTicket) {
  const probability = firstValue(ticket?.probability, isFlyTicket ? undefined : ticket?.prob);
  return probability === undefined ? "-" : pct1(probability);
}

function ticketSelectionScorePercent(ticketSelection, combo) {
  const row = (ticketSelection?.ordered || []).find((item) =>
    String(item?.combination || item?.combo || item?.ticket || "").trim() === combo
  );
  const score = Number(row?.score ?? row?.probability ?? row?.prob);
  if (!Number.isFinite(score)) return undefined;
  return score <= 1 ? score * 100 : score;
}

function dedicatedFlyTicketSets(prediction) {
  const normal = [
    ...(Array.isArray(prediction?.ai) ? prediction.ai : []),
    ...(Array.isArray(prediction?.balance) ? prediction.balance : []),
    ...(Array.isArray(prediction?.aiUpset) ? prediction.aiUpset : []),
  ].filter((ticket, index, tickets) => {
    const combo = typeof ticket === "string"
      ? ticket
      : String(ticket?.combo || ticket?.combination || ticket?.ticket || "");
    return combo && tickets.findIndex((candidate) => {
      const candidateCombo = typeof candidate === "string"
        ? candidate
        : String(candidate?.combo || candidate?.combination || candidate?.ticket || "");
      return candidateCombo === combo;
    }) === index;
  });
  return {
    normal,
    fly: Array.isArray(prediction?.flyPrediction?.tickets) ? prediction.flyPrediction.tickets : [],
  };
}

function uniqueTicketsByCombo(rows) {
  return (Array.isArray(rows) ? rows : []).filter((ticket, index, tickets) => {
    const combo = typeof ticket === "string"
      ? ticket
      : String(ticket?.combo || ticket?.combination || ticket?.ticket || "");
    return combo && tickets.findIndex((candidate) => {
      const candidateCombo = typeof candidate === "string"
        ? candidate
        : String(candidate?.combo || candidate?.combination || candidate?.ticket || "");
      return candidateCombo === combo;
    }) === index;
  });
}

const lane1FlyProbabilityText = (v) => {
  if (v === undefined || v === null || v === "") return "—";
  return typeof v === "number" && Number.isFinite(v) ? `${v}%` : esc(v);
};

const narutoFlyProbabilityText = (v) => {
  if (v === undefined || v === null || v === "") return "—";
  const value = Number(v);
  return Number.isFinite(value) ? `${value.toFixed(2)}%` : "—";
};

const kiryuFlyProbabilityText = (v) => {
  if (v === undefined || v === null || v === "") return "—";
  const value = Number(v);
  return Number.isFinite(value) ? `${value.toFixed(2)}%` : "—";
};

const WIND_DIRECTIONS = [
  ["↑", "北"],
  ["↑", "北北東"],
  ["↗", "北東"],
  ["↗", "東北東"],
  ["→", "東"],
  ["↘", "東南東"],
  ["↘", "南東"],
  ["↓", "南南東"],
  ["↓", "南"],
  ["↙", "南南西"],
  ["↙", "南西"],
  ["←", "西南西"],
  ["←", "西"],
  ["↖", "西北西"],
  ["↖", "北西"],
  ["↑", "北北西"],
];

function formatWindDirection(value) {
  if (value === undefined || value === null || String(value).trim() === "" || String(value).trim() === "-") return "-";
  const raw = String(value).trim();
  if (/^\d+$/.test(raw)) {
    const code = Number(raw);
    if (code === 17) return "無風";
    const direction = WIND_DIRECTIONS[code - 1];
    return direction ? `${direction[0]} ${direction[1]}` : "-";
  }

  const normalized = raw.toUpperCase().replace(/[\s_-]/g, "");
  if (["無風", "静穏", "CALM"].includes(normalized)) return "無風";
  const aliases = {
    N: "北", NNE: "北北東", NE: "北東", ENE: "東北東",
    E: "東", ESE: "東南東", SE: "南東", SSE: "南南東",
    S: "南", SSW: "南南西", SW: "南西", WSW: "西南西",
    W: "西", WNW: "西北西", NW: "北西", NNW: "北北西",
  };
  const label = aliases[normalized] || WIND_DIRECTIONS.map((direction) => direction[1]).find((name) => name === raw);
  if (!label) return "-";
  const direction = WIND_DIRECTIONS.find((item) => item[1] === label);
  return `${direction[0]} ${direction[1]}`;
}

function dataUrls(path) {
  const cleanPath = String(path).replace(/^\//, "");
  return DATA_BASES.map((base) => `${base}/${cleanPath}?t=${Date.now()}`);
}

const JSON_RETRY_DELAY_MS = 1500;
const acceptedJsonByPath = new Map();

function cloneJson(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function jsonFreshness(value) {
  const documentDate = /^\d{4}-\d{2}-\d{2}$/.test(String(value?.date || ""))
    ? Date.parse(`${value.date}T00:00:00Z`)
    : 0;
  let latestTimestamp = 0;
  let completionScore = 0;
  const visit = (item, key = "") => {
    if (Array.isArray(item)) {
      item.forEach((entry) => visit(entry, key));
      return;
    }
    if (item && typeof item === "object") {
      Object.entries(item).forEach(([childKey, child]) => visit(child, childKey));
      return;
    }
    if (typeof item === "string" && /^\d{4}-\d{2}-\d{2}T/.test(item)) {
      const timestamp = Date.parse(item);
      if (Number.isFinite(timestamp)) latestTimestamp = Math.max(latestTimestamp, timestamp);
    }
    if (item === true && /^(complete|completed|liveApplied|realtimeApplied|reviewed)$/i.test(key)) {
      completionScore += 1;
    }
    if (typeof item === "string") {
      if (/^(complete|completed|ready|reviewed)$/i.test(item)) completionScore += 1;
      if (/^(final|live)$/i.test(item) && /(stage|phase)/i.test(key)) completionScore += 2;
    }
  };
  visit(value);
  return [documentDate, completionScore, latestTimestamp];
}

function compareJsonFreshness(left, right) {
  const leftKey = jsonFreshness(left);
  const rightKey = jsonFreshness(right);
  return leftKey[0] - rightKey[0]
    || leftKey[1] - rightKey[1]
    || leftKey[2] - rightKey[2];
}

function acceptFreshJson(path, candidate) {
  const cleanPath = String(path).replace(/^\//, "");
  const previous = acceptedJsonByPath.get(cleanPath);
  if (!previous || compareJsonFreshness(candidate, previous) > 0) {
    acceptedJsonByPath.set(cleanPath, cloneJson(candidate));
  }
  return cloneJson(acceptedJsonByPath.get(cleanPath));
}

const waitForJsonRetry = () => new Promise((resolve) => setTimeout(resolve, JSON_RETRY_DELAY_MS));

function lane(n) {
  const colors = {
    1: ["#fff", "#111", "#d1d5db"],
    2: ["#111", "#fff", "#111"],
    3: ["#dc2626", "#fff", "#dc2626"],
    4: ["#1d7eea", "#fff", "#1d7eea"],
    5: ["#ffe74a", "#111", "#ffe74a"],
    6: ["#10a38a", "#fff", "#10a38a"],
  }[Number(n)] || ["#fff", "#111", "#d1d5db"];
  return `<span class="lane" style="background:${colors[0]};color:${colors[1]};border-color:${colors[2]}">${n}</span>`;
}

function gradeClass(c) {
  return String(c || "").startsWith("A") ? "grade a" : "grade";
}

function raceClosed(r) {
  const date = currentPayload?.date || manifest?.date || "";
  const ymd = String(date).includes("/") ? String(date).replaceAll("/", "-") : String(date);
  const deadline = String(r?.deadline || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd) || !/^\d{1,2}:\d{2}$/.test(deadline)) return false;
  const [h, m] = deadline.split(":").map(Number);
  const d = new Date(`${ymd}T00:00:00+09:00`);
  d.setHours(h, m, 0, 0);
  return Date.now() > d.getTime();
}

function fLabel(value) {
  const raw = String(value ?? "").trim().toUpperCase();
  const count = Number(raw.replace(/^F/, ""));
  if (!Number.isInteger(count) || count <= 0) return "";
  return count === 1 ? "F" : `F${count}`;
}

function fBadge(b, emptyText = "") {
  const label = fLabel(b?.f);
  return label ? `<span class="f-badge">${label}</span>` : emptyText;
}

function boatColor(n) {
  return {
    1: "#fff",
    2: "#111827",
    3: "#dc2626",
    4: "#1d7eea",
    5: "#facc15",
    6: "#10a38a",
  }[Number(n)] || "#64748b";
}

async function applyAshiyaScheduleCorrection(payload){
  if(!window.KYOTEI_VALIDATION_MODE||payload?.venueId!=="ashiya"||manifest?.phase3Origin!=="shared_existing_morning")return;
  try{
    const d=await fetchJsonOnce("phase3-ashiya-deadline-overrides.json");
    if(d.schema!==1||d.date!==payload.date||d.venue!=="ashiya"||d.morning_commit!==manifest.phase3MorningCommit||!["https://www.boatrace-ashiya.com/","https://www.boatrace.jp/owpc/pc/race/racelist?rno=2&jcd=21&hd=20261222","https://www.boatrace.jp/owpc/pc/race/beforeinfo?rno=6&jcd=21&hd=20261222"].includes(d.source)||!Array.isArray(d.races))return;
    for(const x of d.races){
      const row=payload.races?.find(r=>Number(r.race)===x.race);
      if(row&&row.deadline===x.morning_deadline&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(x.deadline)){row.deadline=x.deadline;row._phase3SupersededDeadline=x.superseded_deadline||null;}
    }
  }catch(_){}
}
async function fetchJsonOnce(path) {
  let lastError = null;
  for (const url of dataUrls(path)) {
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        lastError = new Error(`${res.status} ${res.statusText}: ${path}`);
        continue;
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error(`failed to load ${path}`);
}

async function fetchJson(path) {
  const cleanPath = String(path).replace(/^\//, "");
  const previous = acceptedJsonByPath.get(cleanPath);
  let candidate = await fetchJsonOnce(path);
  if (previous && compareJsonFreshness(candidate, previous) <= 0) {
    await waitForJsonRetry();
    candidate = await fetchJsonOnce(path);
  }
  return acceptFreshJson(cleanPath, candidate);
}

async function fetchLiveJsonOnce(path) {
  let lastError = null;
  const cleanPath = String(path).replace(/^\//, "");
  for (const base of LIVE_DATA_BASES) {
    try {
      const res = await fetch(`${base}/${cleanPath}?t=${Date.now()}`, { cache: "no-store" });
      if (res.status === 404) continue;
      if (!res.ok) {
        lastError = new Error(`${res.status} ${res.statusText}: ${path}`);
        continue;
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }
  if (lastError) throw lastError;
  return null;
}

async function fetchLiveJson(path) {
  const cachePath = `live/${String(path).replace(/^\//, "")}`;
  const previous = acceptedJsonByPath.get(cachePath);
  let candidate = await fetchLiveJsonOnce(path);
  if (candidate == null) return previous ? cloneJson(previous) : null;
  if (previous && compareJsonFreshness(candidate, previous) <= 0) {
    await waitForJsonRetry();
    candidate = await fetchLiveJsonOnce(path);
    if (candidate == null) return cloneJson(previous);
  }
  return acceptFreshJson(cachePath, candidate);
}

function validLiveDocument(document, itemType) {
  const identityMatches = document
    && document.date === currentPayload?.date
    && document.venue === currentVenueSlug
    && Number(document.race_no) === Number(currentRaceNo)
    && ["partial", "complete"].includes(document.status)
    && document.data;
  if (!identityMatches) return false;
  if (itemType === "direct") {
    const racers = Array.isArray(document.data.racers) ? document.data.racers : [];
    const conditions = [
      "weather",
      "air_temperature",
      "water_temperature",
      "wind_direction",
      "wind_speed",
      "wave_height",
    ];
    return racers.length > 0 || conditions.some((key) => document.data[key] != null);
  }
  if (itemType === "odds") {
    return document.data.odds
      && Object.keys(document.data.odds).length > 0;
  }
  if (itemType === "result") {
    return Array.isArray(document.data.order)
      && document.data.order.length === 3;
  }
  return Array.isArray(document.data.entries)
    && document.data.entries.length > 0;
}

function normalizeProbabilityMap(values) {
  const lanes = [1, 2, 3, 4, 5, 6];
  const positive = Object.fromEntries(lanes.map((laneNo) => [
    String(laneNo),
    Math.max(0.1, num(values?.[laneNo] ?? values?.[String(laneNo)], 0.1)),
  ]));
  const total = Object.values(positive).reduce((sum, value) => sum + value, 0);
  const normalized = Object.fromEntries(lanes.map((laneNo) => [
    String(laneNo),
    Math.round((positive[String(laneNo)] / total) * 1000) / 10,
  ]));
  const correction = Math.round((100 - Object.values(normalized).reduce((sum, value) => sum + value, 0)) * 10) / 10;
  const largestLane = lanes.reduce((best, laneNo) => (
    normalized[String(laneNo)] > normalized[String(best)] ? laneNo : best
  ), 1);
  normalized[String(largestLane)] = Math.round((normalized[String(largestLane)] + correction) * 10) / 10;
  return normalized;
}

function completeSixLaneRows(document, key) {
  if (!document || document.complete !== true || document.status !== "complete") return null;
  const rows = Array.isArray(document.data?.[key]) ? document.data[key] : [];
  const lanes = rows.map((row) => Number(row.lane));
  return rows.length === 6 && new Set(lanes).size === 6 && lanes.every((laneNo) => laneNo >= 1 && laneNo <= 6)
    ? rows
    : null;
}

function completeOriginalExhibitionRows(document) {
  if (["biwako", "kiryu", "naruto"].includes(currentVenueSlug)
      && ["partial", "complete"].includes(document?.status)) {
    const candidate = Array.isArray(document?.data?.entries) ? document.data.entries : [];
    const rows = candidate.filter((row) => {
      const laneNo = Number(row?.lane);
      const firstMetric = currentVenueSlug === "kiryu" ? row.half_lap_time : row.lap_time;
      return laneNo >= 1 && laneNo <= 6
        && [firstMetric, row.turn_time, row.straight_time]
          .some((value) => positiveNumber(value) !== null);
    });
    const lanes = rows.map((row) => Number(row.lane));
    return rows.length > 0 && new Set(lanes).size === rows.length ? rows : null;
  }
  const rows = completeSixLaneRows(document, "entries");
  if (!rows) return null;
  return rows.every((row) => ["turn_time", "straight_time"]
    .every((key) => positiveNumber(row[key]) !== null)
    && (currentVenueSlug === "biwako" || positiveNumber(row.lap_time) !== null))
    ? rows
    : null;
}

function hasDisplayableOriginalExhibition(original, available, embeddedOriginal, allowOmuraMissingLap = false) {
  if (allowOmuraMissingLap && currentVenueSlug === "omura" && available === true) {
    return [1,2,3,4,5,6].every(n => { const row = original[n] || {}; return [row.turn, row.line].every(v => positiveNumber(v) !== null); });
  }
  if (["biwako", "kiryu", "naruto"].includes(currentVenueSlug)) {
    return available === true && [1, 2, 3, 4, 5, 6].some((laneNo) => {
      const row = original[String(laneNo)] || original[laneNo] || {};
      const firstMetric = currentVenueSlug === "kiryu"
        ? (row.halfLap ?? row.half_lap_time)
        : (row.lap ?? row.lap_time);
      return [firstMetric, row.turn ?? row.turn_time, row.line || row.straight || row.straight_time]
        .some((value) => positiveNumber(value) !== null);
    });
  }
  return (available === true || embeddedOriginal?.length === 6)
    && [1, 2, 3, 4, 5, 6].every((laneNo) => {
      const row = original[String(laneNo)] || original[laneNo] || {};
      return [row.lap ?? row.lap_time, row.turn ?? row.turn_time, row.line || row.straight || row.straight_time]
        .every((value) => positiveNumber(value) !== null);
    });
}

function rankRows(rows, valueKey) {
  const ranked = rows
    .map((row) => ({ lane: Number(row.lane), value: num(row[valueKey], NaN) }))
    .filter((row) => Number.isFinite(row.value))
    .sort((a, b) => a.value - b.value);
  return Object.fromEntries(ranked.map((row, index) => [String(row.lane), index + 1]));
}

function applyLivePredictionReview(prediction, documents) {
  const directRows = completeSixLaneRows(documents.direct, "racers");
  const exhibitionRows = completeSixLaneRows(documents.exhibition, "entries");
  const oddsCount = documents.odds?.complete === true && documents.odds?.status === "complete"
    ? Object.keys(documents.odds.data?.odds || {}).length
    : 0;
  if (!directRows || !exhibitionRows || oddsCount !== 120) return false;

  const lanes = [1, 2, 3, 4, 5, 6];
  const baseline = prediction._liveReviewBaseline || {
    win: { ...(prediction.win || {}) },
    second: { ...(prediction.second || {}) },
    third: { ...(prediction.third || {}) },
  };
  Object.defineProperty(prediction, "_liveReviewBaseline", {
    value: baseline,
    writable: true,
    configurable: true,
    enumerable: false,
  });

  const exhibitionRanks = rankRows(exhibitionRows, "exhibition_time");
  if (Object.keys(exhibitionRanks).length !== 6) return false;
  const originalRows = completeSixLaneRows(documents.original_exhibition, "entries");
  const originalRanks = originalRows ? rankRows(originalRows, "sum") : {};
  const directByLane = Object.fromEntries(directRows.map((row) => [String(row.lane), row]));
  const exhibitionByLane = Object.fromEntries(exhibitionRows.map((row) => [String(row.lane), row]));
  const adjustments = {};

  for (const laneNo of lanes) {
    const key = String(laneNo);
    const exhibition = exhibitionByLane[key] || {};
    const direct = directByLane[key] || {};
    const exhibitionRank = exhibitionRanks[key];
    const rankStrength = 3.5 - exhibitionRank;
    const course = num(exhibition.exhibition_course, laneNo);
    const courseChange = Math.max(-2, Math.min(2, laneNo - course));
    const partsPenalty = direct.parts_exchange ? -0.35 : 0;
    const weightPenalty = -Math.min(0.4, Math.max(0, num(direct.weight_adjustment, 0)) * 0.1);
    const originalStrength = originalRanks[key] ? (3.5 - originalRanks[key]) : 0;
    adjustments[key] = {
      win: rankStrength * 0.9 + courseChange * 0.35 + partsPenalty + weightPenalty + originalStrength * 0.25,
      second: rankStrength * 0.55 + courseChange * 0.2 + partsPenalty * 0.5 + weightPenalty * 0.5 + originalStrength * 0.18,
      third: rankStrength * 0.35 + courseChange * 0.1 + partsPenalty * 0.25 + weightPenalty * 0.25 + originalStrength * 0.12,
    };
  }

  const adjusted = {};
  for (const position of ["win", "second", "third"]) {
    adjusted[position] = normalizeProbabilityMap(Object.fromEntries(lanes.map((laneNo) => {
      const key = String(laneNo);
      return [key, num(baseline[position]?.[key] ?? baseline[position]?.[laneNo], 0) + adjustments[key][position]];
    })));
  }

  prediction.win = adjusted.win;
  prediction.second = adjusted.second;
  prediction.third = adjusted.third;
  prediction.probabilityReview = Object.fromEntries(lanes.map((laneNo) => {
    const key = String(laneNo);
    const morningWin = num(baseline.win?.[key] ?? baseline.win?.[laneNo], 0);
    const morningSecond = num(baseline.second?.[key] ?? baseline.second?.[laneNo], 0);
    const morningThird = num(baseline.third?.[key] ?? baseline.third?.[laneNo], 0);
    return [key, {
      morningWin,
      morningSecond,
      morningThird,
      win: adjusted.win[key],
      second: adjusted.second[key],
      third: adjusted.third[key],
      deltaWin: Math.round((adjusted.win[key] - morningWin) * 10) / 10,
      deltaSecond: Math.round((adjusted.second[key] - morningSecond) * 10) / 10,
      deltaThird: Math.round((adjusted.third[key] - morningThird) * 10) / 10,
    }];
  }));
  prediction.probabilityReviewStatus = "reviewed";
  prediction.probabilityFlow = {
    required: true,
    baseApplied: true,
    baseLabel: "直前前エンジン予想",
    realtimeApplied: true,
    realtimeLabel: "展示・進入・直前情報反映",
    reviewed: true,
    reviewLabel: "再精査後の調整数字",
    adjustedRequired: true,
  };
  prediction.predictionStage = {
    label: "本予想",
    statusText: "直前・展示を反映して再精査済み（オッズは表示確認のみ）",
    badge: "本予想",
    color: "green",
  };
  prediction.liveReviewMeta = {
    method: "deterministic_live_review_v1",
    directFetchedAt: documents.direct.fetched_at,
    exhibitionFetchedAt: documents.exhibition.fetched_at,
    originalExhibitionApplied: Boolean(originalRows && Object.keys(originalRanks).length === 6),
    oddsFetchedAt: documents.odds.fetched_at,
    oddsUsedForProbability: false,
    exhibitionStartUsedAlone: false,
  };
  return true;
}

function isVerifiedTokonameFinalPrediction(prediction) {
  const run = prediction?.engine_run || {};
  const inputs = new Set(Array.isArray(run.inputs) ? run.inputs : []);
  const originalAvailable = prediction?.original_exhibition_available;
  return prediction?.engine === "tokoname_engine"
    && prediction?.engine_version === "1.6"
    && prediction?.prediction_phase === "final"
    && prediction?.stage === "final"
    && prediction?.engine_recalculated_after_exhibition === true
    && run.completed === true
    && run.source_engine === "tokoname_engine_v1.6"
    && typeof originalAvailable === "boolean"
    && ["morning", "direct", "exhibition", "odds"]
      .every((name) => inputs.has(name))
    && inputs.has("original_exhibition") === originalAvailable
    && prediction?.data_flags?.original_exhibition_available === originalAvailable
    && prediction?.data_flags?.odds_used_for_probability === false;
}

function isVerifiedKaratsuFinalPrediction(prediction) {
  const required = new Set(Array.isArray(prediction?.liveInput?.required)
    ? prediction.liveInput.required
    : []);
  return prediction?.engine === "karatsu_scenario_engine_v1_2"
    && prediction?.phase === "final"
    && prediction?.status === "complete"
    && prediction?.finalPredictionStatus === "complete"
    && prediction?.probabilityReviewStatus === "reviewed"
    && prediction?.probabilityFlow?.realtimeApplied === true
    && prediction?.probabilityFlow?.reviewed === true
    && prediction?.liveInput?.complete === true
    && ["direct", "exhibition", "original_exhibition"]
      .every((name) => required.has(name));
}

function isVerifiedKiryuFinalPrediction(prediction) {
  const required = new Set(Array.isArray(prediction?.liveInput?.required)
    ? prediction.liveInput.required
    : []);
  return prediction?.predictionStage === "live"
    && prediction?.phase === "final"
    && prediction?.status === "complete"
    && prediction?.finalPredictionStatus === "complete"
    && prediction?.probabilityReviewStatus === "reviewed"
    && prediction?.probabilityFlow?.realtimeApplied === true
    && prediction?.probabilityFlow?.reviewed === true
    && prediction?.liveInput?.complete === true
    && ["direct", "exhibition", "original_exhibition"]
      .every((name) => required.has(name))
    && hasCompleteProbabilityReview(prediction);
}

function probabilityReviewFromSnapshots(before, after) {
  const positions = ["win", "second", "third"];
  const mapsAreComplete = (prediction) => positions.every((position) => {
    const values = [1,2,3,4,5,6].map((laneNo) => (
      num(prediction?.[position]?.[String(laneNo)] ?? prediction?.[position]?.[laneNo], NaN)
    ));
    const total = values.reduce((sum, value) => sum + value, 0);
    return values.every(Number.isFinite) && total >= 99 && total <= 101;
  });
  if (!mapsAreComplete(before) || !mapsAreComplete(after)) return null;
  return Object.fromEntries([1,2,3,4,5,6].map((laneNo) => {
    const key = String(laneNo);
    const morningWin = num(before.win?.[key] ?? before.win?.[laneNo], 0);
    const morningSecond = num(before.second?.[key] ?? before.second?.[laneNo], 0);
    const morningThird = num(before.third?.[key] ?? before.third?.[laneNo], 0);
    const win = num(after.win?.[key] ?? after.win?.[laneNo], 0);
    const second = num(after.second?.[key] ?? after.second?.[laneNo], 0);
    const third = num(after.third?.[key] ?? after.third?.[laneNo], 0);
    return [key, {
      morningWin, morningSecond, morningThird, win, second, third,
      deltaWin: Math.round((win - morningWin) * 10) / 10,
      deltaSecond: Math.round((second - morningSecond) * 10) / 10,
      deltaThird: Math.round((third - morningThird) * 10) / 10,
    }];
  }));
}

function isVerifiedNarutoFinalPrediction(prediction) {
  const liveHistory = prediction?.prediction_history?.live;
  const liveRecord = Array.isArray(liveHistory) ? liveHistory[liveHistory.length - 1] : null;
  const livePrediction = liveRecord?.prediction;
  const input = liveRecord?.input || prediction?.inputSnapshot || {};
  const entries = Array.isArray(input.liveEntries) ? input.liveEntries : [];
  const required = ["exhibition_st", "exhibition_course", "lap_time", "turn_time", "straight_time"];
  const completeInputs = entries.length === 6
    && new Set(entries.map((row) => Number(row?.lane))).size === 6
    && entries.every((row) => required.every((key) => Number.isFinite(num(row?.[key], NaN))))
    && Number.isFinite(num(input.windSpeedMps, NaN))
    && Number.isFinite(num(input.waveHeightCm, NaN));
  return prediction?.phase === "final"
    && prediction?.predictionStage === "live"
    && prediction?.active_prediction_stage === "live"
    && String(prediction?.modelVersion || "").startsWith("naruto_v5_live_")
    && liveRecord?.stage === "live"
    && livePrediction?.predictionStage === "live"
    && livePrediction?.modelVersion === prediction.modelVersion
    && completeInputs
    && probabilityReviewFromSnapshots(livePrediction, prediction) !== null;
}

function hasCompleteProbabilityReview(prediction) {
  if (prediction?.probabilityReviewStatus !== "reviewed") return false;
  const rows = [1,2,3,4,5,6].map((laneNo) => (
    prediction.probabilityReview?.[laneNo]
      || prediction.probabilityReview?.[String(laneNo)]
  ));
  const complete = rows.every((review) => {
    return review && [
      "morningWin", "morningSecond", "morningThird",
      "win", "second", "third",
    ].every((key) => Number.isFinite(num(review[key], NaN)));
  });
  if (!complete) return false;
  return ["Win", "Second", "Third"].every((suffix) => {
    const before = rows.reduce((sum, review) => sum + num(review[`morning${suffix}`], 0), 0);
    const afterKey = suffix.toLowerCase();
    const after = rows.reduce((sum, review) => sum + num(review[afterKey], 0), 0);
    return before >= 99 && before <= 101 && after >= 99 && after <= 101;
  });
}

function normalizedExhibitionTime(value) {
  if (value === undefined || value === null || value === "" || value === "-") return null;
  const parsed = Number(String(value).trim());
  return Number.isFinite(parsed) && parsed >= 5 && parsed < 10
    ? Math.round(parsed * 100) / 100
    : null;
}

function exhibitionTimeFromRow(row) {
  if (!row) return null;
  for (const key of [
    "exhibition_time", "exhibitionTime", "display_time", "displayTime",
    "tenji_time", "tenjiTime", "show", "display", "time",
  ]) {
    const value = normalizedExhibitionTime(row[key]);
    if (value !== null) return value;
  }
  return null;
}

function kiryuExhibitionTimeFromRow(row) {
  if (!row) return null;
  for (const key of [
    "exhibition_time", "exhibitionTime", "display_time", "displayTime",
    "tenji_time", "tenjiTime", "show", "display", "time",
  ]) {
    const value = row[key];
    if (value === undefined || value === null || value === "" || value === "-") continue;
    const parsed = Number(String(value).trim());
    if (Number.isFinite(parsed) && parsed >= 5 && parsed < 10) return parsed;
  }
  return null;
}

function positiveNumber(value) {
  if (value === undefined || value === null || value === "" || value === "-") return null;
  const parsed = Number(String(value).trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function mergeOriginalExhibitionRows(existingOriginal, originalEntries, exhibitionEntries) {
  const current = existingOriginal && typeof existingOriginal === "object" ? existingOriginal : {};
  const originalByLane = Object.fromEntries((originalEntries || []).map((row) => [String(row.lane), row]));
  const exhibitionByLane = Object.fromEntries((exhibitionEntries || []).map((row) => [String(row.lane), row]));
  const merged = {};
  const isKiryu = currentVenueSlug === "kiryu";

  for (let laneNo = 1; laneNo <= 6; laneNo += 1) {
    const key = String(laneNo);
    const previous = current[key] || current[laneNo] || {};
    const original = originalByLane[key] || {};
    const exhibition = exhibitionByLane[key] || {};
    const exhibitionTimeReader = isKiryu ? kiryuExhibitionTimeFromRow : exhibitionTimeFromRow;
    const exhibitionTime = exhibitionTimeReader(exhibition)
      ?? exhibitionTimeReader({ exhibition_time: original.sum_exhibition })
      ?? exhibitionTimeReader(previous);
    const firstMetric = isKiryu
      ? firstValue(original.half_lap_time, previous.halfLap, previous.half_lap_time)
      : (currentVenueSlug === "naruto" ? original.lap_time : firstValue(original.lap_time, previous.lap));
    const lapNumber = positiveNumber(firstMetric);
    const sourceSum = positiveNumber(original.sum);
    const calculatedSum = lapNumber !== null && exhibitionTime !== null
      ? (isKiryu
        ? lapNumber + exhibitionTime
        : Math.round((lapNumber + exhibitionTime) * 100) / 100)
      : null;
    const sum = isKiryu
      ? calculatedSum
      : (sourceSum !== null
        ? sourceSum
        : (calculatedSum !== null ? calculatedSum : (currentVenueSlug === "naruto" ? null : firstValue(previous.sum, null))));
    merged[key] = {
      ...previous,
      ...(isKiryu ? { halfLap: firstMetric } : { lap: firstMetric }),
      turn: firstValue(original.turn_time, previous.turn),
      line: firstValue(original.straight_time, previous.line, previous.straight),
      exhibition_time: exhibitionTime,
      exhibition_rank: firstValue(exhibition.exhibition_rank, previous.exhibition_rank),
      exhibition_gap: firstValue(exhibition.exhibition_gap, previous.exhibition_gap),
      show: exhibitionTime,
      sum,
    };
  }

  const validSums = Object.values(merged)
    .map((row) => positiveNumber(row.sum))
    .filter((value) => value !== null);
  if (isKiryu && validSums.length !== 6) {
    for (const row of Object.values(merged)) row.sum_diff = null;
  } else if (validSums.length) {
    const average = validSums.reduce((total, value) => total + value, 0) / validSums.length;
    for (const row of Object.values(merged)) {
      const sum = positiveNumber(row.sum);
      row.sum_diff = isKiryu
        ? (sum !== null ? sum - average : null)
        : (sum !== null
          ? (average - sum).toFixed(2)
          : firstValue(row.sum_diff, row.diff, null));
    }
  }
  return merged;
}

// Validation-only official evidence display. Never feed it into prediction review.
async function loadPhase3OmuraEvidence() {
  const payload=currentPayload, target=race(), date=payload.date, raceNo=Number(currentRaceNo);
  const stillCurrent=()=>currentPayload===payload&&currentVenueSlug==="omura"&&Number(currentRaceNo)===raceNo;
  const previous=target._phase3OfficialEvidence;
  try {
    const cfg=await fetch("./cloudflare-reader-config.json",{cache:"no-store",signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error("config");return r.json()});
    const base=new URL(cfg.omuraEvidenceReader);
    if(base.protocol!=="https:"||!/^kyotei-phase3-omura-evidence-reader\.[a-z0-9-]+\.workers\.dev$/.test(base.hostname)||base.pathname!=="/"||base.search||base.hash||base.username||base.password)throw Error("reader");
    const res=await fetch(new URL("source/"+date+"/omura/"+String(raceNo).padStart(2,"0")+".json",base),{cache:"no-store",signal:AbortSignal.timeout(10000)});
    if(!stillCurrent())return;
    if(res.status===404){if(!previous)target._phase3EvidenceState="missing";return;}
    if(!res.ok)throw Error("reader");
    const d=await res.json();
    if(!stillCurrent())return;
    const entries=d.entries, cutoff=Date.parse(date+"T"+d.deadline+":00+09:00"), captured=Date.parse(d.fetched_at);
    const ids=new Map((target.racers||[]).map(r=>[Number(r.lane),Number(r.player_id)]));
    const six=xs=>xs.length===6&&[...xs].sort((a,b)=>a-b).join(",")==="1,2,3,4,5,6";
    if(d.date!==date||d.venue!=="omura"||d.race_no!==raceNo||d.status!=="verified_source_evidence"||d.engine_ready!==false||!Array.isArray(entries)||!six(entries.map(r=>r.lane))||!six(entries.map(r=>r.exhibition_course))||!entries.every(r=>ids.get(r.lane)===r.player_id&&["exhibition_time","turn_time","straight_time","tilt"].every(k=>Number.isFinite(r[k]))&&(Number.isFinite(r.lap_time)||(r.lap_time===null&&d.stabilizer===true))&&/^(?:F|L)?(?:0?\.\d{2}|\d{1,2})$/.test(r.start_raw))||!Number.isFinite(cutoff)||!Number.isFinite(captured)||captured>=cutoff||captured>Date.now())throw Error("identity");
    const weather=d.weather;
    if(!weather||!["air_c","water_c","wind_mps","wave_cm"].every(k=>Number.isFinite(weather[k])))throw Error("weather");
    if(previous&&Date.parse(previous.fetched_at)>captured)return;
    const last=Object.fromEntries(entries.map(r=>[String(r.lane),{time:r.exhibition_time,st_raw:r.start_raw,start_course:r.exhibition_course,tilt:r.tilt}]));
    const original=mergeOriginalExhibitionRows({},entries,entries);
    // Display fields only. The pinned morning prediction and its realtime fields
    // are deliberately untouched; no browser-side probability review is called.
    target._phase3OfficialEvidence=d;
    target._phase3EvidenceState="available";
    target.live={last,original,originalExhibitionAvailable:true,exhibitionStatus:"complete",weather:{weather:weather.condition,air:weather.air_c,water:weather.water_c,windDirection:weather.wind_direction,wind:weather.wind_mps,wave:weather.wave_cm,stabilizer:d.stabilizer===true?true:d.stabilizer===false?false:null,lapShortened:d.shortened_laps===true?true:d.shortened_laps===false?false:null},phase3OfficialEvidence:true};
    target._phase3Preview=null;
    if(/^[a-f0-9]{64}$/.test(d.content_sha256||"")){
      const url=new URL("diagnostic/"+date+"/omura/"+String(raceNo).padStart(2,"0")+".json",base);
      url.searchParams.set("sha256",d.content_sha256);
      try{
        const result=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(5000)});
        if(result.ok){
          const preview=await result.json();
          if(stillCurrent()&&target._phase3OfficialEvidence===d&&window.OmuraPreview?.valid(preview,d,manifest.phase3MorningCommit)){
            target._phase3Preview=preview;
            if(!preview.omuraAttack){
              try{
                const archivedUrl=new URL(url);archivedUrl.pathname=archivedUrl.pathname.replace("/diagnostic/","/archived-diagnostic/");
                const ar=await fetch(archivedUrl,{cache:"no-store",signal:AbortSignal.timeout(5000)});
                if(ar.ok){
                  const archive=await ar.json(),created=Date.parse(archive.archive_artifact_created_at);
                  if(stillCurrent()&&target._phase3Preview===preview&&archive.archive_only===true&&created>=captured&&created<cutoff&&window.OmuraPreview.valid(archive,d,manifest.phase3MorningCommit)&&Object.keys(preview).every(k=>JSON.stringify(preview[k])===JSON.stringify(archive[k]))&&window.OmuraPreview.project(archive).omuraAttack){
                    target._phase3Preview={...preview,omuraAttack:archive.omuraAttack};
                  }
                }
              }catch(_){}
            }
          }
        }
      }catch(_){}
    }
  }catch(_){if(stillCurrent()&&!previous)target._phase3EvidenceState="error";}
}
async function loadPhase3OmuraResult(){
  const payload=currentPayload,target=race(),date=payload.date,raceNo=Number(currentRaceNo);
  const cutoff=Date.parse(date+"T"+target.deadline+":00+09:00");
  if(!Number.isFinite(cutoff)||Date.now()<cutoff+9*60000)return;
  const stillCurrent=()=>currentPayload===payload&&currentVenueSlug==="omura"&&Number(currentRaceNo)===raceNo;
  try{
    const cfg=await fetch("./cloudflare-reader-config.json",{cache:"no-store",signal:AbortSignal.timeout(5000)}).then(r=>{if(!r.ok)throw Error("config");return r.json()});
    const base=new URL(cfg.omuraEvidenceReader);
    if(base.protocol!=="https:"||!/^kyotei-phase3-omura-evidence-reader\.[a-z0-9-]+\.workers\.dev$/.test(base.hostname)||base.pathname!=="/"||base.search||base.hash||base.username||base.password)throw Error("reader");
    const res=await fetch(new URL("result/"+date+"/omura/"+String(raceNo).padStart(2,"0")+".json",base),{cache:"no-store",signal:AbortSignal.timeout(5000)});
    if(!res.ok||!stillCurrent())return;
    const d=await res.json(),ids=new Map((target.racers||[]).map(x=>[Number(x.lane),Number(x.player_id)])),fetched=Date.parse(d.fetched_at),actualCutoff=Date.parse(date+"T"+d.deadline+":00+09:00");
    if(!stillCurrent()||d.schema!==1||d.date!==date||d.venue!=="omura"||d.race!==raceNo||d.origin!=="official_venue_result"||d.prediction_input!==false||d.morning_commit!==manifest.phase3MorningCommit||!Number.isFinite(fetched)||!Number.isFinite(actualCutoff)||fetched<actualCutoff+9*60000||fetched>Date.now()||!Array.isArray(d.entries)||d.entries.length!==6||new Set(d.entries.map(x=>x.lane)).size!==6||new Set(d.entries.map(x=>x.course)).size!==6||!d.entries.every((x,i)=>(x.place===i+1||(i>=3&&x.place==="転"))&&(i===0||d.entries[i-1].place!=="転"||x.place==="転")&&ids.get(x.lane)===x.player_id&&Number.isInteger(x.course)&&x.course>=1&&x.course<=6)||!Array.isArray(d.order)||d.order.join("-")!==d.entries.slice(0,3).map(x=>x.lane).join("-")||!Number.isInteger(d.payout3t)||d.payout3t<=0)return;
    target._phase3Result={...d,status:"ok",message:"Cloudflare公式結果（検証用）",fetchedAt:new Date(fetched).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"})};
  }catch(_){}
}
async function loadPhase3OmuraOdds(){
  const payload=currentPayload,target=race(),date=payload.date,raceNo=Number(currentRaceNo);
  const stillCurrent=()=>currentPayload===payload&&currentVenueSlug==="omura"&&Number(currentRaceNo)===raceNo;
  try{
    const cfg=await fetch("./cloudflare-reader-config.json",{cache:"no-store",signal:AbortSignal.timeout(5000)}).then(r=>{if(!r.ok)throw Error("config");return r.json()});
    const base=new URL(cfg.omuraEvidenceReader);
    if(base.protocol!=="https:"||!/^kyotei-phase3-omura-evidence-reader\.[a-z0-9-]+\.workers\.dev$/.test(base.hostname)||base.pathname!=="/"||base.search||base.hash||base.username||base.password)throw Error("reader");
    const res=await fetch(new URL("odds/"+date+"/omura/"+String(raceNo).padStart(2,"0")+".json",base),{cache:"no-store",signal:AbortSignal.timeout(5000)});
    if(!res.ok||!stillCurrent())return;
    const d=await res.json(),fetched=Date.parse(d.fetched_at),updated=Date.parse(d.source_updated_at),cutoff=Date.parse(date+"T"+d.deadline+":00+09:00");
    if(!stillCurrent()||d.schema!==1||d.date!==date||d.venue!=="omura"||d.race!==raceNo||d.origin!=="official_venue_odds"||d.prediction_input!==false||d.morning_commit!==manifest.phase3MorningCommit||![fetched,updated,cutoff].every(Number.isFinite)||updated>fetched||fetched>=cutoff||fetched>Date.now()||Object.keys(d.odds??{}).length!==120||!Object.entries(d.odds).every(([k,v])=>/^[1-6]-[1-6]-[1-6]$/.test(k)&&new Set(k.split("-")).size===3&&typeof v==="number"&&Number.isFinite(v)&&v>=1))return;
    if(!target._phase3Odds||Date.parse(target._phase3Odds.source_updated_at)<=updated)target._phase3Odds=d;
  }catch(_){}
}
async function loadPhase3AshiyaResult(){
  const payload=currentPayload,target=race(),date=payload.date,raceNo=Number(currentRaceNo);
  const cutoff=Date.parse(date+"T"+target.deadline+":00+09:00");
  if(!Number.isFinite(cutoff)||Date.now()<cutoff+9*60000)return;
  const stillCurrent=()=>currentPayload===payload&&currentVenueSlug==="ashiya"&&Number(currentRaceNo)===raceNo;
  try{
    const base=new URL("https://kyotei-phase3-ashiya-odds-result-reader.sinz1981.workers.dev/");
    const res=await fetch(new URL("result/"+date+"/ashiya/"+String(raceNo).padStart(2,"0")+".json",base),{cache:"no-store",signal:AbortSignal.timeout(5000)});
    if(!res.ok||!stillCurrent())return;
    const d=await res.json(),ids=new Map((target.racers||[]).map(x=>[Number(x.lane),Number(x.player_id)])),fetched=Date.parse(d.fetched_at),actualCutoff=Date.parse(date+"T"+d.deadline+":00+09:00");
    if(!stillCurrent()||d.schema!==1||d.date!==date||d.venue!=="ashiya"||d.race!==raceNo||!["official_venue_result","ashiya_official_display_result"].includes(d.origin)||d.prediction_input!==false||d.deadline!==target.deadline||d.morning_commit!==manifest.phase3MorningCommit||!Number.isFinite(fetched)||!Number.isFinite(actualCutoff)||fetched<actualCutoff+9*60000||fetched>Date.now()||!Array.isArray(d.entries)||d.entries.length!==6||new Set(d.entries.map(x=>x.lane)).size!==6||new Set(d.entries.map(x=>x.course)).size!==6||!d.entries.every((x,i)=>x.place===i+1&&ids.get(x.lane)===x.player_id&&Number.isInteger(x.course)&&x.course>=1&&x.course<=6)||!Array.isArray(d.order)||d.order.join("-")!==d.entries.slice(0,3).map(x=>x.lane).join("-")||!Number.isInteger(d.payout3t)||d.payout3t<=0||!(d.origin==="ashiya_official_display_result"?d.popularity3t===null:Number.isInteger(d.popularity3t)&&d.popularity3t>=1&&d.popularity3t<=120))return;
    target._phase3Result={...d,status:"ok",message:"Cloudflare公式結果（検証用）",fetchedAt:new Date(fetched).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"})};
  }catch(_){}
}
async function loadPhase3AshiyaOdds(){
  const payload=currentPayload,target=race(),date=payload.date,raceNo=Number(currentRaceNo);
  const stillCurrent=()=>currentPayload===payload&&currentVenueSlug==="ashiya"&&Number(currentRaceNo)===raceNo;
  try{
    const base=new URL("https://kyotei-phase3-ashiya-odds-result-reader.sinz1981.workers.dev/");
    const res=await fetch(new URL("odds/"+date+"/ashiya/"+String(raceNo).padStart(2,"0")+".json",base),{cache:"no-store",signal:AbortSignal.timeout(5000)});
    if(!res.ok||!stillCurrent())return;
    const d=await res.json(),fetched=Date.parse(d.fetched_at),updated=Date.parse(d.source_updated_at),cutoff=Date.parse(date+"T"+target.deadline+":00+09:00");
    const sourceTimeOK=(d.origin==="ashiya_official_display_odds"&&d.source_updated_at===null)||(d.origin==="official_venue_odds"&&Number.isFinite(updated)&&updated<=fetched&&updated>=fetched-60*60000);
    if(!stillCurrent()||d.schema!==1||d.date!==date||d.venue!=="ashiya"||d.race!==raceNo||!sourceTimeOK||d.prediction_input!==false||(d.deadline!==target.deadline&&d.deadline!==target._phase3SupersededDeadline)||d.morning_commit!==manifest.phase3MorningCommit||![fetched,cutoff].every(Number.isFinite)||fetched<cutoff-25*60000||fetched>=cutoff||fetched>Date.now()||Object.keys(d.odds??{}).length!==120||!Object.entries(d.odds).every(([k,v])=>/^[1-6]-[1-6]-[1-6]$/.test(k)&&new Set(k.split("-")).size===3&&typeof v==="number"&&Number.isFinite(v)&&v>=1))return;
    if(!target._phase3Odds||Date.parse(target._phase3Odds.fetched_at)<=fetched)target._phase3Odds=d;
  }catch(_){}
}
function phase3OddsMode(){return window.KYOTEI_VALIDATION_MODE&&manifest?.phase3Origin==="shared_existing_morning"&&["omura","ashiya"].includes(currentVenueSlug);}
// Archived race evidence is deliberately isolated from race.live and predictions.
async function loadPhase3AshiyaArchive(){
  const payload=currentPayload,target=race(),date=payload.date,raceNo=Number(currentRaceNo);
  const stillCurrent=()=>currentPayload===payload&&currentVenueSlug==="ashiya"&&Number(currentRaceNo)===raceNo;
  try{
    let d;
    const path=date+"/ashiya/"+String(raceNo).padStart(2,"0")+".json";
    try{
      d=await fetch("https://kyotei-phase3-ashiya-display.sinz1981.workers.dev/display/"+path,{cache:"no-store",signal:AbortSignal.timeout(5000)}).then(r=>{if(!r.ok)throw Error("display");return r.json()});
    }catch(_){
      d=await fetch("./cloudflare-data/archived-evidence/"+path,{cache:"no-store",signal:AbortSignal.timeout(5000)}).then(r=>{if(!r.ok)throw Error("archive");return r.json()});
    }
    const cutoff=Date.parse(date+"T"+target.deadline+":00+09:00"),captured=Date.parse(d.fetched_at);
    const ids=new Map((target.racers||[]).map(r=>[Number(r.lane),Number(r.player_id)]));
    const six=xs=>Array.isArray(xs)&&xs.length===6&&xs.map(Number).sort((a,b)=>a-b).join(",")==="1,2,3,4,5,6";
    if(!stillCurrent()||d.schema!==1||d.venue!=="ashiya"||d.date!==date||d.race_no!==raceNo||(d.deadline!==target.deadline&&!(d.deadline===target._phase3SupersededDeadline&&d.archive_only===false&&captured>=cutoff-25*60000&&captured<cutoff))||d.morning_commit!==manifest.phase3MorningCommit||!["official_venue_archived_exhibition","official_venue_display_exhibition"].includes(d.origin)||d.prediction_input!==false||d.publishable!==false||d.diagnostic_only!==true||!Number.isFinite(cutoff)||!Number.isFinite(captured)||(d.origin==="official_venue_archived_exhibition"?captured<cutoff:d.official_deadline_verified!==false||d.archive_only!==(captured>=cutoff))||captured>Date.now()||!Array.isArray(d.before)||!Array.isArray(d.original)||!six(d.before.map(x=>x.lane))||!six(d.before.map(x=>x.exhibition_course))||!six(d.original.map(x=>x.lane))||!d.before.every(x=>ids.get(x.lane)===x.player_id&&/^(?:F|L)?(?:0?\.\d{2})$/.test(x.start_raw))||!d.original.every(x=>Number.isFinite(x.tilt)&&["exhibition_time","turn_time","straight_time"].every(k=>Number.isFinite(x[k])&&x[k]>0)&&(x.lap_time===null||(Number.isFinite(x.lap_time)&&x.lap_time>0))))return;
    const w=d.weather;
    if(!w||!["wind_speed","wave_height","air_temperature","water_temperature"].every(k=>Number.isFinite(w[k]))||!w.weather||!w.wind_direction_text)return;
    const entries=d.before.map(x=>({...d.original.find(o=>o.lane===x.lane),...x}));
    const last=Object.fromEntries(entries.map(x=>[String(x.lane),{time:x.exhibition_time,st_raw:x.start_raw,start_course:x.exhibition_course,tilt:x.tilt}]));
    const original=mergeOriginalExhibitionRows({},entries,entries);
    // Reuse verified shadow exhibition solely for the independent display model.
    // An archive collected after cutoff (or an outdated schedule) cannot update the map.
    if (d.origin==="official_venue_display_exhibition" && d.archive_only===false && d.deadline===target.deadline && captured>=cutoff-25*60000 && captured<cutoff) {
      const common={date,venue:"ashiya",race_no:raceNo,status:"complete",fetched_at:d.fetched_at};
      const actual_entry=[...d.before].sort((a,b)=>a.exhibition_course-b.exhibition_course).map(x=>x.lane);
      const docs={
        direct:{...common,data:{...w,actual_entry,racers:d.before}},
        exhibition:{...common,data:{entries}},
        original_exhibition:{...common,data:{entries:d.original}}
      };
      if (!target._phase3AshiyaAttackDocs || Date.parse(target._phase3AshiyaAttackDocs.direct.fetched_at)<=captured) target._phase3AshiyaAttackDocs=docs;
    }
    target._phase3AshiyaArchive={fetched_at:d.fetched_at,archive_only:captured>=cutoff,display:{last,original,originalExhibitionAvailable:true,exhibitionStatus:"complete",phase3OfficialEvidence:true,weather:{weather:w.weather,air:w.air_temperature,water:w.water_temperature,windDirection:w.wind_direction_text,wind:w.wind_speed,wave:w.wave_height}}};
  }catch(_){}
}
async function loadPhase3AshiyaEngine(){
  const payload=currentPayload,target=race(),date=payload.date,raceNo=Number(currentRaceNo);
  try{
    const p=await fetch("https://kyotei-phase3-ashiya-display.sinz1981.workers.dev/diagnostic/"+date+"/ashiya/"+String(raceNo).padStart(2,"0")+".json",{cache:"no-store",signal:AbortSignal.timeout(5000)}).then(r=>{if(!r.ok)throw Error("diagnostic");return r.json()});
    const cutoff=Date.parse(date+"T"+target.deadline+":00+09:00");
    const completed=Date.parse(p.published_at), captured=Date.parse(p.source_fetched_at);
    const v=p.prediction?.preds;
    if(currentPayload!==payload||currentVenueSlug!=="ashiya"||Number(currentRaceNo)!==raceNo||p.date!==date||p.venue!=="ashiya"||p.race!==raceNo||p.deadline!==target.deadline||p.morning_commit!==manifest.phase3MorningCommit||!["9e1629ff437d120aec7a691cad25fad3aa748948","a53de8817a886852e1c5d94248c4169328303d7a"].includes(p.engine_commit)||p.diagnostic_only!==true||p.publishable!==false||p.official_deadline_verified!==true||!Number.isFinite(cutoff)||!Number.isFinite(captured)||!Number.isFinite(completed)||!(captured<=completed&&completed<cutoff&&completed<=Date.now())||v?.active_prediction_stage!=="live"||v.tickets?.length!==10||v.flyPrediction?.tickets?.length!==10||!["S","A","B","見"].includes(v.sab))return;
    target._phase3AshiyaEngine={...v,predictionStage:{...v.predictionStage,label:"本予想（検証）",badge:"本予想（検証）"}};
  }catch(_){}
}
async function fetchWakamatsuShadow(date,raceNo,kind,payload,target,venue="wakamatsu"){
  try{
    const url="https://kyotei-phase3-"+venue+"-live-reader.sinz1981.workers.dev/live/"+date+"/"+raceNo+"/"+kind+".json";
    const r=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(5000)});if(!r.ok)return null;
    const d=await r.json(),cut=Date.parse(date+"T"+d.deadline+":00+09:00"),t=Date.parse(d.fetched_at);
    if(currentPayload!==payload||race()!==target||d.schema!==1||d.venue!==venue||d.date!==date||Number(d.race_no)!==Number(raceNo)||d.morning_commit!==manifest.phase3MorningCommit||!(kind==="original_exhibition_partial"?d.status==="partial"&&d.complete===false&&d.source==="official_wakamatsu_venue":d.status==="complete"&&d.complete===true)||!d.data||!Number.isFinite(t)||t>Date.now())return null;
    const officialFinal=kind==="result"&&d.source==="official_wakamatsu_result"&&d.official_result_final===true&&d.deadline===null;
    if(!officialFinal&&(!Number.isFinite(cut)||!(kind==="result"?t>=cut+9*60000:cut-25*60000<=t&&t<cut)))return null;
    if(officialFinal){const v=d.data;if(v.entries?.length!==6||v.order?.length!==3||v.order.join("-")!==v.entries.slice(0,3).map(x=>x.lane).join("-")||v.entries.some((x,i)=>x.place!==i+1&&!(i>=3&&x.place===null&&["転","落","沈","失","妨","エ","不"].includes(x.finish_status)))||v.entries.some((x,i)=>x.place!==null&&v.entries.slice(0,i).some(y=>y.place===null))||!Number.isInteger(v.payout3t)||v.payout3t<=0||!Number.isInteger(v.popularity3t)||v.popularity3t<1||v.popularity3t>120)return null;}
    if(["direct","exhibition","original_exhibition","original_exhibition_partial","result"].includes(kind)){
      const rows=kind==="direct"?d.data.racers:d.data.entries;
      const ids=new Map((target.racers||[]).map(x=>[Number(x.lane),Number(x.player_id)]));
      if(!Array.isArray(rows)||rows.length!==6||new Set(rows.map(x=>x.lane)).size!==6||rows.some(x=>ids.get(x.lane)!==x.player_id))return null;
    }
    if(kind==="original_exhibition_partial"&&(!d.data.entries.every(x=>["lap_time","turn_time","straight_time"].every(k=>x[k]===null||(Number.isFinite(x[k])&&x[k]>0))&&["lap_time","turn_time","straight_time"].some(k=>Number.isFinite(x[k])))||!d.data.entries.some(x=>["lap_time","turn_time","straight_time"].some(k=>x[k]===null))))return null;
    if(kind==="odds"&&(Object.keys(d.data.odds||{}).length!==120||Object.values(d.data.odds).some(x=>!Number.isFinite(x)||x<1)))return null;
    if(kind==="prediction"){
      const end=Date.parse(d.completed_at),p=d.data.predictionFinal;
      if(d.engine_commit!==(venue==="fukuoka"?"08c69cf039a56d159eeec48e4f684a1f5896ff21":"9e1629ff437d120aec7a691cad25fad3aa748948")||d.prediction_input_before_cutoff!==true||!(t<=end&&end<cut&&end<=Date.now())||p?.finalPredictionStatus!=="complete"||p.tickets?.length!==10||(venue==="wakamatsu"&&p.flyPrediction?.tickets?.length!==10))return null;
    }
    return d;
  }catch(_){return null;}
}

async function loadLiveRace() {
  if (!currentPayload || !currentVenueSlug) return;
  if(window.KYOTEI_VALIDATION_MODE && manifest?.phase3Origin==="shared_existing_morning" && currentVenueSlug==="ashiya")return Promise.all([loadPhase3AshiyaArchive(),loadPhase3AshiyaEngine(),loadPhase3AshiyaResult(),loadPhase3AshiyaOdds()]);
  if (window.KYOTEI_VALIDATION_MODE && manifest?.phase3Origin === "shared_existing_morning" && currentVenueSlug === "omura") return Promise.all([loadPhase3OmuraEvidence(),loadPhase3OmuraResult(),loadPhase3OmuraOdds()]);
  const date = currentPayload.date;
  const raceNo = String(currentRaceNo).padStart(2, "0");
  const root = `${date}/${currentVenueSlug}/${raceNo}`;
  const wakaShadow=window.KYOTEI_VALIDATION_MODE&&manifest?.phase3Origin==="shared_existing_morning"&&["wakamatsu","fukuoka"].includes(currentVenueSlug);
  const payload=currentPayload,target=race();
  const names = ["direct", "exhibition", "original_exhibition", "odds", "result",...(wakaShadow?["prediction",...(currentVenueSlug==="wakamatsu"?["original_exhibition_partial"]:[])]:[])];
  const documents = {};
  await Promise.all(names.map(async (name) => {
    try {
      documents[name] = wakaShadow?await fetchWakamatsuShadow(date,raceNo,name,payload,target,currentVenueSlug):await fetchLiveJson(`${root}/${name}.json`);
    } catch (_) {
      documents[name] = null;
    }
  }));
  if(wakaShadow){
    if(currentPayload!==payload||race()!==target)return;
    const newest=Object.entries(documents).filter(([k,v])=>k!=="result"&&v).map(([,v])=>v).sort((x,y)=>Date.parse(y.fetched_at)-Date.parse(x.fetched_at))[0];
    if(newest){target.deadline=newest.deadline;for(const k of names)if(k!=="result"&&documents[k]&&documents[k].deadline!==newest.deadline)documents[k]=null;}
    const d=documents.prediction;
    if(d){
      target.predictionFinal=d.data.predictionFinal;
      if(d.data.predictionPre)target.predictionPre=d.data.predictionPre;
      if(d.data.prediction)target.prediction=d.data.prediction;
      if(d.data.preds)payload.preds[String(currentRaceNo)]=d.data.preds;
    }
  }
  const prediction = pred();
  const currentRace = race();
  const realtime = { ...(currentRace.live || prediction.realtime || {}) };
  const direct = documents.direct;
  const exhibition = documents.exhibition;
  const original = documents.original_exhibition;
  const odds = documents.odds;
  const result = documents.result;
  realtime.exhibitionStatus = exhibition?.status || realtime.exhibitionStatus || "missing";

  if (validLiveDocument(direct, "direct")) {
    const weather = direct.data || {};
    realtime.weather = {
      weather: weather.weather,
      air: weather.air_temperature,
      water: weather.water_temperature,
      windDirection: weather.wind_direction,
      wind: weather.wind_speed,
      wave: weather.wave_height,
      stabilizer: weather.stabilizer,
      lapShortened: weather.lap_shortened,
    };
  }
  const directRacers = Object.fromEntries(
    (validLiveDocument(direct, "direct") ? (direct.data.racers || []) : [])
      .map((row) => [String(row.lane), row])
  );
  if (validLiveDocument(exhibition, "exhibition")) {
    realtime.last = Object.fromEntries((exhibition.data.entries || []).map((row) => [
      String(row.lane),
      {
        time: exhibitionTimeFromRow(row),
        time_rank: row.exhibition_rank,
        st: row.start_time,
        st_rank: row.start_rank,
        st_raw: row.start_raw,
        start_course: row.exhibition_course,
        tilt: row.tilt ?? directRacers[String(row.lane)]?.tilt,
        weight: directRacers[String(row.lane)]?.weight,
        adjust: directRacers[String(row.lane)]?.weight_adjustment,
        part: directRacers[String(row.lane)]?.parts_exchange,
      },
    ]));
  }
  const fullOriginalRows = completeOriginalExhibitionRows(original);
  const partialOriginalRows = wakaShadow && !fullOriginalRows ? documents.original_exhibition_partial?.data?.entries : null;
  const originalRows = fullOriginalRows || partialOriginalRows;
  realtime.originalPartial = Boolean(partialOriginalRows);
  realtime.originalExhibitionAvailable = Boolean(originalRows);
  if (originalRows) {
    realtime.original = mergeOriginalExhibitionRows(
      partialOriginalRows ? {} : realtime.original || {},
      originalRows,
      validLiveDocument(exhibition, "exhibition") ? exhibition.data.entries : [],
    );
  }
  currentRace.live = realtime;
  prediction.realtime = realtime;
  if (validLiveDocument(odds, "odds")) {
    prediction.odds = { ...(prediction.odds || {}), ...(odds.data.odds || {}) };
    currentRace.odds = { ...(currentRace.odds || {}), ...(odds.data.odds || {}) };
    prediction.oddsMeta = {
      count: Object.keys(odds.data.odds || {}).length,
      complete: odds.complete === true,
      fetchedAt: odds.fetched_at,
    };
  }
  // Venue-specific final predictions must come from their server-side engines.
  // Keep this legacy browser review available to other venues only.
  if (currentPredictionAvailable && !["tokoname", "toda", "ashiya", "wakamatsu", "shimonoseki", "fukuoka", "karatsu", "naruto", "kiryu"].includes(currentVenueSlug)) {
    applyLivePredictionReview(prediction, { direct, exhibition, original_exhibition: original, odds });
  }
  if (validLiveDocument(result, "result")) {
    prediction.result = {
      status: "ok",
      message: "結果取得済み",
      order: Array.isArray(result.data.order) ? result.data.order.join("-") : result.data.order,
      payout3t: result.data.payout3t,
      popularity3t: result.data.popularity3t,
      kimarite: result.data.kimarite,
      fetchedAt: result.fetched_at,
    };
    currentRace.result = { ...prediction.result };
  }
}

function hasCompletedFinalPrediction(raceData) {
  const finalPrediction = raceData?.predictionFinal;
  return Boolean(
    (
      finalPrediction
      && (
        finalPrediction.status === "complete"
        || (
          finalPrediction.phase === "final"
          && finalPrediction.finalPredictionStatus === "complete"
        )
      )
    )
    || (
      currentVenueSlug === "kiryu"
      && isVerifiedKiryuFinalPrediction(finalPrediction)
    )
    || isVerifiedTokonameFinalPrediction(raceData?.prediction)
  );
}

function applyWakamatsuTwoDayTide(payload, t) {
  const date = payload.date;
  if (!Array.isArray(t?.events) || !t.sourceUrl?.startsWith("https://tide.chowari.jp/40/401005/20852/")) return false;
  const tomorrow = new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0,10);
  const groups = [date, tomorrow].map(day => t.events.filter(e => e.date === day));
  for(const events of groups) {
    if(events.length<2 || new Set(events.map(e=>e.type)).size!==2 || events.some(e=>!["high","low"].includes(e.type)||tideMinutes(e.time)===null||!Number.isInteger(e.level)) || new Set(events.map(e=>tideMinutes(e.time))).size!==events.length) return false;
    events.sort((a,b)=>tideMinutes(a.time)-tideMinutes(b.time));
  }
  const translate = events => events.map(e=>({...e,type:e.type==="high"?"満潮":"干潮"}));
  payload.tide={...payload.tide,date,status:"ok",sourceUrl:t.sourceUrl,events:translate(groups[0]),nextDayEvents:translate(groups[1])};
  if(t.fetchedAt) payload.tide.fetchedAt=t.fetchedAt;
  prepareDeadlineTides(payload);
  return true;
}

async function loadPhase3WakamatsuTide(payload) {
  if(!window.KYOTEI_VALIDATION_MODE||payload?.venueId!=="wakamatsu"||manifest?.phase3Origin!=="shared_existing_morning")return;
  const date=payload.date;
  const identity=d=>d?.schema===1&&d.date===date&&d.venue==="wakamatsu"&&d.morning_commit===manifest.phase3MorningCommit;
  // Keep the immutable morning payload separate; prefer the verified 1R refresh.
  const [morning,fresh] = await Promise.allSettled([
    fetchJsonOnce("phase3-wakamatsu-tide-extension.json"),
    fetch("https://kyotei-phase3-wakamatsu-tide-reader.sinz1981.workers.dev/tide/"+date+".json",{cache:"no-store",signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r.json():null)
  ]);
  try {
    const d=morning.value;
    if(identity(d)&&d.origin==="validated_morning_tide_display_only") applyWakamatsuTwoDayTide(payload,d.tide);
  }catch(_){/* preserve original morning */}
  try {
    const d=fresh.value;
    if(!identity(d))return;
    const t=d.tide,cutoff=Date.parse(date+"T"+d.first_deadline+":00+09:00"),fetched=Date.parse(t?.fetchedAt),verified=Date.parse(d.verified_at);
    if(t?.status!=="ok"||t.fresh!==true||t.targetDate!==date||t.sourceDate!==date||![cutoff,fetched,verified].every(Number.isFinite)||!(cutoff-25*60000<=fetched&&fetched<=verified&&verified<cutoff&&verified<=Date.now()))return;
    applyWakamatsuTwoDayTide(payload,t);
  }catch(_){/* preserve validated morning tide */}
}

async function refreshWakamatsuVenuePayload() {
  if (!currentVenueSlug || !currentPayload) return false;

  const venueSlug = currentVenueSlug;
  const payloadDate = currentPayload.date;
  const venue = manifest?.venues?.find((item) => item.slug === venueSlug);
  if (!venue?.dataPath) return false;

  const latestPayload = await fetchJson(venue.dataPath);
  await applyAshiyaScheduleCorrection(latestPayload);
  const races = Array.isArray(latestPayload.races) ? latestPayload.races : [];
  const complete = races.length === 12 && races.every((raceData) =>
    Array.isArray(raceData.racers) && raceData.racers.length === 6
  );
  const previousFreshness = typeof currentVenuePayloadFreshness === "undefined"
    ? currentPayload
    : currentVenuePayloadFreshness;

  // Do not let an old response replace a view opened while fetching, or roll
  // a completed LIVE stage back to an earlier GitHub Raw response.
  if (
    currentVenueSlug !== venueSlug
    || currentPayload?.date !== payloadDate
    || latestPayload.date !== payloadDate
    || latestPayload.date !== venue.date
    || !complete
    || (
      previousFreshness
      && typeof compareJsonFreshness === "function"
      && compareJsonFreshness(latestPayload, previousFreshness) <= 0
    )
  ) return false;

  const previousRaces = new Map(
    (currentPayload.races || []).map((raceData) => [Number(raceData.race), raceData])
  );
  for (const raceData of races) {
    const previousPre = previousRaces.get(Number(raceData.race))?.predictionPre;
    if (!raceData.predictionPre && previousPre) raceData.predictionPre = previousPre;
  }

  latestPayload.venue = latestPayload.venue || venue.name;
  latestPayload.date = latestPayload.date || venue.date || manifest.date;
  latestPayload.eventDayLabel = latestPayload.eventDayLabel || venue.eventDayLabel || "";
  latestPayload.eventDay = latestPayload.eventDay || venue.eventDay || "";
  await loadPhase3WakamatsuTide(latestPayload);
  prepareDeadlineTides(latestPayload);
  currentPayload = latestPayload;
  if (typeof currentVenuePayloadFreshness !== "undefined") {
    currentVenuePayloadFreshness = cloneJson(latestPayload);
  }
  return true;
}

async function refreshSiteBuildIfStale() {
  try {
    const response = await fetch(`${location.pathname}?build_check=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) return false;
    const html = await response.text();
    const deployedBuild = html.match(/var build = "([^"]+)"/)?.[1];
    if (!deployedBuild || deployedBuild === SITE_BUILD) return false;
    const nextUrl = new URL(location.href);
    nextUrl.searchParams.set("v", deployedBuild);
    location.replace(nextUrl.toString());
    return true;
  } catch (_) {
    return false;
  }
}

function startLiveRefresh() {
  if (liveRefreshTimer) clearInterval(liveRefreshTimer);
  let refreshInFlight = false;
  const refreshInterval = 30 * 1000;
  liveRefreshTimer = setInterval(async () => {
    if (document.hidden || !currentVenueSlug || !currentPayload || refreshInFlight) return;
    refreshInFlight = true;
    try {
      if (["ashiya", "tokoname", "wakamatsu", "karatsu", "kiryu"].includes(currentVenueSlug) && await refreshSiteBuildIfStale()) return;
      await refreshWakamatsuVenuePayload();
      await loadLiveRace();
      renderPane();
      $("syncState").textContent = window.KYOTEI_VALIDATION_MODE && manifest?.phase3Origin === "shared_existing_morning" ? "検証JSON" : "LIVE JSON";
    } catch (_) {
      $("syncState").textContent = "LIVE待機";
    } finally {
      refreshInFlight = false;
    }
  }, refreshInterval);
}

function parseRoute() {
  const raw = location.hash.replace(/^#/, "");
  if (!raw) return {};
  const params = new URLSearchParams(raw);
  return {
    venue: params.get("venue") || "",
    race: Number(params.get("race") || ""),
    pane: params.get("pane") || "",
  };
}

function updateRoute() {
  if (!currentVenueSlug || !currentPayload) return;
  const params = new URLSearchParams();
  params.set("venue", currentVenueSlug);
  params.set("race", String(currentRaceNo));
  params.set("pane", currentPane);
  history.replaceState(null, "", `${location.pathname}${location.search}#${params.toString()}`);
}

function clearRoute() {
  currentVenueSlug = "";
  history.replaceState(null, "", `${location.pathname}${location.search}`);
}

async function init() {
  try {
    $("syncState").textContent = "LOADING";
    manifest = await fetchJson("manifest.json");
    $("syncState").textContent = window.KYOTEI_VALIDATION_MODE && manifest?.phase3Origin === "shared_existing_morning" ? "検証JSON" : "LIVE JSON";
    renderTop();
    startTopClock();
    const route = parseRoute();
    if (route.venue) await openVenue(route.venue, route);
  } catch (err) {
    $("syncState").textContent = "ERROR";
    $("venueGrid").innerHTML = `<div class="error">JSONを読み込めませんでした。<br>${err.message}<br><span class="note">config.js の KYOTEI_DATA_BASE を確認してください。</span></div>`;
  }
}
function venueScheduleState(venue, now = Date.now()) {
  const date = String(manifest?.date || "");
  const jstDate = new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date !== jstDate) return null;

  const rows = Array.isArray(venue?.deadlines) ? venue.deadlines : [];
  if (rows.length !== 12) return null;
  const schedule = rows.map((row, index) => {
    const raceNo = Number(row?.race);
    const deadline = String(row?.deadline || "");
    if (raceNo !== index + 1 || !/^\d{1,2}:\d{2}$/.test(deadline)) return null;
    const [hour, minute] = deadline.split(":").map(Number);
    if (hour > 23 || minute > 59) return null;
    const [year, month, day] = date.split("-").map(Number);
    return {
      raceNo,
      deadline,
      time: Date.UTC(year, month - 1, day, hour - 9, minute),
    };
  });
  if (schedule.some((row) => !row)) return null;

  const nextRace = schedule.find((row) => now <= row.time);
  if (!nextRace) return { ended: true, warning: false };
  return {
    ended: false,
    warning: now >= nextRace.time - 5 * 60 * 1000,
    raceNo: nextRace.raceNo,
    deadline: nextRace.deadline,
  };
}

function renderTop(now = Date.now()) {
  $("dateTitle").textContent = `${manifest.date || ""} のレース`;
  $("venueGrid").innerHTML = (manifest.venues || []).map((v) => {
    const eventLabel = `<b>${esc(v.eventDayLabel || "開催日目不明")}</b>`;
    const rawSpecialEventLabel = String(v.eventLabel || "");
    const gradeMatch = rawSpecialEventLabel.match(/^((?:SG|G[123])(?:・(?:SG|G[123]))*)(?=$|｜)/);
    const gradeBadges = gradeMatch
      ? gradeMatch[1].split("・").map((grade) => `<span class="venue-event-grade ${grade === "SG" ? "sg" : "g"}">${esc(grade)}</span>`).join("・")
      : "";
    const specialEventLabel = rawSpecialEventLabel
      ? gradeMatch
        ? `<strong class="venue-event-label">${gradeBadges}${esc(rawSpecialEventLabel.slice(gradeMatch[1].length))}</strong>`
        : `<strong class="venue-event-label">${esc(rawSpecialEventLabel)}</strong>`
      : "";
    const schedule = v.open ? venueScheduleState(v, now) : null;
    const scheduleClass = schedule?.warning ? " deadline-warning" : "";
    const deadlineText = schedule
      ? schedule.ended
        ? '<span class="venue-next-race">本日終了</span>'
        : `<span class="venue-next-race${schedule.warning ? " warning" : ""}">${schedule.raceNo}R ${esc(schedule.deadline)}</span>`
      : `1R締切 ${esc(v.firstDeadline || "-")}`;
    if (v.open && (v.predictionStatus === "unavailable" || v.prediction_status === "unavailable")) return `<button class="venue${scheduleClass}" onclick="openVenue('${v.slug}')">
      <div class="venue-status off">予想準備中</div>
      <h2>${v.name}</h2>
      <p>当日用予想データ未生成<br>${v.entryCount || 0}R分 / ${deadlineText}</p>
      <strong>レース情報を見る</strong>
    </button>`;
    if (window.KYOTEI_VALIDATION_MODE && v.availabilityReason === "outside_phase3_five_scope") return `<div class="venue off"><div class="venue-status off">検証対象外</div><h2>${esc(v.name)}</h2><p>先行5会場のみ検証中</p></div>`;
    if (window.KYOTEI_VALIDATION_MODE && ["phase3_morning_not_verified","optional_morning_not_verified"].includes(v.availabilityReason)) return `<div class="venue off"><div class="venue-status off">朝データ未検証</div><h2>${esc(v.name)}</h2><p>締切前データを確認できないため停止中</p></div>`;
    if (!v.open) return `<div class="venue off">
      <div class="venue-status off">非開催</div>
      <h2>${v.name}</h2>
      <p>本日データなし</p>
    </div>`;
    return `<button class="venue${scheduleClass}" onclick="openVenue('${v.slug}')">
      <div class="venue-status on">${specialEventLabel}<span>開催</span>${eventLabel}</div>
      <h2>${v.name}</h2>
      <p>${v.entryCount || 0}R分<br>${deadlineText}</p>
      <strong>予想を見る</strong>
    </button>`;
  }).join("");
}

function startTopClock() {
  if (topClockTimer) clearInterval(topClockTimer);
  topClockTimer = setInterval(() => {
    if (!document.hidden && manifest && !$("topView").hidden) renderTop();
  }, 30 * 1000);
}

async function openVenue(slug, route = {}) {
  const v = manifest.venues.find((x) => x.slug === slug);
  if (!v || !v.open || Number(v.entryCount) !== 12 || !v.dataPath) {
    currentPayload = null;
    currentVenuePayloadFreshness = null;
    currentVenueSlug = "";
    showView("top");
    history.replaceState(null, "", `${location.pathname}${location.search}`);
    return;
  }
  $("syncState").textContent = "FETCH";
  const payload = await fetchJson(v.dataPath);
  await applyAshiyaScheduleCorrection(payload);
  const races = Array.isArray(payload.races) ? payload.races : [];
  const complete = races.length === 12 && races.every((race) =>
    Array.isArray(race.racers) && race.racers.length === 6
  );
  if (payload.date !== manifest.date || payload.date !== v.date || !complete) {
    throw new Error(`公開データ検証エラー: ${v.name}`);
  }
  currentPayload = payload;
  currentVenuePayloadFreshness = cloneJson(payload);
  currentVenueSlug = slug;
  ticketMode = "ai";
  currentPredictionAvailable = (
    v.predictionAvailable === true
    || v.prediction_available === true
    || v.predictionStatus === "ready"
    || v.prediction_status === "ready"
  );
  currentPayload.venue = currentPayload.venue || v.name;
  currentPayload.date = currentPayload.date || v.date || manifest.date;
  currentPayload.eventDayLabel = currentPayload.eventDayLabel || v.eventDayLabel || "";
  currentPayload.eventDay = currentPayload.eventDay || v.eventDay || "";
  await loadPhase3WakamatsuTide(currentPayload);
  prepareDeadlineTides(currentPayload);
  currentRaceNo = races.some((r) => Number(r.race) === Number(route.race)) ? Number(route.race) : (races[0]?.race || 1);
  currentPane = ["entry", "compare", "course-six-month", "realtime", "tide", "odds", "prediction", "bet-builder", "logs", "result"].includes(route.pane) ? route.pane : "entry";
  $("syncState").textContent = window.KYOTEI_VALIDATION_MODE && manifest?.phase3Origin === "shared_existing_morning" ? "検証JSON" : "LIVE JSON";
  showView("race");
  renderRace();
  await loadLiveRace();

  if (pred().probabilityReviewStatus !== "reviewed") {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await loadLiveRace();
  }

  renderPane();
  startLiveRefresh();
}

async function refreshCurrentVenue() {
  if (!currentVenueSlug) return;
  const raceNo = currentRaceNo;
  const pane = currentPane;
  try {
    $("syncState").textContent = "更新中";
    manifest = await fetchJson("manifest.json");
    await openVenue(currentVenueSlug, { race: raceNo, pane });
    $("syncState").textContent = "更新済";
  } catch (err) {
    $("syncState").textContent = "ERROR";
    $("pane").insertAdjacentHTML("afterbegin", `<div class="error">最新データを読み込めませんでした。<br>${esc(err.message)}</div>`);
  }
}

function showView(view) {
  if (view !== "top" && topClockTimer) {
    clearInterval(topClockTimer);
    topClockTimer = null;
  }
  $("scoresView").hidden = view !== "scores";
  if (view === "scores") {
    if (liveRefreshTimer) clearInterval(liveRefreshTimer);
    liveRefreshTimer = null;
    clearRoute();
    renderScores();
  }
  $("topView").hidden = view !== "top";
  $("raceView").hidden = view !== "race";
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  if (view === "top") {
    if (liveRefreshTimer) clearInterval(liveRefreshTimer);
    liveRefreshTimer = null;
    clearRoute();
    renderTop();
    startTopClock();
  }
}

function race() {
  return currentPayload?.races?.find((r) => Number(r.race) === Number(currentRaceNo)) || {};
}

function pred() {
  const raceData = race();
  const verifiedAshiya = window.KYOTEI_VALIDATION_MODE && currentVenueSlug==="ashiya" ? raceData._phase3AshiyaEngine : null;
  const legacy = verifiedAshiya || currentPayload?.preds?.[String(currentRaceNo)];
  const useFinalPrediction = ["wakamatsu", "karatsu"].includes(currentVenueSlug)
    && hasCompletedFinalPrediction(raceData);

  if (legacy && !useFinalPrediction) {
    const oddsMap = phase3OddsMode() && currentVenueSlug==="ashiya" ? (raceData._phase3Odds?.odds || {}) : raceData?.odds || legacy.odds || {};
    const isAshiyaV51 = currentVenueSlug === "ashiya"
      && legacy.ticketSelection?.modelVersion === "ashiya_v51_631";

    const normalizeLegacyTickets = (rows, defaultRole) =>
      (Array.isArray(rows) ? rows : [])
        .map((item) => {
          const isString = typeof item === "string";

          const combo = isString
            ? item.trim()
            : String(
                item?.combo ||
                item?.combination ||
                item?.ticket ||
                ""
              ).trim();

          if (!combo) return null;

          const compactCombo = combo.replace(/-/g, "");
          const existingOdds = isString || (phase3OddsMode() && currentVenueSlug==="ashiya") ? null : item?.odds;

          return {
            ...(isString ? {} : item),
            combo,
            role:
              (isString ? "" : item?.role || item?.category) ||
              defaultRole,
            prob:
              isString
                ? (isAshiyaV51
                  ? ticketSelectionScorePercent(legacy.ticketSelection, combo) ?? 0
                  : 0)
                : item?.prob ??
                  item?.score_pct ??
                  (isAshiyaV51
                    ? ticketSelectionScorePercent(legacy.ticketSelection, combo)
                    : undefined) ??
                  0,
            odds:
              existingOdds && existingOdds !== "-"
                ? existingOdds
                : oddsMap[combo] ??
                  oddsMap[compactCombo] ??
                  "-"
          };
        })
        .filter(Boolean);

    const mainTickets = normalizeLegacyTickets(
      legacy.ai,
      "本線"
    );

    const deviationTickets = normalizeLegacyTickets(
      legacy.balance,
      isAshiyaV51 ? "ズレ" : "ずらし"
    );

    const upsetTickets = normalizeLegacyTickets(
      legacy.aiUpset,
      isAshiyaV51 ? "シナリオ穴" : "荒れ"
    );
    const narutoVerified = currentVenueSlug === "naruto"
      && isVerifiedNarutoFinalPrediction(legacy);
    const narutoMorning = raceData?.predictionPre
      || legacy.prediction_history?.morning?.[0]?.prediction;
    const narutoLive = legacy.prediction_history?.live?.slice(-1)[0]?.prediction
      || legacy;
    const narutoReview = narutoVerified
      ? probabilityReviewFromSnapshots(narutoMorning, narutoLive)
      : null;

    return {
      ...legacy,
      lane1FlyProbability: verifiedAshiya ? firstValue(legacy.lane1FlyProbability, legacy.flyPrediction?.probability) : firstValue(
        raceData?.prediction?.lane1FlyProbability,
        legacy.lane1FlyProbability
      ),
      lane1FlyLevel: verifiedAshiya ? legacy.lane1FlyLevel : firstValue(
        raceData?.prediction?.lane1FlyLevel,
        legacy.lane1FlyLevel
      ),
      ai: [
        ...mainTickets,
        ...deviationTickets
      ],
      aiUpset: upsetTickets,
      probabilityReview: legacy.probabilityReview || narutoReview || undefined,
      probabilityReviewStatus: legacy.probabilityReviewStatus
        || (narutoReview ? "reviewed" : undefined),
      flyPrediction: firstValue(
        legacy.flyPrediction,
        raceData?.predictionFinal?.flyPrediction,
        raceData?.prediction?.flyPrediction,
        raceData?.predictionPre?.flyPrediction
      ),
      omuraAttack: firstValue(
        legacy.omuraAttack,
        raceData?.predictionFinal?.omuraAttack,
        raceData?.prediction?.omuraAttack,
        raceData?.predictionPre?.omuraAttack
      ),
      wakamatsuAttack: firstValue(
        legacy.wakamatsuAttack,
        raceData?.predictionFinal?.wakamatsuAttack,
        raceData?.prediction?.wakamatsuAttack
      ),
      probabilityFlow: legacy.probabilityFlow || (narutoVerified ? {
        required: true,
        baseApplied: Boolean(narutoReview),
        baseLabel: "直前前エンジン予想",
        realtimeApplied: true,
        realtimeLabel: "展示・スリット・直前反映",
        reviewed: Boolean(narutoReview),
        reviewLabel: "再精査後の調整数字",
        adjustedRequired: true,
      } : undefined),
    };
  }

  const source = useFinalPrediction
    ? raceData.predictionFinal
    : raceData?.prediction;

  if (!source) return {};

  const ticketOdds = (item, combo) => {
    if (item?.odds !== undefined && item.odds !== null && item.odds !== "" && item.odds !== "-") {
      return item.odds;
    }
    const compactCombo = combo.replace(/-/g, "");
    return raceData?.odds?.[combo] ??
      raceData?.odds?.[compactCombo] ??
      source.odds?.[combo] ??
      source.odds?.[compactCombo] ??
      "-";
  };
  const fillTicketOdds = (rows) => (Array.isArray(rows) ? rows : []).map((item) => {
    if (!item || typeof item !== "object") return item;
    const combo = String(item.combo || item.combination || item.ticket || "").trim();
    return { ...item, odds: ticketOdds(item, combo) };
  });
  if (raceData._uiPrediction) {
    raceData._uiPrediction.ai = fillTicketOdds(raceData._uiPrediction.ai);
    raceData._uiPrediction.aiUpset = fillTicketOdds(raceData._uiPrediction.aiUpset);
    return raceData._uiPrediction;
  }
  const prePrediction = raceData?.predictionPre;
  const preProbability = (position) => prePrediction?.probabilities?.[position] || prePrediction?.[position] || {};
  // Historical Wakamatsu final JSON has both saved snapshots, but its review rows
  // omitted the final values. Build the UI comparison only from those persisted
  // snapshots; never synthesize a missing morning baseline.
  const wakamatsuFinalReview = currentVenueSlug === "wakamatsu" && useFinalPrediction && prePrediction
    ? probabilityReviewFromSnapshots(prePrediction, source)
    : null;
  const finalReview = currentVenueSlug === "karatsu" && useFinalPrediction && prePrediction
    ? Object.fromEntries([1,2,3,4,5,6].map((laneNo) => {
      const key = String(laneNo);
      const morningWin = num(preProbability("win")?.[key], 0);
      const morningSecond = num(preProbability("second")?.[key], 0);
      const morningThird = num(preProbability("third")?.[key], 0);
      const win = num(source.win?.[key], 0);
      const second = num(source.second?.[key], 0);
      const third = num(source.third?.[key], 0);
      return [key, {
        morningWin, morningSecond, morningThird, win, second, third,
        deltaWin: Math.round((win - morningWin) * 10) / 10,
        deltaSecond: Math.round((second - morningSecond) * 10) / 10,
        deltaThird: Math.round((third - morningThird) * 10) / 10,
      }];
    }))
    : null;

  const ticketRows = (rows, role) =>
    (Array.isArray(rows) ? rows : []).map((item) => {
      const combo = typeof item === "string" ? item : item.combination || item.combo || "";
      return {
        combo,
        role: (typeof item === "string" ? "" : item.category) || role,
        prob: typeof item === "string" ? 0 : item.score_pct ?? item.prob ?? 0,
        odds: ticketOdds(item, combo)
      };
    });
  const isAshiyaV51 = currentVenueSlug === "ashiya"
    && (source.ticket_selection?.modelVersion === "ashiya_v51_631"
      || source.ticketSelection?.modelVersion === "ashiya_v51_631");
  const normalizedPrediction = {
    ...source,
    win: source.probabilities?.win || source.win || {},
    second: source.probabilities?.second || source.second || {},
    third: source.probabilities?.third || source.third || {},
    top3: source.probabilities?.top3 || source.top3 || {},
    sab: source.sab?.grade || source.sab || "-",
    ai: source.ai ? fillTicketOdds(source.ai) : [
      ...ticketRows(source.tickets?.main, "本線"),
      ...ticketRows(source.tickets?.deviation, isAshiyaV51 ? "ズレ" : "ずらし")
    ],
    aiUpset: source.aiUpset ? fillTicketOdds(source.aiUpset) : ticketRows(
      source.tickets?.upset || source.tickets?.insurance,
      isAshiyaV51 ? "シナリオ穴" : "荒れ"
    ),
    upsetIndex: source.upsetIndex ?? 0,
    lane1FlyProbability: source.lane1FlyProbability,
    lane1FlyLevel: source.lane1FlyLevel,
    flyPrediction: firstValue(
      source.flyPrediction,
      raceData?.predictionFinal?.flyPrediction,
      raceData?.predictionPre?.flyPrediction
    ),
    omuraAttack: firstValue(
      source.omuraAttack,
      raceData?.predictionFinal?.omuraAttack,
      raceData?.predictionPre?.omuraAttack
    ),
    wakamatsuAttack: firstValue(
      source.wakamatsuAttack,
      raceData?.predictionFinal?.wakamatsuAttack,
      raceData?.predictionPre?.wakamatsuAttack
    ),
    readability: source.readability || {},
    attack: source.attack || {},
    logs: source.logs || [],
    probabilityReview: wakamatsuFinalReview || source.probabilityReview || finalReview || undefined,
    probabilityReviewStatus: source.probabilityReviewStatus || (wakamatsuFinalReview || finalReview ? "reviewed" : undefined),
    probabilityFlow: source.probabilityFlow || (wakamatsuFinalReview || finalReview ? {
      required: true,
      baseApplied: true,
      realtimeApplied: true,
      reviewed: true,
      adjustedRequired: true,
    } : undefined),
    predictionStage: source.predictionStage || {
      label: "仮予想",
      statusText: "前データでのエンジン予想。直前・展示取得後に本予想へ更新",
      badge: "仮予想",
      color: "gray"
    }
  };

  Object.defineProperty(raceData, "_uiPrediction", {
    value: normalizedPrediction,
    writable: true,
    configurable: true,
    enumerable: false
  });

  return normalizedPrediction;
}

function eventDayLabel() {
  const r = race();
  return r.eventDayLabel || currentPayload?.eventDayLabel || currentPayload?.seriesDay || "開催日目不明";
}

function predictionEngineLabel() {
  return currentPredictionAvailable
    ? (currentPayload?.engine || "")
    : "予想準備中";
}

function tideAvailable() {
  return currentVenueSlug !== "biwako";
}

function renderRace() {
  const r = race();
  $("venueTitle").innerHTML = `${esc(currentPayload.venue || "-")} ${currentRaceNo}R ${renderRaceInfoBadges(r)}`;
  const dayLabel = eventDayLabel();
  $("venueMeta").innerHTML = `${esc(currentPayload.date || "")} ${dayLabel ? `<span class="event-day-badge">${esc(dayLabel)}</span>` : ""}<br>締切 ${esc(r.deadline || "-")} / ${esc(predictionEngineLabel())}`;
  $("raceTabs").innerHTML = (currentPayload.races || []).map((x) =>
    `<button class="${Number(x.race) === Number(currentRaceNo) ? "active" : ""} ${raceClosed(x) ? "closed" : ""}" onclick="selectRace(${x.race})">${x.race}R</button>`
  ).join("");
  if (currentPane === "tide" && !tideAvailable()) currentPane = "entry";
  document.querySelectorAll(".subnav button").forEach((x) => {
    x.hidden = x.dataset.pane === "tide" && !tideAvailable();
    x.classList.toggle("active", x.dataset.pane === currentPane);
  });
  updateRoute();
  renderPane();
}

async function selectRace(raceNo) {
  currentRaceNo = Number(raceNo);
  renderRace();
  await loadLiveRace();
  renderPane();
}

let completePaneTransition = null;

function paneMarkup(pane = currentPane) {
  const map = {
    entry: renderEntry,
    compare: renderCompare,
    "course-six-month": () => renderCourseSixMonthCards(race()),
    realtime: renderRealtime,
    tide: renderTide,
    prediction: renderPrediction,
    "bet-builder": renderBetBuilder,
    logs: renderLogs,
    result: renderResult,
    odds: renderOdds,
  };
  return (map[pane] || renderEntry)();
}

function renderPane() {
  if (completePaneTransition) completePaneTransition();
  $("pane").innerHTML = paneMarkup();
}

function selectTicketMode(nextMode) {
  ticketMode = nextMode;
  renderPane();
}

function switchPane(nextPane) {
  if (!nextPane || nextPane === currentPane) return;
  if (completePaneTransition) completePaneTransition();

  const tabs = [...document.querySelectorAll(".subnav button")];
  const currentIndex = tabs.findIndex((tab) => tab.dataset.pane === currentPane);
  const nextIndex = tabs.findIndex((tab) => tab.dataset.pane === nextPane);
  const shouldSlide = mobilePaneSwipe.matches && currentIndex >= 0 && nextIndex >= 0;
  const pane = $("pane");
  const oldHeight = pane.offsetHeight;

  currentPane = nextPane;
  tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.pane === currentPane));
  updateRoute();

  if (!shouldSlide) {
    pane.innerHTML = paneMarkup();
    return;
  }

  const oldSlide = document.createElement("div");
  const newSlide = document.createElement("div");
  const slider = document.createElement("div");
  oldSlide.className = "pane-slide";
  newSlide.className = "pane-slide";
  slider.className = "pane-slider";
  while (pane.firstChild) oldSlide.appendChild(pane.firstChild);
  newSlide.innerHTML = paneMarkup();

  const forward = nextIndex > currentIndex;
  slider.append(...(forward ? [oldSlide, newSlide] : [newSlide, oldSlide]));
  slider.style.transform = `translateX(${forward ? 0 : -50}%)`;
  pane.classList.add("pane-transitioning");
  pane.style.height = `${oldHeight}px`;
  pane.appendChild(slider);

  const newHeight = newSlide.scrollHeight;
  let finished = false;
  let timeoutId;
  const complete = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(timeoutId);
    pane.replaceChildren(...newSlide.childNodes);
    pane.classList.remove("pane-transitioning");
    pane.style.height = "";
    completePaneTransition = null;
  };
  completePaneTransition = complete;
  slider.addEventListener("transitionend", (event) => {
    if (event.propertyName === "transform") complete();
  }, { once: true });
  timeoutId = window.setTimeout(complete, 260);

  slider.getBoundingClientRect();
  pane.style.height = `${newHeight}px`;
  slider.style.transform = `translateX(${forward ? -50 : 0}%)`;
}

function rankClass(field, laneNo, lowerBetter = false) {
  const rows = (race().racers || [])
    .map((b) => [Number(b.lane), num(b[field], NaN)])
    .filter((x) => Number.isFinite(x[1]));
  rows.sort((a, b) => lowerBetter ? a[1] - b[1] : b[1] - a[1]);
  const rank = rows.findIndex((x) => x[0] === Number(laneNo)) + 1;
  return rank === 1 ? "rank1" : rank === 2 ? "rank2" : "";
}

function statBox(label, value, cls = "") {
  return `<div class="stat ${cls}"><span>${label}</span><b>${safe(value)}</b></div>`;
}

function finishClass(finish) {
  const f = String(finish || "");
  if (/^[12]/.test(f)) return "good";
  if (/^[34]/.test(f)) return "mid";
  if (/^[56]/.test(f)) return "bad";
  if (/[転妨落失不欠ＦFＬLエ沈]/.test(f)) return "trouble";
  return "";
}

function parsePayloadDate(value) {
  const s = String(value || "").trim().replaceAll("/", "-");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00+09:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function addDays(date, days) {
  const d = new Date(date.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

function shortDateLabel(date) {
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function groupDayNumber(group, index) {
  const label = String(group?.day || "");
  if (label.includes("初日")) return 1;
  const n = Number(label.match(/\d+/)?.[0]);
  return Number.isFinite(n) && n > 0 ? n : index + 1;
}

function seasonDayLabel(group, index, groups) {
  const base = safe(group?.day || `${index + 1}日目`);
  if (group?.date) return `${base} ${group.date}`;
  const payloadDate = parsePayloadDate(currentPayload?.date || manifest?.date);
  if (!payloadDate) return base;
  const currentDay = Number(race()?.eventDay || currentPayload?.eventDay || 0);
  if (!Number.isFinite(currentDay) || currentDay <= 0) return base;
  const dayNo = groupDayNumber(group, index);
  const date = addDays(payloadDate, dayNo - currentDay);
  return `${base} ${shortDateLabel(date)}`;
}
function normalizeSeasonGroups(b) {
  if (Array.isArray(b.season_groups) && b.season_groups.length) return b.season_groups;
  const runs = Array.isArray(b.season_runs) ? b.season_runs : [];
  const groups = [];
  for (let i = 0; i < runs.length; i += 2) {
    groups.push({ day: `${Math.floor(i / 2) + 1}日目`, runs: runs.slice(i, i + 2) });
  }
  return groups;
}

function seasonCourse(run) {
  return safe(run?.course || run?.entry_course || run?.frame || run?.lane);
}

function seasonCourseLabel(run) {
  const course = seasonCourse(run);
  return course === "-" ? "コース-" : `${course}C`;
}

function seasonRunCard(run) {
  if (!run) return `<div class="season-run-card empty"><div class="meta">-</div><div class="finish">-</div></div>`;
  return `<div class="season-run-card ${finishClass(run.finish)}">
    <div class="meta"><b>${safe(run.race)}</b> / ${seasonCourseLabel(run)}<br>ST ${safe(run.st)}</div>
    <div class="finish">${safe(run.finish)}</div>
  </div>`;
}

function seasonBoard(b) {
  const groups = normalizeSeasonGroups(b);
  if (!groups.length) {
    const currentDay = Number(race()?.eventDay || currentPayload?.eventDay || 0);
    return `<div class="note">${currentDay === 1 ? "初日のため節間成績なし" : "節間成績未取得"}</div>`;
  }
  return `<div class="season-board">${groups.map((g) => `<div class="season-day-row">
    <div class="season-day-head">${seasonDayLabel(g, groups.indexOf(g), groups)}</div>
    ${seasonRunCard((g.runs || [])[0])}
    ${seasonRunCard((g.runs || [])[1])}
  </div>`).join("")}</div>`;
}

function displayedCourse(b) {
  const fallback = Number(b.actual_course || b.entry_course || b.course || b.lane);
  const rt = race().live || pred().realtime || {};
  const embedded = currentVenueSlug === "karatsu" ? rt.exhibition?.entries : null;
  const last = rowMap(rt.last || rt.lastMinute || rt.before || rt.direct || embedded || []);
  const liveRow = last[Number(b.lane)];
  return liveRow ? realtimeCourse(liveRow, fallback) : fallback;
}

function selectedCourseStats(b) {
  const course = displayedCourse(b);
  if (b.recent_course_6m_by_course) {
    return b.recent_course_6m_by_course[String(course)] || {};
  }
  const current = b.recent_course_6m || {};
  return Number(current.course) === Number(course) ? current : {};
}

function courseAptitude(b) {
  const stats = selectedCourseStats(b);
  const rawScore = stats.aptitude_score;
  const score = rawScore === undefined || rawScore === null || rawScore === "" ? NaN : Number(rawScore);
  const valid = stats.status === "available"
    && Number(stats.course) === displayedCourse(b)
    && num(stats.starts, 0) >= 10
    && Number.isFinite(score);
  if (!valid) return { label: "判定不可", className: "unavailable", score: NaN };
  if (score >= 60) return { label: "得意", className: "good", score };
  if (score >= 53) return { label: "やや得意", className: "slightly-good", score };
  if (score >= 47) return { label: "標準", className: "normal", score };
  if (score >= 40) return { label: "やや苦手", className: "slightly-bad", score };
  return { label: "苦手", className: "bad", score };
}

function courseLabel(b) {
  return courseAptitude(b).label;
}

function courseClass(label) {
  return label === "得意" ? "good"
    : label === "やや得意" ? "slightly-good"
      : label === "標準" ? "normal"
        : label === "やや苦手" ? "slightly-bad"
          : label === "苦手" ? "bad" : "unavailable";
}

function courseAptitudeDisplay(b) {
  const aptitude = courseAptitude(b);
  if (!Number.isFinite(aptitude.score)) {
    return '<div class="recent-course-insufficient"><span class="course-aptitude-label unavailable">判定不可</span></div>';
  }
  return `<div class="course-aptitude-display"><span class="course-aptitude-label ${aptitude.className}">${aptitude.label}</span><span class="course-aptitude-score">${aptitude.score.toFixed(1)}点</span></div>`;
}

function courseSummary(b) {
  const label = courseLabel(b);
  const course = safe(b.entry_course || b.course || b.lane);
  const diff = b.course_top3_diff === undefined || b.course_top3_diff === "" ? "" : ` / 平均差 ${safe(b.course_top3_diff)}pt`;
  return `<div class="coursebox">
    <b>${course}コース適性：<span class="${courseClass(label)}">${label}</span></b><br>
    件数 ${safe(b.course_starts)} / 1着 ${safe(b.course_win_rate)}% / 3連 ${safe(b.course_top3_rate)}% / 信頼 ${safe(b.course_reliability)}${diff}
  </div>`;
}

function renderRaceInfoBadges(r) {
  const badges = [];
  if (r.type !== undefined && r.type !== null && r.type !== "") {
    badges.push(`<span class="race-info-badge race-type">${esc(r.type)}</span>`);
  }
  if (r.entryFixed === true) {
    badges.push('<span class="race-info-badge entry-fixed">進入固定</span>');
  }
  return badges.length ? `<span class="race-info-badges">${badges.join("")}</span>` : "";
}

function renderEntry() {
  const r = race();
  return `<div class="card"><h2>${r.race}R 締切 ${safe(r.deadline)} ${renderRaceInfoBadges(r)}</h2>
  ${(r.racers || []).map((b) => `<div class="boat">${lane(b.lane)}<div>
    <div class="name">${safe(b.name)}${b.female ? " 💗" : ""}<span class="${gradeClass(b.class)}">${safe(b.class, "")}</span>${fBadge(b)}</div>
    <div class="sub">${safe(b.age)}歳 / ${safe(b.weight)}kg　${safe(b.branch)}支部 / ${safe(b.home)}出身</div>
    <div class="stats">
      <div class="stat"><span>全国</span><b>${safe(b.nat_win)}</b></div>
      <div class="stat"><span>当地</span><b>${safe(b.local_win)}</b></div>
      <div class="stat"><span>平均ST</span><b>${safe(b.avg_st)}</b></div>
    </div>
    <div class="stats">
      <div class="stat"><span>モーター</span><b>No.${safe(b.motor_no)}</b></div>
      ${statBox("2連率", b.motor_2, rankClass("motor_2", b.lane))}
      ${statBox("3連率", b.motor_3, rankClass("motor_3", b.lane))}
    </div>
    ${courseSummary(b)}
    <div class="season">節間成績 ${b.hayami ? `<span class="note"> / 早見 ${b.hayami}</span>` : ""}${seasonBoard(b)}</div>
  </div></div>`).join("")}</div>`;
}

function gradeScore(b) {
  return ({ A1: 80, A2: 65, B1: 45, B2: 30 }[b.class] ?? 40) + num(b.nat_win) * 4;
}

function motorScore(b) {
  return rateNum(b.motor_2) * 0.45 + rateNum(b.motor_3) * 0.55;
}

function localScore(b) {
  return num(b.local_win) * 10;
}

function localStScore(b) {
  const st = num(b.official_course_st_3m?.average_st, 9);
  return st >= 9 ? 0 : Math.max(0, 100 - st * 420);
}

function courseScore(b) {
  const raw = selectedCourseStats(b).aptitude_score;
  if (raw === undefined || raw === null || raw === "") return NaN;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function recentCourseSixMonthInfo(b) {
  return courseAptitudeDisplay(b);
}

function valueFrom(raw, suffix = "") {
  const parsed = num(raw, NaN);
  return Number.isFinite(parsed) ? `${parsed.toFixed(1)}${suffix}` : "-";
}

function courseRate(raw) {
  if (raw === undefined || raw === null || raw === "") return "-";
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? `${(parsed * 100).toFixed(1)}%` : "-";
}

function courseAverageSt(raw) {
  if (raw === undefined || raw === null || raw === "") return "-";
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed.toFixed(2) : "-";
}

function courseRateIsExcellent(stats, key) {
  const rate = Number(stats?.[key]);
  const mean = Number(stats?.comparison_mean?.[key]);
  return stats?.status === "available"
    && num(stats?.starts, 0) >= 10
    && num(stats?.comparison_size, 0) >= 10
    && Number.isFinite(rate)
    && Number.isFinite(mean)
    && (rate - mean) * 100 >= 5;
}

function courseRateCell(stats, key) {
  const className = courseRateIsExcellent(stats, key) ? " course-rate-excellent" : "";
  return `<b class="${className.trim()}">${courseRate(stats?.[key])}</b>`;
}

function courseKimarite(stats) {
  const kimarite = stats?.kimarite || {};
  const labels = ["逃げ", "差し", "まくり", "まくり差し", "抜き", "恵まれ"];
  const available = labels.filter((label) => kimarite[label] !== undefined && Number.isFinite(Number(kimarite[label])));
  if (!available.length) return '<span class="course-kimarite-empty">-</span>';
  return available.map((label) => `<span><b>${label}</b> ${num(kimarite[label], 0)}回</span>`).join("");
}

function renderCourseSixMonthCards(r) {
  const racers = Array.isArray(r.racers) && r.racers.length ? r.racers : (r.entries || []);
  return `<div class="card course-six-month-section">
    <h2>${safe(r.race)}R 直近6か月・コース別成績</h2>
    <div class="note course-aptitude-note">適性は直近6か月の成績を同級別・同コース平均と比較した5段階評価です。各率が平均より5ポイント以上高い場合は赤太字で表示します。10走未満や比較データ不足の場合は判定・強調しません。</div>
    <div class="course-six-month-grid">${racers.map((b) => {
      const stats = selectedCourseStats(b);
      const course = displayedCourse(b);
      const starts = stats.starts !== undefined && stats.starts !== null && Number.isFinite(Number(stats.starts)) ? Number(stats.starts) : "-";
      return `<article class="course-six-month-card lane-${safe(b.lane)}">
        <header>${lane(b.lane)}<div><b>${safe(b.name)}</b><span>対象進入 ${Number.isFinite(course) ? course : "-"}コース</span></div></header>
        <div class="course-card-summary">
          <div class="course-starts"><span>直近6か月</span><strong>${starts}</strong><small>走</small></div>
          ${courseAptitudeDisplay(b)}
        </div>
        <div class="course-rate-grid">
          <div><span>1着率</span>${courseRateCell(stats, "win_rate")}</div>
          <div><span>2連対率</span>${courseRateCell(stats, "top2_rate")}</div>
          <div><span>3連対率</span>${courseRateCell(stats, "top3_rate")}</div>
          <div><span>平均ST</span><b>${courseAverageSt(stats.average_st)}</b></div>
        </div>
        <div class="course-kimarite"><span>コース別決まり手</span><div>${courseKimarite(stats)}</div></div>
      </article>`;
    }).join("")}</div>
  </div>`;
}

function kimariteInfo(b) {
  const actualCourse = Number(
    b.actual_course ||
    b.entry_course ||
    b.course ||
    b.lane
  );

  const startsRaw = firstValue(
    b.boaters_kimarite_starts,
    b.kimarite_starts
  );
  const starts = num(startsRaw, NaN);
  const hasBoatersData = Number.isFinite(starts) && starts >= 1;

  const formatRate = (value) => {
    if (value === undefined || value === null || value === "" || value === "-") {
      return "-";
    }
    const parsed = num(value, NaN);
    return Number.isFinite(parsed) ? `${parsed.toFixed(1)}%` : "-";
  };

  if (hasBoatersData) {
    if (actualCourse === 1) {
      const escape = num(b.boaters_escape_rate, NaN);
      const sashare = num(b.boaters_sashare_rate, NaN);
      const makurare = num(b.boaters_makurare_rate, NaN);
      const makurareZashi = num(b.boaters_makurare_zashi_rate, NaN);

      const attacked = Math.max(
        Number.isFinite(sashare) ? sashare : 0,
        Number.isFinite(makurare) ? makurare : 0,
        Number.isFinite(makurareZashi) ? makurareZashi : 0
      );

      return {
        score: (Number.isFinite(escape) ? escape : 0) - attacked * 0.25,
        main: `逃げ ${formatRate(b.boaters_escape_rate)} / 差され ${formatRate(b.boaters_sashare_rate)}`,
        sub: `まくられ ${formatRate(b.boaters_makurare_rate)} / まくられ差 ${formatRate(b.boaters_makurare_zashi_rate)} / ${starts}走`,
      };
    }

    const sashi = num(b.boaters_sashi_rate, NaN);
    const makuri = num(b.boaters_makuri_rate, NaN);
    const makuriZashi = num(b.boaters_makuri_sashi_rate, NaN);

    return {
      score: Math.max(
        Number.isFinite(sashi) ? sashi : 0,
        Number.isFinite(makuri) ? makuri : 0,
        Number.isFinite(makuriZashi) ? makuriZashi : 0
      ),
      main: `逃し ${formatRate(b.boaters_nigashi_rate)} / 差し ${formatRate(b.boaters_sashi_rate)}`,
      sub: `まくり ${formatRate(b.boaters_makuri_rate)} / まくり差し ${formatRate(b.boaters_makuri_sashi_rate)} / ${starts}走`,
    };
  }

  return {
    score: 0,
    main: "未取得",
    sub: "決まり手データなし",
  };
}

function seasonScore(b) {
  const runs = normalizeSeasonGroups(b).flatMap((g) => g.runs || []);
  if (!runs.length) return 0;
  let score = 45, stSum = 0, stCnt = 0;
  for (const run of runs) {
    const fin = Number(String(run.finish || "").match(/[1-6]/)?.[0]);
    if (fin) score += fin === 1 ? 22 : fin === 2 ? 14 : fin === 3 ? 8 : fin >= 5 ? -10 : -2;
    const st = num(run.st, NaN);
    if (Number.isFinite(st)) {
      stSum += st;
      stCnt++;
    }
  }
  if (stCnt) {
    const avg = stSum / stCnt;
    score += avg <= 0.12 ? 14 : avg <= 0.15 ? 7 : avg >= 0.22 ? -10 : avg >= 0.19 ? -5 : 0;
  }
  return score;
}

function seasonCompareInfo(b) {
  const groups = normalizeSeasonGroups(b);
  const runs = groups.flatMap((g) => g.runs || []);
  if (!runs.length) return { score: 0, main: "-", sub: "節間なし" };
  let top3 = 0, stSum = 0, stCnt = 0;
  for (const run of runs) {
    if (/^[123]/.test(String(run.finish || ""))) top3++;
    const st = num(run.st, NaN);
    if (Number.isFinite(st)) {
      stSum += st;
      stCnt++;
    }
  }
  const board = groups.map((g) => `<div class="cs-day">
    <div class="cs-day-label">${seasonDayLabel(g, groups.indexOf(g), groups)}</div>
    <div class="cs-runs">${(g.runs || []).map((run) => `<span class="cs-run ${finishClass(run.finish)}" title="${seasonDayLabel(g, groups.indexOf(g), groups)} ${safe(run.race)} ${seasonCourseLabel(run)} ST${safe(run.st)} ${safe(run.finish)}">
      <span>${safe(run.race)}</span><b>${seasonCourseLabel(run)}</b><strong>${safe(run.finish)}</strong><em>ST ${safe(run.st)}</em>
    </span>`).join("") || `<span class="cs-run empty">-</span>`}</div>
  </div>`).join("");
  const avg = stCnt ? "." + String(Math.round((stSum / stCnt) * 100)).padStart(2, "0") : "-";
  return { score: seasonScore(b), main: `<div class="compare-season-board">${board}</div>`, sub: `3内 ${top3}/${runs.length}・平均ST ${avg}` };
}

function compareMark(score) {
  return score >= 82 ? "◎" : score >= 66 ? "○" : score >= 48 ? "△" : "-";
}

function compareRank(rows, key, laneNo) {
  const arr = rows.map((x) => [x.lane, x[key].score]).filter((x) => Number.isFinite(x[1])).sort((a, b) => b[1] - a[1]);
  const rank = arr.findIndex((x) => Number(x[0]) === Number(laneNo)) + 1;
  return rank === 1 ? "rank1" : rank === 2 ? "rank2" : "";
}

function compareCell(rows, row, key) {
  const c = row[key], cls = compareRank(rows, key, row.lane);
  return `<td><div class="compare-cell ${cls}"><div class="compare-main">${c.main}</div><div class="compare-sub">${c.sub}</div></div></td>`;
}

function renderCompare() {
  const r = race();
  const rows = (r.racers || []).map((b) => {
    const ki = kimariteInfo(b), si = seasonCompareInfo(b);
    const officialSt = b.official_course_st_3m;
    const localSt = officialSt?.average_st == null ? "—" : Number(officialSt.average_st).toFixed(2);
    const stCourse = officialSt?.course ? `${officialSt.course}コース` : "進入コース";
    return {
      lane: b.lane,
      name: b.name,
      f: b.f,
      grade: { score: gradeScore(b), main: `${compareMark(gradeScore(b))} ${safe(b.class)}`, sub: `全国 ${safe(b.nat_win)}` },
      kimarite: { score: ki.score, main: ki.main, sub: ki.sub },
      motor: { score: motorScore(b), main: `${compareMark(motorScore(b))} No.${safe(b.motor_no)}`, sub: `2連 ${safe(b.motor_2)} / 3連 ${safe(b.motor_3)}` },
      local: { score: localScore(b), main: `${compareMark(localScore(b))} ${safe(b.local_win)}`, sub: "当地勝率" },
      localSt: { score: officialSt?.average_st == null ? NaN : localStScore(b), main: `${officialSt?.average_st == null ? "" : compareMark(localStScore(b))} ${safe(localSt)}`, sub: `公式・直近3か月 / ${safe(stCourse)}` },
      course: { score: courseScore(b), main: recentCourseSixMonthInfo(b), sub: "" },
      season: si,
    };
  });
  return `<div class="card"><h2>${r.race}R 選手比較</h2>
    <div class="note">各項目を簡易スコア化。列ごとに1位は薄い赤、2位は薄い黄色で表示します。</div>
    <div class="compare-wrap"><table class="compare-table">
      <tr><th>名前</th><th>格</th><th>F累積</th><th>決まり手</th><th>モーター</th><th>当地</th><th>3か月コース別平均ST</th><th>コース適性</th><th>節間成績</th></tr>
      ${rows.map((row) => `<tr><td>${lane(row.lane)} <b>${safe(row.name)}</b></td>${compareCell(rows,row,"grade")}<td class="compare-f-cell">${fBadge(row, "-")}</td>${compareCell(rows,row,"kimarite")}${compareCell(rows,row,"motor")}${compareCell(rows,row,"local")}${compareCell(rows,row,"localSt")}${compareCell(rows,row,"course")}${compareCell(rows,row,"season")}</tr>`).join("")}
    </table></div>
  </div>`;
}

function tableFromRows(title, rows, columns) {
  if (!rows?.length) return `<div class="card"><h2>${title}</h2><div class="note">まだ未取得です。</div></div>`;
  return `<div class="card"><h2>${title}</h2><table><tr>${columns.map((c) => `<th>${c.label}</th>`).join("")}</tr>
    ${rows.map((row) => `<tr>${columns.map((c) => `<td>${safe(row[c.key])}</td>`).join("")}</tr>`).join("")}</table></div>`;
}

function normalizeRealtimeRows(obj) {
  if (Array.isArray(obj)) return obj;
  if (!obj || typeof obj !== "object") return [];
  return Object.entries(obj).map(([laneNo, value]) => {
    if (value && typeof value === "object") return { lane: value.lane || laneNo, ...value };
    return { lane: laneNo, value };
  });
}

function rowMap(obj) {
  const rows = normalizeRealtimeRows(obj);
  const map = {};
  for (const x of rows) {
    const n = Number(x.entry || x.frame || x.boat || x.boat_no || x.lane);
    if (n) map[n] = x;
  }
  return map;
}

function realtimeCourse(row, fallback) {
  return num(row?.start_course || row?.startCourse || (currentVenueSlug === "karatsu" ? row?.exhibition_course : "") || row?.course || (row?.entry ? row?.lane : ""), fallback);
}

function valueRankClass(map, laneNo, key, lowerBetter = true) {
  const arr = [1,2,3,4,5,6].map((n) => [n, num(map[n]?.[key], NaN)]).filter((x) => Number.isFinite(x[1]));
  arr.sort((a, b) => lowerBetter ? a[1] - b[1] : b[1] - a[1]);
  const rank = arr.findIndex((x) => x[0] === Number(laneNo)) + 1;
  return rank === 1 ? "rank1" : rank === 2 ? "rank2" : "";
}

function timeBadge(value, cls = "") {
  return `<span class="time-badge ${cls}">${safe(value)}</span>`;
}

function formatKiryuExhibitionValue(value, signed = false) {
  if (value === undefined || value === null || value === "") return "—";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "—";
  const rounded = Math.sign(parsed) * Math.round((Math.abs(parsed) + 1e-9) * 100) / 100;
  const fixed = (Object.is(rounded, -0) ? 0 : rounded).toFixed(2);
  return signed && rounded > 0 ? `+${fixed}` : fixed;
}

function exhibitionCell(row, status, cls = "") {
  const value = exhibitionTimeFromRow(row);
  if (value !== null) return timeBadge(value.toFixed(2), cls);
  if (["pending", "partial"].includes(status)) return timeBadge("未公開");
  if (["fetch_error", "parse_error"].includes(status)) return timeBadge("取得エラー");
  return timeBadge("-");
}

function slitBoatSvg(n) {
  const fill = boatColor(n);
  const textColor = n === 1 || n === 5 ? "#111827" : "#ffffff";

  return `
    <svg
      class="slit-boat-svg"
      viewBox="0 0 82 32"
      role="img"
      aria-label="${n}号艇"
    >
      <g class="slit-boat-wake">
        <path d="M1 9 C8 7 13 7 21 9" />
        <path d="M0 16 C9 14 14 14 22 16" />
        <path d="M1 23 C8 25 13 25 21 23" />
      </g>

      <g class="slit-boat-engine">
        <rect x="17" y="8" width="10" height="16" rx="2" />
        <rect x="14" y="11" width="5" height="10" rx="1.5" />
        <line x1="20" y1="11" x2="24" y2="11" />
        <line x1="20" y1="21" x2="24" y2="21" />
      </g>

      <path
        class="slit-boat-hull"
        d="M25 4 L58 4 Q70 5 80 16 Q70 27 58 28 L25 28 Q20 24 20 16 Q20 8 25 4 Z"
        fill="${fill}"
      />

      <path
        class="slit-boat-deck"
        d="M32 8 L55 8 Q64 9 71 16 Q64 23 55 24 L32 24 Q28 21 28 16 Q28 11 32 8 Z"
      />

      <path
        class="slit-boat-bow"
        d="M60 8 L77 16 L60 24 Z"
      />

      <path
        class="slit-boat-highlight"
        d="M28 7 C42 5 56 6 65 10"
      />

      <text
        x="46"
        y="16"
        text-anchor="middle"
        fill="${textColor}"
      >${n}</text>
    </svg>
  `;
}

function attackMapNumber(value) {
  if (value === undefined || value === null || value === "") return NaN;
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  const score = Number(String(value).replace(/[^\d.\-]/g, ""));
  return Number.isFinite(score) ? score : NaN;
}

function attackMapLevel(value) {
  const score = attackMapNumber(value);
  if (!Number.isFinite(score)) return "unknown";
  if (score >= 80) return "very-strong";
  if (score >= 60) return "strong";
  if (score >= 40) return "medium";
  if (score >= 20) return "weak";
  return "very-weak";
}

function attackMapMetric(label, value, shield = false) {
  const score = attackMapNumber(value);
  const shown = Number.isFinite(score) ? score.toFixed(1) : "未取得";
  return `<span class="attack-map-metric level-${attackMapLevel(score)}">${shield ? '<span aria-hidden="true">🛡</span>' : ""}${label} <b>${shown}</b></span>`;
}

function motorPowerBadge(motorPower) {
  const grade = String(motorPower?.grade || "").toUpperCase();
  const family = /^[SABC]/.test(grade) ? grade[0].toLowerCase() : "unknown";
  const label = grade || "算出不能";
  const title = motorPower?.available === true && Number.isFinite(Number(motorPower?.score))
    ? `機力 ${label}（絶対スコア ${Number(motorPower.score).toFixed(1)}）`
    : "機力 算出不能";
  return `<div class="attack-map-power"><small>機力</small><b class="motor-power-grade grade-${family}" title="${safe(title)}">${safe(label)}</b></div>`;
}

function renderAiAttackMap(prediction) {
  const venue = currentPayload?.venueId;
  if (!["wakamatsu", "omura", "ashiya"].includes(venue)) return "";
  let independent = null;
  const independentVenueName = "芦屋";
  if (venue === "ashiya") {
    try {
      // Use the untouched server prediction snapshot, not the UI-normalized live object.
      const snapshot = currentVenuePayloadFreshness;
      const rawRace = snapshot?.venueId === venue && snapshot?.date === currentPayload?.date
        ? snapshot.races?.find(row => Number(row.race) === Number(currentRaceNo)) : null;
      if (rawRace && !rawRace.phase3MorningUnavailable) {
        // Shared morning only; use separately validated shadow evidence, never production LIVE.
        const {live: _ignored, ...morningRace} = rawRace;
        independent = ShadowAshiyaSlit.evaluate(snapshot, morningRace, race()?._phase3AshiyaAttackDocs || {}) || null;
      }
    } catch (_) {
      // Optional display must never interrupt the existing prediction.
    }
    if (!independent) return `<div class="card ai-attack-map-card"><h2>AI予測スリット・攻防マップ</h2><div class="note">${independentVenueName} 独立評価：必要データ未取得のため表示できません。</div></div>`;
  }
  const omura = venue === "omura"
    && prediction.omuraAttack?.scope === "omura_only_independent"
    && prediction.omuraAttack?.status === "complete"
    ? prediction.omuraAttack
    : null;
  const wakamatsu = venue === "wakamatsu"
    && prediction.wakamatsuAttack?.scope === "wakamatsu_rc1_internal"
    && prediction.wakamatsuAttack?.status === "complete"
    ? prediction.wakamatsuAttack
    : null;
  const wakamatsuDisplay = venue === "wakamatsu"
    && prediction.wakamatsuSlitDisplay?.scope === "wakamatsu_display_only"
    && prediction.wakamatsuSlitDisplay?.status === "complete"
    ? prediction.wakamatsuSlitDisplay
    : null;
  const attack = omura || wakamatsu || wakamatsuDisplay || independent;
  const comparison = venue === "wakamatsu" ? prediction.lane1FlyProbabilityComparison : null;
  const isRc1 = venue === "wakamatsu"
    && prediction.lane1FlyProbabilityModel === "wakamatsu_fly_v1.0_rc1"
    && prediction.lane1FlyProbabilityStatus === "ok";
  if (venue === "wakamatsu" && isRc1 && !wakamatsu) {
    return `<div class="card ai-attack-map-card"><h2>AI予測スリット・攻防マップ</h2><div class="note">RC1攻防評価が公開JSONにないため、隊形と評価値は表示しません。</div></div>`;
  }
  const rowsByLane = Object.fromEntries((attack?.boats || []).map((boat) => [Number(boat.lane), boat]));
  const exhibitionRows = race()?.live?.exhibition?.entries || race()?.exhibition?.entries || [];
  const exhibitionOrder = exhibitionRows
    .filter((row) => Number(row?.lane) >= 1 && Number(row?.lane) <= 6)
    .sort((left, right) => Number(left.exhibition_course || left.course || left.lane) - Number(right.exhibition_course || right.course || right.lane))
    .map((row) => Number(row.lane));
  const entryOrder = Array.isArray(attack?.entryOrder) && attack.entryOrder.length === 6
    ? attack.entryOrder.map(Number)
    : (exhibitionOrder.length === 6 ? exhibitionOrder : []);
  const primary = Number(attack?.primaryAttacker) || null;
  const linked = Number(attack?.linkedAttacker) || null;
  const predictedSt = (boat) => firstValue(boat?.predictedSt, boat?.aiPredictedSt, boat?.stFusion?.fusedSt);
  const stPosition = (value) => {
    const st = attackMapNumber(value);
    if (!Number.isFinite(st)) return NaN;
    return Math.max(4, Math.min(88, 88 - (st / 0.20) * 48));
  };
  const headFly = independent ? independent.headFlyProbability : (attack?.headFlyProbability ?? prediction.lane1FlyProbability);
  const completeFly = independent ? independent.completeFlyProbability : (attack?.completeFlyProbability ?? comparison?.rcCompleteFlyProbabilityPct);
  const model = attack?.modelVersion || prediction.lane1FlyProbabilityModel || "morning_lane1_win_complement_provisional";
  const modelStatus = venue === "wakamatsu"
    ? (isRc1 ? "RC1使用中" : (wakamatsuDisplay ? "朝予想（機力は朝データ評価）" : `旧モデル使用中：${safe(prediction.lane1FlyProbabilityReason || comparison?.reason || "朝予想はRC1適用対象外")}`))
    : (independent ? `${independentVenueName} 独立評価（${independent.stage === "final" ? "直前" : "朝"}・${independent.withdrawnLane ? "5艇立て・" : ""}未検証係数・表示のみ）` : "大村 独立評価（直前補正係数は未検証・表示のみ）");
  const summary = independent?.status === "partial" ? `一部データ未取得。算出可能な項目のみ表示しています。主攻め・連動・飛び確率は未算出。${independent.withdrawnLane === 1 ? "1号艇欠場のため防御・残存は対象外。" : `1号艇の防御 ${safe(attack.lane1Defense, "未取得")}／残存 未取得。`}` : independent?.status === "incomplete" ? "欠場確認済み。出走艇の評価データ不足のため未算出。" : attack
    ? `${primary ? `${primary}号艇が主攻め` : "主攻め未取得"}${linked ? `、${linked}号艇が連動` : ""}。${independent?.withdrawnLane === 1 ? "1号艇欠場のため飛び確率・防御・残存は対象外。" : `1号艇の防御 ${safe(attack.lane1Defense)}／残存 ${safe(attack.lane1Survival)}。`}`
    : "攻防評価は未取得です。";
  const pairRows = Array.isArray(attack?.pairComparisons)
    ? attack.pairComparisons.map((pair) => `<li>${safe(pair.insideLane)}号艇 対 ${safe(pair.outsideLane)}号艇：外優位 ${safe(pair.outsideAdvantage, "未取得")}</li>`).join("")
    : "";
  const pairCount = attack?.pairComparisonCount ?? comparison?.pairComparisonCount;

  return `<div class="card ai-attack-map-card">
    <h2>AI予測スリット・攻防マップ</h2>
    <div class="attack-map-subtitle">展示進入順・予測ST・攻撃／壁評価を統合表示</div>
    <div class="attack-map-model"><b>${safe(modelStatus)}</b><span>モデル ${safe(model)}</span></div>
    <div class="attack-map-probabilities">
      <span>頭飛び確率 <b>${independent?.withdrawnLane === 1 ? "対象外" : independent && !Number.isFinite(attackMapNumber(headFly)) ? "未取得" : pct1(headFly)}</b></span>
      <span>完全飛び確率 <b>${independent?.withdrawnLane === 1 ? "対象外" : Number.isFinite(attackMapNumber(completeFly)) ? pct1(completeFly) : "未取得"}</b></span>
      <span>主攻め艇 <b>${primary ? `${primary}号艇` : "未取得"}</b></span>
      <span>連動攻め艇 <b>${linked ? `${linked}号艇` : independent?.status === "complete" ? "該当なし" : "未取得"}</b></span>
    </div>
    <div class="attack-map-plot" aria-label="AI予測スリット攻防マップ">
      <div class="attack-map-axis"><span>ST 0.20</span><span>ST 0.15</span><span>ST 0.10</span><span>ST 0.05</span><b>スタート</b></div>
      ${entryOrder.map((laneNo) => {
        if (independent?.withdrawnLane === laneNo) {
          return `<div class="attack-map-row withdrawn" style="opacity:.65">
            <div class="attack-map-lane">${lane(laneNo)}<small>6コース</small></div>
            <div class="attack-map-metrics"><b>欠場</b></div>
            <div class="attack-map-track"><div class="attack-map-boat estimated-unknown" style="left:15%">${slitBoatSvg(laneNo)}</div></div>
            <div class="attack-map-st"></div><div class="attack-map-power"></div>
          </div>`;
        }
        const boat = rowsByLane[laneNo] || {};
        const st = predictedSt(boat);
        const stValue = attackMapNumber(st);
        const role = laneNo === primary ? " primary" : (laneNo === linked ? " linked" : "");
        const metrics = laneNo === 1
          ? `${attackMapMetric("防御", attack?.lane1Defense)}${attackMapMetric("残存", attack?.lane1Survival, true)}`
          : `${attackMapMetric("攻撃", boat.attack)}${attackMapMetric("壁", boat.wall, true)}`;
        return `<div class="attack-map-row${role}">
          <div class="attack-map-lane">${lane(laneNo)}<small>${safe(boat.entryCourse, entryOrder.indexOf(laneNo) + 1)}コース</small>${laneNo === primary ? "<em>主攻め</em>" : (laneNo === linked ? "<em>連動</em>" : "")}</div>
          <div class="attack-map-metrics">${metrics}</div>
          <div class="attack-map-track"><div class="attack-map-boat${Number.isFinite(stValue) ? "" : " estimated-unknown"}" style="left:${Number.isFinite(stValue) ? stPosition(st).toFixed(3) : "50.000"}%">${slitBoatSvg(laneNo)}</div></div>
          <div class="attack-map-st"><small>予測ST</small><b>${Number.isFinite(stValue) ? stValue.toFixed(2) : "推定不能"}</b></div>
          ${motorPowerBadge(boat.motorPower)}
        </div>`;
      }).join("")}
    </div>
    <div class="attack-map-legend">色分けは公開スコア0～100点を20点幅で5段階表示（濃緑・緑・黄・橙・赤）。未取得値は灰色です。</div>
    <div class="attack-map-summary"><b>AI総合展開評価</b><span>${summary}</span></div>
    <details class="attack-map-pairs"><summary>艇間比較（${pairCount ?? 15}通り）</summary>${pairRows ? `<ol>${pairRows}</ol>` : "<p>比較件数のみ公開済みです。個別明細は公開JSON未収録のため表示していません。</p>"}</details>
  </div>`;
}
function renderSlit(realtime) {
  const last = rowMap(
    realtime.last ||
    realtime.lastMinute ||
    realtime.before ||
    realtime.direct ||
    realtime.slit ||
    realtime.start ||
    realtime.st ||
    (currentVenueSlug === "karatsu" ? realtime.exhibition?.slit_source : null) ||
    (currentVenueSlug === "karatsu" ? realtime.exhibition?.entries : null) ||
    []
  );

  const rows = Object.keys(last).length
    ? [1, 2, 3, 4, 5, 6].filter((n) => last[n])
    : [];

  if (!rows.length) {
    return `<h3>スリット隊形</h3><div class="note">スリット情報はまだ未取得です。</div>`;
  }

  const SCALE_MAX = 1.00;
  const SCALE_MIN = -0.10;

  const clamp = (value, min, max) =>
    Math.max(min, Math.min(max, value));

  const slitRaw = (n) =>
    String(
      firstValue(
        last[n]?.st_raw,
        last[n]?.st,
        last[n]?.ST,
        last[n]?.start_raw,
        last[n]?.start_time,
        ""
      )
    ).trim();

  const parseSlitSt = (rawValue) => {
    const raw = String(rawValue || "").trim().toUpperCase();

    if (!raw) return NaN;

    const isFlying = raw.startsWith("F");
    const numericValue = Number.parseFloat(
      realtime.phase3OfficialEvidence ? raw.replace(/^F/, "") : raw.replace(/^F[\.\s]?/, "")
    );

    if (!Number.isFinite(numericValue)) return NaN;

    return isFlying
      ? -Math.abs(numericValue)
      : numericValue;
  };

  const boatPosition = (n) => {
    const value = parseSlitSt(slitRaw(n));

    if (!Number.isFinite(value)) return 50;

    const limited = clamp(value, SCALE_MIN, SCALE_MAX);

    return (
      ((SCALE_MAX - limited) /
        (SCALE_MAX - SCALE_MIN)) *
      100
    );
  };

  const axisValues = [
    { value: 1.00, label: "1.00" },
    { value: 0.80, label: "0.80" },
    { value: 0.60, label: "0.60" },
    { value: 0.40, label: "0.40" },
    { value: 0.20, label: "0.20" },
    { value: 0.00, label: "0.00", start: true },
    { value: -0.10, label: "-0.10" }
  ];

  const axisPosition = (value) =>
    ((SCALE_MAX - value) /
      (SCALE_MAX - SCALE_MIN)) *
    100;

  const order = rows.sort(
    (a, b) =>
      realtimeCourse(last[a], a) -
      realtimeCourse(last[b], b)
  );

  const changed = order.some((n, i) => n !== i + 1);

  return `
    <h3>
      スリット隊形
      ${changed ? '<span class="note">進入変更あり</span>' : ""}
    </h3>

    <div class="slit">
      <div class="slit-plot-frame">
        <div class="slit-axis">
          ${axisValues.map((item) => `
            <span
              class="${item.start ? "start" : ""}"
              style="left:${axisPosition(item.value)}%"
            >${item.label}</span>
          `).join("")}
        </div>

        <div class="slit-start-line"></div>
        <div class="slit-start-label">スタートライン</div>
      </div>

      <div class="slit-st-head">ST</div>

      ${order.map((n, i) => {
        const raw = slitRaw(n);
        const isFlying = raw.toUpperCase().startsWith("F");

        return `
          <div
            class="slit-row"
            style="top:${46 + i * 43}px"
          >
            <div class="slit-lane">
              ${lane(n)}
              <small>${realtimeCourse(last[n], n)}コース</small>
            </div>

            <div class="slit-plot">
              <div
  class="boatmark boatmark-${n}"
  style="left:${boatPosition(n).toFixed(3)}%;"
>
  ${slitBoatSvg(n)}
</div>
            </div>

            <div class="slit-st ${isFlying ? "f" : ""}">
              ${safe(raw)}
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderRealtime() {
  const p = pred();
  const officialEvidence = window.KYOTEI_VALIDATION_MODE && currentVenueSlug === "omura" ? race()._phase3OfficialEvidence : null;
  const officialState = window.KYOTEI_VALIDATION_MODE && currentVenueSlug === "omura" ? race()._phase3EvidenceState : null;
  const archived = window.KYOTEI_VALIDATION_MODE && currentVenueSlug==="ashiya" ? race()._phase3AshiyaArchive : null;
  const rt = archived?.display || race().live || p.realtime || {};
  const racerNames = Object.fromEntries((race().racers || []).map((racer) => [Number(racer.lane), racer.name]));
  const embeddedExhibition = currentVenueSlug === "karatsu" ? rt.exhibition?.entries : null;
  const last = rowMap(rt.last || rt.lastMinute || rt.before || rt.direct || embeddedExhibition);
  const embeddedOriginal = currentVenueSlug === "karatsu" && Array.isArray(rt.original?.entries) ? rt.original.entries : null;
  const original = rowMap(embeddedOriginal || rt.original || rt.originalExhibition || rt.sum || rt.display);
  const weather = rt.weather || {};
  const windDirection = weather.windDirection || weather.windDir || weather.wind_dir || weather.wind_direction;
  const windDirectionDisplay = formatWindDirection(windDirection);
  const windSpeed = firstValue(weather.wind, weather.windSpeed, weather.wind_speed);
  const waveHeight = firstValue(weather.wave, weather.waveHeight, weather.wave_height);
  const hasLast = Object.keys(last).length > 0;
  const partialWaka = window.KYOTEI_VALIDATION_MODE && currentVenueSlug === "wakamatsu" && rt.originalPartial === true;
  const hasOriginal = partialWaka || hasDisplayableOriginalExhibition(
    original,
    rt.originalExhibitionAvailable,
    embeddedOriginal,
    officialEvidence?.stabilizer===true,
  );
  return `<div class="card"><h2>直前情報</h2>
      <div class="refresh-row"><button class="refresh-btn" onclick="refreshCurrentVenue()">最新データを再読み込み</button></div>
      ${officialEvidence ? `<div class="note">Cloudflare公式LIVE取得済み（検証用）／取得 ${esc(new Date(officialEvidence.fetched_at).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"}))} ／ 公式締切 ${esc(officialEvidence.deadline)}</div><div class="note">安定板：${officialEvidence.stabilizer===true?"使用あり":officialEvidence.stabilizer===false?"使用なし":"未確認"} ／ 周回：${officialEvidence.shortened_laps===true?"短縮":officialEvidence.shortened_laps===false?"通常":"未確認"}</div>` : officialState ? `<div class="note">${officialState==="error"?"公式LIVE取得情報の照合・読み込み未確認":"公式LIVE原票は未保存"}</div>` : ""}
      ${archived ? `<div class="note">${archived.archive_only?"公式展示記録（朝の締切後取得・予想には未使用）":"公式展示情報（検証表示・予想には未使用）"}／取得 ${esc(new Date(archived.fetched_at).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"}))} ／ 安定板・周回短縮：未確認</div>` : ""}
      ${weather.stabilizer === true ? '<div class="note stabilizer-notice">🟠 安定板使用</div>' : ''}
      <div class="note">天候 ${safe(weather.weather)} / 風向 ${windDirectionDisplay} / 風速 ${safe(windSpeed)}m / 波 ${safe(waveHeight)}cm / 水温 ${safe(weather.water || weather.waterTemp)}℃</div>
      ${hasLast ? `<table><tr><th>枠</th><th>展示</th><th>ST</th><th>チルト</th><th>部品</th></tr>
        ${[1,2,3,4,5,6].map((n) => `<tr><td>${lane(n)}</td><td>${timeBadge(exhibitionTimeFromRow(last[n]), valueRankClass(last, n, last[n]?.exhibition_time !== undefined ? "exhibition_time" : "time"))}</td><td>${safe(firstValue(last[n]?.st_raw, last[n]?.st, last[n]?.ST, last[n]?.start_raw, last[n]?.start_time))}</td><td>${safe(last[n]?.tilt)}</td><td>${safe(last[n]?.part || last[n]?.parts || last[n]?.propeller)}</td></tr>`).join("")}
      </table>` : `<div class="note">直前情報はまだ未取得です。</div>`}
      ${renderSlit(rt)}
    </div>
    <div class="card"><h2>水面気象</h2>
      <div class="stats">
        <div class="stat"><span>天候</span><b>${safe(weather.weather)}</b></div>
        <div class="stat"><span>風向</span><b>${windDirectionDisplay}</b></div>
        <div class="stat"><span>風速</span><b>${safe(windSpeed)}</b></div>
        <div class="stat"><span>波高</span><b>${safe(waveHeight)}</b></div>
      </div>
      <div class="note">データが取得済みになると、このタブに自動で反映されます。</div>
    </div>
    <div class="card"><h2>オリジナル展示</h2>
      ${partialWaka?'<div class="note">公式未計測の項目は「-」で表示します。本予想には未使用です。</div>':""}
      ${officialEvidence?.stabilizer===true&&officialEvidence.entries.some(r=>r.lap_time===null)?'<div class="note">安定板使用：一周タイムは公式測定不能。合算・平均との差は欠測の艇では表示しません。</div>':""}
      ${hasOriginal ? `<div class="table-scroll"><table><tr><th>枠</th><th>${currentVenueSlug === "kiryu" ? "半周" : "1周"}</th><th>回り足</th><th>直線</th><th>展示</th><th>合算</th><th>平均との差</th></tr>
        ${[1,2,3,4,5,6].map((n) => {
          const firstMetric = currentVenueSlug === "kiryu"
            ? firstValue(original[n]?.halfLap, original[n]?.half_lap_time)
            : firstValue(original[n]?.lap, original[n]?.lap_time);
          const firstMetricKey = currentVenueSlug === "kiryu"
            ? (original[n]?.halfLap !== undefined ? "halfLap" : "half_lap_time")
            : (original[n]?.lap !== undefined ? "lap" : "lap_time");
          const isKiryu = currentVenueSlug === "kiryu";
          const sumValue = isKiryu
            ? formatKiryuExhibitionValue(original[n]?.sum)
            : original[n]?.sum;
          const diffValue = isKiryu
            ? formatKiryuExhibitionValue(original[n]?.sum_diff, true)
            : safe(firstValue(original[n]?.sum_diff, original[n]?.sum_difference, original[n]?.diff));
          const diffCell = diffValue;
          const metricCells = `<td>${timeBadge(firstMetric, valueRankClass(original, n, firstMetricKey))}</td><td>${timeBadge(firstValue(original[n]?.turn, original[n]?.turn_time), valueRankClass(original, n, original[n]?.turn !== undefined ? "turn" : "turn_time"))}</td><td>${timeBadge(firstValue(original[n]?.line, original[n]?.straight, original[n]?.straight_time), valueRankClass(original, n, original[n]?.line !== undefined ? "line" : (original[n]?.straight !== undefined ? "straight" : "straight_time")))}</td><td>${exhibitionCell(original[n], rt.exhibitionStatus, valueRankClass(original, n, original[n]?.exhibition_time !== undefined ? "exhibition_time" : "sum_exhibition"))}</td>`;
          return `<tr><td>${lane(n)}</td>${metricCells}<td>${timeBadge(sumValue, valueRankClass(original, n, "sum"))}</td><td>${diffCell}</td></tr>`;
        }).join("")}
      </table></div>` : `<div class="note">オリジナル展示はまだ未取得です。</div>`}
    </div>`;
}

function tideMinutes(value) {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour >= 0 && hour < 24 && minute >= 0 && minute < 60 ? hour * 60 + minute : null;
}

const DEADLINE_TIDE_VENUES = new Set([
  "ashiya", "shimonoseki", "toda", "wakamatsu", "tokoname",
  "omura", "karatsu", "fukuoka", "heiwajima",
]);

function tidePhaseLabel(value) {
  const normalized = String(value || "").toLowerCase();
  if (["rising", "上げ", "上げ潮"].includes(normalized)) return "上げ潮";
  if (["falling", "下げ", "下げ潮"].includes(normalized)) return "下げ潮";
  return value || "";
}

function tideZoneLabel(value) {
  return ({
    early: "序盤", mid: "中盤", late: "終盤",
    low_tide: "干潮帯", high_tide: "満潮帯", normal: "通常",
  })[String(value || "").toLowerCase()] || value || "";
}

function existingWakamatsuTideJudgment(tideZone = {}, raceContext = {}) {
  const legacy = [tideZone.nearest, tideZone.phase, tideZone.zone, tideZone.bucket || tideZone.band]
    .filter((value) => value !== undefined && value !== null && value !== "");
  if (legacy.length) return legacy.join(" / ");
  const current = [
    raceContext.tide_type,
    tidePhaseLabel(raceContext.tide_phase || raceContext.tidePhase),
    tideZoneLabel(raceContext.tide_zone || raceContext.tideZone),
    raceContext.time_band || raceContext.timeBand,
  ].filter((value) => value !== undefined && value !== null && value !== "");
  return current.length ? current.join(" / ") : "取得不可";
}

function deadlineTideInfo(deadline, events, nextDayEvents = []) {
  const target = tideMinutes(deadline);
  if (target === null || !Array.isArray(events) || events.length < 2) return { available: false };
  const points = [...events.map(event => ({event, offset: 0})), ...nextDayEvents.map(event => ({event, offset: 1440}))].map(({event, offset}) => ({
    type: event?.type,
    time: event?.time,
    minute: tideMinutes(event?.time) === null ? null : tideMinutes(event.time) + offset,
    level: event?.level === undefined || event?.level === null || event?.level === "" ? NaN : Number(event.level),
  }));
  if (points.some((point) => !["満潮", "干潮"].includes(point.type)
    || point.minute === null || !Number.isFinite(point.level))) return { available: false };
  points.sort((a, b) => a.minute - b.minute);
  if (points.some((point, index) => index > 0 && point.minute <= points[index - 1].minute)) return { available: false };
  if (target < points[0].minute || target > points.at(-1).minute) return { available: false };

  const previous = [...points].reverse().find((point) => point.minute <= target);
  const next = points.find((point) => point.minute >= target);
  if (!previous || !next) return { available: false };
  const span = next.minute - previous.minute;
  const level = span === 0
    ? previous.level
    : previous.level + (next.level - previous.level) * ((target - previous.minute) / span);
  const nearest = points.reduce((best, point) => (
    Math.abs(point.minute - target) < Math.abs(best.minute - target) ? point : best
  ));
  const phase = previous.type === "満潮" ? "falling" : "rising";

  return {
    available: true,
    level: Math.round(level * 10) / 10,
    phase,
    phaseLabel: phase === "rising" ? "上げ潮" : "下げ潮",
    arrow: phase === "rising" ? "↑" : "↓",
    turning: Math.abs(nearest.minute - target) <= 30 ? `${nearest.type}付近` : "",
  };
}

function wakamatsuNextDayTides(payload) {
  if (!window.KYOTEI_VALIDATION_MODE || payload?.venueId !== "wakamatsu" || !Array.isArray(payload.tide?.nextDayEvents)) return [];
  return payload.tide.nextDayEvents;
}

function prepareDeadlineTides(payload) {
  if (!payload || typeof payload !== "object") return;
  const events = payload.tide?.events;
  const cache = new Map((payload.races || []).map((raceData) => [
    Number(raceData?.race),
    { deadline: raceData?.deadline || "", info: deadlineTideInfo(raceData?.deadline, events, wakamatsuNextDayTides(payload)) },
  ]));
  Object.defineProperty(payload, "_deadlineTides", {
    value: cache,
    writable: true,
    configurable: true,
    enumerable: false,
  });
}

function deadlineTideForRace(payload, raceData) {
  if (!(payload?._deadlineTides instanceof Map)) prepareDeadlineTides(payload);
  const raceNo = Number(raceData?.race);
  const deadline = raceData?.deadline || "";
  const cached = payload?._deadlineTides?.get(raceNo);
  if (cached?.deadline === deadline) return cached.info;
  const info = deadlineTideInfo(deadline, payload?.tide?.events, wakamatsuNextDayTides(payload));
  payload?._deadlineTides?.set(raceNo, { deadline, info });
  return info;
}

function renderDeadlineTide(raceData) {
  const info = deadlineTideForRace(currentPayload, raceData);
  const level = info.available ? `${esc(info.level)} cm` : "—";
  const movement = info.available
    ? `<span class="tide-movement ${info.phase}"><span aria-hidden="true">${info.arrow}</span> ${info.phaseLabel}</span>${info.turning ? `<small>${info.turning}</small>` : ""}`
    : "—";
  return `<section class="tide-race-info" aria-label="${esc(raceData?.race || currentRaceNo)}R締切予定時刻の潮情報">
    <h3>${esc(raceData?.race || currentRaceNo)}R 締切 ${esc(raceData?.deadline || "—")}</h3>
    <div class="tide-race-grid">
      <div class="tide-race-stat"><span>潮位</span><b>${level}</b></div>
      <div class="tide-race-stat"><span>潮の動き</span><b>${movement}</b></div>
    </div>
  </section>`;
}

function tideSvg(events, nextDayEvents = []) {
  if (!events?.length) return `<div class="note">潮見表データが未取得です。</div>`;
  const th = (t) => { const [h, m] = String(t).split(":").map(Number); return h + m / 60; };
  const last = events.at(-1), next = nextDayEvents[0];
  const endLevel = next ? Number(last.level) + (Number(next.level) - Number(last.level)) * (24 - th(last.time)) / (24 + th(next.time) - th(last.time)) : last.level;
  const pts = [{ time: "00:00", level: events[0].level }, ...events, { time: "24:00", level: endLevel }];
  pts.sort((a, b) => th(a.time) - th(b.time));
  const w = 720, h = 330, pl = 56, pr = 22, pt = 28, pb = 52;
  const lo = Math.min(...pts.map((p) => p.level)) - 20;
  const hi = Math.max(...pts.map((p) => p.level)) + 20;
  const x = (p) => pl + th(p.time) / 24 * (w - pl - pr);
  const y = (p) => pt + (hi - p.level) / (hi - lo) * (h - pt - pb);
  let d = `M${x(pts[0]).toFixed(1)},${y(pts[0]).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = (x(b) - x(a)) * 0.5;
    d += ` C${(x(a) + dx).toFixed(1)},${y(a).toFixed(1)} ${(x(b) - dx).toFixed(1)},${y(b).toFixed(1)} ${x(b).toFixed(1)},${y(b).toFixed(1)}`;
  }
  const marks = events.map((p) => `<circle cx="${x(p).toFixed(1)}" cy="${y(p).toFixed(1)}" r="7" fill="${p.type === "干潮" ? "#228be6" : "#f76707"}"/>
    <text x="${x(p).toFixed(1)}" y="${(y(p) - 13).toFixed(1)}" text-anchor="middle" font-size="15" fill="#334155">${p.type}</text>
    <text x="${x(p).toFixed(1)}" y="${(y(p) + 27).toFixed(1)}" text-anchor="middle" font-size="14" fill="#334155">${p.time}</text>
    <text x="${x(p).toFixed(1)}" y="${(y(p) + 45).toFixed(1)}" text-anchor="middle" font-size="13" fill="#64748b">${p.level}cm</text>`).join("");
  return `<svg class="tide-svg" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" rx="20" fill="#f8fbff"/><line x1="${pl}" y1="${h - pb}" x2="${w - pr}" y2="${h - pb}" stroke="#cbd5e1"/><path d="${d} L${w - pr},${h - pb} L${pl},${h - pb} Z" fill="rgba(34,139,230,.10)"/><path d="${d}" fill="none" stroke="#1c7ed6" stroke-width="5" stroke-linecap="round"/>${marks}</svg>`;
}

function renderTide() {
  const p = pred(), z = p.tideZone || {}, t = currentPayload.tide || {}, events = t.events || [];
  if (currentVenueSlug === "biwako") {
    return `<div class="card"><h2>${currentPayload.venue || ""} 潮見表</h2><div class="note">この場では潮位・潮汐グラフを表示しません。</div></div>`;
  }
  return `<div class="card"><h2>${currentPayload.venue || ""} 潮見表</h2>
    <div class="tide-type">${safe(t.tideType)}</div>
    <div class="note">${safe(t.date, "")} / ${safe(t.source, "")}<br>${safe(t.summary, "")}</div>
    ${DEADLINE_TIDE_VENUES.has(currentVenueSlug) ? renderDeadlineTide(race()) : ""}
    ${currentVenueSlug === "wakamatsu"
      ? `<div class="attack">既存ロジックによる潮判定：${esc(existingWakamatsuTideJudgment(z, p.raceContext || {}))}</div>`
      : `<div class="attack">このレースの潮判定：${safe(z.nearest)} / ${safe(z.phase || z.zone)} / ${safe(z.bucket || z.band)}</div>`}
    ${tideSvg(events, wakamatsuNextDayTides(currentPayload))}
    <table><tr><th>種別</th><th>時刻</th><th>潮位</th></tr>${events.map((x) => `<tr><td>${safe(x.type)}</td><td>${safe(x.time)}</td><td>${safe(x.level)}cm</td></tr>`).join("")}</table>
    ${wakamatsuNextDayTides(currentPayload).length ? `<div class="note">翌日 ${esc(wakamatsuNextDayTides(currentPayload)[0].date)}（締切潮位の算出に使用）</div><table><tr><th>種別</th><th>時刻</th><th>潮位</th></tr>${wakamatsuNextDayTides(currentPayload).map(x => `<tr><td>${esc(x.type)}</td><td>${esc(x.time)}</td><td>${esc(x.level)}cm</td></tr>`).join("")}</table>` : ""}
  </div>`;
}

function renderPrediction() {
  if (window.KYOTEI_VALIDATION_MODE && race()?.phase3MorningUnavailable) return `<div class="card"><h2>予想なし</h2><div class="note">締切前の朝予想を確認できないため、このレースの予想は作成しません。</div></div>`;
  if (!currentPredictionAvailable) {
    return `<div class="card"><h2>予想準備中</h2><div class="note">当日用予想データ未生成<br>架空の確率、SAB、買い目は表示しません。</div></div>`;
  }
  let p = pred();
  const previewRace = race();
  const preview = window.KYOTEI_VALIDATION_MODE && manifest?.phase3Origin === "shared_existing_morning" && currentVenueSlug === "omura"
    && window.OmuraPreview?.valid(previewRace._phase3Preview, previewRace._phase3OfficialEvidence, manifest.phase3MorningCommit)
    ? previewRace._phase3Preview : null;
  if (currentVenueSlug === "omura") {
    const raceData = race();
    const final = scoresFinal({ predictionFinal: raceData.predictionFinal }, null);
    const probabilityReview = final && raceData.predictionPre
      ? probabilityReviewFromSnapshots(raceData.predictionPre, final)
      : null;
    if (final && probabilityReview && final.probabilityReviewStatus !== "reviewed") {
      p = { ...p, ...final, probabilityReviewStatus: "reviewed", probabilityReview };
    } else if (final) {
      p = { ...p, ...final };
    }
    if (final) {
      for (const mode of ["ai", "aiUpset"]) {
        p[mode] = (p[mode] || []).map((ticket) => ({
          ...ticket,
          prob: ticket.probability ?? ticket.prob,
        }));
      }
    }
  }
  if (preview) {
    const morning = previewRace.predictionPre || p;
    const projection = window.OmuraPreview.project(preview);
    const review = probabilityReviewFromSnapshots(morning, projection);
    p = { ...projection, probabilityReview: review || undefined, probabilityReviewStatus: review ? "reviewed" : undefined,
      probabilityFlow: { realtimeApplied: true, reviewed: Boolean(review) } };
  }
  const r = p.readability || {}, s = p.predictionStage || {};
  const lane1FlyLevel = safe(p.lane1FlyLevel, "通常");
  const isTodaFly = currentPayload?.venueId === "toda" && ["pre", "final"].includes(p.flyPrediction?.status);
  const isFukuokaFly = currentPayload?.venueId === "fukuoka" && ["morning", "live", "unavailable"].includes(p.flyPrediction?.status);
  const isAshiyaFly = currentPayload?.venueId === "ashiya"
    && ["live", "unavailable"].includes(p.flyPrediction?.status)
    && p.flyPrediction?.modelVersion === "strength_25_frozen";
  const isTokonameFly = currentPayload?.venueId === "tokoname"
    && ["waiting", "complete", "unavailable"].includes(p.flyPrediction?.status)
    && ["tokoname_fly_tickets_v4", "tokoname_fly_tickets_v5"].includes(
      p.flyPrediction?.modelVersion,
    );
  const isWakamatsuFly = currentPayload?.venueId === "wakamatsu"
    && p.flyPrediction?.modelVersion === "wakamatsu_fly_tickets_v1";
  const isNarutoFly = currentPayload?.venueId === "naruto"
    && ["complete", "unavailable"].includes(p.flyPrediction?.status)
    && String(p.flyPrediction?.modelVersion || "").startsWith("naruto_");
  const isKiryuFly = currentPayload?.venueId === "kiryu"
    && ["morning", "live"].includes(p.flyPrediction?.status)
    && p.flyPrediction?.modelVersion === "kiryu_independent_variable_20261106";
  const isHeiwajimaFly = currentPayload?.venueId === "heiwajima"
    && ["morning", "live"].includes(p.flyPrediction?.status)
    && p.flyPrediction?.modelVersion === "heiwajima_fly_v6_attack_sum_candidate_20261102";
  const isKaratsuFly = currentPayload?.venueId === "karatsu"
    && p.flyPrediction?.status === "complete"
    && p.flyPrediction?.modelVersion === "karatsu_lane1_fly_v1";
  const isOmuraFly = Boolean(preview) || (currentPayload?.venueId === "omura"
    && p.flyPrediction?.status === "complete"
    && p.flyPrediction?.modelVersion === "omura_attack_probability_fusion_v1_20261207");
  const isDedicatedFlyVenue = isTodaFly || isFukuokaFly || isAshiyaFly || isTokonameFly || isNarutoFly || isKiryuFly || isHeiwajimaFly || isKaratsuFly || isOmuraFly;
  const kiryuPreFly = isKiryuFly ? race()?.predictionPre?.flyPrediction : null;
  const dedicatedFly = isDedicatedFlyVenue
    ? (isKiryuFly && Array.isArray(kiryuPreFly?.tickets)
      ? {
        ...p.flyPrediction,
        tickets: kiryuPreFly.tickets.map((ticket) => ({
          ...ticket,
          combo: firstValue(ticket?.combo, ticket?.combination, ticket?.ticket, ""),
        })),
      }
      : p.flyPrediction)
    : null;
  const todaFly = isTodaFly ? dedicatedFly : null;
  const lane1FlyProbability = firstValue(p.lane1FlyProbability, p.flyPrediction?.probability);
  const omuraAttack = preview ? (p.omuraAttack || {stage:"final",headFlyProbability:preview.head_fly,completeFlyProbability:preview.complete_fly}) : (currentPayload?.venueId === "omura"
    && p.omuraAttack?.scope === "omura_only_independent"
    && p.omuraAttack?.status === "complete"
    ? p.omuraAttack
    : null);
  const wakamatsuAttack = currentPayload?.venueId === "wakamatsu"
    && p.wakamatsuAttack?.scope === "wakamatsu_rc1_internal"
    && p.wakamatsuAttack?.status === "complete"
    ? p.wakamatsuAttack
    : null;
  const displayedAttack = omuraAttack || wakamatsuAttack;
  const lane1FlyClass = p.flyPrediction?.isFly
    ? "danger"
    : (({ "注意": "caution", "警戒": "warning", "危険": "danger" })[lane1FlyLevel] || "normal");
  const dedicatedTicketSets = dedicatedFlyTicketSets(p);
  if (isKiryuFly && Array.isArray(dedicatedFly?.tickets)) {
    dedicatedTicketSets.fly = dedicatedFly.tickets;
  }
  if (isKaratsuFly) {
    dedicatedTicketSets.normal = uniqueTicketsByCombo(p.normalTickets);
    dedicatedTicketSets.fly = uniqueTicketsByCombo(p.flyPrediction?.tickets);
  }
  const dedicatedFlyTickets = dedicatedTicketSets.fly;
  const tickets = p[ticketMode] || [];
  const wakamatsuNormalTickets = Array.isArray(p.tickets) ? p.tickets : [];
  const wakamatsuFlyTickets = Array.isArray(p.flyPrediction?.tickets) ? p.flyPrediction.tickets : [];
  const usesFlyTicketTabs = isWakamatsuFly || isDedicatedFlyVenue;
  const displayedTickets = isWakamatsuFly
    ? (ticketMode === "ai" ? wakamatsuNormalTickets : wakamatsuFlyTickets)
    : (isDedicatedFlyVenue
      ? (ticketMode === "ai" ? dedicatedTicketSets.normal : dedicatedFlyTickets)
      : tickets);
  const isBiwakoTickets = currentVenueSlug === "biwako";
  const aiModeLabel = usesFlyTicketTabs
    ? `AI買い目<span>${isWakamatsuFly ? wakamatsuNormalTickets.length : dedicatedTicketSets.normal.length}点</span>`
    : (isBiwakoTickets ? `AI予想<span>${(p.ai || []).length}点</span>` : "AI予想");
  const upsetModeLabel = usesFlyTicketTabs
    ? `1号艇飛び買い目<span>${isWakamatsuFly ? wakamatsuFlyTickets.length : dedicatedFlyTickets.length}点</span>`
    : (isBiwakoTickets ? `1号艇飛び予想<span>${(p.aiUpset || []).length}点</span>` : "AI荒れ予想");
  const flow = p.probabilityFlow || {};
  const shadowAshiya = window.KYOTEI_VALIDATION_MODE && manifest?.phase3Origin === "shared_existing_morning" && currentVenueSlug === "ashiya";
  const verifiedAshiyaStage = shadowAshiya && Boolean(race()?._phase3AshiyaEngine);
  const isFinalStage = shadowAshiya ? verifiedAshiyaStage : currentVenueSlug === "kiryu"
    ? isVerifiedKiryuFinalPrediction(p)
    : currentVenueSlug === "naruto"
    ? p.predictionStage === "live"
    : currentVenueSlug === "tokoname"
    ? isVerifiedTokonameFinalPrediction(p)
    : (currentVenueSlug === "karatsu"
      ? isVerifiedKaratsuFinalPrediction(p)
      : (
      p.predictionStage === "final" ||
      s.label === "本予想" ||
      s.badge === "本予想" ||
      flow.reviewed ||
      p.probabilityReviewStatus === "reviewed"
    ));
  const liveReviewSucceeded = currentVenueSlug === "tokoname"
    ? isVerifiedTokonameFinalPrediction(p)
    : (currentVenueSlug === "karatsu"
      ? isVerifiedKaratsuFinalPrediction(p)
      : (currentVenueSlug === "naruto"
        ? isVerifiedNarutoFinalPrediction(p)
        : (currentVenueSlug === "kiryu"
          ? isVerifiedKiryuFinalPrediction(p)
          : isFinalStage)));
  const showDeltas = liveReviewSucceeded && hasCompleteProbabilityReview(p);
  const lane1FlyStageLabel = ["wakamatsu", "naruto", "kiryu"].includes(currentPayload?.venueId)
    || currentPayload?.venueId === "heiwajima"
    ? (isFinalStage ? "LIVE" : "朝")
    : "";

  const stageLabel = preview ? "LIVE予想（検証）" : verifiedAshiyaStage ? "本予想（検証）" : (isFinalStage ? "本予想" : "仮予想");
  const waitingForPreview = !preview && window.KYOTEI_VALIDATION_MODE && manifest?.phase3Origin === "shared_existing_morning" && currentVenueSlug === "omura";
  const stageStatus = preview ? window.OmuraPreview.status(preview) : shadowAshiya && !verifiedAshiyaStage ? "検証用LIVE予想の生成待ち。共有データを表示中" : waitingForPreview ? "LIVE再計算待ち。朝予想を表示中" : isFinalStage
    ? (liveReviewSucceeded
      ? (s.statusText || "展示・スリット・直前情報を反映して再精査済み")
      : "本予想データを表示中（再精査成功情報は未確認）")
    : (s.statusText || "前データでのエンジン予想。直前・展示取得後に本予想へ更新");
  const stageColor = isFinalStage ? "green" : "yellow";
  const delta = (review, key) => {
    if (!showDeltas) return "";
    const v = num(review?.[key], NaN);
    if (!Number.isFinite(v)) return currentVenueSlug === "wakamatsu"
      ? `<span class="adjusted-prob pending">データなし</span>`
      : `<span class="prob-delta flat">±0.0</span>`;
    const unit = currentVenueSlug === "wakamatsu" ? "pt" : "";
    if (v === 0) return `<span class="prob-delta flat">±0.0${unit}</span>`;
    return `<span class="prob-delta ${v > 0 ? "up" : "down"}">${v > 0 ? "+" : ""}${v.toFixed(1)}${unit}</span>`;
  };
  const probCell = (n, currentMap, review, valueKey, morningKey, deltaKey) => {
    const baseValue = review?.[morningKey] ?? currentMap?.[n] ?? currentMap?.[String(n)];
    const adjustedValue = review?.[valueKey] ?? currentMap?.[n] ?? currentMap?.[String(n)];
    if (showDeltas) {
      return `<b>${pct1(adjustedValue)}${delta(review, deltaKey)}</b><span class="adjusted-prob">修正前 ${pct1(baseValue)}</span>`;
    }
    const comparisonLabel = isFinalStage ? "修正前データなし" : "修正前対象外";
    return `<b>${pct1(baseValue)}</b><span class="adjusted-prob pending">${comparisonLabel}</span>`;
  };
  const hasTop3Probabilities = p.top3 && Object.keys(p.top3).length === 6;
  const probRows = [1,2,3,4,5,6].map((n) => {
    const review = p.probabilityReview?.[n] || p.probabilityReview?.[String(n)] || {};
    return `<tr>
      <td>${lane(n)}</td>
      <td>${probCell(n, p.win, review, "win", "morningWin", "deltaWin")}</td>
      <td>${probCell(n, p.second, review, "second", "morningSecond", "deltaSecond")}</td>
      <td>${probCell(n, p.third, review, "third", "morningThird", "deltaThird")}</td>
      ${hasTop3Probabilities ? `<td><b>${pct1(p.top3?.[n] ?? p.top3?.[String(n)])}</b></td>` : ""}
    </tr>`;
  }).join("");
  const flowNote = `<div class="flow-steps">
    <span class="done">1 ${flow.baseLabel || "直前前エンジン予想"}</span>
    <span class="${flow.realtimeApplied ? "done" : "wait"}">2 ${flow.realtimeLabel || "展示・スリット・直前反映"}</span>
    <span class="${showDeltas ? "done" : "wait"}">3 ${flow.reviewLabel || "再精査後の調整数字"}</span>
  </div>`;
  const reviewNote = showDeltas
    ? `<div class="note">上段は展示・スリット・直前情報を反映して再精査した修正後、下段は修正前の前データです。</div>`
    : (liveReviewSucceeded
      ? `<div class="note">展示・スリット・直前情報の再精査は成功しています。修正前の比較データは未収録です。</div>`
      : (isFinalStage
        ? `<div class="note">本予想データを表示中です。再精査成功情報は確認できていません。</div>`
        : `<div class="note">現在は前データでの仮予想です。展示・スリット・直前情報が入り、再精査済みになると上段に修正後、下段に修正前を表示します。</div>`));
  const lane1FlyProbabilityValue = currentPayload?.venueId === "naruto"
    ? narutoFlyProbabilityText(lane1FlyProbability)
    : (currentPayload?.venueId === "kiryu"
      ? kiryuFlyProbabilityText(lane1FlyProbability)
    : (currentPayload?.venueId === "ashiya"
      ? pct1(lane1FlyProbability)
      : lane1FlyProbabilityText(lane1FlyProbability)));
  const flyProbabilityCard = `<div class="probcard lane1-fly ${lane1FlyClass}" title="${lane1FlyLevel}"><span>1号艇飛び確率${lane1FlyStageLabel ? ` <small>${lane1FlyStageLabel}</small>` : ""}</span><b>${lane1FlyProbabilityValue}</b>${todaFly ? `<em>${todaFly.isFly ? "飛び優勢" : "逃げ優勢"}</em>` : ""}</div>`;
  const displayedFlyProbabilityCard = displayedAttack
    ? `<div class="probcard lane1-fly warning"><span>頭飛び確率 <small>${omuraAttack ? (omuraAttack.stage === "final" ? "直前" : "朝") : "LIVE"}</small></span><b>${pct1(displayedAttack.headFlyProbability)}</b>${omuraAttack ? "<em>研究候補</em>" : ""}</div>`
    : flyProbabilityCard;
  const attackSummaryCards = preview && !p.omuraAttack ? `<div class="probcard lane1-fly danger"><span>完全飛び確率</span><b>${pct1(preview.complete_fly)}</b></div>` : displayedAttack ? `
      <div class="probcard lane1-fly danger"><span>完全飛び確率</span><b>${pct1(displayedAttack.completeFlyProbability)}</b></div>
      <div class="probcard"><span>主攻め艇</span><b>${displayedAttack.primaryAttacker ? `${safe(displayedAttack.primaryAttacker)}号艇` : "-"}</b></div>
      <div class="probcard"><span>連動攻め艇</span><b>${displayedAttack.linkedAttacker ? `${safe(displayedAttack.linkedAttacker)}号艇` : "-"}</b></div>
      <div class="probcard"><span>1号艇 防御 / 残存</span><b>${safe(displayedAttack.lane1Defense)} / ${safe(displayedAttack.lane1Survival)}</b></div>` : "";
  const aiAttackMap = preview && !p.omuraAttack ? '<div class="card ai-attack-map-card"><h2>AI予測スリット・攻防マップ</h2><div class="note">LIVE攻防・予測STの出力連携は未完了です。朝の値は代用しません。</div></div>' : renderAiAttackMap(p);
  const ticketSection = `<div class="card toda-normal-tickets${usesFlyTicketTabs ? " wakamatsu-tickets" : ""}"><h2>買い目</h2>
    <div class="mode ${usesFlyTicketTabs ? "wakamatsu-fly-mode" : ""}"><button class="${ticketMode === "ai" ? "active" : ""}" onclick="selectTicketMode('ai')">${aiModeLabel}</button><button class="${ticketMode === "aiUpset" ? "active" : ""}" onclick="selectTicketMode('aiUpset')">${upsetModeLabel}</button></div>
    ${displayedTickets.map((t) => {
      const isFlyTicket = usesFlyTicketTabs && ticketMode === "aiUpset";
      const metric = ticketProbabilityText(t, isFlyTicket);
      return `<div class="ticket"><div><div class="combo">${safe(t.combo)}</div><span class="role">${safe(t.role, "")}</span></div><div><span class="note">予想確率</span><br><b>${metric}</b></div><div><span class="note">LIVEオッズ</span><br><b>${safe(currentTrifectaOdds(t.combo))}</b></div></div>`;
    }).join("") || `<div class="note">${usesFlyTicketTabs && ticketMode === "aiUpset" ? (isTokonameFly && dedicatedFly?.status === "waiting" ? "展示待ちです。通常展示が揃うと1号艇飛び買い目を生成します。" : (isTokonameFly ? "必須入力が不足しているため、1号艇飛び買い目は算出できません。" : (isFukuokaFly && dedicatedFly?.status === "unavailable" ? "進入変更または入力不足のため、1号艇飛び買い目は表示できません。" : "着順率が不足しているため、1号艇飛び買い目は算出できません。"))) : (ticketMode === "aiUpset" ? "AI荒れ買い目はありません。" : "買い目はまだありません。")}</div>`}
  </div>`;
  return `<div class="card">
    <div class="stage ${stageColor}"><div><b>${stageLabel}</b><br>${stageStatus}</div><span>${stageLabel}</span></div>
    <h2>${currentPayload.venue || ""}ロジック予想</h2>
    <div class="probgrid">
      <div class="probcard"><span>SAB</span><b>${safe(p.sab)}</b></div>
      ${displayedFlyProbabilityCard}
      ${attackSummaryCards || `<div class="probcard"><span>攻め役</span><b>${safe(p.attack?.attackLane)}号艇</b></div>`}
    </div>
    ${preview ? "" : `<div class="note">軸候補：${r.axisLane ? r.axisLane + "号艇" : "-"} / ${safe(r.comment, "")}</div>`}
  </div>
  ${aiAttackMap}
  <div class="card"><h2>全艇確率</h2>${flowNote}${reviewNote}
    <table class="prob-table"><tr><th>枠</th><th>1着</th><th>2着</th><th>3着</th>${hasTop3Probabilities ? "<th>3着内</th>" : ""}</tr>${probRows}</table>
  </div>
  ${ticketSection}`;
}

function renderLogs() {
  if (!currentPredictionAvailable) {
    return `<div class="card"><h2>予想準備中</h2><div class="note">当日用予想データ未生成</div></div>`;
  }
  const p = pred();
  const logs = p.logs || [];
  return `<div class="card"><h2>${currentRaceNo}R 補正ログ</h2>
    ${logs.map((l) => `<div class="log"><div class="log-title">${l.lane ? l.lane + "号艇 " : ""}${safe(l.name || l.stage, "")}</div><div class="log-body">${Array.isArray(l.notes) ? l.notes.join("<br>") : safe(l.reason, "")}</div></div>`).join("") || `<div class="note">補正ログなし</div>`}
  </div>`;
}

function normalizeResultOrder(value) {
  if (Array.isArray(value)) {
    return value.map((n) => String(n).trim()).filter(Boolean).slice(0, 3);
  }
  return String(value || "")
    .replace(/[＞>→]/g, "-")
    .split(/[-,\s]+/)
    .map((n) => n.trim())
    .filter(Boolean)
    .slice(0, 3);
}

function validResultOrder(order) {
  return order.length === 3
    && new Set(order).size === 3
    && order.every((n) => /^[1-6]$/.test(n));
}

function ticketCombo(ticket) {
  if (typeof ticket === "string") return ticket;
  return firstValue(ticket?.combo, ticket?.combination, ticket?.ticket, ticket?.bet, "");
}

function normalizeCombo(value) {
  const order = normalizeResultOrder(value);
  return validResultOrder(order) ? order.join("-") : "";
}

function storedHit(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value > 0;
  const text = String(value ?? "").trim().toLowerCase();
  if (["true", "1", "hit", "的中"].includes(text)) return true;
  if (["", "false", "0", "-", "なし", "不的中"].includes(text)) return false;
  return false;
}

function ticketListHit(tickets, resultCombo) {
  if (!resultCombo || !Array.isArray(tickets)) return false;
  return tickets.some((ticket) => normalizeCombo(ticketCombo(ticket)) === resultCombo);
}

function renderResult() {
  const p = pred(), raceData=race();
  const isolated=window.KYOTEI_VALIDATION_MODE&&manifest?.phase3Origin==="shared_existing_morning"&&["omura","ashiya"].includes(currentVenueSlug);
  const r = isolated ? (raceData._phase3Result || {}) : (raceData.result || p.result || {});
  const preview=isolated&&currentVenueSlug==="ashiya" ? (raceData._phase3AshiyaEngine ? {normal:raceData._phase3AshiyaEngine.tickets,fly:raceData._phase3AshiyaEngine.flyPrediction.tickets} : null) : isolated&&window.OmuraPreview?.valid(raceData._phase3Preview,raceData._phase3OfficialEvidence,manifest.phase3MorningCommit)?raceData._phase3Preview:null;
  const order = normalizeResultOrder(r.order);
  const resultCombo = validResultOrder(order) ? order.join("-") : "";
  const dedicatedFlyVenue = scoresFlyVenue(currentVenueSlug);
  const publishedPrediction = dedicatedFlyVenue ? scoresFinal(race(), p, r) : p;
  const hitAi = isolated ? (preview&&resultCombo ? ticketListHit(preview.normal,resultCombo) : null) : dedicatedFlyVenue
    ? ticketListHit(scoresNormalTickets(publishedPrediction, currentVenueSlug), resultCombo)
    : storedHit(r.hitAi) || ticketListHit(p.ai, resultCombo);
  const hitUpset = isolated ? (preview&&resultCombo ? ticketListHit(preview.fly,resultCombo) : null) : dedicatedFlyVenue
    ? ticketListHit(scoresFlyTickets(publishedPrediction, currentVenueSlug), resultCombo)
    : storedHit(r.hitUpset) || ticketListHit(p.aiUpset, resultCombo);
  const kimariteNote = r.kimariteSource === "inferred" ? `<small>推定</small>` : "";
  return `<div class="card result-main"><h2>レース結果</h2>
    <div class="stage ${r.status === "ok" ? "green" : "yellow"}"><div><b>${r.status === "ok" ? "結果取得済み" : "結果待ち"}</b><br>${r.message || ""}</div><span>${r.status === "ok" ? "確定" : "待機"}</span></div>
    ${r.order ? `<div class="result-line"><div class="result-label">3連単 着順</div><div class="finish-row">${order.map((n, i) => `${i ? '<span class="finish-arrow" aria-hidden="true"></span>' : ""}${finishBoat(n)}`).join("")}</div></div>
      <div class="result-pay"><div class="paybox"><span>払戻</span><b>${isolated&&Number.isInteger(r.payout3t)?r.payout3t.toLocaleString("ja-JP")+"円":safe(r.payout3t)}</b></div><div class="paybox"><span>人気</span><b>${safe(r.popularity3t)}</b></div></div>` :
      `<div class="result-line"><div class="result-label">結果待ち</div><div class="note">締切9分後から結果取得を試します。</div></div>`}
    <div class="result-sub"><div class="paybox"><span>決まり手</span><b>${safe(r.kimarite)}</b>${kimariteNote}</div><div class="paybox"><span>AI予想</span><b>${isolated&&r.status==="ok" ? (preview?(hitAi?"的中":"不的中"):"LIVE予想未照合") : (hitAi ? "的中" : "-")}</b></div><div class="paybox"><span>${dedicatedFlyVenue ? `1号艇飛び専用${currentVenueSlug === "heiwajima" ? 8 : 10}点` : (currentVenueSlug === "biwako" ? "1号艇飛び予想" : "AI荒れ")}</span><b>${isolated&&r.status==="ok" ? (preview?(hitUpset?"的中":"不的中"):"LIVE予想未照合") : (hitUpset ? "的中" : "-")}</b></div></div>
    ${isolated&&r.status==="ok"&&!preview?'<div class="note">締切前LIVE予想と照合できない場合は的中判定しません。</div>':""}
    ${isolated&&r.status==="ok"&&Array.isArray(r.entries)?`<table><tr><th>着順</th><th>枠</th><th>進入</th><th>本番ST</th><th>タイム</th></tr>${r.entries.map(x=>`<tr><td>${esc(x.place)}</td><td>${lane(x.lane)}</td><td>${esc(x.course)}</td><td>${esc(x.start_raw)}</td><td>${esc(x.race_time)}</td></tr>`).join("")}</table>`:""}
    ${r.fetchedAt ? `<div class="note">結果取得: ${esc(r.fetchedAt)}</div>` : ""}
  </div>`;
}

function oddsBoat(n) {
  const cls = {1:"one",2:"two",3:"three",4:"four",5:"five",6:"six"}[Number(n)] || "";
  return `<span class="odds-boat ${cls}">${n}</span>`;
}

function oddsClass(value) {
  const n = Number(String(value || "").replace(/[^\d.]/g, ""));
  if (!Number.isFinite(n)) return "";
  if (n <= 10) return "hot";
  if (n <= 30) return "warm";
  return "";
}

function betBuilderKey() {
  return `${currentPayload?.date || ""}:${currentVenueSlug}:${currentRaceNo}`;
}

function betBuilderState() {
  const key = betBuilderKey();
  if (!betBuilderStates.has(key)) {
    betBuilderStates.set(key, {
      selections: { 1: new Set(), 2: new Set(), 3: new Set() },
      groups: [],
      nextGroupNo: 1,
    });
  }
  return betBuilderStates.get(key);
}

function currentTrifectaOdds(combo) {
  const prediction = pred();
  const odds = phase3OddsMode() ? (race()._phase3Odds?.odds || {}) : (race().odds || prediction.odds || {});
  return odds[combo] ?? odds[combo.replaceAll("-", "")] ?? "-";
}

function formatMoney(value) {
  return `${Math.round(num(value, 0)).toLocaleString("ja-JP")}円`;
}

function combinedBetOdds(tickets, oddsLookup = currentTrifectaOdds) {
  const active = tickets.filter((ticket) => ticket.amount > 0);
  if (!active.length) return "—";
  let denominator = 0;
  let total = 0;
  for (const ticket of active) {
    const rawOdds = oddsLookup(ticket.combo);
    if (rawOdds === null || rawOdds === undefined || String(rawOdds).trim() === "") return "—";
    const odds = Number(String(rawOdds).replace(/,/g, ""));
    if (!Number.isFinite(odds) || odds <= 0) return "—";
    denominator += ticket.amount / odds;
    total += ticket.amount;
  }
  return `${(total / denominator).toFixed(2)}倍`;
}

function betSummaryHtml(tickets) {
  const total = tickets.reduce((sum, ticket) => sum + ticket.amount, 0);
  return `<span>総買い目数 <b>${tickets.length}点</b></span><span>合計購入金額 <b>${formatMoney(total)}</b></span><span>合成オッズ <b>${combinedBetOdds(tickets)}</b></span>`;
}

function toggleBetLane(place, laneNo) {
  const selected = betBuilderState().selections[Number(place)];
  const laneNumber = Number(laneNo);
  if (selected.has(laneNumber)) selected.delete(laneNumber);
  else selected.add(laneNumber);
  renderPane();
}

function toggleBetAll(place) {
  const selected = betBuilderState().selections[Number(place)];
  if (selected.size === 6) selected.clear();
  else [1, 2, 3, 4, 5, 6].forEach((laneNo) => selected.add(laneNo));
  renderPane();
}

function clearBetSelections() {
  const state = betBuilderState();
  [1, 2, 3].forEach((place) => state.selections[place].clear());
  renderPane();
}

function addBetFormation() {
  const state = betBuilderState();
  const existing = new Set(state.groups.flatMap((group) => group.tickets.map((ticket) => ticket.combo)));
  const tickets = [];
  state.selections[1].forEach((first) => {
    state.selections[2].forEach((second) => {
      state.selections[3].forEach((third) => {
        if (first === second || first === third || second === third) return;
        const combo = `${first}-${second}-${third}`;
        if (existing.has(combo)) return;
        existing.add(combo);
        tickets.push({ combo, amount: 100, selected: false });
      });
    });
  });
  if (!tickets.length) return;
  state.groups.push({ number: state.nextGroupNo++, tickets });
  renderPane();
}

function setBetSelected(groupNo, combo, selected) {
  const group = betBuilderState().groups.find((item) => item.number === Number(groupNo));
  const ticket = group?.tickets.find((item) => item.combo === combo);
  if (ticket) ticket.selected = Boolean(selected);
  renderBetSummary();
}

function toggleAllBets() {
  const tickets = betBuilderState().groups.flatMap((group) => group.tickets);
  const selectAll = tickets.some((ticket) => !ticket.selected);
  tickets.forEach((ticket) => { ticket.selected = selectAll; });
  renderPane();
}

function deleteSelectedBets() {
  const state = betBuilderState();
  state.groups.forEach((group) => {
    group.tickets = group.tickets.filter((ticket) => !ticket.selected);
  });
  state.groups = state.groups.filter((group) => group.tickets.length > 0);
  renderPane();
}

function deleteAllBets() {
  betBuilderState().groups = [];
  renderPane();
}

function setAllBetAmounts() {
  betBuilderState().groups.forEach((group) => {
    group.tickets.forEach((ticket) => { ticket.amount = 100; });
  });
  renderPane();
}

function updateBetAmount(groupNo, combo, value) {
  const group = betBuilderState().groups.find((item) => item.number === Number(groupNo));
  const ticket = group?.tickets.find((item) => item.combo === combo);
  if (!ticket) return;
  ticket.amount = Math.max(0, Math.round(num(value, 0) / 100) * 100);
  renderPane();
}

function inputBetAmount(groupNo, combo, value, input) {
  const amount = num(value, NaN);
  if (!Number.isFinite(amount) || amount < 0 || amount % 100 !== 0) return;
  const group = betBuilderState().groups.find((item) => item.number === Number(groupNo));
  const ticket = group?.tickets.find((item) => item.combo === combo);
  if (!ticket) return;
  ticket.amount = amount;
  const odds = currentTrifectaOdds(combo);
  const payout = input?.closest(".bet-ticket-row")?.querySelector(".bet-payout");
  if (payout) payout.innerHTML = `<small>払戻金</small>${odds === "-" ? "-" : formatMoney(num(odds, 0) * amount)}`;
  renderBetSummary();
}

function changeBetAmount(groupNo, combo, delta) {
  const group = betBuilderState().groups.find((item) => item.number === Number(groupNo));
  const ticket = group?.tickets.find((item) => item.combo === combo);
  if (!ticket) return;
  ticket.amount = Math.max(0, ticket.amount + Number(delta));
  renderPane();
}

function renderBetSummary() {
  const summary = $("betSummary");
  if (!summary) return;
  const tickets = betBuilderState().groups.flatMap((group) => group.tickets);
  summary.innerHTML = betSummaryHtml(tickets);
}

function renderBetBuilder() {
  const state = betBuilderState();
  const racers = race().racers || [];
  const laneNames = Object.fromEntries(racers.map((racer) => [Number(racer.lane), safe(racer.name, "-")]));
  const tickets = state.groups.flatMap((group) => group.tickets);
  const allSelected = tickets.length > 0 && tickets.every((ticket) => ticket.selected);
  const selectorRows = [1, 2, 3, 4, 5, 6].map((laneNo) => `<div class="bet-selector-row">
    <div class="bet-racer">${lane(laneNo)}<span>${esc(laneNames[laneNo] || "-")}</span></div>
    ${[1, 2, 3].map((place) => `<button type="button" class="bet-lane-button ${state.selections[place].has(laneNo) ? "active" : ""}" onclick="toggleBetLane(${place},${laneNo})" aria-pressed="${state.selections[place].has(laneNo)}">${laneNo}</button>`).join("")}
  </div>`).join("");
  const groupRows = state.groups.map((group, groupIndex) => `<section class="bet-group ${groupIndex ? "separated" : ""}">
    <div class="bet-group-head"><b>追加${group.number}</b><span>${group.tickets.length}点</span></div>
    ${group.tickets.map((ticket) => {
      const odds = currentTrifectaOdds(ticket.combo);
      const payout = odds === "-" ? "-" : formatMoney(num(odds, 0) * ticket.amount);
      return `<div class="bet-ticket-row">
        <label class="bet-check"><input type="checkbox" ${ticket.selected ? "checked" : ""} onchange="setBetSelected(${group.number},'${ticket.combo}',this.checked)"><span class="sr-only">${ticket.combo}を選択</span></label>
        <b class="bet-combo">${ticket.combo}</b>
        <span class="bet-odds"><small>オッズ</small>${esc(odds)}</span>
        <div class="bet-amount"><button type="button" onclick="changeBetAmount(${group.number},'${ticket.combo}',-100)" aria-label="${ticket.combo}を100円減らす">−100円</button><input type="number" min="0" step="100" value="${ticket.amount}" oninput="inputBetAmount(${group.number},'${ticket.combo}',this.value,this)" onchange="updateBetAmount(${group.number},'${ticket.combo}',this.value)" aria-label="${ticket.combo}の購入金額"><button type="button" onclick="changeBetAmount(${group.number},'${ticket.combo}',100)" aria-label="${ticket.combo}を100円増やす">＋100円</button></div>
        <span class="bet-payout"><small>払戻金</small>${payout}</span>
      </div>`;
    }).join("")}
  </section>`).join("");
  return `<div class="card bet-builder-card">
    <h2>3連単フォーメーション</h2>
    <div class="bet-selector-head"><span>艇番・選手名</span><b>1着</b><b>2着</b><b>3着</b></div>
    <div class="bet-selector">${selectorRows}<div class="bet-selector-row bet-all-row"><span>列を全選択</span>${[1, 2, 3].map((place) => `<button type="button" class="bet-all-button ${state.selections[place].size === 6 ? "active" : ""}" onclick="toggleBetAll(${place})">全</button>`).join("")}</div></div>
    <div class="bet-builder-actions"><button type="button" onclick="clearBetSelections()">選択クリア</button><button type="button" class="primary" onclick="addBetFormation()">フォーメーション追加</button></div>
  </div>
  <div class="card bet-list-card">
    <div class="bet-list-head"><h2>買い目一覧</h2><div class="bet-list-actions"><button type="button" class="${allSelected ? "active" : ""}" onclick="toggleAllBets()">全選択</button><button type="button" onclick="deleteSelectedBets()">選択削除</button><button type="button" onclick="deleteAllBets()">全削除</button><button type="button" onclick="setAllBetAmounts()">全て100円</button></div></div>
    <div class="bet-list">${groupRows || `<div class="note bet-empty">買い目はまだありません。</div>`}</div>
    <div class="bet-summary" id="betSummary">${betSummaryHtml(tickets)}</div>
  </div>`;
}

function renderOdds() {
  const prediction = pred();
  const odds = phase3OddsMode() ? (race()._phase3Odds?.odds || {}) : (race().odds || prediction.odds || {});
  const meta = phase3OddsMode() ? (race()._phase3Odds ? {count:120,complete:true,fetchedAt:new Date(race()._phase3Odds.source_updated_at??race()._phase3Odds.fetched_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+(race()._phase3Odds.source_updated_at===null?'（公式サイト取得時刻・更新時刻不明・締切前）':'（公式更新時刻・締切前）')} : {}) : (prediction.oddsMeta || {});
  const entries = Object.entries(odds)
    .map(([key, value]) => ({ key, value, parts: String(key).split("-").map(Number) }))
    .filter((x) => x.parts.length === 3 && x.parts.every((n) => n >= 1 && n <= 6));
  if (!entries.length) return `<div class="card"><h2>3連単オッズ</h2><div class="note">オッズはまだ未取得です。</div></div>`;

  const getOdd = (a, b, c) => {
    const found = odds[`${a}-${b}-${c}`] ?? odds[`${a}${b}${c}`];
    return found === undefined || found === null || found === "" ? "-" : found;
  };
  const panels = [1,2,3,4,5,6].map((first) => {
    const seconds = [1,2,3,4,5,6].filter((n) => n !== first);
    return `<section class="odds-panel">
      <h3>${oddsBoat(first)}<span>1着固定</span></h3>
      <table class="odds-table">
        <tr><th>2着</th><th>3着候補</th></tr>
        ${seconds.map((second) => {
          const thirds = [1,2,3,4,5,6].filter((n) => n !== first && n !== second);
          return `<tr>
            <td class="odds-second">${oddsBoat(second)}</td>
            <td><div class="odds-cells">${thirds.map((third) => {
              const value = getOdd(first, second, third);
              return `<div class="odds-cell ${oddsClass(value)}">${oddsBoat(third)}<b>${safe(value)}</b></div>`;
            }).join("")}</div></td>
          </tr>`;
        }).join("")}
      </table>
    </section>`;
  }).join("");
  const fetched = meta.fetchedAt ? ` / 取得: ${esc(meta.fetchedAt)}` : "";
  const completeness = meta.count ? `${meta.count}通り${meta.complete ? "・完全" : "・取得中"}` : "";
  return `<div class="card odds-card"><h2>3連単オッズ</h2><div class="odds-note">1着固定で、2着ごとの3着候補を横に並べています。${completeness ? `<br>${completeness}${fetched}` : ""}</div><div class="oddsboard">${panels}</div></div>`;
}

function finishBoat(n) {
  const cls = {1:"one",2:"two",3:"three",4:"four",5:"five",6:"six"}[Number(n)] || "";
  return `<span class="finish-boat ${cls}">${n}</span>`;
}

const mobilePaneSwipe = window.matchMedia("(max-width: 600px)");
let paneSwipeStart = null;

function isInsideHorizontalScroller(target) {
  const pane = $("pane");
  for (let node = target; node && node !== pane; node = node.parentElement) {
    const overflowX = window.getComputedStyle(node).overflowX;
    if (/^(auto|scroll)$/.test(overflowX) && node.scrollWidth > node.clientWidth) return true;
  }
  return false;
}

$("pane").addEventListener("touchstart", (event) => {
  if (!mobilePaneSwipe.matches || event.touches.length !== 1 || isInsideHorizontalScroller(event.target)) {
    paneSwipeStart = null;
    return;
  }
  const touch = event.touches[0];
  paneSwipeStart = { x: touch.clientX, y: touch.clientY };
}, { passive: true });

$("pane").addEventListener("touchend", (event) => {
  if (!paneSwipeStart || !mobilePaneSwipe.matches || event.changedTouches.length !== 1) {
    paneSwipeStart = null;
    return;
  }
  const touch = event.changedTouches[0];
  const dx = touch.clientX - paneSwipeStart.x;
  const dy = touch.clientY - paneSwipeStart.y;
  paneSwipeStart = null;
  if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;

  const tabs = [...document.querySelectorAll(".subnav button")];
  const currentIndex = tabs.findIndex((tab) => tab.dataset.pane === currentPane);
  const nextTab = tabs[currentIndex + (dx < 0 ? 1 : -1)];
  if (nextTab) nextTab.click();
}, { passive: true });

$("pane").addEventListener("touchcancel", () => {
  paneSwipeStart = null;
}, { passive: true });

document.querySelectorAll(".tabs button").forEach((b) => b.onclick = () => showView(b.dataset.view));
document.querySelectorAll(".subnav button").forEach((b) => b.onclick = () => switchPane(b.dataset.pane));
$("backTop").onclick = () => showView("top");
document.addEventListener?.("visibilitychange", () => {
  if (!document.hidden && ["ashiya", "wakamatsu"].includes(currentVenueSlug)) refreshSiteBuildIfStale();
});

init();
