// Validation branch only. Never changes the adopted morning forecast.
(function(root){
 const pin="9e1629ff437d120aec7a691cad25fad3aa748948";
 const pct=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=100;
 const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
 const map=p=>p&&Object.keys(p).sort().join("")==="123456"&&Object.values(p).every(pct)&&Math.abs(Object.values(p).reduce((a,b)=>a+b,0)-100)<=1;
 const tickets=t=>Array.isArray(t)&&t.length===10&&new Set(t.map(x=>x?.combo)).size===10&&t.every(x=>typeof x?.combo==="string"&&/^[1-6]-[1-6]-[1-6]$/.test(x.combo)&&new Set(x.combo.split("-")).size===3&&pct(x.probability));
 function valid(d,e,morning){
   if(!d||!e||d.schema!==1||d.status!=="verified_engine_diagnostic"||d.diagnostic_only!==true||d.publishable!==false||d.venue!=="omura"||d.date!==e.date||d.race!==e.race_no||d.engine_commit!==pin||typeof morning!=="string"||!/^[a-f0-9]{40}$/.test(morning)||d.morning_commit!==morning||!hex(d.evidence_sha256)||d.evidence_sha256!==e.content_sha256||d.deadline!==e.deadline||d.source_fetched_at!==e.fetched_at)return false;
   const cutoff=Date.parse(d.date+"T"+d.deadline+":00+09:00"),fetched=Date.parse(d.source_fetched_at),prepared=Date.parse(d.prepared_at);
   return [cutoff,fetched,prepared].every(Number.isFinite)&&fetched<=prepared&&prepared<cutoff&&prepared<=Date.now()&&["win","second","third"].every(k=>map(d[k]))&&["S","A","B","見"].includes(d.sab)&&pct(d.head_fly)&&pct(d.complete_fly)&&d.complete_fly<=d.head_fly&&tickets(d.normal)&&tickets(d.fly)&&d.trifecta_count===120&&Array.isArray(d.missing)&&d.missing.every(x=>typeof x==="string");
 }
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const format=n=>pct(n)?n.toFixed(2)+"%":"—";
 const labels={stabilizer:"安定板",shortened_laps:"周回短縮",numeric_wind_direction_mapping:"風向数値対応",odds:"オッズ"};
 function render(d){
   if(!d)return '<div class="card"><h2>Cloudflare LIVE再計算（検証）</h2><div class="note">同一の締切前LIVEデータによる検証結果を待機中。朝予想を維持します。</div></div>';
   const time=esc(new Date(d.prepared_at).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"}));
   const rows=[1,2,3,4,5,6].map(n=>"<tr><td>"+n+"</td><td>"+format(d.win[n])+"</td><td>"+format(d.second[n])+"</td><td>"+format(d.third[n])+"</td></tr>").join("");
   const table=ts=>"<table><tr><th>組番</th><th>確率</th></tr>"+ts.map(x=>"<tr><td>"+esc(x.combo)+"</td><td>"+format(x.probability)+"</td></tr>").join("")+"</table>";
   return '<div class="card"><h2>Cloudflare LIVE再計算（検証専用）</h2><div class="note">本予想には未切替。締切前のエンジン診断結果です。計算確認 '+time+'<br>未確認：'+esc(d.missing.map(x=>labels[x]||x).join("、")||"なし（VPS一致検証は未完了）")+'</div><div class="stats"><div class="stat"><span>SAB</span><b>'+esc(d.sab)+'</b></div><div class="stat"><span>頭飛び</span><b>'+format(d.head_fly)+'</b></div><div class="stat"><span>完全飛び</span><b>'+format(d.complete_fly)+'</b></div></div><table><tr><th>枠</th><th>1着</th><th>2着</th><th>3着</th></tr>'+rows+'</table><h3>通常10点（検証）</h3>'+table(d.normal)+'<h3>飛び10点（検証）</h3>'+table(d.fly)+'</div>';
 }
 function attackValid(a,d){
   if(!a||a.scope!=="omura_only_independent"||a.status!=="complete"||a.stage!=="final"||a.headFlyProbability!==d.head_fly||a.completeFlyProbability!==d.complete_fly)return false;
   const order=a.entryOrder,boats=a.boats;
   return Array.isArray(order)&&order.length===6&&order.every(Number.isInteger)&&[...order].sort().join("")==="123456"&&Array.isArray(boats)&&boats.length===6&&boats.map(b=>b?.lane).sort().join("")==="123456"&&boats.every(b=>Number.isInteger(b.lane)&&b.entryCourse===order.indexOf(b.lane)+1&&typeof b.stFusion?.fusedSt==="number"&&Number.isFinite(b.stFusion.fusedSt));
 }
 function project(d){
   const rows=ts=>ts.map(t=>({combo:t.combo,probability:t.probability,prob:t.probability}));
   return {win:{...d.win},second:{...d.second},third:{...d.third},sab:d.sab,
     top3:Object.fromEntries([1,2,3,4,5,6].map(n=>[n,d.win[n]+d.second[n]+d.third[n]])),
     predictionStage:"final",...(attackValid(d.omuraAttack,d)?{omuraAttack:d.omuraAttack}:{}),ai:rows(d.normal),balance:[],aiUpset:[],flyPrediction:{tickets:rows(d.fly)}};
 }
 function status(d){
   return "締切前LIVE再計算済み（検証専用・本予想未切替）／計算 "+esc(new Date(d.prepared_at).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"}))+"<br>未確認："+esc(d.missing.map(x=>labels[x]||x).join("、")||"なし")+"・VPS一致検証";
 }
 root.OmuraPreview={valid,render,project,status};
})(typeof window!=="undefined"?window:globalThis);
