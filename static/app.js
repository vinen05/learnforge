'use strict';
const $=s=>document.querySelector(s);
const main=$('#main');
let list=[], course=null, day=1, tab='overview', quizReview=null, prefs=null, modelState={connected:false,models:[]}, route='', loadToken=0, saveTimer, toastTimer, currentFilter='', posting=false, courseView='ready';let providers=[{id:'ollama',name:'Ollama (local)',kind:'ollama',base_url:'http://127.0.0.1:11434',remote:false,builtin:true}], presets=[], selectedProvider='ollama', editingProvider=null, modelRequest=0;
let failoverPolicy={enabled_by_default:true,discover_local:true,targets:[],retry_rounds:2,retry_delay_seconds:30,recovery_enabled_by_default:true,recovery_initial_delay_seconds:60,recovery_max_delay_seconds:3600,remote_targets:[],revision:''}, fallbackDraft=null;
const providerStates=new Map();
const answerDrafts=new Map();
const clipChoices=new Map();
const draftKey=(id=day,cid=course.id)=>cid+':'+id;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const time=s=>{if(s===null||s===undefined)return 'end';s=Math.floor(s);return [Math.floor(s/3600),Math.floor(s%3600/60),s%60].map((x,i)=>i===0?String(x):String(x).padStart(2,'0')).join(':').replace(/^0:/,'')};
const pct=c=>c.total_days?Math.min(100,Math.round(c.completed/c.total_days*100)):0;
const statusName=s=>({ready:'Ready',queued:'Queued',transcribing:'Transcribing',generating:'Generating',retry_wait:'Waiting to retry',pausing:'Pausing',paused:'Paused',error:'Needs attention'}[s]||s);
const bar=n=>'<div class="progress-bar"><i style="width:'+Math.max(0,Math.min(n,100))+'%"></i></div>';
const button=(label,action,extra='',cl='secondary')=>'<button class="'+cl+'" data-act="'+action+'" '+extra+'>'+label+'</button>';
const empty=(title,description,action='')=>'<div class="empty"><h3>'+title+'</h3><p>'+description+'</p>'+action+'</div>';
function toast(msg){const t=$('#toast');t.textContent=msg;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,3800)}
async function api(url,opts={}){
  const headers=opts.body&&!(opts.body instanceof FormData)?{'Content-Type':'application/json'}:{};
  const r=await fetch(url,{...opts,headers:{...headers,...opts.headers}});
  if(!r.ok){let d;try{d=await r.json()}catch{};throw Error(typeof d?.detail==='string'?d.detail:d?.detail?JSON.stringify(d.detail):'Request failed ('+r.status+')')}
  return r.json();
}
function progressOf(id=day){return course?.progress?.[String(id)]||{}}
function lesson(){return course?.lessons[day-1]}
function openCourse(id,d,t='overview'){location.hash='course/'+id+(d?'/'+d+'/'+t:'')}
function go(page){location.hash=page}
function nextDay(c){return c.lessons.find(l=>!c.progress[String(l.id)]?.complete)?.id||c.lessons.length||1}
async function refresh(){list=await api('/api/courses')}
function setBread(label,nav){$('#breadcrumb').textContent=label;document.querySelectorAll('[data-nav]').forEach(a=>a.classList.toggle('active',a.dataset.nav===nav));$('#sidebar').classList.remove('open')}
function heading(title,sub,action=''){return '<section class="heading"><div><h1>'+title+'</h1><p>'+sub+'</p></div>'+action+'</section>'}
function todayStrip(){let now=new Date();let start=new Date(now);start.setDate(now.getDate()-((now.getDay()+6)%7));return '<div class="calendar-strip">'+Array.from({length:7},(_,i)=>{let d=new Date(start);d.setDate(start.getDate()+i);return '<div class="date-box '+(d.toDateString()===now.toDateString()?'today':'')+'">'+d.toLocaleDateString(undefined,{weekday:'short'})+'<b>'+d.getDate()+'</b></div>'}).join('')+'</div>'}
function courseCard(c){return '<article class="card course-card"><div class="course-art '+(c.id==='fastapi-demo'?'':'alt')+'">'+(c.id==='fastapi-demo'?'<svg class="ic"><use href="#i-code"/></svg>':'<svg class="ic"><use href="#i-play"/></svg>')+'</div><div class="course-title"><h3>'+esc(c.title)+'</h3><span class="tag '+(c.status==='error'?'error':c.status==='ready'?'':'pending')+'">'+esc(statusName(c.status))+'</span></div><div class="course-meta"><span>'+c.generated+'/'+(c.total_days||'?')+' lessons</span><span>'+pct(c)+'% complete</span></div>'+bar(pct(c))+'<small>'+esc(c.status==='ready'?c.study_minutes+' min/day · '+(c.id==='fastapi-demo'?'Curated course':c.source==='youtube_playlist'?'YouTube playlist':c.source==='youtube'?'YouTube course':'AI-generated course'):c.message)+'</small>'+button(c.status==='ready'?'Open course':c.generated?'Open / status':'View generation','open','data-id="'+esc(c.id)+'"','secondary full')+'</article>'}
let globalStats=null, courseStats=null;
const badgeLabels={first:'First lesson',week:'One week in',streak3:'On a roll',streak7:'Habit built',done:'Finished'};
function momentumCard(s,heading){
 if(!s||s.total===undefined||s.xp===undefined)return '';
 const earned=s.badges||[];
 return '<section class="card momentum"><div class="section-head"><h2>'+heading+'</h2><span class="tag">'+(s.certificate?'Certificate ready':'Build your streak')+'</span></div>'+
 '<div class="momentum-grid"><div class="momentum-tile"><small>Day streak</small><strong>'+s.streak+'</strong></div><div class="momentum-tile"><small>XP earned</small><strong>'+s.xp+'</strong></div><div class="momentum-tile"><small>Lessons</small><strong>'+s.completed+' / '+s.total+'</strong></div></div>'+
 '<div class="momentum-badges">'+(earned.length?earned.map(b=>'<span class="badge" title="'+esc(b.desc||'')+'"><span class="badge-dot"></span>'+esc(badgeLabels[b.id]||b.label||b.id)+'</span>').join(''):'<span class="muted">Complete lessons to earn badges and a certificate.</span>')+'</div>'+
 '<p class="footnote">Streaks, XP and certificates update as you study. Everything stays in your local workspace.</p></section>';
}
function courseMomentumCard(s){
 const base=momentumCard(s,'Your momentum');
 if(!course)return base;
 const w=s.weekly||{};
 const weekly='<div class="momentum-week"><small>This week · '+((w.studies_this_week||0)+' study day'+(w.studies_this_week===1?'':'s'))+(w.minutes!=null?' · '+Math.round(w.minutes/60*10)/10+'h studied':'')+(w.quiz_average!=null?' · quiz avg '+w.quiz_average+'%':'')+'</div>';
 const exports='<div class="momentum-exports flex"><a class="quiet small-btn" href="/api/courses/'+encodeURIComponent(course.id)+'/export?fmt=json" target="_blank" rel="noopener"><svg class="ic"><use href="#i-download"/></svg> Export JSON</a><a class="quiet small-btn" href="/api/courses/'+encodeURIComponent(course.id)+'/export?fmt=csv" target="_blank" rel="noopener"><svg class="ic"><use href="#i-download"/></svg> Export CSV</a></div>';
 return base.replace('</section>',weekly+exports+'</section>');
}
function dashboard(){
 setBread('Overview','dashboard');
 let total=list.reduce((n,c)=>n+c.total_days,0),complete=list.reduce((n,c)=>n+c.completed,0),scores=list.flatMap(c=>c.scores||[]),active=list.find(c=>c.generated&&c.completed<c.total_days)||list.find(c=>c.generated)||list[0],progress=active?pct(active):0;
 let greeting='Good '+(new Date().getHours()<12?'morning':new Date().getHours()<17?'afternoon':'evening');
 main.innerHTML=heading(greeting+', Vinen','Here’s your learning workspace. Make a little progress every day.',button('<svg class="ic"><use href="#i-plus"/></svg> Import video course','import','','primary'))+
 '<div class="hero"><div><div class="hero-label">CONTINUE LEARNING</div><h2>'+esc(active?.title||'Build your first learning plan')+'</h2><p>'+(active?esc(active.completed+' of '+(active.total_days||active.generated)+' days complete. Pick up where you left off with videos, exercises and quizzes.'):'Turn YouTube links or your own videos into a structured day-by-day course with your selected AI model.')+'</p>'+button(active?'Continue course':'Create a course',active?'open':'import',active?'data-id="'+esc(active.id)+'"':'','primary')+'</div><div class="hero-right"><div class="progress-orbit" style="--progress:'+progress+'%"><div><strong>'+progress+'%</strong><span>course complete</span></div></div></div></div>'+
 '<div class="stats">'+[['<svg class="ic"><use href="#i-library"/></svg>','Courses',list.length,'In your library'],['<svg class="ic"><use href="#i-check-circle"/></svg>','Lessons complete',complete+' / '+total,'Track study days'],['<svg class="ic"><use href="#i-clock"/></svg>','Study target',active?Math.round(active.study_minutes/60*10)/10+'h':'—','Daily time'],['<svg class="ic"><use href="#i-target"/></svg>','Quiz average',scores.length?Math.round(scores.reduce((a,b)=>a+b,0)/scores.length)+'%':'—',scores.length+' submitted']].map(x=>'<div class="stat"><span class="stat-icon">'+x[0]+'</span><small>'+x[1]+'</small><strong>'+x[2]+'</strong><small>'+x[3]+'</small></div>').join('')+'</div>'+
 '<div class="dashboard-grid"><section class="card"><div class="section-head"><h2>My courses</h2><a href="#courses">View all</a></div><div class="course-list">'+(list.length?list.slice(0,4).map(c=>'<button class="mini-course" data-act="open" data-id="'+esc(c.id)+'"><span class="mini-symbol">'+(c.id==='fastapi-demo'?'<svg class="ic"><use href="#i-code"/></svg>':'<svg class="ic"><use href="#i-play"/></svg>')+'</span><span class="mini-text"><strong>'+esc(c.title)+'</strong><small>'+esc(statusName(c.status))+' · '+c.completed+'/'+(c.total_days||'?')+' days</small></span><span style="text-align:right"><small>'+pct(c)+'%</small>'+bar(pct(c))+'</span></button>').join(''):empty('No courses yet','Import a YouTube link or your first local video.'))+'</div></section>'+
 '<section class="card"><div class="section-head"><h2>Your study rhythm</h2><span class="tag">Today</span></div>'+todayStrip()+'<div class="schedule-row"><span class="mini-symbol"><svg class="ic"><use href="#i-play"/></svg></span><div><strong>Daily lesson</strong><small>Video & notes</small></div><span class="time">'+esc(prefs?.learn||'09:00')+'</span></div><div class="schedule-row"><span class="mini-symbol"><svg class="ic"><use href="#i-check"/></svg></span><div><strong>Practice session</strong><small>Exercises & quiz</small></div><span class="time">'+esc(prefs?.practice||'19:00')+'</span></div><p class="footnote">'+(prefs?.enabled?'Reminders enabled':'Reminders are paused')+' · Local time</p>'+button('Manage reminders','reminders','','secondary full spaced')+'</section>'+studyTodayDashboard(active)+'<div id="momentum-slot">'+momentumCard(globalStats,'Learning momentum')+'</div>'+'</div>';
 loadGlobalStats();
}
async function loadGlobalStats(){
 const token=loadToken;const s=await api('/api/stats').catch(()=>null);
 if(token!==loadToken||route!=='dashboard'||!s)return;
 globalStats=s;const slot=$('#momentum-slot');if(slot)slot.innerHTML=momentumCard(s,'Learning momentum');
}
function courseViewTabs(){const counts={ready:list.filter(c=>c.status==='ready').length,progress:list.filter(c=>c.status!=='ready').length,all:list.length};return '<div class="tabs course-tabs" role="tablist">'+[['ready','Completed'],['progress','In progress'],['all','All']].map(([key,name])=>'<button class="tab '+(courseView===key?'active':'')+'" data-act="course-view" data-view="'+key+'" role="tab" aria-selected="'+(courseView===key)+'">'+name+' <span class="count">'+counts[key]+'</span></button>').join('')+'</div>'}
function filteredCourses(){let match=list.filter(c=>c.title.toLowerCase().includes(currentFilter.toLowerCase()));if(courseView==='ready')match=match.filter(c=>c.status==='ready');else if(courseView==='progress')match=match.filter(c=>c.status!=='ready');return match.length?match.map(courseCard).join(''):empty('No courses','Import a YouTube link or your first local video.')}
function renderCourses(){setBread('My courses','courses');main.innerHTML=heading('My courses','Your video library and generated study plans.',button('<svg class="ic"><use href="#i-plus"/></svg> New course','import','','primary'))+'<div class="form-row" style="max-width:360px"><input id="course-search" placeholder="Search courses…" aria-label="Search courses" value="'+esc(currentFilter)+'"></div><div class="course-grid" id="course-results">'+filteredCourses()+'</div>'}function renderImport(){
 setBread('New course','courses');

 main.innerHTML=heading('Create a course','Turn a YouTube video, playlist or local file into a personalized learning plan.')+
 '<div class="import-layout"><form class="card" id="import-form"><div class="section-head"><h2>Course source</h2><span class="tag">AI-assisted</span></div>'+
 '<div class="source-options" role="group" aria-label="Choose course source"><label><input type="radio" name="source" value="youtube" checked><span><svg class="ic"><use href="#i-video"/></svg><strong>YouTube link</strong><small>Single video or full playlist</small></span></label><label><input type="radio" name="source" value="upload"><span><svg class="ic"><use href="#i-upload"/></svg><strong>Local upload</strong><small>Import video or audio files</small></span></label></div>'+
 '<div class="form-row"><label for="title">Course name <span id="title-optional" class="muted">(optional)</span></label><input id="title" name="title" maxlength="150" placeholder="Automatically use the YouTube title"></div>'+
 '<div id="youtube-inputs"><div class="form-row"><label for="youtube_url">YouTube video URL or playlist link</label><input required id="youtube_url" name="youtube_url" type="url" maxlength="2048" placeholder="https://www.youtube.com/watch?v=…"><small>Paste a watch, share or playlist URL. Available captions are processed locally.</small></div><div class="form-row"><label for="import_mode">Import scope</label><select id="import_mode" name="import_mode"><option value="auto">Auto-detect video or playlist</option><option value="video">Only this video</option><option value="playlist">Entire playlist</option></select><small id="scope-hint">Playlist links import videos in their original order.</small></div><div class="form-row"><label for="language">Preferred caption language</label><select id="language" name="language"><option value="auto">Auto (prefer English)</option><option value="en">English</option><option value="hi">Hindi</option><option value="gu">Gujarati</option><option value="es">Spanish</option><option value="fr">French</option><option value="de">German</option></select><small>Falls back to an available language if needed.</small></div><details class="caption-details" id="paste-details"><summary>Optional: paste a timestamped transcript</summary><p>Use this if YouTube captions are unavailable. Copy the transcript from YouTube with timestamps enabled.</p><textarea id="pasted" name="pasted" rows="5" placeholder="0:00&#10;Introduction…&#10;0:30&#10;First topic…" aria-label="Timestamped transcript"></textarea></details></div>'+
 '<div id="local-inputs" hidden><div class="upload-zone"><div class="symbol"><svg class="ic"><use href="#i-upload"/></svg></div><h3>Upload video or audio</h3><p>Select up to 25 files in lesson order. MP4, MOV, WebM, MKV, MP3, WAV and more.</p><input id="videos" name="videos" type="file" accept="video/*,audio/*,.mkv,.avi,.m4a,.ogg" multiple disabled><small id="files-summary">Files stay on your computer.</small></div></div>'+
 '<div class="form-row" id="caption-row"><label for="captions">Caption file (optional, SRT/VTT)</label><input type="file" accept=".srt,.vtt" name="captions" id="captions"><small id="caption-help">Use timed captions instead of automatic YouTube caption retrieval.</small></div>'+
 '<div class="form-grid"><div class="form-row"><label for="video_minutes">Video minutes per day</label><input required type="number" name="video_minutes" id="video_minutes" min="5" max="60" value="25"><small>Long videos are split; short playlist videos can share one day.</small></div><div class="form-row"><label for="study_minutes">Total study minutes per day</label><input required type="number" name="study_minutes" id="study_minutes" min="30" max="480" value="270"><small>Video, coding, revision and quiz.</small></div></div>'+
 '<hr><div class="section-head"><h2>AI generation</h2><a href="#providers">Manage providers</a></div>'+providerPicker('import',selectedProvider,selectedProvider==='freellm'?'auto':null)+
 '<div class="form-row" id="whisper-row" hidden><label for="whisper">Whisper model</label><select name="whisper" id="whisper" disabled><option value="tiny">Tiny · fastest</option><option selected value="base">Base · balanced</option><option value="small">Small · better accuracy</option><option value="medium">Medium · slower</option></select></div>'+
 '<button type="submit" class="primary full spaced" id="generate-btn">Generate learning plan</button><div id="import-status" class="status-line"></div></form>'+
 '<aside class="card"><h2>How it works</h2><div class="steps spaced">'+[['Get the transcript','For YouTube, discover playlist entries and retrieve public captions without downloading media. For files, use Whisper or timed captions.'],['Plan your days','Learnforge preserves playlist order, combines short videos and splits long videos into daily clips.'],['Generate lessons','Your selected model writes objectives, notes, quizzes and project challenges from each window.'],['Study and review','Watch the assigned clips, attempt the exercises, take the quiz, and save your progress.']].map((s,i)=>'<div class="step"><span class="num">'+(i+1)+'</span><div><h4>'+s[0]+'</h4><p>'+s[1]+'</p></div></div>').join('')+'</div><hr><p><strong>YouTube:</strong> Internet and available captions are required. If an entry is blocked, retry, add its captions or explicitly skip it. No video downloads. Local Ollama keeps inference local. Cloud and gateway providers receive transcript text only after you confirm. AI-generated material may contain errors.</p><hr><p><strong>Local files:</strong> FFmpeg and faster-whisper are needed for automatic speech transcription. See README.</p></aside></div>';
}
function toggleImportSource(source){
 const youtube=source==='youtube';
 $('#youtube-inputs').hidden=!youtube;$('#local-inputs').hidden=youtube;$('#whisper-row').hidden=youtube;
 $('#youtube_url').required=youtube;$('#youtube_url').disabled=!youtube;$('#language').disabled=!youtube;$('#import_mode').disabled=!youtube;
 $('#videos').required=!youtube;$('#videos').disabled=youtube;$('#whisper').disabled=youtube;
 $('#title').required=!youtube;$('#title-optional').hidden=!youtube;$('#title').placeholder=youtube?'Automatically use the YouTube title':'e.g. Python backend engineering';
 $('#caption-help').textContent=youtube?'Use timed captions instead of automatic YouTube caption retrieval.':'For a single local video, provide timed captions to skip Whisper transcription.';
 updateImportScope(youtube);
}
function updateImportScope(youtube=true){
 const mode=$('#import_mode').value||'auto',url=$('#youtube_url').value||'';
 const playlist=youtube&&(mode==='playlist'||(mode==='auto'&&/[?&]list=/.test(url)));
 $('#paste-details').hidden=!youtube||playlist;$('#pasted').disabled=!youtube||playlist;
 $('#caption-row').hidden=playlist;$('#captions').disabled=playlist;
 $('#scope-hint').textContent=playlist?'Entire playlist: each accessible video is imported in order. Captions can be supplied per video if needed.':'A single video is imported unless a playlist link is detected.';
}

function renderOutline(c){const complete=Object.values(c.progress).filter(s=>s.complete).length;return '<aside class="card outline"><div class="outline-head"><div class="section-head" style="margin:0"><h3>Course outline</h3><small>'+complete+'/'+(c.total_days||c.lessons.length)+'</small></div>'+bar(c.total_days?Math.round(complete/c.total_days*100):0)+'<select class="mobile-outline" id="day-select" aria-label="Select lesson">'+c.lessons.map(l=>'<option '+(day===l.id&&!quizReview?'selected':'')+' value="'+l.id+'">Day '+l.id+' · '+esc(l.title)+'</option>').join('')+'</select></div>'+c.lessons.map((l,i)=>((i%7===0)?'<div class="outline-week">Week '+(Math.floor(i/7)+1)+'</div>':'')+'<button class="day-link '+(day===l.id&&!quizReview?'active ':'')+(c.progress[l.id]?.complete?'done':'')+'" data-act="day" data-day="'+l.id+'"><span class="day-num">'+(c.progress[l.id]?.complete?'<svg class="ic"><use href="#i-check"/></svg>':l.id)+'</span><span>'+esc(l.title)+'</span>'+(c.progress[l.id]?.bookmark?'<small>◆</small>':'')+'</button>'+((i%7===6||i===c.lessons.length-1&&c.status==='ready')?'<button class="day-link '+(quizReview?.week===Math.floor(i/7)+1?'active':'')+'" data-act="review" data-week="'+(Math.floor(i/7)+1)+'"><span class="day-num"><svg class="ic"><use href="#i-check"/></svg></span><span>Week '+(Math.floor(i/7)+1)+' assessment</span></button>':'')).join('')+'</aside>'}
function captionFallback(video){
 return '<hr><form id="youtube-fallback-form"><h3>Provide captions '+(video?'for video '+video.playlist_position:'instead')+'</h3>'+(video?'<input type="hidden" name="video_id" value="'+esc(video.id)+'"><p>'+esc(video.name)+' · <a href="https://www.youtube.com/watch?v='+encodeURIComponent(video.youtube)+'" target="_blank" rel="noopener noreferrer"><svg class="ic"><use href="#i-external"/></svg> Open video</a></p>':'')+'<p class="footnote">Open YouTube, use Show transcript with timestamps enabled, and copy the transcript. Alternatively provide an SRT/VTT caption file. The same course will resume without a video download.</p><div class="form-row spaced"><label for="fallback-paste">Paste timestamped transcript</label><textarea name="pasted" id="fallback-paste" rows="5" placeholder="0:00&#10;Introduction…"></textarea></div><div class="form-row"><label for="fallback-captions">Or attach SRT/VTT captions</label><input type="file" name="captions" id="fallback-captions" accept=".srt,.vtt"></div><button type="submit" class="primary">Save captions &amp; resume</button></form>';
}
function playlistDetails(c){
 const videos=c.videos||[],ready=videos.filter(x=>x.caption_status==='ready').length,skipped=videos.filter(x=>x.caption_status==='skipped').length,total=videos.length,reported=c.playlist_reported_count||total;
 const missed=Math.max(0,reported-total);
 return '<div class="playlist-info"><div class="section-head"><h3>Playlist coverage</h3><a href="'+esc(c.youtube_url)+'" target="_blank" rel="noopener noreferrer"><svg class="ic"><use href="#i-external"/></svg> Open playlist</a></div><p>'+ready+' of '+total+' discovered videos captioned'+(skipped?' · '+skipped+' skipped':'')+(c.playlist_manual?' · manually supplied links':'')+'</p>'+bar(total?Math.round(ready/total*100):0)+(missed?'<p class="footnote danger">Source reports '+reported+' entries, but only '+total+' were returned. '+missed+' entries are not available in this import.</p>':'')+(skipped?'<p class="footnote danger">Explicitly skipped videos are not included in generated lessons.</p>':'')+(total?'<details class="caption-details"><summary>View all '+total+' video entries</summary><div class="playlist-items">'+videos.map(v=>'<div class="playlist-item"><span class="playlist-index">'+v.playlist_position+'</span><div class="playlist-title">'+(v.youtube?'<a target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/watch?v='+encodeURIComponent(v.youtube)+'">'+esc(v.name)+'</a>':esc(v.name))+(v.caption_error?'<small class="danger">'+esc(v.caption_error)+'</small>':'')+(v.caption_coverage?'<small>'+esc(v.caption_source)+' · to '+time(v.caption_coverage)+(v.caption_estimated_end?' (estimated final cue end)':'')+'</small>':'')+'</div><span class="tag '+(v.caption_status==='error'?'error':v.caption_status==='ready'?'':'pending')+'">'+esc({ready:'Captioned',fetching:'Fetching',skipped:'Skipped',error:'Blocked',pending:'Waiting'}[v.caption_status]||'Waiting')+'</span></div>').join('')+'</div></details>':'<p class="footnote">Fetching the playlist list first.</p>')+'<p class="footnote">Only returned, captioned portions are analyzed. The original playlist remains on YouTube.</p></div>';
}
function statusBox(c){
 const playlist=c.source==='youtube_playlist';
 let captionInfo=playlist?playlistDetails(c):c.source==='youtube'&&c.caption_source?'<p class="footnote">'+esc(c.caption_source)+' · '+esc(c.caption_language)+' · Caption coverage to '+time(c.caption_coverage)+(c.caption_estimated_end?' (estimated final cue end)':'')+'. Uncaptioned content is not analyzed.</p>':'';
 if(c.status==='ready')return (captionInfo||c.ai_events?.length)?'<div class="card" style="margin-bottom:18px">'+(captionInfo?(playlist?captionInfo:'<h3>YouTube source</h3>'+captionInfo+'<a href="'+esc(c.youtube_url)+'" target="_blank" rel="noopener noreferrer"><svg class="ic"><use href="#i-external"/></svg> Original video</a>'):'')+'<div id="failover-info">'+failoverHistory(c)+'</div></div>':'';
 const generating=['queued','transcribing','generating','pausing'].includes(c.status);
 let fallback='';
 if(c.status==='error'&&!c.lessons.length){
   if(c.source==='youtube')fallback=captionFallback(null);
   if(playlist){
     const blocked=(c.videos||[]).find(x=>x.id===c.blocked_video_id);
     if(blocked){
       if(blocked.youtube)fallback+=captionFallback(blocked);
       fallback+='<div class="flex spaced">'+button('Skip this video and continue','playlist-skip','data-video="'+esc(blocked.id)+'"','secondary danger')+'<small>Skipped videos are explicitly excluded from the curriculum.</small></div>';
     }else if(!c.videos?.length){
       fallback='<hr><form id="playlist-links-form"><h3>Provide ordered video links</h3><p class="footnote">If automatic playlist discovery fails, paste its public video links in the original order, one per line.</p><div class="form-row spaced"><label for="playlist-links">Video links</label><textarea required name="links" id="playlist-links" rows="6" placeholder="https://www.youtube.com/watch?v=…"></textarea></div><button type="submit" class="primary">Import links &amp; resume</button></form>';
     }
   }
 }
 const inactiveConfig='<details class="caption-details spaced"><summary>Change generation settings</summary>'+providerPicker('resume',c.provider_id||'ollama',c.model)+button('Save settings &amp; resume','resume','','primary spaced')+'</details>';
 let controls='';
 if(generating){
   controls='<div class="flex spaced">'+(c.status==='pausing'?'<span class="muted">Waiting for the current request to finish…</span>':button('Pause generation','pause-generation','','secondary'))+'</div><p class="footnote">'+(c.recovery?.enabled!==false?'Automatic recovery is enabled. You may close this browser; keep the server running to generate. A server restart resumes saved work.':'Keep this local server running. Automatic recovery is disabled.')+'</p>';
 }else if(c.status==='retry_wait'){
   controls='<div class="retry-panel"><div class="flex"><div><h3>Automatic retry scheduled</h3><p id="retry-countdown">'+esc(retryTime(c.next_retry_at))+'</p><p class="footnote">Recovery cycle '+(c.retry_streak||1)+' · '+(c.retry_total||1)+' total automatic retries. Other courses can generate while this one waits.</p></div></div>'+(c.last_retry_reason?'<p class="footnote">'+esc(c.last_retry_reason)+'</p>':'')+'<div class="flex spaced">'+button('Check now','continue-generation','','secondary')+button('Pause retries','pause-generation','','secondary')+'</div><p class="footnote">Checking now will not bypass a provider’s Retry-After cooldown.</p></div>'+inactiveConfig;
 }else if(c.status==='paused'){
   controls='<div class="info spaced">Automatic generation is paused. It stays paused across server restarts.</div><div class="flex spaced">'+button('Continue generation','continue-generation','','primary')+'</div>'+inactiveConfig;
 }else{
   controls='<div class="spaced"><h3>Resume with AI provider</h3><p class="footnote">Cached source text and generated days are retained. Fix any permanent or source errors, then resume.</p>'+providerPicker('resume',c.provider_id||'ollama',c.model)+button('Resume generation','resume','','primary spaced')+'</div>';
 }
 const previewToggle=c.videos?.length?'<div class="caption-details spaced"><details class="gen-preview-toggle"><summary>Show planned generation structure</summary><button class="secondary small-btn" data-act="preview-generation"><svg class="ic"><use href="#i-calendar"/></svg> Load plan</button><div id="generation-preview" class="footnote">Showing the source split into days without generating content…</div></details></div>':'';
 return '<section class="card" style="margin-bottom:18px"><div class="section-head"><h3>'+(generating?'<span class="spin"></span> ':'')+esc(statusName(c.status))+'</h3><span class="tag">'+c.lessons.length+' / '+(c.total_days||'?')+' days</span></div><p id="job-msg">'+esc(c.message)+'</p><div style="margin-top:12px">'+bar(c.total_days?Math.round(c.lessons.length/c.total_days*100):0)+'</div>'+captionInfo+'<div id="failover-info">'+failoverHistory(c)+'</div>'+controls+fallback+previewToggle+'</section>';
}
function previewMarkup(r){
 if(!r||!r.days?.length)return '<p class="footnote">No source structure available to preview yet.</p>';
 const eta=r.estimated_remaining_seconds!=null?' · est. '+Math.max(1,Math.round(r.estimated_remaining_seconds/60))+'m left to generate':' (no estimate yet)';
 return '<p class="footnote">'+esc(r.total_days)+' planned days · '+esc(r.ready)+' generated'+eta+'</p><ol class="gen-preview-list">'+r.days.map(d=>'<li><strong>Day '+d.day+'</strong> <span class="footnote">'+esc(d.source)+'</span></li>').join('')+'</ol>';
}
function retryTime(timestamp){
 if(!timestamp)return 'Waiting for the next available worker slot.';
 const due=new Date(timestamp*1000),remaining=Math.max(0,Math.ceil(timestamp-Date.now()/1000));
 if(!Number.isFinite(due.getTime()))return 'Provider requested an extended cooldown.';
 if(!remaining)return 'Retry due now; waiting for an available worker.';
 const hours=Math.floor(remaining/3600),minutes=Math.floor(remaining%3600/60),seconds=remaining%60;
 return 'Next retry: '+due.toLocaleString()+' ('+(hours?hours+'h ':'')+(minutes?minutes+'m ':'')+seconds+'s)';
}
function youtubePlayer(clip,title){
 let start=Math.floor(clip.start||0),end=clip.end?Math.ceil(clip.end):0,href='https://www.youtube.com/watch?v='+encodeURIComponent(clip.youtube)+'&t='+start+'s';
 return '<div class="video-box yt-custom-player"><iframe id="yt-player-iframe" title="'+esc(title)+' video" src="https://www.youtube-nocookie.com/embed/'+encodeURIComponent(clip.youtube)+'?start='+start+(end?'&end='+end:'')+'&rel=0&enablejsapi=1" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div><div class="yt-custom-controls"><button class="yt-btn" data-act="yt-play" aria-label="Play"><svg class="ic"><use href="#i-play"/></svg></button><button class="yt-btn" data-act="yt-pause" aria-label="Pause" hidden><svg class="ic"><use href="#i-pause"/></svg></button><button class="yt-btn" data-act="yt-back10" aria-label="Rewind 10 seconds"><svg class="ic"><use href="#i-chevron-left"/></svg></button><button class="yt-btn" data-act="yt-fwd10" aria-label="Forward 10 seconds"><svg class="ic"><use href="#i-chevron-right"/></svg></button><span class="yt-time-display">'+time(clip.start)+' – '+time(clip.end)+'</span><select class="yt-speed" data-act="yt-speed" aria-label="Playback speed"><option value="0.75">0.75x</option><option value="1" selected>1x</option><option value="1.25">1.25x</option><option value="1.5">1.5x</option><option value="2">2x</option></select><button class="yt-btn" data-act="yt-pip" aria-label="Picture in picture"><svg class="ic"><use href="#i-video"/></svg></button><button class="yt-btn" data-act="yt-fullscreen" aria-label="Fullscreen"><svg class="ic"><use href="#i-external"/></svg></button><a target="_blank" rel="noopener noreferrer" href="'+href+'" class="yt-open"><svg class="ic"><use href="#i-external"/></svg> YouTube</a></div>';
}
function seekTo(seconds){
 const l=lesson();if(!l)return;
 const t=Math.max(0,Math.floor(seconds||0));
 if(l.clips?.length){
   const clip=l.clips.find(c=>t>=c.start&&t<=c.end)||l.clips[0];
   clipChoices.set(course.id+':'+l.id,l.clips.indexOf(clip));
   $('#playlist-media').innerHTML=playlistMedia(l);
   const f=$('#yt-player-iframe');if(f)f.contentWindow.postMessage(JSON.stringify({event:'command',func:'seekTo',args:[Math.max(0,t-(clip.start||0)),true]}),'*');return;
 }
 const f=$('#yt-player-iframe');if(f){f.contentWindow.postMessage(JSON.stringify({event:'command',func:'seekTo',args:[t,true]}),'*');return;}
 const v=$('#player');if(v){v.currentTime=t;return}
}
function playlistMedia(l){
 const selected=Math.min(clipChoices.get(course.id+':'+l.id)||0,l.clips.length-1),clip=l.clips[selected];
 // Build chapter navigation buttons
 const hasMultipleClips = l.clips.length > 1;
 const chapterNav = hasMultipleClips ?
   '<div class="chapter-nav">'+
   '  <button class="chapter-btn prev" data-act="chapter-prev" aria-label="Previous chapter"'+(selected<=0?' disabled':'')+'>'+
   '    <svg class="ic"><use href="#i-chapter-prev"/></svg>'+
   '  </button>'+
   '  <span class="chapter-info">Clip '+(selected+1)+' of '+l.clips.length+'</span>'+
   '  <button class="chapter-btn next" data-act="chapter-next" aria-label="Next chapter"'+(selected>=l.clips.length-1?' disabled':'')+'>'+
   '    <svg class="ic"><use href="#i-chapter-next"/></svg>'+
   '  </button>'+
   '</div>' : '';
 return '<div class="playlist-player"><h3>Today\'s video clips</h3><div class="clip-list">'+l.clips.map((v,i)=>'<button class="clip-button '+(i===selected?'selected':'')+'" data-act="select-clip" data-index="'+i+'" aria-pressed="'+(i===selected)+'"><span class="clip-icon"><svg class="ic"><use href="#i-clip-marker"/></svg></span><span><strong>'+esc(v.video_name)+'</strong><small>Playlist video '+v.playlist_position+' · '+time(v.start)+' – '+time(v.end)+'</small></span></button>').join('')+'</div>'+chapterNav+'<small>Clip '+(selected+1)+' of '+l.clips.length+'</small>'+youtubePlayer(clip,clip.video_name)+'</div>';
}
function autoAdvanceClip(l){
 if(!l?.clips?.length)return;
 const selected=Math.min(clipChoices.get(course.id+':'+l.id)||0,l.clips.length-1);
 if(selected>=l.clips.length-1)return;
 const clip=l.clips[selected];
 const duration=Math.max(1,(clip.end||clip.start+60)-(clip.start||0))*1000;
 clearTimeout(window._clipTimer);
 window._clipTimer=setTimeout(()=>{
   const next=selected+1;
   if(next<l.clips.length){
     clipChoices.set(course.id+':'+l.id,next);
     const el=$('#playlist-media');
     if(el)el.innerHTML=playlistMedia(l);
     autoAdvanceClip(l);
   }
 },duration);
}
function mediaMarkup(l){
 if(l.extra)return '<div class="video-box"><div class="video-placeholder"><h2>Independent capstone</h2><p>This lesson goes beyond the original video. Use the notes and coding lab below.</p></div></div>';
 if(l.clips?.length)return '<div id="playlist-media">'+playlistMedia(l)+'</div>';
 if(l.youtube)return youtubePlayer(l,l.title);
 return '<div class="video-box"><video id="player" controls playsinline preload="metadata" src="/api/courses/'+esc(course.id)+'/media/'+esc(l.video_id)+'"></video></div><div class="video-caption"><span>'+esc(l.video_name)+' · '+time(l.start)+' – '+time(l.end)+'</span>'+button('Seek to lesson start','seek','','secondary small-btn')+'</div><p class="footnote">If your browser cannot play the codec, convert the file to MP4 (H.264/AAC) and reimport.</p>';
}
function videoMinutes(l){return l.extra?0:l.video_seconds!==undefined?Math.ceil(l.video_seconds/60):l.end?Math.ceil((l.end-l.start)/60):Math.min(90,Math.floor(l.study_minutes/3))}
function checkLine(label,act,checked,extra=''){return '<label class="checkline"><input type="checkbox" data-act="'+act+'" '+extra+' '+(checked?'checked':'')+'><span>'+label+'</span></label>'}
function studySplit(l){const video=videoMinutes(l);let remaining=Math.max(20,l.study_minutes-video);let notes=Math.round(remaining*.13),quiz=Math.round(remaining*.13),practice=remaining-notes-quiz;return '<div class="study-split"><span>Video / reading <b>'+video+' min'+(!l.end&&!l.extra?' est.':'')+'</b></span><span>Notes <b>'+notes+' min</b></span><span>Coding & project <b>'+practice+' min</b></span><span>Quiz & review <b>'+quiz+' min</b></span></div>'}
function overview(l,p){l=l||{};const tldr=l.tldr||l.summary||'',kp=l.key_points||[],cm=l.common_mistakes||[];return '<div class="stack"><div class="highlight"><strong>TL;DR — </strong>'+esc(tldr)+'</div><div><h3>What you’ll learn</h3><p class="lesson-copy spaced" style="margin-top:8px">'+esc(l.summary||'')+'</p></div><div><h3>Learning objectives</h3><ul class="lesson-copy">'+(l.objectives||[]).map(o=>'<li>'+esc(o)+'</li>').join('')+'</ul></div><div><h3>Key points</h3><ul class="lesson-copy spaced">'+kp.map(o=>'<li>'+esc(o)+'</li>').join('')+'</ul></div><div class="info"><strong>Daily study plan</strong><br>Video: '+(l.extra?'independent reading':l.end||l.video_seconds!==undefined?videoMinutes(l)+' min':'finish assigned chapter')+' · Total budget: '+l.study_minutes+' min. Reserve time for coding, project work and review.'+studySplit(l)+'</div><div><h3>Common mistakes to avoid</h3><ul class="lesson-copy spaced">'+cm.map(o=>'<li>'+esc(o)+'</li>').join('')+'</ul></div><div><h3>Lesson notes</h3>'+l.notes.map(n=>n.includes('Starter reference')?'<pre class="code-block">'+esc(n)+'</pre>':'<p class="lesson-copy" style="margin-top:8px">'+esc(n)+'</p>').join('')+'</div>'+(l.doc?'<a href="'+esc(l.doc)+'" target="_blank" rel="noopener noreferrer"><svg class="ic"><use href="#i-external"/></svg> Read the official documentation</a>':'')+'<div>'+checkLine('I completed the assigned lesson','watch',p.watch)+'</div><div class="flex">'+button('Start practice lab','tab','data-tab="practice"','primary')+'</div></div>'}
function practice(l,p){return '<div class="stack"><div><h3>Practical problems</h3><p>Try each problem independently. Use your local IDE to run the code; this scratchpad saves your work but does not execute it.</p></div>'+l.exercises.map((x,i)=>'<div class="exercise"><div class="section-head"><h4>'+esc(x.title)+'</h4><span class="tag">'+(p.done_exercises||[]).includes(i).toString().replace('true','Done').replace('false','Lab')+'</span></div><p>'+esc(x.task)+'</p><details><summary>Show hint</summary><p>'+esc(x.hint)+'</p></details><p><strong>Acceptance criteria:</strong> '+esc(x.criteria)+'</p><textarea class="code" data-scratch="'+i+'" placeholder="Write your solution or implementation notes…" aria-label="Exercise '+(i+1)+' solution">'+esc(p.code?.[i]||'')+'</textarea>'+checkLine('I finished and tested this exercise','exercise',(p.done_exercises||[]).includes(i),'data-index="'+i+'"')+'</div>').join('')+'<div class="exercise"><h3>Today’s project milestone</h3><p>'+esc(l.project)+'</p><ul>'+l.criteria.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'+checkLine('Project milestone completed','project',p.project_done)+'</div>'+button('Take daily quiz','tab','data-tab="quiz"','primary')+'</div>'}
function quizMarkup(questions,p,weekly=false){questions=questions.map(q=>({timestamp:Number.isFinite(Number(q.timestamp))?Math.floor(Number(q.timestamp)):null,...q}));let answers=p.submitted?(p.answers||{}):(answerDrafts.get(draftKey(weekly?'week-'+quizReview.week:day))||p.answers||{}),count=Object.keys(answers).length,done=p.submitted,score=p.score;return '<div class="stack"><div class="section-head"><div><h3>'+(weekly?'Weekly knowledge check':'Daily knowledge check')+'</h3><p>'+questions.length+' questions · '+(weekly?'85':'80')+'% target</p></div><span class="tag" id="answer-count">'+count+'/'+questions.length+' answered</span></div>'+bar(questions.length?Math.round(count/questions.length*100):0)+(done?'<div class="score-card"><div><strong>'+score+'%</strong><div>'+(score>=(weekly?85:80)?'Target achieved!':'Review the explanations and try again.')+'</div></div>'+button('Retry quiz','retry','','secondary')+'</div>':'')+questions.map((q,i)=>{const wrong=done&&answers[i]!==q.answer;const replay=q.timestamp!==undefined&&q.timestamp!==null&&wrong?'<button class="secondary small-btn" data-act="replay-moment" data-seconds="'+q.timestamp+'">'+'<svg class="ic"><use href="#i-clock"/></svg> Replay moment ('+time(q.timestamp)+')</button>':'';return'<section class="quiz-question"><h4>'+(i+1)+'. '+esc(q.question)+'</h4><div class="options">'+q.options.map((o,j)=>'<label class="option '+(answers[i]===j?'selected ':'')+(done&&q.answer===j?'correct':done&&answers[i]===j&&q.answer!==j?'wrong':'')+'"><input type="radio" name="question-'+i+'" data-question="'+i+'" value="'+j+'" '+(answers[i]===j?'checked':'')+' '+(done?'disabled':'')+'><span>'+esc(o)+(done&&q.answer===j?' ✓':'')+'</span></label>').join('')+'</div>'+(done?'<div class="explanation"><strong>Explanation:</strong> '+esc(q.explanation)+'</div>'+replay:'')+'</section>'}).join('')+(!done?button('Submit quiz','submit-quiz','id="submit-quiz" '+(count<questions.length?'disabled':''),'primary full'):'')+'</div>'}
function notesPanel(p){const pinned=p.pinned_notes||[];const hasMedia=(course?.source==='youtube'||course?.source==='youtube_playlist')||lesson()?.clips?.length||lesson()?.youtube;return '<div class="flex spaced"><h3>Your notes</h3><a class="quiet small-btn" href="/api/courses/'+encodeURIComponent(course.id)+'/export?fmt=md" target="_blank" rel="noopener"><svg class="ic"><use href="#i-download"/></svg> Export markdown</a></div><p>Capture takeaways, mistakes, questions and snippets. Notes save automatically.</p><textarea id="lesson-notes" style="min-height:230px;margin-top:13px" placeholder="What did you learn today?">'+esc(p.note||'')+'</textarea><div class="footnote" id="save-state">Saved locally</div>'+button('Save notes','save-notes','','secondary spaced')+'<hr>'+'<div class="section-head"><h3>Pinned notes</h3><span class="footnote">'+(pinned.length?pinned.length+' pinned':'None yet')+'</span></div>'+(hasMedia?'<p class="footnote">Pin a note to the exact moment in the video and jump back to it anytime.</p>':'')+'<div id="pinned-list" class="pinned-list">'+(pinned.length?pinned.slice().sort((a,b)=>(a.timestamp||0)-(b.timestamp||0)).map((n,idx)=>'<div class="pinned-note"><button class="quiet small-btn pinned-seek" data-act="pin-seek" data-seconds="'+(n.timestamp||0)+'" aria-label="Jump to '+time(n.timestamp||0)+'"><svg class="ic"><use href="#i-clock"/></svg> '+time(n.timestamp||0)+'</button><p>'+esc(n.text)+'</p><button class="quiet small-btn pinned-remove" data-act="pin-remove" data-index="'+idx+'" aria-label="Remove pinned note"><svg class="ic"><use href="#i-x"/></svg></button></div>').join(''):'<p class="footnote">No pinned notes on this day yet.</p>')+'</div>'+((pinned.length||hasMedia)?'<div class="pinned-add spaced"><div class="form-grid"><div class="form-row"><label for="pin-time">Moment (seconds)</label><input id="pin-time" type="number" min="0" step="1" placeholder="'+time(lesson()?.start||0)+'"></div><div class="form-row"><label for="pin-text">Note</label><input id="pin-text" maxlength="2000" placeholder="What happened at this moment?"></div></div><button class="secondary small-btn" data-act="pin-add"><svg class="ic"><use href="#i-bookmark"/></svg> Pin note</button></div>':'')+'<div class="footnote" id="pin-status"></div>'}
let tutorHistory=[];
function tutorPanel(l){
 const msgs=tutorHistory.map(m=>'<div class="tutor-msg '+m.role+'"><span class="tutor-role">'+(m.role==='user'?'You':'Tutor')+'</span><p>'+esc(m.content)+'</p></div>').join('');
 return '<div class="tutor"><div class="tutor-head"><h3>AI tutor</h3><p>Ask about this lesson. Answers are grounded in the day’s content and use your configured AI provider.</p></div><div class="tutor-log" id="tutor-log">'+(msgs||'<p class="footnote">No questions yet. Try: “Explain the main idea”, “What should I practice first?”, or “Why does this matter?”</p>')+'</div><form id="tutor-form" class="tutor-form"><input id="tutor-input" type="text" required maxlength="500" placeholder="Ask a question about Day '+l.id+'…"><button type="submit" class="primary">Ask</button></form><p class="footnote" id="tutor-status"></p></div>'
}
let placementData=null;
function placementCard(c){
 if(!c.lessons?.length||c.status!=='ready')return '';
 if(c.placement_done){
  const m=c.placement_mastered||[];
  return '<div class="card" style="margin-bottom:18px"><div class="section-head"><h3>Placement test</h3><span class="tag">Done</span></div><p>Score: <strong>'+(c.placement_score??'—')+'%</strong>. '+(m.length?'You already knew '+m.length+' day(s) — they are pre-completed, so start at the next unmastered day.':'All sampled days are new — start from day 1.')+'</p><div class="flex spaced">'+button('Redo placement test','placement','','secondary')+'</div></div>'
 }
 return '<div class="card" style="margin-bottom:18px"><div class="section-head"><h3>Placement test</h3><span class="tag">Skip what you know</span></div><p>Answer a few questions to skip days you already know. It samples '+(Math.min(3,c.lessons.length))+' day(s) across the course.</p><div id="placement-body">'+button('Start placement test','placement-start','','primary')+'</div></div>'
}
async function renderPlacement(){
 const c=course,body=$('#placement-body');if(!body||!placementData)return;
 body.innerHTML='<div class="stack">'+placementData.questions.map(q=>'<section class="quiz-question"><h4>Day '+q.day+' · '+esc(q.question)+'</h4><div class="options">'+q.options.map((o,j)=>'<label class="option"><input type="radio" name="pl-'+q.day+'" data-pl="'+q.day+'" value="'+j+'"><span>'+esc(o)+'</span></label>').join('')+'</div></section>').join('')+'</div>'+button('Submit placement test','placement-submit','','primary spaced');
}
function studyTodayCard(c){
 const total=c.lessons.length,todo=c.lessons.filter(l=>!c.progress[String(l.id)]?.complete),today=todo.slice(0,3);
 if(!total)return '';
 if(!todo.length)return '<div class="card" style="margin-bottom:18px"><div class="section-head"><h3>Study today</h3><span class="tag">Complete</span></div><p>All '+total+' days are complete. Nicely done.</p></div>';
 const est=today.reduce((s,l)=>s+(l.study_minutes||0),0);
 return '<div class="card" style="margin-bottom:18px"><div class="section-head"><h3>Study today</h3><span class="tag">'+todo.length+' day'+(todo.length===1?'':'s')+' left</span></div><p>Estimated <strong>'+Math.round(est/60*10)/10+'h</strong> for the next '+today.length+' day(s).</p><div class="stack">'+today.map(l=>'<div class="schedule-row"><span class="mini-symbol"><svg class="ic"><use href="#i-play"/></svg></span><div><strong>Day '+l.id+' · '+esc(l.title)+'</strong></div>'+button('Start','open-day','data-id="'+esc(c.id)+'" data-day="'+l.id+'"','secondary small-btn')+'</div>').join('')+'</div></div>'
}
function studyTodayDashboard(c){
 if(!c||!c.lessons?.length||c.status!=='ready')return '';
 const today=c.today||[];
 if(!today.length)return '<section class="card spaced"><div class="section-head"><h2>Study today</h2><span class="tag">Complete</span></div><p>All days of “'+esc(c.title)+'” are done.</p></section>';
 return '<section class="card spaced"><div class="section-head"><h2>Study today</h2><span class="tag">'+esc(c.title)+'</span></div><div class="stack">'+today.map(l=>'<div class="schedule-row"><span class="mini-symbol"><svg class="ic"><use href="#i-play"/></svg></span><div><strong>Day '+l.id+'</strong><small>'+esc(l.title)+'</small></div>'+button('Start','open-day','data-id="'+esc(c.id)+'" data-day="'+l.id+'"','secondary small-btn')+'</div>').join('')+'</div></section>'
}
function renderLesson(){
 setBread('Course','courses');let c=course,l=lesson();
 const s=courseStats||{};
 const certBtn=s.certificate?'<a class="secondary small-btn" href="/api/courses/'+encodeURIComponent(c.id)+'/certificate?download=1" target="_blank" rel="noopener"><svg class="ic"><use href="#i-download"/></svg> Download certificate</a>':'';
 main.innerHTML='<div class="course-header"><div><a href="#courses"><svg class="ic"><use href="#i-chevron-left"/></svg> My courses</a><h1>'+esc(c.title)+'</h1><p>'+esc(c.provider_name|| (c.id==='fastapi-demo'?'Curated':'Ollama (local)'))+' · '+esc(c.model)+' · '+c.lessons.length+' lessons available</p></div><div class="flex">'+certBtn+button('Delete course','delete-course','','secondary small-btn danger')+'</div></div>'+statusBox(c)+placementCard(c)+studyTodayCard(c)+courseMomentumCard(s);
 if(!l){main.innerHTML+=c.status==='error'?empty('Course needs attention','Use the recovery options above to resume generation.'):c.status==='paused'?empty('Generation is paused','Continue whenever you are ready.'):c.status==='retry_wait'?empty('Waiting for AI availability','Your course will resume automatically at the scheduled retry.'):empty('Your lessons are being prepared','Once the first generated lesson is available, you can start studying.');return}
 const p=progressOf();
 if(quizReview){
  main.innerHTML+='<div class="lesson-layout"><article class="card lesson-main"><div class="lesson-title"><div><span class="tag">Assessment</span><h2>'+esc(quizReview.title)+'</h2><p>Review days '+quizReview.days.join(', ')+'</p></div></div><hr><div class="info">'+esc(quizReview.challenge)+'</div><div class="spaced">'+quizMarkup(quizReview.quiz,progressOf('week-'+quizReview.week),true)+'</div></article>'+renderOutline(c)+'</div>';return
 }
 main.innerHTML+='<div class="lesson-layout"><article class="card lesson-main"><div class="lesson-title"><div><span class="tag">Day '+day+'</span><h2>'+esc(l.title)+'</h2><div class="lesson-meta"><span><svg class="ic"><use href="#i-clock"/></svg> '+l.study_minutes+' min study</span><span>• '+l.exercises.length+' exercises</span><span>• '+l.quiz.length+' questions</span>'+(l.generated_by?'<span class="origin-label">· '+esc(l.generated_by.provider_name)+' / '+esc(l.generated_by.model)+'</span>':'')+'</div></div>'+'<button class="secondary small-btn" data-act="bookmark"><svg class="ic" data-bookmark-ic aria-hidden="true"><use href="#'+(p.bookmark?'i-bookmark-on':'i-bookmark')+'"/></svg> <span data-bookmark-label>'+(p.bookmark?'Saved':'Bookmark')+'</span></button></div>'+(tab==='overview'?mediaMarkup(l):'')+'<div class="tabs" role="tablist">'+[['overview','Lesson'],['practice','Practice lab'],['quiz','Quiz'],['notes','Notes'],['tutor','AI tutor']].map(([key,name])=>'<button class="tab '+(tab===key?'active':'')+'" data-act="tab" data-tab="'+key+'" role="tab" aria-selected="'+(tab===key)+'">'+name+'</button>').join('')+'</div><div class="tab-panel">'+(tab==='practice'?practice(l,p):tab==='quiz'?quizMarkup(l.quiz,p):tab==='notes'?notesPanel(p):tab==='tutor'?tutorPanel(l):overview(l,p))+'</div><div class="lesson-footer">'+button('<svg class="ic"><use href="#i-chevron-left"/></svg> Previous','prev',' '+(day<=1?'disabled':''),'secondary')+button(p.complete?'<svg class="ic"><use href="#i-check"/></svg> Completed — undo':'Mark day complete','complete','','secondary')+button('Next lesson <svg class="ic"><use href="#i-chevron-right"/></svg>','next',' '+(day>=c.lessons.length?'disabled':''),'primary')+(l.generated_by?'<span class="regen-area" title="Regenerate this day’s lesson content from the approved provider route">'+(c.ai_regenerating===l.id?'<span class="regen-status"><span class="spin"></span> Regenerating day '+l.id+'…</span>':button('<svg class="ic"><use href="#i-repeat"/></svg> Regenerate day','regen-day','data-day="'+l.id+'','quiet small-btn'))+'</span>':'')+'</div>'+'<div class="chapter-nav-footer">'+(l.clips?.length>1?'<button class="chapter-btn-prev" data-act="chapter-prev" aria-label="Previous chapter"'+(day<=1?' disabled':'')+'>'+'<svg class="ic"><use href="#i-chapter-prev"/></svg></button>':'')+'<span class="chapter-info-footer">Chapter '+(day)+' of '+(c.lessons.length)+'</span>'+(l.clips?.length>1?'<button class="chapter-btn-next" data-act="chapter-next" aria-label="Next chapter" '+(day>=c.lessons.length?'disabled':'')+'>'+'<svg class="ic"><use href="#i-chapter-next"/></svg></button>':'')+'</div></article>'+renderOutline(c)+'</div>';
 const player=$('#player');if(player){player.addEventListener('loadedmetadata',()=>{player.currentTime=Math.min(l.start||0,player.duration||l.start||0)});if(l.end)player.addEventListener('timeupdate',()=>{if(player.currentTime>=l.end){player.pause();player.currentTime=l.end}})}
 if(l.clips?.length){autoAdvanceClip(l)}
}
async function showCourse(id,d,t){course=await api('/api/courses/'+encodeURIComponent(id));courseStats=await api('/api/courses/'+encodeURIComponent(id)+'/stats').catch(()=>null);day=Math.min(Math.max(Number(d)||nextDay(course),1),Math.max(course.lessons.length,1));tab=['overview','practice','quiz','notes'].includes(t)?t:'overview';quizReview=null;renderLesson()}
async function allDetails(){return Promise.all(list.filter(c=>c.generated).map(c=>api('/api/courses/'+encodeURIComponent(c.id))))}
async function renderCollection(type,token,courseId){
 setBread(({practice:'Practice lab',assessments:'Assessments',bookmarks:'Bookmarks',notes:'My notes'})[type],type);
 main.innerHTML='<div class="loading">Loading study material…</div>';
 let courses=await allDetails();if(token!==loadToken)return;
 if(courseId)courses=courses.filter(c=>c.id===courseId);
 const title={practice:'Practice lab',assessments:'Assessments',bookmarks:'Bookmarks',notes:'My notes'}[type],desc={practice:'Continue practical coding problems and project milestones.',assessments:'Take daily quizzes and mixed weekly reviews.',bookmarks:'Return to your saved lessons.',notes:'All your saved learning notes, grouped by course.'}[type];
 const coursePicker='<div class="form-row" style="max-width:360px;margin-bottom:12px"><label for="collection-course">Filter by course</label><select id="collection-course" data-act="collection-course">'+list.map(c=>'<option value="'+esc(c.id)+'" '+(courseId===c.id?'selected':'')+'>'+esc(c.title)+'</option>').join('')+'<option value="" '+(courseId?'':'selected')+'>All courses</option></select></div>';
 let rows=[];
 for(const c of courses){
  if(type==='assessments'){
   for(let i=0;i<c.lessons.length;i+=7){let week=Math.floor(i/7)+1,p=c.progress['week-'+week];if(c.lessons.length-i>=7||c.status==='ready')rows.push('<div class="mini-course"><div class="mini-symbol"><svg class="ic"><use href="#i-check-circle"/></svg></div><div class="mini-text"><strong>'+esc(c.title)+' · Week '+week+' review</strong><small>Mixed review · '+(p?.submitted?'Score '+p.score+'%':'Not started')+'</small></div>'+button('Start review','open-review','data-id="'+esc(c.id)+'" data-week="'+week+'"','secondary small-btn')+'</div>')}
  }
  for(const l of c.lessons){let p=c.progress[l.id]||{};if(type==='bookmarks'&&!p.bookmark||type==='notes'&&!p.note||type==='practice'&&p.project_done&&p.done_exercises?.length===l.exercises.length)continue;let tab=type==='assessments'?'quiz':type==='notes'?'notes':type==='practice'?'practice':'overview';rows.push('<div class="mini-course"><div class="mini-symbol">'+(type==='notes'?'<svg class="ic"><use href="#i-note"/></svg>':type==='practice'?'<svg class="ic"><use href="#i-code"/></svg>':type==='bookmarks'?'<svg class="ic"><use href="#i-bookmark"/></svg>':'<svg class="ic"><use href="#i-check-circle"/></svg>')+'</div><div class="mini-text"><strong>Day '+l.id+' · '+esc(l.title)+'</strong><small>'+esc(c.title)+(type==='assessments'?' · '+(p.submitted?'Score '+p.score+'%':'Quiz ready'):type==='practice'?' · '+(p.done_exercises?.length||0)+'/'+l.exercises.length+' exercises':'')+'</small>'+(type==='notes'?'<p class="note-preview">'+esc(p.note)+'</p>':'')+'</div>'+button(type==='practice'?'Practice':type==='assessments'?'Quiz':'Open','open-day','data-id="'+esc(c.id)+'" data-day="'+l.id+'" data-tab="'+tab+'"','secondary small-btn')+'</div>')}
 }
 main.innerHTML=heading(title,desc)+coursePicker+'<div class="course-list">'+(rows.length?rows.join(''):empty('Nothing here yet','Start a course and your study activity will appear here.',button('My courses','courses','','primary')))+'</div>';
}
function renderReminders(){setBread('Reminders','reminders');const p=prefs||{enabled:false,learn:'09:00',practice:'19:00',native:false};main.innerHTML=heading('Learning reminders','Create a study routine for both your daily lesson and coding practice.')+'<div class="import-layout"><form id="reminder-form" class="card"><h2>Daily schedule</h2><div class="spaced">'+checkLine('Enable daily reminders','noop',p.enabled,'id="r-enabled"')+'</div><hr><div class="form-row"><label for="r-learn">Video & lesson reminder</label><input id="r-learn" type="time" required value="'+esc(p.learn)+'"></div><div class="form-row"><label for="r-practice">Practice & quiz reminder</label><input id="r-practice" type="time" required value="'+esc(p.practice)+'"></div>'+checkLine('Send desktop notifications (macOS/Linux)','noop',p.native,'id="r-native"')+'<p class="footnote">Uses your computer’s local time. Enable notifications in system settings if prompted. The local server must remain running.</p><button type="submit" class="primary full spaced">Save reminders</button><a class="secondary full spaced" href="/api/reminders/calendar"><svg class="ic"><use href="#i-calendar"/></svg> Download calendar reminders (.ics)</a><p class="footnote">Calendar import creates two recurring events with alerts. They can remind you even if Learnforge is closed, depending on your calendar settings.</p></form><aside class="card"><h2>Your routine</h2>'+todayStrip()+'<div class="schedule-row"><span class="mini-symbol"><svg class="ic"><use href="#i-play"/></svg></span><div><strong>Watch and learn</strong><small>Lesson, notes and objectives</small></div><span class="time">'+esc(p.learn)+'</span></div><div class="schedule-row"><span class="mini-symbol"><svg class="ic"><use href="#i-check"/></svg></span><div><strong>Practice and recall</strong><small>Coding exercise, quiz, project</small></div><span class="time">'+esc(p.practice)+'</span></div><hr><p>In-app reminders surface on the day they are due. If the server is started after the scheduled time, a catch-up reminder is shown.</p></aside></div>'}
function skeleton(n=3){return '<div class="loading"><div class="skeleton" style="height:24px"></div><div class="skeleton" style="height:16px"></div><div class="skeleton" style="height:14px;width:70%"></div><div class="skeleton" style="height:12px;width:45%"></div><div class="skeleton" style="height:10px"></div></div>'}
let libraryQuery='';
function libraryFilters(courses){
 const sources=[...new Set(courses.map(c=>c.source).filter(Boolean))];
 const hasFilter=libraryQuery.trim();
 return courses.filter(c=>{
  const q=libraryQuery.trim().toLowerCase();
  if(q&&!((c.title||'').toLowerCase().includes(q)||(c.model||'').toLowerCase().includes(q)||(c.source||'').toLowerCase().includes(q)))return false;
  return true;
 }).map(c=>{
  const inList=list.some(x=>x.id===c.id);
  return '<div class="mini-course"><div class="mini-symbol"><svg class="ic"><use href="#'+(c.source==='upload'?'i-upload':c.source&&c.source.startsWith('youtube')?'i-video':'i-library')+'"/></svg></div><div class="mini-text"><strong>'+esc(c.title||'Untitled')+'</strong><small>'+esc(c.source||'course')+' · '+(c.model||'local model')+' · '+c.total_days+' day'+(c.total_days===1?'':'s')+'</small></div><div class="flex" style="margin-left:auto;flex-wrap:wrap;gap:6px"><span class="tag '+(inList?'':'pending')+'">'+(inList?'In your library':'Ready to join')+'</span>'+(inList?'':button('Clone to library','clone-course','data-id="'+esc(c.id)+'"'))+'</div></div>';
 }).join('');
}
async function renderLibrary(token){
 setBread('Library','library');main.innerHTML='<div class="loading">Loading course library…</div>';let courses;
 try{courses=await api('/api/courses/public')}catch(e){if(token===loadToken)main.innerHTML=empty('Could not load library',esc(e.message),button('Back to dashboard','dashboard','','primary'));return}
 if(token!==loadToken)return;
 main.innerHTML=heading('Course library','Browse ready courses. Clone one to copy it into your local library with a fresh provider.')+
 '<div class="form-row" style="max-width:360px;margin-bottom:16px"><input id="library-search" placeholder="Search courses, models or sources…" value="'+esc(libraryQuery)+'" aria-label="Search courses"></div>'+
 '<div class="course-list" id="library-results">'+(courses.length?libraryFilters(courses):empty('No ready courses yet','Finish generating a course to see it here. Import one to begin.',button('New course','import','','primary')))+'</div>';
 const search=$('#library-search');if(search)search.addEventListener('input',()=>{libraryQuery=search.value;$('#library-results').innerHTML=libraryFilters(courses)})
}
async function navigate(){
 const token=++loadToken;route=location.hash.slice(1)||'dashboard';
 const loading=route.startsWith('course/')||route.startsWith('import')||route.startsWith('providers')||route.startsWith('failover')||['dashboard','courses','practice','assessments','bookmarks','notes','reminders','library'].includes(route);
 if(loading)main.innerHTML=skeleton();
 try{
  await refresh();if(token!==loadToken)return;
  const parts=route.split('/');
  if(parts[0]==='course'){
   if(parts[2]==='review'){await showCourse(parts[1]);if(token!==loadToken)return;await showReview(Number(parts[3]));}
   else {await loadProviders();if(token!==loadToken)return;await showCourse(parts[1],parts[2],parts[3]);}
  }else if(parts[0]==='courses'){courseView=parts[1]==='progress'?'progress':parts[1]==='all'?'all':'ready';renderCourses();
  }else if(parts[0]==='inprogress'){courseView='progress';renderCourses();
  }else if(parts[0]==='import'){renderImport();
  }else if(parts[0]==='providers'){await loadProviders();if(token!==loadToken)return;renderProviders();
  }else if(parts[0]==='failover'){await loadProviders();if(token!==loadToken)return;ensureFallbackDraft();renderFailover();
  }else if(parts[0]==='reminders'){renderReminders();
  }else if(parts[0]==='library'){await renderLibrary(token);return}
  else if(["practice","assessments","notes","bookmarks"].includes(route.split("?")[0])){
   const cid=new URLSearchParams(route.split("?")[1]||"").get("course");
   await renderCollection(route.split("?")[0],token,cid);
  }else dashboard();
 }catch(e){if(token===loadToken)main.innerHTML=empty('Could not load page',esc(e.message),button('Back to dashboard','dashboard','','primary'))}
}
async function savePatch(values,id=day,cid=course.id){
 const state=await api('/api/courses/'+encodeURIComponent(cid)+'/progress/'+encodeURIComponent(id),{method:'PATCH',body:JSON.stringify(values)});
 if(course?.id===cid)course.progress[String(id)]=state;return state
}
async function showReview(week){const data=await api('/api/courses/'+encodeURIComponent(course.id)+'/assessment/'+week);quizReview={...data,week};renderLesson()}
function quizContext(){return quizReview?{key:'week-'+quizReview.week,questions:quizReview.quiz}:{key:day,questions:lesson().quiz}}
function providerById(id){return providers.find(p=>p.id===id)||providers[0]}
function providerOptions(id){return providers.map(p=>'<option value="'+esc(p.id)+'" '+(p.id===id?'selected':'')+'>'+esc(p.name)+(p.remote?' · gateway/API':' · local')+'</option>').join('')}
function pickerIds(scope){return scope==='import'?{provider:'provider-select',model:'model-select',options:'model-options',consent:'provider-consent',sharing:'provider-sharing',help:'model-help'}:{provider:'resume-provider',model:'resume-model',options:'resume-model-options',consent:'resume-consent',sharing:'resume-sharing',help:'resume-model-help'}}
function modelOptions(id){return (providerStates.get(id)?.models||[]).map(m=>'<option value="'+esc(m)+'"></option>').join('')}
function recoveryControls(scope){
 const p=failoverPolicy,enabled=p.recovery_enabled_by_default!==false;
 return '<div class="recovery-controls"><label class="checkline"><input id="'+scope+'-recovery" name="auto_recovery" type="checkbox" value="true" '+(enabled?'checked':'')+'><span>Automatically retry outages and resume after server restart</span></label><p class="footnote">If all approved models are unavailable, retry in the background with backoff until one recovers. Retry-After is respected. Permanent configuration or source errors still need attention.</p></div>';
}
function failoverControls(scope){
 const prefix=scope+'-failover',p=failoverPolicy,enabled=p.enabled_by_default,remote=(p.remote_targets||[]).length>0;
 const targets=(p.targets||[]).map(t=>esc(providerById(t.provider_id).name)+' / '+esc(t.model));
 return '<div class="failover-controls"><div class="flex" style="justify-content:space-between"><label class="checkline"><input type="checkbox" name="auto_failover" value="true" id="'+prefix+'" '+(enabled?'checked':'')+'> <span>Automatically switch AI provider/model on failure</span></label><a href="#failover">Configure fallback order</a></div><input type="hidden" name="failover_revision" id="'+prefix+'-revision" value="'+esc(p.revision||'')+'"><div id="'+prefix+'-details" '+(enabled?'':'hidden')+'><p class="footnote">'+(targets.length?'After your primary: '+targets.join(' → ')+'. ':'No extra provider/models configured. ')+(p.discover_local?'Discover other installed local Ollama models. ':'')+(p.retry_rounds?p.retry_rounds+' short retry round'+(p.retry_rounds===1?'':'s')+' if durable recovery is off.':'No cooldown retries.')+'</p><div class="info provider-sharing" id="'+prefix+'-sharing" '+(remote?'':'hidden')+'><label class="checkline"><input type="checkbox" name="fallback_consent" value="true" id="'+prefix+'-consent" '+(enabled&&remote?'required':'disabled')+'><span>Allow all listed gateway/cloud fallback models to receive transcript text and prior lesson context, including potential API charges: '+(p.remote_targets||[]).map(x=>esc(x.provider_name)+' / '+esc(x.model)).join(', ')+'.</span></label></div></div></div>';
}
function toggleFailover(scope){
 const pre=scope+'-failover',enabled=$('#'+pre).checked,remote=!!failoverPolicy.remote_targets?.length;
 $('#'+pre+'-details').hidden=!enabled;const c=$('#'+pre+'-consent');c.required=enabled&&remote;c.disabled=!enabled||!remote;if(!enabled)c.checked=false;
}
function failoverHistory(c){
 const entries=c.ai_events||[],active=c.ai_active;
 if(!c.failover&&!entries.length)return '';
 const labels={attempt:'Attempt',switch:'Switch',retry:'Retry',failed:'Failed',success:'Success',waiting:'Cooldown'};
 return '<div class="failover-history"><div class="section-head"><h3>'+(c.failover?'Automatic AI switching':'AI generation activity')+'</h3><span class="tag">'+(c.failover?'Enabled':'History')+'</span></div>'+(active?'<p><strong>Current / last model:</strong> '+esc(active.provider_name)+' · '+esc(active.model)+'</p>':'<p>Waiting for the first model attempt.</p>')+(entries.length?'<details open><summary>Recent generation activity ('+entries.length+')</summary><div class="event-list">'+entries.slice(-12).reverse().map(x=>'<div class="event-row"><span class="tag '+(x.event==='failed'?'error':x.event==='waiting'?'pending':'')+'">'+esc(labels[x.event]||x.event)+'</span><div><strong>Day '+x.day+' · '+esc(x.provider_name)+' / '+esc(x.model)+'</strong><small>'+esc(x.message)+'</small></div></div>').join('')+'</div></details>':'')+'<p class="footnote">Successful replacement models stay active. Completed days are not regenerated.</p></div>';
}
function renderFailover(){
 setBread('Auto failover','failover');const d=fallbackDraft;
 main.innerHTML=heading('Automatic AI failover','Keep course generation moving when a model fails, runs out of quota or goes offline.')+
 '<div class="import-layout"><form id="failover-form" class="card"><h2>Fallback policy</h2><div class="stack spaced"><label class="checkline"><input type="checkbox" id="fo-default" '+(d.enabled_by_default?'checked':'')+'> Enable automatic switching by default for new courses</label><label class="checkline"><input type="checkbox" id="fo-local" '+(d.discover_local?'checked':'')+'> Discover other installed models on configured local Ollama hosts</label></div><hr><div class="section-head"><h2>Fallback order</h2><button type="button" class="secondary small-btn" data-act="fo-add" '+(d.targets.length>=12?'disabled':'')+'><svg class="ic"><use href="#i-plus"/></svg> Add model</button></div><p class="footnote">The course’s selected model is tried first. Listed pairs are tried in this order; duplicate pairs are skipped. Local discovery runs after configured fallbacks.</p><div id="fo-targets" class="stack spaced">'+(d.targets.length?d.targets.map((t,i)=>'<div class="provider-card"><div class="section-head"><strong>Fallback '+(i+1)+'</strong><div class="flex"><button type="button" class="quiet small-btn" data-act="fo-up" data-index="'+i+'" '+(i===0?'disabled':'')+'><svg class="ic"><use href="#i-chevron-up"/></svg></button><button type="button" class="quiet small-btn" data-act="fo-down" data-index="'+i+'" '+(i===d.targets.length-1?'disabled':'')+'><svg class="ic"><use href="#i-chevron-down"/></svg></button><button type="button" class="quiet small-btn danger" data-act="fo-remove" data-index="'+i+'">Remove</button></div></div><div class="form-grid"><div class="form-row"><label for="fo-provider-'+i+'">Provider</label><select id="fo-provider-'+i+'" data-fo-provider="'+i+'">'+providerOptions(t.provider_id)+'</select></div><div class="form-row"><label for="fo-model-'+i+'">Exact model ID</label><input id="fo-model-'+i+'" data-fo-model="'+i+'" required maxlength="120" list="fo-options-'+i+'" value="'+esc(t.model)+'" placeholder="e.g. qwen3:8b"><datalist id="fo-options-'+i+'">'+modelOptions(t.provider_id)+'</datalist></div></div><button type="button" class="secondary small-btn" data-act="fo-models" data-index="'+i+'">Load model list</button><p class="footnote" id="fo-status-'+i+'">'+esc(providerStates.get(t.provider_id)?.message||'Enter a known model ID or load the model list.')+'</p></div>').join(''):empty('No explicit fallbacks','Add other models from FreeLLMAPI, Ollama or any configured provider. Local model discovery can still provide a backup.'))+'</div><hr><h2>Retry policy</h2><div class="form-grid spaced"><div class="form-row"><label for="fo-rounds">Short retry rounds per lesson</label><input type="number" id="fo-rounds" required min="0" max="5" value="'+d.retry_rounds+'"><small>Additional attempts per temporarily failed model.</small></div><div class="form-row"><label for="fo-delay">Cooldown (seconds)</label><input type="number" id="fo-delay" required min="5" max="600" value="'+d.retry_delay_seconds+'"><small>Used for short retries when durable recovery is off.</small></div></div><hr><h2>Automatic recovery</h2><label class="checkline spaced"><input id="fo-recovery" type="checkbox" '+(d.recovery_enabled_by_default!==false?'checked':'')+'> Retry outages automatically and recover interrupted jobs on server restart</label><div class="form-grid spaced"><div class="form-row"><label for="fo-recovery-initial">Initial backoff (seconds)</label><input id="fo-recovery-initial" type="number" required min="5" max="3600" value="'+(d.recovery_initial_delay_seconds??60)+'"><small>Delay before a new recovery attempt.</small></div><div class="form-row"><label for="fo-recovery-max">Maximum backoff (seconds)</label><input id="fo-recovery-max" type="number" required min="5" max="86400" value="'+(d.recovery_max_delay_seconds??3600)+'"><small>Backoff doubles up to this cap; longer provider Retry-After is still respected.</small></div></div><p class="footnote">Transient failures retry without an overall attempt limit, unless you pause the course. A permanent configuration or caption error stops for attention. Each recovery attempt releases the worker while waiting.</p><button type="submit" class="primary full spaced">Save fallback policy</button></form><aside class="card"><h2>How switching works</h2><div class="steps spaced">'+[['Choose your primary','Select a provider and model when importing a course.'],['Automatically fall back','On 429, 403, missing model, invalid JSON, timeout, or server error, try the next approved model.'],['Stay on the working model','Once a model succeeds, it generates the following days. Previously saved lessons stay intact.'],['Wait and recover','If all available models hit temporary limits, the durable queue waits and retries. Restarted servers recover saved jobs automatically. Permanent errors require attention.']].map((s,i)=>'<div class="step"><span class="num">'+(i+1)+'</span><div><h4>'+s[0]+'</h4><p>'+s[1]+'</p></div></div>').join('')+'</div><hr><div class="info">Only listed gateway/cloud models can receive transcripts as fallback, and only after you approve the displayed plan when starting or resuming a course. Cloud model fees and quotas may apply.</div><p class="footnote">Settings apply to new or explicitly resumed jobs. Running jobs use their approved snapshot. <a href="#providers">Manage providers</a>.</p></aside></div>';
}
function syncFailoverDraft(){
 if(!fallbackDraft)return;
 fallbackDraft.enabled_by_default=$('#fo-default').checked;
 fallbackDraft.discover_local=$('#fo-local').checked;
 fallbackDraft.retry_rounds=Number($('#fo-rounds').value);fallbackDraft.retry_delay_seconds=Number($('#fo-delay').value);fallbackDraft.recovery_enabled_by_default=$('#fo-recovery').checked;fallbackDraft.recovery_initial_delay_seconds=Number($('#fo-recovery-initial').value);fallbackDraft.recovery_max_delay_seconds=Number($('#fo-recovery-max').value);
 fallbackDraft.targets.forEach((t,i)=>{t.provider_id=$('#fo-provider-'+i).value;t.model=$('#fo-model-'+i).value.trim();});
}
function providerPicker(scope,id,model){
 const p=providerById(id),k=pickerIds(scope),state=providerStates.get(p.id);
 return '<div class="form-grid provider-picker"><div class="form-row"><label for="'+k.provider+'">AI provider</label><select id="'+k.provider+'" name="provider_id">'+providerOptions(p.id)+'</select></div><div class="form-row"><label for="'+k.model+'">Model ID</label><input id="'+k.model+'" name="model" list="'+k.options+'" required maxlength="120" value="'+esc(model||'')+'" placeholder="Select or enter model ID" autocomplete="off"><datalist id="'+k.options+'">'+modelOptions(p.id)+'</datalist></div></div><div class="flex"><button type="button" class="secondary small-btn" data-act="refresh-models" data-scope="'+scope+'">Refresh models</button><a href="#providers">Provider settings</a></div><p class="status-line" id="'+k.help+'">'+esc(state?.message||'Refresh to discover available models, or enter an exact model ID.')+'</p><div class="info provider-sharing" id="'+k.sharing+'" '+(p.remote?'':'hidden')+'><label class="checkline"><input type="checkbox" id="'+k.consent+'" name="provider_consent" value="true" '+(p.remote?'required':'disabled')+'><span>Allow this provider to receive transcript text and prior lesson context. Gateway models may use cloud services and quotas. Video/audio files are not sent.</span></label></div>'+failoverControls(scope)+recoveryControls(scope);
}
async function loadProviders(){
 const [data,policy]=await Promise.all([api('/api/providers'),api('/api/failover')]);providers=data.providers;presets=data.presets;failoverPolicy=policy;ensureFallbackDraft();
 let saved=localStorage.getItem('lf-provider');selectedProvider=providers.some(p=>p.id===saved)?saved:'ollama';
}
function ensureFallbackDraft(){if(!fallbackDraft)fallbackDraft=JSON.parse(JSON.stringify(failoverPolicy||{targets:[],remote_targets:[]}));fallbackDraft.targets=fallbackDraft.targets||[];fallbackDraft.remote_targets=fallbackDraft.remote_targets||[]}
function updateConsent(scope){
 const k=pickerIds(scope),p=providerById($('#'+k.provider).value);
 const check=$('#'+k.consent);check.checked=false;check.required=p.remote;check.disabled=!p.remote;$('#'+k.sharing).hidden=!p.remote;
}
async function refreshModels(scope='import'){
 const k=pickerIds(scope),select=$('#'+k.provider);
 const active=scope==='resume'?route.startsWith('course/'):route==='import';
 const id=active&&select?select.value||selectedProvider:selectedProvider,req=++modelRequest;
 const p=providerById(id);
 const state=await api('/api/providers/'+encodeURIComponent(p.id)+'/models');providerStates.set(p.id,state);
 if(req!==modelRequest)return state;
 if(scope==='import'){modelState=state;const el=$('#connection');el.classList.toggle('off',!state.connected);el.innerHTML='<i></i> '+esc(p.name)+(state.connected?' connected':' · check AI');}
 const stillActive=scope==='resume'?route.startsWith('course/'):route==='import';
 if(active&&stillActive&&$('#'+k.provider)?.value===p.id){$('#'+k.options).innerHTML=modelOptions(p.id);$('#'+k.help).textContent=state.message;const model=$('#'+k.model);if(!model.value&&state.models.length===1)model.value=state.models[0];}
 return state;
}
function presetOptions(kind){return presets.map(p=>'<option value="'+esc(p.kind)+'" '+(p.kind===kind?'selected':'')+'>'+esc(p.name)+'</option>').join('')}
function renderProviders(editId=null){
 setBread('AI providers','providers');editingProvider=editId?providers.find(p=>p.id===editId):null;const p=editingProvider||{kind:'freellm',name:'FreeLLMAPI',base_url:'http://127.0.0.1:31415/v1'};
 main.innerHTML=heading('AI providers','Connect local models, FreeLLMAPI or cloud APIs. Choose a provider and model for each course.','<a class="secondary" href="#failover">Configure automatic failover</a>')+
 '<div class="import-layout"><section class="card"><div class="section-head"><h2>Configured providers</h2>'+button('<svg class="ic"><use href="#i-plus"/></svg> Add provider','provider-new','','secondary small-btn')+'</div><div class="stack">'+providers.map(x=>'<article class="provider-card"><div class="section-head"><h3>'+esc(x.name)+'</h3><span class="tag '+(x.remote?'pending':'')+'">'+(x.remote?'Gateway / API':'Local Ollama')+'</span></div><p class="provider-url">'+esc(x.base_url)+'</p><p class="footnote">'+(x.has_key?'API key saved':'No API key')+(x.builtin?' · Built-in default':'')+'</p><div class="flex spaced">'+button('Test / list models','provider-test','data-id="'+esc(x.id)+'"','secondary small-btn')+(!x.builtin?button('Edit','provider-edit','data-id="'+esc(x.id)+'"','quiet small-btn')+button('Remove','provider-delete','data-id="'+esc(x.id)+'"','quiet small-btn danger'):'')+'</div><div class="status-line" id="provider-result-'+esc(x.id)+'">'+(providerStates.has(x.id)?esc(providerStates.get(x.id).message)+'<div class="provider-models">'+providerStates.get(x.id).models.slice(0,30).map(m=>'<span class="tag">'+esc(m)+'</span>').join('')+'</div>':'')+'</div></article>').join('')+'</div></section>'+
 '<form class="card" id="provider-form"><h2>'+(editingProvider?'Edit provider':'Add provider')+'</h2><div class="form-row spaced"><label for="provider-kind">Provider type</label><select id="provider-kind" required>'+presetOptions(p.kind)+'</select></div><div class="form-row"><label for="provider-name">Display name</label><input id="provider-name" required maxlength="80" value="'+esc(p.name)+'"></div><div class="form-row"><label for="provider-url">Base API URL</label><input id="provider-url" type="url" required value="'+esc(p.base_url)+'"><small>Native Ollama: no /v1 suffix. Compatible APIs: include the correct /v1 or equivalent base path.</small></div><div class="form-row"><label for="provider-key">API key '+(p.has_key?'(saved)':'(if required)')+'</label><input id="provider-key" type="password" autocomplete="new-password" placeholder="'+(p.has_key?'Leave blank to keep key (same endpoint)':'Enter your provider API key')+'">'+(p.has_key?'<label class="checkline"><input id="provider-clear-key" type="checkbox"> Clear saved key</label>':'')+'<small>Keys are saved in your local SQLite database and are not returned to the browser. Changing the endpoint clears the old key unless a new key is entered. Protect the data folder.</small></div><div class="info" id="provider-privacy">'+(p.kind==='ollama'?'Native Ollama must use a local or private-network endpoint.':'This API may forward text to cloud services. Learnforge asks before sharing course transcripts.')+'</div><button type="submit" class="primary full spaced">'+(editingProvider?'Save changes':'Save provider')+'</button><p class="footnote">Free/local models can still have limits. Cloud requests may incur fees. A successful test confirms model-list access, not inference or quiz quality.</p></form></div>';
}
function chooseProviderPreset(){
 const p=presets.find(x=>x.kind===$('#provider-kind').value);if(!p)return;
 $('#provider-name').value=p.name;$('#provider-url').value=p.base_url;
 $('#provider-privacy').textContent=p.kind==='ollama'?'Native Ollama must use a local or private-network endpoint.':'This API may forward text to cloud services. Learnforge asks before sharing course transcripts.';
}
function reportError(e){toast(e.message||String(e))}
let pendingSaves=Promise.resolve();
function queueSave(values,id=day,cid=course.id){pendingSaves=pendingSaves.catch(()=>{}).then(()=>savePatch(values,id,cid));return pendingSaves}
async function flushNotes(){if(saveTimer){clearTimeout(saveTimer);saveTimer=null;const el=$('#lesson-notes');if(el&&course)await queueSave({note:el.value});}await pendingSaves.catch(()=>{})}
async function refreshCourseStats(){if(course)courseStats=await api('/api/courses/'+encodeURIComponent(course.id)+'/stats').catch(()=>null)}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-act]');if(!b||b.matches('input')||b.disabled)return;const a=b.dataset.act;
 try{
 if(a==='theme'){const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=theme;localStorage.setItem('lf-theme',theme);return}
 if(a==='menu'){$('#sidebar').classList.toggle('open');return}
 if(a==='course-view'){courseView=b.dataset.view;renderCourses();return}
 if(a==='collection-course'){const cid=b.value;const route=location.hash.slice(1).split('?')[0];location.hash=route+(cid?'?course='+encodeURIComponent(cid):'');return}
 if(['import','reminders','courses','dashboard'].includes(a)){await flushNotes();go(a);return} if(a==='open'){await flushNotes();openCourse(b.dataset.id);return}
 if(a==='open-day'){openCourse(b.dataset.id,b.dataset.day,b.dataset.tab);return}
 if(a==='open-review'){go('course/'+b.dataset.id+'/review/'+b.dataset.week);return}
 if(a==='refresh-models'){const r=await refreshModels(b.dataset.scope||'import');toast(r.connected?'Model list refreshed':r.message);return}
 if(['fo-add','fo-up','fo-down','fo-remove'].includes(a)){syncFailoverDraft();const i=Number(b.dataset.index),targets=fallbackDraft.targets;if(a==='fo-add'&&targets.length<12)targets.push({provider_id:selectedProvider,model:''});else if(a==='fo-remove')targets.splice(i,1);else if(a==='fo-up'&&i>0)[targets[i-1],targets[i]]=[targets[i],targets[i-1]];else if(a==='fo-down'&&i<targets.length-1)[targets[i+1],targets[i]]=[targets[i],targets[i+1]];renderFailover();return}
 if(a==='fo-models'){syncFailoverDraft();const i=Number(b.dataset.index),id=fallbackDraft.targets[i].provider_id;b.disabled=true;try{const result=await api('/api/providers/'+encodeURIComponent(id)+'/models');providerStates.set(id,result);if($('#fo-provider-'+i)?.value===id){$('#fo-options-'+i).innerHTML=modelOptions(id);$('#fo-status-'+i).textContent=result.message;if(!$('#fo-model-'+i).value&&result.models.length===1)$('#fo-model-'+i).value=result.models[0];}}finally{b.disabled=false}return}
 if(a==='provider-new'){renderProviders();return}
 if(a==='provider-edit'){renderProviders(b.dataset.id);return}
 if(a==='provider-test'){b.disabled=true;try{const p=providerById(b.dataset.id),r=await api('/api/providers/'+encodeURIComponent(p.id)+'/models');providerStates.set(p.id,r);const el=$('#provider-result-'+p.id);if(el)el.innerHTML=esc(r.message)+'<div class="provider-models">'+r.models.slice(0,30).map(m=>'<span class="tag">'+esc(m)+'</span>').join('')+'</div>';toast(r.connected?'Model list retrieved':r.message)}finally{b.disabled=false}return}
 if(a==='provider-delete'){if(!confirm('Remove this provider and its saved API key?'))return;await api('/api/providers/'+encodeURIComponent(b.dataset.id),{method:'DELETE'});providerStates.delete(b.dataset.id);await loadProviders();renderProviders();toast('Provider removed');return}
 if(!course)return;
 if(a==='day'||a==='prev'||a==='next'||a==='tab'||a==='review'||a==='chapter-prev'||a==='chapter-next'){await flushNotes();if(a==='review')go('course/'+course.id+'/review/'+b.dataset.week);else if(a==='tab')openCourse(course.id,day,b.dataset.tab);else if(a==='chapter-prev'){openCourse(course.id,Math.max(1,day-1),'overview');return}else if(a==='chapter-next'){openCourse(course.id,Math.min(c.lessons.length,day+1),'overview');return}else openCourse(course.id,a==='day'?Number(b.dataset.day):a==='prev'?day-1:day+1,'overview');return}
 if(a==='select-clip'){clipChoices.set(course.id+':'+lesson().id,Number(b.dataset.index));$('#playlist-media').innerHTML=playlistMedia(lesson());return}
 if(a==='playlist-skip'){if(!confirm('Skip this blocked video? It will not be included in generated lessons.'))return;await api('/api/courses/'+course.id+'/playlist-skip',{method:'POST',body:JSON.stringify({video_id:b.dataset.video})});await showCourse(course.id,day,tab);toast('Video skipped. Import resumed.');return}
 if(a==='seek'){let p=$('#player');if(p)p.currentTime=lesson().start||0;return}
 if(a==='yt-play'){const f=$('#yt-player-iframe');if(f)f.contentWindow.postMessage(JSON.stringify({event:'command',func:'playVideo',args:[]}),'*');b.hidden=true;const p=document.querySelector('[data-act="yt-pause"]');if(p)p.hidden=false;return}
 if(a==='yt-pause'){const f=$('#yt-player-iframe');if(f)f.contentWindow.postMessage(JSON.stringify({event:'command',func:'pauseVideo',args:[]}),'*');b.hidden=true;const p=document.querySelector('[data-act="yt-play"]');if(p)p.hidden=false;return}
 if(a==='yt-back10'){const f=$('#yt-player-iframe');if(f)f.contentWindow.postMessage(JSON.stringify({event:'command',func:'seekTo',args:[Math.max(0,0-10),true]}),'*');return}
 if(a==='yt-fwd10'){const f=$('#yt-player-iframe');if(f)f.contentWindow.postMessage(JSON.stringify({event:'command',func:'seekTo',args:[0+10,true]}),'*');return}
 if(a==='yt-fullscreen'){const el=document.querySelector('.yt-custom-player');if(el)el.requestFullscreen?.();return}
 if(a==='yt-pip'){const f=$('#yt-player-iframe');if(!f)return;const r=f.getBoundingClientRect();try{if(document.pictureInPictureElement)document.exitPictureInPicture();else if(f.requestPictureInPicture)f.requestPictureInPicture();else if(f.webkitEnterFullscreen)f.webkitEnterFullscreen()}catch{};return}
 if(a==='yt-speed'){const f=$('#yt-player-iframe');const v=Number(b.value)||1;if(f){try{f.contentWindow.postMessage(JSON.stringify({event:'command',func:'setPlaybackRate',args:[v]}),'*')}catch(e){}}return}
 if(a==='chapter-prev'||a==='chapter-next'){if(a==='chapter-prev')openCourse(course.id,Math.max(1,day-1),'overview');else openCourse(course.id,Math.min(c.lessons.length,day+1),'overview');return}
 if(a==='replay-moment'){seekTo(Number(b.dataset.seconds));toast('Replaying moment');return}
 if(a==='pin-seek'){seekTo(Number(b.dataset.seconds));toast('Jumping to pinned moment');return}
 if(a==='pin-add'){const t=parseInt($('#pin-time')?.value||'',10);const text=($('#pin-text')?.value||'').trim();if(!Number.isFinite(t)||t<0){$('#pin-status').textContent='Enter a valid moment in seconds.';return}if(!text){$('#pin-status').textContent='Enter note text.';return}const p=progressOf();const list=(p.pinned_notes||[]).slice();list.push({timestamp:t,text});b.disabled=true;try{await queueSave({pinned_notes:list});await showCourse(course.id,day,tab);toast('Note pinned at '+time(t))}finally{b.disabled=false}return}
 if(a==='pin-remove'){const idx=Number(b.dataset.index);const p=progressOf();const list=(p.pinned_notes||[]).slice();if(idx<0||idx>=list.length){return}list.splice(idx,1);b.disabled=true;try{await queueSave({pinned_notes:list});await showCourse(course.id,day,tab);toast('Pinned note removed')}finally{b.disabled=false}return}
 if(a==='regen-day'){const d=Number(b.dataset.day||day);b.disabled=true;try{await api('/api/courses/'+encodeURIComponent(course.id)+'/regenerate/'+d,{method:'POST',body:'{}'});toast('Regenerating day '+d+' — content will update in a moment.');course.ai_regenerating=d;renderLesson();}catch(err){reportError(err);b.disabled=false}return}
 if(a==='preview-generation'){const r=await api('/api/courses/'+encodeURIComponent(course.id)+'/generation-preview');$('#generation-preview').innerHTML=previewMarkup(r);return}
 if(a==='pause-generation'||a==='continue-generation'){const cid=course.id;b.disabled=true;try{await flushNotes();await api('/api/courses/'+encodeURIComponent(cid)+(a==='pause-generation'?'/pause':'/continue'),{method:'POST'});await showCourse(cid,day,tab);toast(a==='pause-generation'?'Pause requested':'Generation queued with saved settings')}finally{b.disabled=false}return}
 if(a==='resume'){await api('/api/courses/'+course.id+'/resume',{method:'POST',body:JSON.stringify({model:$('#resume-model')?.value||null,provider_id:$('#resume-provider')?.value,provider_consent:!!$('#resume-consent')?.checked,auto_failover:!!$('#resume-failover')?.checked,fallback_consent:!!$('#resume-failover-consent')?.checked,failover_revision:$('#resume-failover-revision')?.value||'',auto_recovery:!!$('#resume-recovery')?.checked})});await showCourse(course.id,day,tab);toast('Resumed generation');return}
 if(a==='delete-course'){if(!confirm('Delete this course, its local uploaded media and saved progress?'))return;await api('/api/courses/'+course.id,{method:'DELETE'});course=null;go('courses');return}
 if(a==='clone-course'){b.disabled=true;try{const r=await api('/api/courses/'+encodeURIComponent(b.dataset.id)+'/clone',{method:'POST',body:'{}'});toast('Course cloned into your library.');go('course/'+r.id)}catch(err){reportError(err)}finally{b.disabled=false}return}
 if(a==='bookmark'){await queueSave({bookmark:!progressOf().bookmark});const on=progressOf().bookmark;b.querySelector('[data-bookmark-label]').textContent=on?'Saved':'Bookmark';b.querySelector('[data-bookmark-ic] use').setAttribute('href',on?'#i-bookmark-on':'#i-bookmark');toast(on?'Lesson bookmarked':'Bookmark removed');return}
 if(a==='complete'){await queueSave({complete:!progressOf().complete});await refreshCourseStats();renderLesson();toast(progressOf().complete?'Day marked complete':'Day reopened');return}
 if(a==='save-notes'){await queueSave({note:$('#lesson-notes').value});$('#save-state').textContent='Saved locally';toast('Notes saved');return}
 if(a==='placement-start'){placementData=await api('/api/courses/'+encodeURIComponent(course.id)+'/placement');await renderPlacement();return}
 if(a==='placement'){placementData=null;await showCourse(course.id,day,tab);toast('Placement test ready to redo.');return}
 if(a==='placement-submit'){const answers={};document.querySelectorAll('input[data-pl]:checked').forEach(x=>answers[x.dataset.pl]=Number(x.value));const res=await api('/api/courses/'+encodeURIComponent(course.id)+'/placement',{method:'POST',body:JSON.stringify({answers})});placementData=null;await showCourse(course.id,res.remaining?.[0]||day,tab);toast('Placement done — '+res.mastered.length+' mastered day(s) skipped.');return}
 if(a==='submit-quiz'){await pendingSaves.catch(()=>{});let ctx=quizContext();await queueSave({answers:answerDrafts.get(draftKey(ctx.key))||progressOf(ctx.key).answers||{},submitted:true},ctx.key);answerDrafts.delete(draftKey(ctx.key));await refreshCourseStats();renderLesson();return}
 if(a==='retry'){let ctx=quizContext();answerDrafts.delete(draftKey(ctx.key));await queueSave({answers:{},submitted:false},ctx.key);await refreshCourseStats();renderLesson();return}
 }catch(err){reportError(err)}
});
document.addEventListener('change',async e=>{const el=e.target;try{
 if(el.matches('.yt-speed')){const f=$('#yt-player-iframe');const v=Number(el.value)||1;if(f)try{f.contentWindow.postMessage(JSON.stringify({event:'command',func:'setPlaybackRate',args:[v]}),'*')}catch{};return}
 if(el.id==='import-failover'||el.id==='resume-failover'){toggleFailover(el.id.startsWith('import')?'import':'resume');return}
 if(el.hasAttribute('data-fo-provider')){const i=Number(el.dataset.foProvider);$('#fo-model-'+i).value='';$('#fo-options-'+i).innerHTML=modelOptions(el.value);$('#fo-status-'+i).textContent='Load models for this provider or enter a known model ID.';return}
 if(el.id==='provider-kind'){chooseProviderPreset();return}
 if(el.id==='provider-select'||el.id==='resume-provider'){const scope=el.id==='provider-select'?'import':'resume',k=pickerIds(scope);if(scope==='import'){selectedProvider=el.value;localStorage.setItem('lf-provider',el.value)}$('#'+k.model).value='';$('#'+k.options).innerHTML=modelOptions(el.value);updateConsent(scope);$('#'+k.help).textContent='Checking model list…';await refreshModels(scope);return}
 if(el.name==='source'&&el.checked){toggleImportSource(el.value);return}
 if(el.id==='import_mode'){updateImportScope();return}
 if(el.id==='day-select'){await flushNotes();openCourse(course.id,el.value);return}
 if(el.id==='collection-course'){const cid=el.value;const route=location.hash.slice(1).split('?')[0];location.hash=route+(cid?'?course='+encodeURIComponent(cid):'');return}
 if(el.id==='videos'){const files=[...el.files];$('#files-summary').textContent=files.map(x=>x.name).join(', ')+' · '+Math.round(files.reduce((s,f)=>s+f.size,0)/1024/1024)+' MB';if(!$('#title').value&&files.length===1)$('#title').value=files[0].name.replace(/\.[^.]+$/,'');return}
 if(el.matches('[data-question]')){let ctx=quizContext(),p=progressOf(ctx.key);p.answers={...(answerDrafts.get(draftKey(ctx.key))||p.answers||{}),[el.dataset.question]:Number(el.value)};answerDrafts.set(draftKey(ctx.key),p.answers);course.progress[String(ctx.key)]=p;const answers={...p.answers};let opts=el.closest('.options').querySelectorAll('.option');opts.forEach(x=>x.classList.toggle('selected',x.contains(el)));$('#answer-count').textContent=Object.keys(answers).length+'/'+ctx.questions.length+' answered';const btn=$('#submit-quiz');btn.disabled=Object.keys(answers).length!==ctx.questions.length;await queueSave({answers},ctx.key);return}
 if(el.dataset.act==='watch'){await queueSave({watch:el.checked});refreshCourseStats();return}
 if(el.dataset.act==='project'){await queueSave({project_done:el.checked});refreshCourseStats();return}
 if(el.dataset.act==='exercise'){const done=new Set(progressOf().done_exercises||[]);el.checked?done.add(Number(el.dataset.index)):done.delete(Number(el.dataset.index));await queueSave({done_exercises:[...done]});el.closest('.exercise').querySelector('.tag').textContent=el.checked?'Done':'Lab';refreshCourseStats();return}
 }catch(err){reportError(err)}});
document.addEventListener('input',e=>{
 const el=e.target;
 if(el.id==='youtube_url'){updateImportScope();return}
 if(el.id==='course-search'){currentFilter=el.value;$('#course-results').innerHTML=filteredCourses();return}
 if(el.id==='lesson-notes'){const value=el.value,cid=course.id,id=day;$('#save-state').textContent='Saving…';clearTimeout(saveTimer);saveTimer=setTimeout(()=>{saveTimer=null;queueSave({note:value},id,cid).then(()=>{if($('#save-state'))$('#save-state').textContent='Saved locally'}).catch(reportError)},450);return}
 if(el.hasAttribute('data-scratch')){const p=progressOf();const index=el.dataset.scratch;p.code={...(p.code||{}),[index]:el.value};course.progress[String(day)]=p;
   const box=el.closest('.exercise').querySelector('.check-result');if(box)box.hidden=true;
   queueSave({code:{...p.code}}).catch(reportError)}
});
document.addEventListener('submit',async e=>{
 e.preventDefault();
 if(e.target.id==='import-form'){if(posting)return;const f=e.target,btn=$('#generate-btn'),youtube=new FormData(f).get('source')==='youtube';posting=true;btn.disabled=true;btn.innerHTML='<span class="spin"></span> Importing…';$('#import-status').textContent=youtube?'Submitting YouTube link…':'Copying video files into your local course library…';try{
  const xhr=new XMLHttpRequest();const result=await new Promise((resolve,reject)=>{xhr.open('POST',youtube?'/api/courses/youtube':'/api/courses');xhr.upload.onprogress=ev=>{if(!youtube&&ev.lengthComputable&&$('#import-status'))$('#import-status').textContent='Copying files: '+Math.round(100*ev.loaded/ev.total)+'%'};xhr.onerror=()=>reject(Error('Upload failed'));xhr.onload=()=>{try{let data=JSON.parse(xhr.responseText);xhr.status<300?resolve(data):reject(Error(typeof data.detail==='string'?data.detail:JSON.stringify(data.detail)))}catch(err){reject(err)}};const formData=new FormData(f);formData.set("auto_recovery",String(!!$("#import-recovery")?.checked));xhr.send(formData)});
  if(!youtube){const vids=$('#videos');if(vids)vids.value='';const fs=$('#files-summary');if(fs)fs.textContent='Files stay on your computer.';toggleImportSource('youtube')}
  openCourse(result.id);toast('Course generation started');
 }catch(err){$('#import-status').textContent=err.message;btn.disabled=false;btn.textContent='Generate learning plan'}finally{posting=false}}
 if(e.target.id==='playlist-links-form'){
  const form=e.target,btn=form.querySelector('button[type=submit]');btn.disabled=true;btn.textContent='Saving links…';
  try{await api('/api/courses/'+encodeURIComponent(course.id)+'/playlist-links',{method:'POST',body:new FormData(form)});await showCourse(course.id,day,tab);toast('Ordered links imported.')}catch(err){reportError(err);btn.disabled=false;btn.textContent='Import links & resume'}
 }
 if(e.target.id==='youtube-fallback-form'){
  const form=e.target,btn=form.querySelector('button[type=submit]');btn.disabled=true;btn.textContent='Saving captions…';
  try{await api('/api/courses/'+encodeURIComponent(course.id)+'/youtube-captions',{method:'POST',body:new FormData(form)});await showCourse(course.id,day,tab);toast('Captions saved. Generation resumed.')}catch(err){reportError(err);btn.disabled=false;btn.textContent='Save captions & resume'}
 }
 if(e.target.id==='failover-form'){
   syncFailoverDraft();const btn=e.target.querySelector('button[type=submit]');btn.disabled=true;
   try{const d=fallbackDraft;failoverPolicy=await api('/api/failover',{method:'PUT',body:JSON.stringify({enabled_by_default:d.enabled_by_default,discover_local:d.discover_local,targets:d.targets,retry_rounds:d.retry_rounds,retry_delay_seconds:d.retry_delay_seconds,recovery_enabled_by_default:d.recovery_enabled_by_default,recovery_initial_delay_seconds:d.recovery_initial_delay_seconds,recovery_max_delay_seconds:d.recovery_max_delay_seconds})});fallbackDraft=JSON.parse(JSON.stringify(failoverPolicy));renderFailover();toast('Automatic fallback policy saved.')}catch(err){reportError(err);btn.disabled=false}return;
 }
 if(e.target.id==='provider-form'){
 const body={kind:$('#provider-kind').value,name:$('#provider-name').value,base_url:$('#provider-url').value,api_key:$('#provider-key').value||null,clear_key:!!$('#provider-clear-key')?.checked};
 const btn=e.target.querySelector('button[type=submit]');btn.disabled=true;
 try{const id=editingProvider?.id;const saved=await api('/api/providers'+(id?'/'+encodeURIComponent(id):''),{method:id?'PUT':'POST',body:JSON.stringify(body)});providerStates.delete(saved.id);await loadProviders();localStorage.setItem('lf-provider',saved.id);selectedProvider=saved.id;renderProviders();toast('Provider saved. Test its model list or create a course.')}catch(err){reportError(err);btn.disabled=false}return;
 }
 if(e.target.id==='reminder-form'){try{prefs=await api('/api/reminders',{method:'PUT',body:JSON.stringify({enabled:$('#r-enabled').checked,learn:$('#r-learn').value,practice:$('#r-practice').value,native:$('#r-native').checked})});renderReminders();toast('Daily reminders saved')}catch(err){reportError(err)}}
 if(e.target.id==='tutor-form'){e.preventDefault();const input=$('#tutor-input'),status=$('#tutor-status'),btn=e.target.querySelector('button');const q=input.value.trim();if(!q)return;input.disabled=true;btn.disabled=true;status.textContent='Thinking…';try{const res=await api('/api/courses/'+encodeURIComponent(course.id)+'/tutor',{method:'POST',body:JSON.stringify({lesson:day,question:q,history:tutorHistory})});tutorHistory.push({role:'user',content:q});tutorHistory.push({role:'assistant',content:res.answer});const log=$('#tutor-log');if(log)log.innerHTML=tutorHistory.map(m=>'<div class="tutor-msg '+m.role+'"><span class="tutor-role">'+(m.role==='user'?'You':'Tutor')+'</span><p>'+esc(m.content)+'</p></div>').join('');input.value='';status.textContent='';}catch(err){status.textContent=err.message||'Tutor unavailable';}finally{input.disabled=false;btn.disabled=false;input.focus();}return}
});
window.addEventListener('hashchange',()=>{flushNotes().finally(navigate)});
document.addEventListener('keydown',e=>{
 if(e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA'||e.target.tagName==='SELECT')return;
 if(!course||route!=='course/'+course.id)return;
 const l=lesson();if(!l)return;
 if(e.code==='Space'){e.preventDefault();const f=$('#yt-player-iframe');if(f)f.contentWindow.postMessage(JSON.stringify({event:'command',func:'playVideo',args:[]}),'*');const v=$('#player');if(v)v.paused?v.play():v.pause()}
 else if(e.key==='ArrowLeft'){e.preventDefault();const f=$('#yt-player-iframe');if(f)f.contentWindow.postMessage(JSON.stringify({event:'command',func:'seekTo',args:[Math.max(0,(clipChoices.get(course.id+':'+l.id)||0)*0-10),true]}),'*');const v=$('#player');if(v)v.currentTime=Math.max(0,v.currentTime-10)}
 else if(e.key==='ArrowRight'){e.preventDefault();const f=$('#yt-player-iframe');if(f)f.contentWindow.postMessage(JSON.stringify({event:'command',func:'seekTo',args:[10,true]}),'*');const v=$('#player');if(v)v.currentTime=v.currentTime+10}
 else if(e.key==='n'||e.key==='N'){if(day<c.lessons.length){openCourse(course.id,day+1,'overview')}}
 else if(e.key==='p'||e.key==='P'){if(day>1){openCourse(course.id,day-1,'overview')}}
 else if(e.key==='f'||e.key==='F'){const el=document.querySelector('.yt-custom-player');if(el)el.requestFullscreen?.()}
});
async function poll(){
 try{prefs=await api('/api/reminders');let alert=$('#alert');let today=new Date(),localDay=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');let due=Object.entries(prefs.last||{}).filter(([k,v])=>v===localDay&&localStorage.getItem('lf-alert-'+k)!==v);if(prefs.enabled&&due.length){alert.hidden=false;alert.innerHTML='<div class="flex"><strong>'+due.map(([k])=>k==='learn'?'Daily lesson reminder':'Practice and quiz reminder').join(' · ')+'</strong>'+button('Dismiss','dismiss-reminder','data-kinds="'+due.map(([k])=>k).join(',')+'"','secondary small-btn right')+'</div>';}else alert.hidden=true;
 if(route.startsWith('course/')&&course&&['queued','transcribing','generating','retry_wait','pausing','paused'].includes(course.status)){
   let updated=await api('/api/courses/'+course.id);if(!course||updated.id!==course.id)return;
   if(updated.lessons.length!==course.lessons.length||updated.status!==course.status||updated.next_retry_at!==course.next_retry_at||updated.retry_streak!==course.retry_streak||updated.ai_regenerating!==course.ai_regenerating||updated.content_rev!==course.content_rev||(course.source==='youtube_playlist'&&JSON.stringify(updated.videos)!==JSON.stringify(course.videos))){if(saveTimer){await flushNotes();updated=await api('/api/courses/'+updated.id);if(!course||updated.id!==course.id)return;}course=updated;renderLesson()}else{course.message=updated.message;course.next_retry_at=updated.next_retry_at;course.retry_streak=updated.retry_streak;course.retry_total=updated.retry_total;const retryEl=$('#retry-countdown');if(retryEl)retryEl.textContent=retryTime(updated.next_retry_at);course.ai_active=updated.ai_active;course.ai_events=updated.ai_events;const m=$('#job-msg');if(m)m.textContent=updated.message;const f=$('#failover-info');if(f)f.innerHTML=failoverHistory(course)}
 }else if(['dashboard','courses'].includes(route)&&!posting){let prev=JSON.stringify(list);await refresh();if(JSON.stringify(list)!==prev){if(route==='dashboard')dashboard();else renderCourses()}}
 }catch{}
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-act="dismiss-reminder"]');if(b){for(const k of b.dataset.kinds.split(','))localStorage.setItem('lf-alert-'+k,prefs.last[k]);$('#alert').hidden=true}});
(async()=>{try{prefs=await api('/api/reminders');await loadProviders();await refreshModels()}catch{}await navigate();poll();setInterval(poll,4000)})();
