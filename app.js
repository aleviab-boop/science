(() => {
  'use strict';
  const STORAGE_KEY = 'fieldnote-space-pv-v01';
  const $ = (id) => document.getElementById(id);
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const num = (id, fallback = 0) => {
    const value = Number($(id)?.value);
    return Number.isFinite(value) ? value : fallback;
  };
  const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = (n, digits=2) => Number.isFinite(n) ? n.toLocaleString(undefined,{minimumFractionDigits:digits,maximumFractionDigits:digits}) : '—';
  const pct = (n, digits=1) => Number.isFinite(n) ? `${fmt(n,digits)}%` : '—';
  const uid = () => `run-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
  const defaultState = () => ({
    candidates:[
      {id:'cand-reduced',name:'Reduced Ga/Ge stack',eff:27,mass:1.8,ga:55,ge:45,retention:80,coeff:-0.05,evidence:'illustrative',source:'Illustrative demo assumptions',locked:true},
      {id:'cand-perovskite',name:'Perovskite trial architecture',eff:24,mass:1.2,ga:0,ge:0,retention:69,coeff:-0.08,evidence:'illustrative',source:'Illustrative demo assumptions',locked:true},
      {id:'cand-silicon',name:'Silicon tandem trial',eff:25.5,mass:1.45,ga:0,ge:0,retention:82,coeff:-0.04,evidence:'illustrative',source:'Illustrative demo assumptions',locked:true}
    ],
    runs:[],
    paperRuns:[],
    selectedCandidate:'cand-reduced',
    mode:'manual',
    iterationCounter:0
  });
  let state;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    state = saved && Array.isArray(saved.candidates) && Array.isArray(saved.runs) ? {...defaultState(),...saved} : defaultState();
  } catch { state = defaultState(); }
  if(!Array.isArray(state.paperRuns)) state.paperRuns=[];
  let latestRunId = null;
  let toastTimer;

  function persist(){
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); updateCounts(); }
    catch { showToast('Could not save locally. Export your notebook to keep a backup.'); }
  }
  function showToast(message){
    document.querySelector('.toast')?.remove();
    const t=document.createElement('div'); t.className='toast'; t.textContent=message; document.body.appendChild(t);
    clearTimeout(toastTimer); toastTimer=setTimeout(()=>t.remove(),2600);
  }
  function updateCounts(){
    $('nav-run-count').textContent=state.runs.length;
    $('overview-runs').innerHTML=`${state.runs.length} <small>${state.runs.length===1?'run':'runs'}</small>`;
  }
  function switchView(name){
    document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===`view-${name}`));
    document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
    $('crumb-current').textContent=name.toUpperCase().replaceAll('-',' ');
    window.scrollTo({top:0,behavior:'smooth'});
    if(name==='notebook') renderLog();
    if(name==='overview') renderOverview();
  }
  document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>switchView(b.dataset.view)));
  document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>{
    if(b.dataset.setMode) setMode(b.dataset.setMode);
    switchView(b.dataset.go);
  }));
  document.querySelectorAll('[data-run-auto]').forEach(b=>b.addEventListener('click',()=>{
    switchView('simulator');
    runAutomaticSweep();
  }));
  document.querySelectorAll('[data-run-ai]').forEach(b=>b.addEventListener('click',()=>{
    switchView('simulator');
    runAiResearchSweep();
  }));

  const baselineFields=['baseline-name','baseline-eff','baseline-temp-coeff','baseline-mass','baseline-ga','baseline-ge','baseline-retention'];
  function getBaseline(){return {
    id:'baseline',name:$('baseline-name').value.trim()||'Reference cell',eff:num('baseline-eff'),coeff:num('baseline-temp-coeff'),mass:num('baseline-mass'),ga:num('baseline-ga'),ge:num('baseline-ge'),retention:num('baseline-retention'),evidence:'reference'
  };}
  baselineFields.forEach(id=>$(id).addEventListener('input',()=>{renderRunPreview();markComparisonOutputStale();}));
  const missionProfiles={
    leo:{distance:1,eclipse:35,note:'LEO screening preset: 1 AU sunlight and a representative 35% eclipse fraction. Actual eclipse time depends on orbit altitude, inclination, season and beta angle.',source:'https://www.nasa.gov/learning-resources/for-kids-and-students/what-is-an-orbit/',sourceLabel:'NASA orbit context'},
    geo:{distance:1,eclipse:5,note:'GEO screening preset: 1 AU sunlight and 5% eclipse duty during an eclipse-season example. GEO eclipses are seasonal; use an orbit-specific value for a mission study.',source:'https://www.nasa.gov/solar-system/eclipse-season-starts-for-nasas-sdo/',sourceLabel:'NASA eclipse-season context'},
    lunar:{distance:1,eclipse:50,note:'Lunar screening preset: 1 AU sunlight and 50% night fraction for a simple equatorial day/night cycle. Surface location, terrain and local horizon can change this substantially.',source:'https://science.nasa.gov/moon/moonlight/',sourceLabel:'NASA lunar day/night context'},
    'deep-space':{distance:1.5,eclipse:0,note:'Deep-space demo preset: 1.5 AU from the Sun and no eclipse. This is an example point, not a complete trajectory; update distance as the spacecraft travels.'}
  };
  function updateSolarInput(){
    const au=num('sun-distance-au',1);
    $('irradiance').value=au>0?(1361/(au*au)).toFixed(1):'0';
    renderRunPreview();
  }
  function markComparisonOutputStale(){
    if($('result-content').classList.contains('hidden'))return;
    $('result-content').classList.add('hidden');
    $('result-empty').classList.remove('hidden');
    $('result-title').textContent='Inputs changed — rerun comparison';
    $('result-empty').querySelector('p').innerHTML='The mission assumptions changed. Click <b>Run comparison</b> to calculate and save the updated output.';
  }
  function applyMissionProfile(){
    const profile=missionProfiles[$('mission').value];
    if(profile){$('sun-distance-au').value=profile.distance;$('eclipse-pct').value=profile.eclipse;}
    const note=$('mission-profile-note');
    if(!profile)note.innerHTML='Custom scenario: set the Sun distance and eclipse/night fraction for your specific mission. Solar input is estimated as 1361 W/m² ÷ distance². <a href="https://earth.gsfc.nasa.gov/climate/projects/solar-irradiance/science" target="_blank" rel="noopener">NASA solar-irradiance reference ↗</a>';
    else note.innerHTML=`${profile.note} Solar input uses 1361 W/m² ÷ distance². ${profile.source?`<a href="${profile.source}" target="_blank" rel="noopener">${profile.sourceLabel} ↗</a> · `:''}<a href="https://earth.gsfc.nasa.gov/climate/projects/solar-irradiance/science" target="_blank" rel="noopener">NASA solar-irradiance reference ↗</a>`;
    updateSolarInput();
    markComparisonOutputStale();
  }
  $('mission').addEventListener('change',applyMissionProfile);
  $('sun-distance-au').addEventListener('input',()=>{updateSolarInput();markComparisonOutputStale();});
  $('eclipse-pct').addEventListener('input',markComparisonOutputStale);
  ['mission-years','area','temperature','target-power'].forEach(id=>$(id).addEventListener('input',()=>{renderRunPreview();markComparisonOutputStale();}));
  function getScenario(){return {
    name:(()=>{const base=$('experiment-name').value.trim()||'Material screen';const mission=$('mission').selectedOptions[0]?.textContent||$('mission').value;const missionShort=mission.split('—')[0].trim();const candidate=selectedCandidate()?.name||'candidate';const next=Math.max(0,...state.runs.map(r=>Number(r.number)||0))+1;return `${base} · ${missionShort} · ${candidate} · Run ${String(next).padStart(3,'0')}`;})(),mission:$('mission').selectedOptions[0]?.textContent||$('mission').value,missionProfile:$('mission').value,years:num('mission-years'),sunDistanceAU:num('sun-distance-au',1),eclipsePct:num('eclipse-pct'),areaCm2:num('area'),irradiance:num('irradiance'),temperature:num('temperature'),targetPower:num('target-power')
  };}
  function selectedCandidate(){return state.candidates.find(c=>c.id===state.selectedCandidate) || state.candidates[0];}
  function renderRunPreview(){
    const preview=$('sim-run-preview'); if(!preview)return;
    const candidate=selectedCandidate(), mission=$('mission')?.selectedOptions[0]?.textContent?.split('—')[0]?.trim()||'Mission';
    const reference=$('baseline-name')?.value?.trim()||'Reference cell';
    preview.textContent=`${candidate?.name||'Candidate'} vs ${reference} · ${mission} · ${num('area',200)} cm² · ${num('temperature',25)}°C`;
  }
  function getCandidateFromForm(){
    const c=selectedCandidate(); if(!c)return null;
    Object.assign(c,{eff:num('candidate-eff',c.eff),coeff:num('candidate-temp-coeff',c.coeff),mass:num('candidate-mass',c.mass),ga:num('candidate-ga',c.ga),ge:num('candidate-ge',c.ge),retention:num('candidate-retention',c.retention),evidence:$('candidate-evidence').value});
    persist(); return c;
  }
  function populateCandidateSelect(){
    const select=$('candidate-select');
    select.innerHTML=state.candidates.map(c=>`<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('');
    if(!state.candidates.some(c=>c.id===state.selectedCandidate)) state.selectedCandidate=state.candidates[0]?.id;
    select.value=state.selectedCandidate||'';
    loadSelectedCandidate();
  }
  function loadSelectedCandidate(){
    const c=selectedCandidate(); if(!c)return;
    $('candidate-eff').value=c.eff; $('candidate-temp-coeff').value=c.coeff; $('candidate-mass').value=c.mass;
    $('candidate-ga').value=c.ga; $('candidate-ge').value=c.ge; $('candidate-retention').value=c.retention;
    $('candidate-evidence').value=c.evidence||'illustrative';
    renderRunPreview();
  }
  $('candidate-select').addEventListener('change',()=>{getCandidateFromForm();state.selectedCandidate=$('candidate-select').value;loadSelectedCandidate();persist();renderRunPreview();markComparisonOutputStale();});
  ['candidate-eff','candidate-temp-coeff','candidate-mass','candidate-ga','candidate-ge','candidate-retention','candidate-evidence'].forEach(id=>$(id).addEventListener('input',()=>{getCandidateFromForm();renderRunPreview();markComparisonOutputStale();}));
  $('candidate-evidence').addEventListener('change',getCandidateFromForm);

  function setMode(mode){
    state.mode=mode==='rank'?'rank':'manual';
    document.querySelectorAll('.method-choice').forEach(b=>b.classList.toggle('active',b.dataset.mode===state.mode));
    $('ranking-weights').classList.toggle('visible',state.mode==='rank');
    const ranked=state.mode==='rank';
    if($('run-simulation')) $('run-simulation').innerHTML=ranked?'<span class="play-icon">↕</span> Run ranked screen':'<span class="play-icon">▶</span> Run comparison';
    if($('sim-run-main-title')) $('sim-run-main-title').textContent=ranked?'Rank the candidate library':'Compare the selected candidate';
    if($('sim-run-main-copy')) $('sim-run-main-copy').textContent=ranked?'Calculates every saved candidate and sorts the results using the weighted formula below.':'Calculates the selected candidate against the reference using the values already loaded.';
    persist();
  }
  document.querySelectorAll('.method-choice').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.mode)));
  function getWeights(){return {power:num('weight-power'),material:num('weight-material'),mass:num('weight-mass')};}
  function weightTotal(){const w=getWeights();return w.power+w.material+w.mass;}
  ['weight-power','weight-material','weight-mass'].forEach(id=>$(id).addEventListener('input',()=>{
    const total=weightTotal(); $('weight-warning').textContent=total===100?'Weights total 100%.':`Current total: ${total}%. Adjust to 100% before screening.`;
  }));

  function validateInputs(){
    const base=getBaseline(), scenario=getScenario(), candidate=selectedCandidate();
    const required=[['cell area',scenario.areaCm2],['solar input',scenario.irradiance],['baseline efficiency',base.eff],['baseline areal mass',base.mass],['candidate efficiency',candidate?.eff],['candidate areal mass',candidate?.mass]];
    const missing=required.filter(([,v])=>!Number.isFinite(v)||v<=0).map(([k])=>k);
    if(missing.length)return `Enter a value above zero for ${missing.join(', ')}.`;
    if(base.retention<0||base.retention>100||candidate.retention<0||candidate.retention>100)return 'EOL retention must be between 0 and 100%. If the value is a degradation percentage, convert it to retention first.';
    if(base.eff>80||candidate.eff>80)return 'Efficiency seems too high for this prototype. Check the unit and enter a percentage.';
    if(scenario.areaCm2<=0||scenario.irradiance<=0||scenario.sunDistanceAU<=0)return 'Cell area and Sun distance must be greater than zero.';
    if(scenario.eclipsePct<0||scenario.eclipsePct>100)return 'Eclipse/night fraction must be between 0 and 100%. Enter 100 for continuous darkness.';
    if(state.mode==='rank'&&weightTotal()!==100)return 'Ranking weights must add up to 100.';
    return '';
  }
  function calcDesign(design,scenario){
    const areaM2=scenario.areaCm2/10000;
    const tempFactor=1+(design.coeff/100)*(scenario.temperature-25);
    const effAtTemp=clamp((design.eff/100)*tempFactor,0,1);
    const bolW=scenario.irradiance*areaM2*effAtTemp;
    const retention=clamp(design.retention/100,0,1);
    const eolW=bolW*retention;
    const averageEolW=eolW*(1-clamp((scenario.eclipsePct||0)/100,0,1));
    const massKg=design.mass*areaM2;
    const specificPower=massKg>0?eolW/massKg:0;
    const averageSpecificPower=massKg>0?averageEolW/massKg:0;
    return {...design,areaM2,temperatureFactor:tempFactor,effAtTemp:effAtTemp*100,bolW,eolW,averageEolW,massKg,specificPower,averageSpecificPower,degradation:100-design.retention};
  }
  function reduction(ref,cand){return ref>0?100*(1-cand/ref):null;}
  function scoreCandidate(result,baseResult,weights,target){
    const gaRed=reduction(baseResult.ga,result.ga),geRed=reduction(baseResult.ge,result.ge);
    const reductions=[gaRed,geRed].filter(x=>x!==null);
    const materialScore=reductions.length?clamp(reductions.reduce((a,b)=>a+b,0)/reductions.length,0,100):0;
    const powerScore=baseResult.eolW>0?clamp(result.eolW/baseResult.eolW*100,0,150):0;
    const massScore=baseResult.specificPower>0?clamp(result.specificPower/baseResult.specificPower*100,0,150):0;
    const total=weights.power+weights.material+weights.mass;
    const score=total?(weights.power*powerScore+weights.material*materialScore+weights.mass*massScore)/total:0;
    return {...result,gaReduction:gaRed,geReduction:geRed,materialScore,powerScore,massScore,score,meetsTarget:result.eolW>=target};
  }
  function resultSnapshot(base,candidate,scenario,weights,method){
    const baseResult=calcDesign(base,scenario);
    const raw=method==='rank'?state.candidates.map(c=>calcDesign(c,scenario)):[calcDesign(candidate,scenario)];
    let results=raw.map(r=>({...scoreCandidate(r,baseResult,weights,scenario.targetPower),scenario}));
    if(method==='rank') results.sort((a,b)=>Number(b.meetsTarget)-Number(a.meetsTarget)||b.score-a.score);
    const winner=results[0];
    return {baseResult,results,winner,gaReduction:reduction(base.ga,winner.ga),geReduction:reduction(base.ge,winner.ge),powerDelta:baseResult.eolW>0?(winner.eolW-baseResult.eolW)/baseResult.eolW*100:null};
  }
  function addRun(method,scenario,base,candidate,weights,output,notes=''){
    const lastNumber=state.runs.reduce((max,run)=>Math.max(max,Number(run.number)||0),0);
    const record={id:uid(),number:lastNumber+1,createdAt:new Date().toISOString(),method,scenario,baseline:base,candidateSnapshot:structuredClone(candidate),weights,results:output.results,baseResult:output.baseResult,winnerId:output.winner.id,winnerName:output.winner.name,notes,model:'Fieldnote calculator v0.1',assumptionMode:candidate.evidence||'illustrative'};
    state.runs.unshift(record); if(state.runs.length>200)state.runs.length=200;
    latestRunId=record.id; persist(); renderLog(); renderOverview(); renderSimulatorHistory();
    return record;
  }
  function runConclusionSummary(record){
    const winner=record.results.find(r=>r.id===record.winnerId)||record.results[0];
    if(!winner)return 'No usable output was stored for this run.';
    const average=winner.averageEolW??winner.eolW*(1-(record.scenario?.eclipsePct||0)/100);
    const target=Number(record.scenario?.targetPower)||0;
    const passes=winner.meetsTarget===true||winner.eolW>=target;
    const previous=state.runs.filter(r=>Number(r.number)<Number(record.number)).sort((a,b)=>Number(b.number)-Number(a.number))[0];
    const tested=record.trialChange?.label?`Tested ${record.trialChange.label}. `:'';
    if(!previous)return `${tested}Starting point: ${winner.name} estimates ${fmt(winner.eolW,3)} W sunlit EOL and ${fmt(average,3)} W mission average; ${passes?'the example power target is met':'the example power target is not met'}. ${record.trialChange?'This is a hypothetical sensitivity calculation, not a measured material result.':''}`;
    const priorWinner=previous.results.find(r=>r.id===previous.winnerId)||previous.results[0];
    if(!priorWinner)return `${tested}${winner.name} estimates ${fmt(winner.eolW,3)} W sunlit EOL. Previous output data were unavailable for a comparison.`;
    const priorAverage=priorWinner.averageEolW??priorWinner.eolW*(1-(previous.scenario?.eclipsePct||0)/100);
    const eolDelta=winner.eolW-priorWinner.eolW;
    const avgDelta=average-priorAverage;
    const spDelta=winner.specificPower-priorWinner.specificPower;
    const direction=eolDelta>1e-8?'increased':eolDelta< -1e-8?'decreased':'stayed the same';
    const eolText=Math.abs(eolDelta)>1e-8?`${direction} by ${fmt(Math.abs(eolDelta),3)} W`:'stayed the same';
    const spText=Math.abs(spDelta)>1e-8?`${spDelta>0?'increased':'decreased'} by ${fmt(Math.abs(spDelta),2)} W/kg`:'stayed the same';
    return `${tested}Compared with Run ${String(previous.number).padStart(3,'0')}, sunlit EOL ${eolText}; mission-average output changed by ${avgDelta>=0?'+':''}${fmt(avgDelta,3)} W and specific power ${spText}. ${passes?'The example target is met.':'The example target is not met.'} ${record.trialChange?'This is a hypothetical sensitivity calculation, not a measured material result.':''}`;
  }
  function renderSimulatorHistory(){
    const list=$('simulator-history-list'); if(!list)return;
    const allRuns=[...state.runs].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
    const query=$('sim-history-search')?.value.trim().toLowerCase()||'';
    const matching=allRuns.filter(record=>{
      if(!query)return true;
      const winner=record.results.find(r=>r.id===record.winnerId)||record.results[0];
      const searchable=[record.number,record.id,record.createdAt,record.trialChange?.label,record.winnerName,record.scenario?.name,record.scenario?.mission,record.aiResearch?'AI research':'example calculation',runConclusionSummary(record),JSON.stringify(record.results)].join(' ').toLowerCase();
      return searchable.includes(query);
    });
    const items=matching.slice(0,50);
    $('sim-history-count').textContent=query?`${items.length} shown · ${matching.length} match${matching.length===1?'':'es'}`:`${items.length} shown · ${allRuns.length} total`;
    if(!allRuns.length){list.innerHTML='<div class="empty-log">No runs yet. Click Run simulator to calculate a result and save it here.</div>';return;}
    if(!matching.length){list.innerHTML='<div class="empty-log">No saved runs match that search. Try a run number, candidate name, metric or iteration.</div>';return;}
    list.innerHTML=`<div class="sim-run-history-table-wrap"><table class="sim-run-history-table"><thead><tr><th>Run / time</th><th>Iteration tested</th><th>Top candidate</th><th>Sunlit EOL</th><th>Mission average</th><th>Specific power</th><th>Conclusion</th><th></th></tr></thead><tbody>${items.map(record=>{const winner=record.results.find(r=>r.id===record.winnerId)||record.results[0];return `<tr><td><b>RUN ${String(record.number).padStart(3,'0')}</b><small>${escapeHtml(new Date(record.createdAt).toLocaleString())}</small><small>${record.aiResearch?'AI research':record.localExample?'Example calculation':'Saved run'}</small></td><td>${escapeHtml(record.trialChange?.label||'Initial comparison')}</td><td>${escapeHtml(record.winnerName||winner?.name||'Result')}</td><td>${fmt(winner?.eolW,3)} W</td><td>${fmt(winner?.averageEolW??winner?.eolW*(1-(record.scenario.eclipsePct||0)/100),3)} W</td><td>${fmt(winner?.specificPower,1)} W/kg</td><td>${escapeHtml(runConclusionSummary(record))}</td><td><button type="button" class="run-history-open" data-open-sim-run="${escapeHtml(record.id)}">View output</button></td></tr>`;}).join('')}</tbody></table></div>`;
  }
  $('sim-history-search')?.addEventListener('input',renderSimulatorHistory);
  $('simulator-history-list')?.addEventListener('click',event=>{
    const button=event.target.closest('[data-open-sim-run]');
    if(!button)return;
    const record=state.runs.find(run=>run.id===button.dataset.openSimRun);
    if(!record)return;
    renderResult(record);
    document.querySelector('.result-panel')?.scrollIntoView({behavior:'smooth',block:'start'});
    showToast(`Loaded Run ${String(record.number).padStart(3,'0')} into Live Output.`);
  });
  function renderEquations(base,cand,scen,output){
    const r=output.winner, lines=[
      ['Solar flux by Sun distance',`1361 W/m² ÷ ${fmt(scen.sunDistanceAU||1,2)}² AU = ${fmt(scen.irradiance,1)} W/m²`],
      ['Area conversion',`${fmt(scen.areaCm2,2)} cm² ÷ 10,000 = ${fmt(r.areaM2,5)} m²`],
      ['Temp. efficiency',`${fmt(cand.eff,2)}% × [1 + (${fmt(cand.coeff,3)}%/°C ÷ 100) × (${fmt(scen.temperature,1)} − 25°C)] = ${fmt(r.effAtTemp,2)}%`],
      ['BOL power',`${fmt(scen.irradiance,1)} W/m² × ${fmt(r.areaM2,5)} m² × ${fmt(r.effAtTemp/100,4)} = ${fmt(r.bolW,4)} W`],
      ['EOL power',`${fmt(r.bolW,4)} W × ${fmt(cand.retention,1)}% retention = ${fmt(r.eolW,4)} W`],
      ['Mission-average EOL power',`${fmt(r.eolW,4)} W × (1 − ${fmt(scen.eclipsePct||0,1)}% eclipse/night) = ${fmt(r.averageEolW,4)} W`],
      ['Cell mass',`${fmt(cand.mass,3)} kg/m² × ${fmt(r.areaM2,5)} m² = ${fmt(r.massKg,5)} kg`],
      ['Sunlit specific power',`${fmt(r.eolW,4)} W ÷ ${fmt(r.massKg,5)} kg = ${fmt(r.specificPower,2)} W/kg`],
      ['Mission-average specific power',`${fmt(r.averageEolW,4)} W ÷ ${fmt(r.massKg,5)} kg = ${fmt(r.averageSpecificPower,2)} W/kg`]
    ];
    $('equation-list').innerHTML=lines.map(([k,v])=>`<div class="equation-line"><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</div>`).join('');
  }
  function renderRanking(results,target,method){
    const block=$('ranking-block');
    if(method!=='rank'){block.classList.add('hidden');return;}
    block.classList.remove('hidden');
    const hasTemperatures=results.some(r=>Number.isFinite(r.trialTemperature));
    const hasConfidence=results.some(r=>Number.isFinite(r.confidencePct));
    $('ranking-table').innerHTML=`<div class="rank-table-wrap"><table class="rank-table"><thead><tr>${hasTemperatures?'<th>Temp.</th>':''}<th>Design</th><th>Sunlit EOL W</th><th>Mission avg W</th>${hasConfidence?'<th>AI confidence*</th>':''}<th>Score</th><th>Target</th></tr></thead><tbody>${results.map((r,i)=>`<tr class="${r.isTrialWinner?'winner-row':''}">${hasTemperatures?`<td>${fmt(r.trialTemperature,0)}°C</td>`:''}<td>${hasTemperatures?`<span class="rank-number">${String(r.rankAtTemperature).padStart(2,'0')}</span>`:`<span class="rank-number">${String(i+1).padStart(2,'0')}</span>`}${escapeHtml(r.name)}</td><td>${fmt(r.eolW,3)}</td><td>${fmt(r.averageEolW??r.eolW*(1-((r.scenario?.eclipsePct||0)/100)),3)}</td>${hasConfidence?`<td>${Number.isFinite(r.confidencePct)?`${fmt(r.confidencePct,0)}%`:'—'}</td>`:''}<td>${fmt(r.score,1)}</td><td><span class="mini-status ${r.meetsTarget?'pass':'fail'}">${r.meetsTarget?'PASS':'LOW'}</span></td></tr>`).join('')}</tbody></table></div><p class="field-help"><b>Exploratory screen only:</b> this is a heuristic ranking, not a research finding. ${hasTemperatures?'These temperatures are example sensitivity points, not mission predictions. ':''}Candidates that meet the example power target are listed first within each group. The score is a transparent weighted calculation. *AI confidence is a rough model estimate, not a calibrated probability.</p>`;
  }
  function renderResult(record){
    const output={baseResult:record.baseResult,results:record.results,winner:record.results.find(r=>r.id===record.winnerId)||record.results[0],gaReduction:null,geReduction:null,powerDelta:null};
    const base=record.baseline, scen=record.scenario, cand=output.winner;
    output.gaReduction=reduction(base.ga,cand.ga);output.geReduction=reduction(base.ge,cand.ge);output.powerDelta=base.eolW>0?(cand.eolW-base.eolW)/base.eolW*100:null;
    $('result-empty').classList.add('hidden'); $('result-content').classList.remove('hidden');
    $('result-title').textContent=record.localExample?'Example calculation complete':record.aiResearch?'AI research and calculation complete':record.sweep?'Automatic sweep complete':record.method==='rank'?'Best-ranked candidate':'Comparison complete';
    if(record.iteration) $('result-title').textContent=`Run ${String(record.number).padStart(3,'0')} · Iteration ${String(record.iteration).padStart(3,'0')}`;
    $('result-eol').textContent=`${fmt(cand.eolW,3)} W`;
    $('result-target').textContent=`Target ${fmt(scen.targetPower,2)} W · ${pct(cand.retention,1)} EOL retention${record.sweep?` · ${fmt(cand.trialTemperature,0)}°C reference trial`:''}`;
    const averageEol=Number.isFinite(cand.averageEolW)?cand.averageEolW:cand.eolW*(1-(scen.eclipsePct||0)/100);
    $('result-average-eol').textContent=`${fmt(averageEol,3)} W`;
    $('result-average-specific-power').textContent=`${fmt(cand.averageSpecificPower??averageEol/cand.massKg,1)} W/kg`;
    const stamp=$('result-status'); stamp.textContent=cand.meetsTarget?'TARGET MET':'BELOW TARGET'; stamp.classList.toggle('fail',!cand.meetsTarget);
    $('result-output-delta').textContent=output.powerDelta===null?'—':`${output.powerDelta>=0?'+':''}${fmt(output.powerDelta,1)}%`;
    $('result-specific-power').textContent=`${fmt(cand.specificPower,1)} W/kg`;
    $('result-ga-delta').textContent=output.gaReduction===null?'N/A':`${output.gaReduction>=0?fmt(output.gaReduction,1):fmt(output.gaReduction,1)}%`;
    $('result-ge-delta').textContent=output.geReduction===null?'N/A':`${fmt(output.geReduction,1)}%`;
    const max=Math.max(output.baseResult.eolW,cand.eolW,.01);
    $('power-bars').innerHTML=`<div class="bar-row"><span class="bar-label">${escapeHtml(base.name)}</span><div class="bar-track"><div class="bar-fill" style="width:${clamp(output.baseResult.eolW/max*100,2,100)}%"></div></div><span class="bar-value">${fmt(output.baseResult.eolW,2)} W</span></div><div class="bar-row"><span class="bar-label">${escapeHtml(cand.name)}</span><div class="bar-track"><div class="bar-fill candidate" style="width:${clamp(cand.eolW/max*100,2,100)}%"></div></div><span class="bar-value">${fmt(cand.eolW,2)} W</span></div>`;
    renderEquations(base,cand,scen,output); renderRanking(record.results,scen.targetPower,record.method);
    renderAiEvidence(record.aiResearch);
    $('live-run-conclusion').innerHTML=renderRunConclusion(record);
    $('local-example-panel')?.classList.toggle('hidden',!record.localExample);
    document.querySelector('.result-disclaimer').textContent=record.aiResearch
      ? 'The material properties above are AI research estimates. Review the linked sources and evidence notes, then validate them with a device and mission radiation model before using them in research.'
      : record.localExample
        ? 'This output uses the bundled example values and transparent calculator equations. It is not a fresh AI research result or a validated material prediction.'
        : 'This is an older saved comparison from before the current run flow. Treat its values as illustrative and verify them against research sources.';
    latestRunId=record.id;
  }
  function runSimulation(){
    getCandidateFromForm();
    const error=validateInputs(); if(error){showToast(error);return;}
    const base=getBaseline(), scenario=getScenario(), cand=selectedCandidate(), weights=getWeights(), method=state.mode;
    const output=resultSnapshot(base,cand,scenario,weights,method);
    const record=addRun(method,scenario,base,cand,weights,output,'');
    renderResult(record); switchView('simulator'); document.querySelector('.result-panel')?.scrollIntoView({behavior:'smooth',block:'start'});
    showToast(method==='rank'?`Screened ${output.results.length} candidate designs.`:'Comparison saved to the experiment log.');
  }
  $('run-simulation')?.addEventListener('click',runSimulation);
  $('open-sim-inputs')?.addEventListener('click',()=>{
    const controls=document.querySelector('.advanced-controls');
    if(controls){controls.open=true;controls.scrollIntoView({behavior:'smooth',block:'start'});}
  });
  function nextIterationNumber(){
    const savedCounter=Number(state.iterationCounter)||0;
    const previousCounter=state.runs.reduce((max,run)=>Math.max(max,Number(run.iteration)||Number(run.number)||0),0);
    state.iterationCounter=Math.max(savedCounter,previousCounter)+1;
    persist();
    return state.iterationCounter;
  }
  function makeIterationCandidates(seedCandidates,iteration){
    const sequence=((iteration-1)%80)+1;
    const magnitude=Math.ceil(sequence/2)*0.05;
    const delta=sequence%2?magnitude:-magnitude;
    const sign=delta>=0?'+':'−';
    const label=`candidate efficiency ${sign}${fmt(Math.abs(delta),2)} percentage points`;
    const candidates=seedCandidates.map(design=>{
      const sourceEfficiency=Number(design.eff);
      const trialEfficiency=clamp(sourceEfficiency+delta,0.1,80);
      return {
        ...design,
        id:`${design.id}-iteration-${iteration}`,
        name:`${design.name} · ${sign}${fmt(Math.abs(delta),2)} pp trial`,
        sourceEfficiencyPct:sourceEfficiency,
        eff:trialEfficiency,
        confidencePct:undefined,
        evidence:'sensitivity-trial',
        evidenceNote:`${design.evidenceNote||'Seed design value'} Hypothetical one-factor sensitivity step: efficiency ${fmt(sourceEfficiency,2)}% → ${fmt(trialEfficiency,2)}%. The adjustment is not a measured or paper-reported value.`,
        trialEfficiencyDelta:trialEfficiency-sourceEfficiency
      };
    });
    return {candidates,trialChange:{parameter:'candidate efficiency',delta:delta,unit:'percentage points',label,method:'one-factor sensitivity',iteration}};
  }
  function runAutomaticSweep(aiResearch=null,options={}){
    const candidates=options.candidates||state.candidates;
    if(!candidates.length){showToast('No candidate values were available to calculate.');return;}
    if(weightTotal()!==100){showToast('In optional settings, make the three ranking weights add up to 100.');return;}
    getCandidateFromForm();
    const base=getBaseline(), baseScenario=getScenario(), weights=getWeights();
    const temperatures=[0,25,60], results=[];
    for(const temperature of temperatures){
      const scenario={...baseScenario,name:options.iteration?`Iteration ${String(options.iteration).padStart(3,'0')} · ${options.trialChange?.label||'candidate trial'} · ${temperature}°C`:`Automatic sweep · ${temperature}°C`,temperature};
      const baseResult=calcDesign(base,scenario);
      const group=candidates.map(candidate=>{
        const result=scoreCandidate(calcDesign(candidate,scenario),baseResult,weights,scenario.targetPower);
        return {...result,id:`${candidate.id}-trial-${temperature}`,sourceCandidateId:candidate.id,trialTemperature:temperature,scenario};
      }).sort((a,b)=>Number(b.meetsTarget)-Number(a.meetsTarget)||b.score-a.score);
      group.forEach((result,index)=>{result.rankAtTemperature=index+1;result.isTrialWinner=index===0&&result.meetsTarget;});
      results.push(...group);
    }
    const referenceGroup=results.filter(r=>r.trialTemperature===25);
    const winner=referenceGroup.find(r=>r.meetsTarget)||referenceGroup[0];
    const winnerCandidate=candidates.find(c=>c.id===winner.sourceCandidateId)||winner;
    const winnerBase=calcDesign(base,winner.scenario);
    const output={baseResult:winnerBase,results,winner,gaReduction:reduction(base.ga,winner.ga),geReduction:reduction(base.ge,winner.ge),powerDelta:winnerBase.eolW>0?(winner.eolW-winnerBase.eolW)/winnerBase.eolW*100:null};
    const record=addRun('rank',winner.scenario,base,winnerCandidate,weights,output,'');
    record.sweep=true;
    if(aiResearch) record.aiResearch=aiResearch;
    if(options.localExample) record.localExample=true;
    if(options.iteration){record.iteration=options.iteration;record.trialChange=options.trialChange;}
    record.winnerId=winner.id;
    record.winnerName=`${winner.name} at ${winner.trialTemperature}°C`;
    persist();renderLog();renderOverview();renderSimulatorHistory();renderResult(record);switchView('simulator');document.querySelector('.result-panel')?.scrollIntoView({behavior:'smooth',block:'start'});
    showToast(`Run ${String(record.number).padStart(3,'0')} complete: ${candidates.length} candidates × ${temperatures.length} temperatures.`);
    return record;
  }
  function renderAiEvidence(research){
    const panel=$('ai-evidence-panel');
    if(!research){panel.classList.add('hidden');return;}
    panel.classList.remove('hidden');
    $('ai-research-summary').textContent=research.summary||'The connected AI provider searched for source-linked material properties and returned preliminary estimates.';
    $('ai-disclaimer').textContent=research.disclaimer||'AI estimates must be verified before research use.';
    const sources=Array.isArray(research.sources)?research.sources:[];
    $('ai-sources-list').innerHTML=sources.length?sources.map(s=>`<a href="${escapeHtml(s.url)}" target="_blank" rel="noopener">${escapeHtml(s.title||s.url)} ↗</a>${s.use?`<small>${escapeHtml(s.use)}</small>`:''}`).join(''):'<span>No source links were returned. Treat the generated properties as unverified estimates.</span>';
  }
  function renderGlossaryDataset(baseline,candidates){
    const rows=[baseline,...candidates];
    $('glossary-design-rows').innerHTML=rows.map(d=>`<tr><td>${escapeHtml(d.name)}</td><td>${fmt(d.eff,1)}%</td><td>${fmt(d.coeff,3)}%/°C</td><td>${fmt(d.mass,2)} kg/m²</td><td>${fmt(d.ga,1)}</td><td>${fmt(d.ge,1)}</td><td>${fmt(d.retention,1)}%</td><td>${Number.isFinite(d.confidencePct)?`${fmt(d.confidencePct,0)}%`:'—'}</td><td>${escapeHtml(d.evidenceNote||'Illustrative demo placeholder; not a validated measurement.')}${Array.isArray(d.sourceUrls)&&d.sourceUrls.length?`<div class="glossary-sources">${d.sourceUrls.map((u,i)=>`<a href="${escapeHtml(u)}" target="_blank" rel="noopener">Source ${i+1} ↗</a>`).join('')}</div>`:''}</td></tr>`).join('');
  }
  async function checkAIConnection(){
    const status=$('ai-connection-status');
    const setup=$('ai-setup-panel');
    if(location.protocol==='file:'){
      status.classList.remove('connected');
      status.textContent='Downloaded-file view · example calculations work locally; live AI research needs the server and API key.';
      if(setup)setup.hidden=false;
      return;
    }
    try{
      const response=await fetch('/api/status');
      if(!response.ok)throw new Error('Local AI server is unavailable.');
      const data=await response.json();
      status.classList.toggle('connected',data.configured);
      status.textContent=data.configured?`AI ready · ${data.provider||'AI'} · ${data.model} · research search available`:'No AI API key configured · local example calculations are still available.';
      if(setup)setup.hidden=Boolean(data.configured);
    }catch{
      status.classList.remove('connected');
      status.textContent='AI server not detected · local example calculations are still available.';
      if(setup)setup.hidden=false;
    }
  }
  let simulatorProgressTimer=null;
  function setSimulatorProgress(stage,message,{complete=false,skipResearch=false}={}){
    const panel=$('sim-run-progress'); if(!panel)return;
    clearTimeout(simulatorProgressTimer);
    panel.hidden=false;
    panel.classList.toggle('is-complete',complete);
    const order=['connect','research','calculate'];
    const activeIndex=order.indexOf(stage);
    panel.querySelectorAll('[data-progress-step]').forEach(step=>{
      const key=step.dataset.progressStep,index=order.indexOf(key);
      step.classList.toggle('is-active',!complete&&key===stage);
      step.classList.toggle('is-complete',complete||(index>=0&&index<activeIndex));
      step.classList.toggle('is-skipped',skipResearch&&key==='research');
    });
    $('sim-run-progress-message').textContent=message;
    if(complete)simulatorProgressTimer=setTimeout(()=>{panel.hidden=true;},7000);
  }
  function yieldToPaint(){return new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));}
  async function runAiResearchSweep(){
    const buttons=[...document.querySelectorAll('[data-run-ai]'),$('run-ai-sweep')];
    buttons.forEach(b=>{if(b){b.disabled=true;b.setAttribute('aria-busy','true');if(!b.dataset.originalLabel)b.dataset.originalLabel=b.textContent;b.textContent='Checking AI access…';}});
    const status=$('ai-connection-status'),setup=$('ai-setup-panel');
    setSimulatorProgress('connect','Checking the AI connection…');
    const iteration=nextIterationNumber();
    let localRunMade=false;
    const runIteration=(seedCandidates,options={})=>{
      const trial=makeIterationCandidates(seedCandidates,iteration);
      renderGlossaryDataset(getBaseline(),trial.candidates);
      return runAutomaticSweep(options.aiResearch||null,{candidates:trial.candidates,iteration,trialChange:trial.trialChange,localExample:Boolean(options.localExample)});
    };
    const runLocalExample=async(message)=>{
      status.classList.remove('connected');
      status.textContent=message;
      if(setup)setup.hidden=false;
      setSimulatorProgress('calculate','AI is unavailable; calculating the built-in example designs.',{skipResearch:true});
      await yieldToPaint();
      const record=runIteration(state.candidates,{localExample:true});
      localRunMade=Boolean(record);
      setSimulatorProgress('calculate',record?`Example output saved as Run ${String(record.number).padStart(3,'0')}.`:'The example calculation could not be saved.',{complete:true,skipResearch:true});
      if(record)showToast('Example calculations complete. Add an API key for fresh AI research.');
    };
    status.textContent='Checking for AI research access…';
    try{
      if(location.protocol==='file:'){
        await runLocalExample('AI is not connected in this downloaded-file view. Showing calculations from the built-in example designs.');
        return;
      }
      const connection=await fetch('/api/status');
      const config=connection.ok?await connection.json():{configured:false};
      if(!config.configured){
        await runLocalExample('No AI API key is configured. Showing calculations from the built-in example designs.');
        return;
      }
      buttons.forEach(b=>{if(b)b.textContent='Searching research sources…';});
      setSimulatorProgress('research','Searching research sources and collecting candidate evidence.');
      $('ai-connection-status').textContent='The connected AI provider is searching research sources and estimating candidate values. This can take a little while.';
      const response=await fetch('/api/ai-screen',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({})});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.error||`AI request failed (${response.status}).`);
      if(!payload.baseline||!Array.isArray(payload.candidates)||payload.candidates.length<3)throw new Error('The AI response was missing required material values. Try again.');
      const mapDesign=(d,index)=>({
        id:d.id||`ai-candidate-${index+1}`,name:d.name,eff:Number(d.efficiencyPct),coeff:Number(d.tempCoeffPctPerC),mass:Number(d.arealMassKgM2),ga:Number(d.gaIndex),ge:Number(d.geIndex),retention:Number(d.eolRetentionPct),evidence:'ai-estimate',source:(d.sourceUrls||[]).join(' · '),sourceUrls:d.sourceUrls||[],evidenceNote:d.evidenceNote||'AI estimate',confidencePct:Number(d.confidencePct),locked:false
      });
      const baseline=mapDesign({...payload.baseline,id:'ai-reference'},-1);
      const candidates=payload.candidates.map(mapDesign);
      const designs=[baseline,...candidates];
      if(designs.some(d=>![d.eff,d.coeff,d.mass,d.ga,d.ge,d.retention,d.confidencePct].every(Number.isFinite)))throw new Error('The AI returned incomplete numeric values. Try another sweep.');
      $('baseline-name').value=baseline.name;$('baseline-eff').value=baseline.eff;$('baseline-temp-coeff').value=baseline.coeff;$('baseline-mass').value=baseline.mass;$('baseline-ga').value=100;$('baseline-ge').value=100;$('baseline-retention').value=baseline.retention;
      state.candidates=candidates;state.selectedCandidate=candidates[0].id;setMode('rank');populateCandidateSelect();
      renderGlossaryDataset({...baseline,ga:100,ge:100},candidates);persist();
      const research={summary:payload.summary,sources:payload.sources||[],disclaimer:payload.disclaimer,provider:payload.provider,model:payload.model,generatedAt:payload.generatedAt};
      $('ai-connection-status').textContent=`AI research complete · ${candidates.length} candidates found · values loaded into the simulator`;
      $('ai-connection-status').classList.add('connected');
      setSimulatorProgress('calculate',`Calculating ${candidates.length} candidates across three temperature points…`);
      await yieldToPaint();
      const record=runIteration(candidates,{aiResearch:research});
      setSimulatorProgress('calculate',record?`AI results saved as Run ${String(record.number).padStart(3,'0')}.`:'The calculation could not be saved.',{complete:true});
    }catch(error){
      if(!localRunMade){
        await runLocalExample(`AI research could not connect (${error.message||'service unavailable'}). Showing calculations from the built-in example designs.`);
        if(setup)setup.scrollIntoView({behavior:'smooth',block:'nearest'});
      }
    }finally{
      buttons.forEach(b=>{if(b){b.disabled=false;b.removeAttribute('aria-busy');b.textContent=b.dataset.originalLabel||'✳ Find candidates and run';}});
    }
  }
  $('run-ai-sweep').addEventListener('click',runAiResearchSweep);
  $('candidate-select').addEventListener('change',()=>{});

  // Candidate library editing
  function openCandidateDialog(candidate=null){
    $('candidate-form').reset(); $('candidate-id').value=candidate?.id||'';
    $('dialog-title').textContent=candidate?'Edit candidate':'Add a candidate';
    $('form-candidate-name').value=candidate?.name||'';
    $('form-candidate-eff').value=candidate?.eff??24;
    $('form-candidate-coeff').value=candidate?.coeff??-0.05;
    $('form-candidate-mass').value=candidate?.mass??1.5;
    $('form-candidate-ga').value=candidate?.ga??0;
    $('form-candidate-ge').value=candidate?.ge??0;
    $('form-candidate-retention').value=candidate?.retention??75;
    $('form-candidate-source').value=candidate?.source||'';
    $('candidate-dialog').showModal();
  }
  $('add-candidate').addEventListener('click',()=>openCandidateDialog());
  $('edit-candidate').addEventListener('click',()=>openCandidateDialog(selectedCandidate()));
  $('candidate-form').addEventListener('submit',e=>{
    e.preventDefault();
    const id=$('candidate-id').value||`user-${Date.now()}`;
    const candidate={id,name:$('form-candidate-name').value.trim(),eff:Number($('form-candidate-eff').value),coeff:Number($('form-candidate-coeff').value),mass:Number($('form-candidate-mass').value),ga:Number($('form-candidate-ga').value),ge:Number($('form-candidate-ge').value),retention:Number($('form-candidate-retention').value),evidence:'literature',source:$('form-candidate-source').value.trim()||'User-entered candidate'};
    const idx=state.candidates.findIndex(c=>c.id===id); if(idx>=0)state.candidates[idx]={...state.candidates[idx],...candidate};else state.candidates.push(candidate);
    state.selectedCandidate=id; persist(); populateCandidateSelect(); $('candidate-dialog').close(); showToast(idx>=0?'Candidate updated.':'Candidate added.');
  });
  $('candidate-dialog').addEventListener('click',e=>{if(e.target===$('candidate-dialog'))$('candidate-dialog').close();});

  function savedRunTitle(record){
    const scenario=record.scenario||{};
    const number=String(record.number||1).padStart(3,'0');
    const storedName=String(scenario.name||'Experiment');
    const base=storedName.replace(/\s·\s[^·]+\s·\s[^·]+\s·\sRun\s\d{3}$/,'');
    const mission=String(scenario.mission||'Custom').split('—')[0].trim();
    const candidate=record.candidateSnapshot?.name||record.winnerName||record.results.find(x=>x.id===record.winnerId)?.name||'candidate';
    const conditions=[];
    if(Number.isFinite(scenario.years))conditions.push(`${fmt(scenario.years,1)} yr`);
    if(Number.isFinite(scenario.sunDistanceAU))conditions.push(`${fmt(scenario.sunDistanceAU,2)} AU`);
    if(Number.isFinite(scenario.eclipsePct))conditions.push(`${fmt(scenario.eclipsePct,1)}% eclipse`);
    if(Number.isFinite(scenario.temperature))conditions.push(`${fmt(scenario.temperature,1)}°C`);
    return `RUN ${number} — ${base} · ${mission} · ${conditions.join(' · ')} · ${candidate}`;
  }
  function nextIterationSuggestion(record){
    if(record.aiResearch)return 'The next run repeats AI research and may return different candidates or estimates. Compare source links and evidence notes before attributing an output change to one property.';
    if(record.trialChange){
      const nextIteration=(Number(record.iteration)||Number(record.number)||1)+1;
      const sequence=((nextIteration-1)%80)+1;
      const magnitude=Math.ceil(sequence/2)*0.05;
      const sign=sequence%2?'+':'−';
      return `The next example run will change candidate efficiency by ${sign}${fmt(magnitude,2)} percentage points while keeping its other starter properties and mission assumptions fixed. This is a hypothetical sensitivity step, not a measured value.`;
    }
    return 'Keep the mission assumptions fixed and compare one cited candidate property at a time; verify the source and test conditions before interpreting the difference.';
  }
  function renderRunConclusion(record){
    const winner=record.results.find(x=>x.id===record.winnerId)||record.results[0];
    const target=Number(record.scenario?.targetPower)||0;
    const currentNo=Number(record.number)||0;
    const previous=state.runs.filter(r=>(Number(r.number)||0)<currentNo).sort((a,b)=>(Number(b.number)||0)-(Number(a.number)||0))[0];
    if(!winner)return '<div class="run-conclusion"><b>Conclusion in words</b><p>This run does not contain enough saved output data to create a written summary.</p></div>';
    const powerStatus=winner.meetsTarget===true||winner.eolW>=target?`It meets the saved target of ${fmt(target,2)} W.`:`It is below the saved target of ${fmt(target,2)} W.`;
    const currentIntro=`${escapeHtml(winner.name)} produced ${fmt(winner.eolW,3)} W sunlit EOL and ${fmt(winner.averageEolW??winner.eolW*(1-(record.scenario?.eclipsePct||0)/100),3)} W mission-average EOL. ${powerStatus}`;
    const trialNote=record.trialChange?.label?`<p class="conclusion-candidate-change"><b>Iteration tested:</b> ${escapeHtml(record.trialChange.label)}. This is a hypothetical sensitivity adjustment used to show how the equation responds; it is not a measured or paper-reported material value.</p>`:'';
    if(!previous){
      const base=record.baseResult||{};
      const powerVsBase=Number.isFinite(base.eolW)&&base.eolW>0?` That is ${fmt(winner.eolW-base.eolW,3)} W (${fmt((winner.eolW-base.eolW)/base.eolW*100,1)}%) versus the reference cell in this run.`:'';
      return `<div class="run-conclusion"><div class="eyebrow">AUTOMATIC COMPARISON · NUMERIC SUMMARY</div><b>Conclusion in words</b><p>${currentIntro}${powerVsBase}</p>${trialNote}<p class="conclusion-interpretation">This is the first saved iteration, so there is no earlier run to compare. Use it as the starting point for the next review.</p><p class="next-iteration-note"><b>Next iteration:</b> ${escapeHtml(nextIterationSuggestion(record))}</p><small>Generated from saved calculator values; it does not verify the inputs against a paper or predict flight performance.</small></div>`;
    }
    const priorWinner=previous.results.find(x=>x.id===previous.winnerId)||previous.results[0];
    if(!priorWinner)return `<div class="run-conclusion"><div class="eyebrow">AUTOMATIC COMPARISON · NUMERIC SUMMARY</div><b>Conclusion in words</b><p>${currentIntro}</p><p class="conclusion-interpretation">The earlier record has no readable output, so a run-to-run comparison cannot be made.</p></div>`;
    const priorNo=String(previous.number||'').padStart(3,'0');
    const runLabel=`Run ${priorNo} (${escapeHtml(priorWinner.name)})`;
    const deltaLine=(label,oldValue,newValue,unit,digits=3)=>{
      if(!Number.isFinite(oldValue)||!Number.isFinite(newValue))return '';
      const difference=newValue-oldValue;
      const sign=difference>=0?'+':'';
      const relative=oldValue!==0?` · ${sign}${fmt(difference/oldValue*100,1)}%` : '';
      return `<li><b>${label}:</b> ${fmt(oldValue,digits)} → ${fmt(newValue,digits)} ${unit} (${sign}${fmt(difference,digits)} ${unit}${relative})</li>`;
    };
    const currentAverage=winner.averageEolW??winner.eolW*(1-(record.scenario?.eclipsePct||0)/100);
    const priorAverage=priorWinner.averageEolW??priorWinner.eolW*(1-(previous.scenario?.eclipsePct||0)/100);
    const changes=[
      deltaLine('Sunlit EOL power',priorWinner.eolW,winner.eolW,'W'),
      deltaLine('Mission-average EOL power',priorAverage,currentAverage,'W'),
      deltaLine('Cell specific power',priorWinner.specificPower,winner.specificPower,'W/kg',2)
    ].filter(Boolean).join('');
    const material=[];
    for(const [label,key] of [['Ga reduction','gaReduction'],['Ge reduction','geReduction']]){
      const oldValue=priorWinner[key],newValue=winner[key];
      if(Number.isFinite(oldValue)&&Number.isFinite(newValue)){
        const d=newValue-oldValue,sign=d>=0?'+':'';
        material.push(`<li><b>${label} vs reference:</b> ${fmt(oldValue,1)}% → ${fmt(newValue,1)}% (${sign}${fmt(d,1)} percentage points)</li>`);
      }
    }
    const designChanges=[];
    const designFields=[['efficiency','eff','%'],['temperature coefficient','coeff','%/°C'],['areal mass','mass','kg/m²'],['Ga index','ga',''],['Ge index','ge',''],['EOL retention','retention','%']];
    for(const [label,key,unit] of designFields){
      const oldValue=priorWinner[key],newValue=winner[key];
      if(Number.isFinite(oldValue)&&Number.isFinite(newValue)&&Math.abs(oldValue-newValue)>1e-8)designChanges.push(`${label} ${fmt(oldValue,2)} → ${fmt(newValue,2)}${unit?` ${unit}`:''}`);
    }
    const changedInputs=[];
    const compareInput=(label,key,digits=2,unit='')=>{
      const oldValue=previous.scenario?.[key],newValue=record.scenario?.[key];
      if(Number.isFinite(oldValue)&&Number.isFinite(newValue)&&Math.abs(oldValue-newValue)>1e-8)changedInputs.push(`${label} ${fmt(oldValue,digits)}${unit} → ${fmt(newValue,digits)}${unit}`);
    };
    if(previous.scenario?.missionProfile!==record.scenario?.missionProfile)changedInputs.push(`mission ${String(previous.scenario?.mission||'unknown').split('—')[0].trim()} → ${String(record.scenario?.mission||'unknown').split('—')[0].trim()}`);
    compareInput('duration','years',1,' yr');
    compareInput('Sun distance','sunDistanceAU',2,' AU');
    compareInput('eclipse','eclipsePct',1,'%');
    compareInput('cell area','areaCm2',1,' cm²');
    compareInput('solar input','irradiance',1,' W/m²');
    compareInput('temperature','temperature',1,'°C');
    compareInput('power target','targetPower',2,' W');
    const baselineKeys=[['efficiency','eff'],['areal mass','mass'],['Ga index','ga'],['Ge index','ge'],['retention','retention']];
    const changedBaseline=[];
    for(const [label,key] of baselineKeys){
      const oldValue=previous.baseline?.[key],newValue=record.baseline?.[key];
      if(Number.isFinite(oldValue)&&Number.isFinite(newValue)&&Math.abs(oldValue-newValue)>1e-8)changedBaseline.push(`${label} ${fmt(oldValue,2)} → ${fmt(newValue,2)}`);
    }
    const conditionsText=changedInputs.length||changedBaseline.length
      ? `<p class="conclusion-caveat"><b>Comparison caution:</b> ${changedInputs.length?`Mission settings changed: ${escapeHtml(changedInputs.join('; '))}. `:''}${changedBaseline.length?`Reference-cell settings also changed: ${escapeHtml(changedBaseline.join('; '))}. `:''}The output difference cannot be attributed to the candidate change alone.</p>`
      : `<p class="conclusion-caveat">The saved mission settings and reference-cell inputs match Run ${priorNo}, so this is a closer candidate-to-candidate comparison. It is still only as reliable as the entered source data.</p>`;
    const currentPass=winner.eolW>=target,priorPass=priorWinner.eolW>=Number(previous.scenario?.targetPower||0);
    const materialBetter=Number.isFinite(winner.materialScore)&&Number.isFinite(priorWinner.materialScore)&&winner.materialScore>priorWinner.materialScore+0.01;
    const powerBetter=winner.eolW>priorWinner.eolW+1e-8;
    const massBetter=winner.specificPower>priorWinner.specificPower+1e-8;
    let interpretation='The results are a trade-off across power, mass efficiency and material reduction; they do not establish one universally better design.';
    if(changedInputs.length||changedBaseline.length)interpretation='The outputs changed, but mission or reference settings changed too. This run does not isolate the candidate change; repeat it with those settings held constant to tell what the candidate itself changed.';
    else if(currentPass&&!priorPass)interpretation='This iteration newly meets the saved EOL power target, which is a useful improvement for that requirement.';
    else if(powerBetter&&massBetter&&(!Number.isFinite(winner.materialScore)||!Number.isFinite(priorWinner.materialScore)||materialBetter))interpretation='This iteration improved across the compared power and mass metrics, and did not reduce the material-reduction score.';
    else if(materialBetter&&!powerBetter)interpretation='This iteration improves the relative Ga/Ge reduction, but its EOL power did not increase. Treat it as a material-versus-power trade-off.';
    else if(!currentPass)interpretation='This iteration remains below its saved EOL power target; the material or mass gains do not remove that requirement gap.';
    const designChangeText=designChanges.length?`<p class="conclusion-candidate-change"><b>Candidate properties changed:</b> ${escapeHtml(designChanges.join('; '))}.</p>`:`<p class="conclusion-candidate-change">The compared winning candidate properties are unchanged in the saved records.</p>`;
    return `<div class="run-conclusion"><div class="eyebrow">AUTOMATIC COMPARISON · NUMERIC SUMMARY</div><b>Conclusion in words</b><p>Compared with ${runLabel}, ${currentIntro}</p>${trialNote}${designChangeText}<ul class="conclusion-deltas">${changes}${material.join('')}</ul><p class="conclusion-interpretation">${interpretation}</p>${conditionsText}<p class="next-iteration-note"><b>Next iteration:</b> ${escapeHtml(nextIterationSuggestion(record))}</p><small>Generated from saved calculator values. “Improvement” refers only to these displayed metrics and target; it is not proof of material performance or a flight prediction.</small></div>`;
  }
  function renderLog(){
    const query=$('experiment-search')?.value.trim().toLowerCase()||'';
    const visibleRuns=state.runs.filter(r=>{
      if(!query)return true;
      const winner=r.results.find(x=>x.id===r.winnerId)||r.results[0];
      const searchable=[r.number,r.id,r.createdAt,savedRunTitle(r),r.scenario?.name,r.scenario?.mission,r.method,r.winnerName,r.candidateSnapshot?.name,r.notes,winner?.name,winner?.eolW,winner?.averageEolW,winner?.specificPower,JSON.stringify(r.results)].join(' ').toLowerCase();
      return searchable.includes(query);
    });
    $('log-count').textContent=query?`${visibleRuns.length} of ${state.runs.length} runs`:`${state.runs.length} ${state.runs.length===1?'experiment':'experiments'}`;
    const avg=state.runs.length?state.runs.reduce((s,r)=>{const w=r.results.find(x=>x.id===r.winnerId);return s+(w?.averageEolW??(w?.eolW||0)*(1-(r.scenario.eclipsePct||0)/100));},0)/state.runs.length:0;
    $('log-summary').innerHTML=`<article class="metric-card"><div class="metric-top">TOTAL RUNS</div><strong>${state.runs.length}</strong><p>Saved in this browser</p></article><article class="metric-card"><div class="metric-top">MEAN MISSION-AVERAGE EOL</div><strong>${state.runs.length?fmt(avg,2):'—'} <small>W</small></strong><p>Across recorded runs</p></article><article class="metric-card"><div class="metric-top">SCREENING MODES</div><strong>${new Set(state.runs.map(r=>r.method)).size}</strong><p>Classical and AI-assisted</p></article>`;
    if(!state.runs.length){$('run-log-list').innerHTML='<div class="empty-log">No saved experiments yet.<br>Run a comparison to save its inputs, calculations and conclusion.</div>';return;}
    if(!visibleRuns.length){$('run-log-list').innerHTML='<div class="empty-log">No saved experiments match that search. Try a run name, mission, candidate or result.</div>';return;}
    $('run-log-list').innerHTML=visibleRuns.map((r,i)=>{
      const winner=r.results.find(x=>x.id===r.winnerId)||r.results[0]; const date=new Date(r.createdAt);
      return `<article class="run-card" data-run-id="${escapeHtml(r.id)}"><div class="run-card-head" role="button" tabindex="0"><strong>${escapeHtml(r.sweep?`${savedRunTitle(r)} · AUTO SWEEP`:savedRunTitle(r))}</strong><span class="run-meta">${escapeHtml(r.aiResearch?'AI RESEARCH':r.localExample?'LOCAL EXAMPLE':r.sweep?'AUTOMATIC SWEEP':r.method==='rank'?'RANKED SCREEN':'CLASSICAL')} · ${escapeHtml(date.toLocaleDateString())}</span><span class="run-expand">⌄</span></div><div class="run-card-body"><div class="run-output-grid"><div class="run-output"><span>REFERENCE WINNER</span><b>${escapeHtml(r.winnerName)}</b></div><div class="run-output"><span>SUNLIT EOL POWER</span><b>${fmt(winner?.eolW,3)} W</b></div><div class="run-output"><span>MISSION-AVERAGE EOL</span><b>${fmt(winner?.averageEolW??winner?.eolW*(1-(r.scenario.eclipsePct||0)/100),3)} W</b></div><div class="run-output"><span>MISSION</span><b>${escapeHtml(r.scenario.mission)}</b></div></div>${renderRunConclusion(r)}<div class="log-result-table">${renderRunResultsTable(r)}</div><div class="run-card-actions"><button data-delete-run="${escapeHtml(r.id)}">Delete run</button></div><details class="run-details"><summary>Show captured assumptions and AI sources</summary><pre>${escapeHtml(JSON.stringify({scenario:r.scenario,baseline:r.baseline,candidate:r.candidateSnapshot,weights:r.weights,aiResearch:r.aiResearch||null,model:r.model},null,2))}</pre></details></div></article>`;
    }).join('');
    document.querySelectorAll('.run-card-head').forEach(h=>{
      h.addEventListener('click',()=>h.closest('.run-card').classList.toggle('open'));
      h.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();h.click();}});
    });
    document.querySelectorAll('[data-delete-run]').forEach(b=>b.addEventListener('click',()=>{if(confirm('Delete this experiment record?')){state.runs=state.runs.filter(r=>r.id!==b.dataset.deleteRun);persist();renderLog();renderOverview();showToast('Run deleted.');}}));
  }
  function renderRunResultsTable(r){
    const hasTemperatures=r.results.some(x=>Number.isFinite(x.trialTemperature));
    return `<div class="rank-table-wrap"><table class="rank-table"><thead><tr>${hasTemperatures?'<th>Temp.</th>':''}<th>Design</th><th>BOL W</th><th>Sunlit EOL W</th><th>Mission avg W</th><th>Ga / Ge saved</th><th>Score</th></tr></thead><tbody>${r.results.map(x=>`<tr>${hasTemperatures?`<td>${fmt(x.trialTemperature,0)}°C</td>`:''}<td>${escapeHtml(x.name)}</td><td>${fmt(x.bolW,3)}</td><td>${fmt(x.eolW,3)}</td><td>${fmt(x.averageEolW??x.eolW*(1-(r.scenario.eclipsePct||0)/100),3)}</td><td>${pct(reduction(r.baseline.ga,x.ga),0)} / ${pct(reduction(r.baseline.ge,x.ge),0)}</td><td>${r.method==='rank'?fmt(x.score,1):'—'}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function renderOverview(){
    updateCounts();
    const recent=state.runs.slice(0,3);
    if(!recent.length){$('overview-eol').innerHTML='— <small>W</small>';$('overview-eol-sub').textContent='Run a scenario to calculate';$('overview-savings').innerHTML='— <small>%</small>';$('overview-savings-sub').textContent='Ga and Ge reported separately';$('overview-recent').className='empty-inline';$('overview-recent').textContent='No experiments yet. Run the first comparison to start your notebook.';return;}
    const latest=recent[0], winner=latest.results.find(x=>x.id===latest.winnerId)||latest.results[0];
    $('overview-eol').innerHTML=`${fmt(winner.eolW,2)} <small>W</small>`;$('overview-eol-sub').textContent=`${winner.name} · ${winner.meetsTarget?'target met':'below target'}`;
    const ga=reduction(latest.baseline.ga,winner.ga),ge=reduction(latest.baseline.ge,winner.ge);
    const avg=[ga,ge].filter(v=>v!==null).length?([ga,ge].filter(v=>v!==null).reduce((a,b)=>a+b,0)/[ga,ge].filter(v=>v!==null).length):null;
    $('overview-savings').innerHTML=`${avg===null?'—':fmt(avg,1)} <small>%</small>`;$('overview-savings-sub').textContent=`Ga ${pct(ga,0)} · Ge ${pct(ge,0)} vs reference`;
    $('overview-recent').className='recent-list';$('overview-recent').innerHTML=recent.map(r=>{const w=r.results.find(x=>x.id===r.winnerId)||r.results[0];return `<div class="recent-row"><span class="recent-dot"></span><strong>${escapeHtml(r.scenario.name)}</strong><span>${new Date(r.createdAt).toLocaleDateString()}</span><b>${fmt(w.averageEolW??w.eolW,2)} W avg</b></div>`;}).join('');
  }
  function exportData(format){
    if(!state.runs.length){showToast('There are no experiment runs to export yet.');return;}
    let blob,name;
    if(format==='csv'){
      const cols=['run','timestamp','method','experiment','mission','sun_distance_AU','eclipse_night_pct','mission_duration_years','candidate','area_cm2','irradiance_W_m2','temperature_C','baseline_BOL_W','baseline_sunlit_EOL_W','candidate_BOL_W','candidate_sunlit_EOL_W','candidate_mission_average_EOL_W','candidate_sunlit_W_per_kg','candidate_mission_average_W_per_kg','Ga_reduction_pct','Ge_reduction_pct','candidate_retention_pct','target_W','sunlit_target_met','notes'];
      const rows=[cols];
      state.runs.forEach(r=>r.results.forEach(x=>{const baseAtTrial=x.scenario?calcDesign(r.baseline,x.scenario):r.baseResult;rows.push([r.number,r.createdAt,r.sweep?'automatic-sweep':r.method,r.scenario.name,r.scenario.mission,r.scenario.sunDistanceAU,r.scenario.eclipsePct,r.scenario.years,x.name,r.scenario.areaCm2,r.scenario.irradiance,x.trialTemperature??r.scenario.temperature,baseAtTrial.bolW,baseAtTrial.eolW,x.bolW,x.eolW,x.averageEolW??x.eolW*(1-(r.scenario.eclipsePct||0)/100),x.specificPower,x.averageSpecificPower??x.specificPower*(1-(r.scenario.eclipsePct||0)/100),reduction(r.baseline.ga,x.ga),reduction(r.baseline.ge,x.ge),x.retention,r.scenario.targetPower,x.meetsTarget,r.notes]);}));
      const csv=rows.map(row=>row.map(v=>`"${String(v??'').replaceAll('"','""')}"`).join(',')).join('\n');blob=new Blob([csv],{type:'text/csv;charset=utf-8'});name='fieldnote-experiment-log.csv';
    } else {blob=new Blob([JSON.stringify({app:'Fieldnote Space PV Lab',version:'0.1',exportedAt:new Date().toISOString(),runs:state.runs,candidates:state.candidates},null,2)],{type:'application/json'});name='fieldnote-experiment-log.json';}
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);showToast('Experiment data exported.');
  }
  $('export-csv').addEventListener('click',()=>exportData('csv'));$('export-all').addEventListener('click',()=>exportData('json'));
  $('clear-runs').addEventListener('click',()=>{if(state.runs.length&&confirm('Clear all saved experiment runs from this browser? This cannot be undone.')){state.runs=[];latestRunId=null;persist();renderLog();renderOverview();$('result-content').classList.add('hidden');$('result-empty').classList.remove('hidden');showToast('Experiment log cleared.');}});
  $('reset-demo')?.addEventListener('click',()=>{if(!confirm('Reset the simulator inputs and restore the demo candidate library? Saved experiment runs will remain.'))return;localStorage.removeItem(STORAGE_KEY);state=defaultState();fillDefaults();persist();renderOverview();showToast('Demo inputs restored.');});
  function fillDefaults(){
    $('experiment-name').value='Ga / Ge substitution screen';$('mission').value='leo';$('mission-years').value=5;$('sun-distance-au').value=1;$('eclipse-pct').value=35;$('area').value=200;$('irradiance').value=1361;$('temperature').value=25;$('target-power').value=5.5;applyMissionProfile();
    $('baseline-name').value='III–V multijunction reference';$('baseline-eff').value=30;$('baseline-temp-coeff').value=-0.05;$('baseline-mass').value=2.1;$('baseline-ga').value=100;$('baseline-ge').value=100;$('baseline-retention').value=84;
    $('weight-power').value=50;$('weight-material').value=30;$('weight-mass').value=20;
    populateCandidateSelect();setMode('rank');
  }
  $('experiment-name').addEventListener('input',()=>{});
  function initial(){
    populateCandidateSelect();fillDefaults();setMode(state.mode||'manual');
    if(state.runs.length){renderLog();renderOverview();renderResult(state.runs[0]);}
    else{renderLog();renderOverview();}
    renderGlossaryDataset(getBaseline(),state.candidates);renderSimulatorHistory();renderRunPreview();
    checkAIConnection();
  }
  $('experiment-search').addEventListener('input',renderLog);
  initial();
})();
