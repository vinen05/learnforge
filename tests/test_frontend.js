// Smoke-test the rendered HTML with lightweight DOM stubs; not a live browser test.
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path');
const root=path.join(__dirname,'..');
const src=fs.readFileSync(path.join(root,'static/app.js'),'utf8').replace(/\(async\(\)=>\{try\{prefs=await api\('\/api\/reminders'\)[\s\S]*$/,'');
const elements=new Map();
const makeEl=()=>({innerHTML:'',textContent:'',classList:{remove(){},toggle(){}},addEventListener(){},querySelectorAll(){return []},hidden:false,required:false,disabled:false});
const document={querySelector(s){if(!elements.has(s))elements.set(s,makeEl());return elements.get(s)},querySelectorAll(){return []},addEventListener(){},documentElement:{dataset:{}}};
const context=vm.createContext({document,window:{addEventListener(){}},console,location:{hash:''},JSON,Date,Math,Map,Set,localStorage:{getItem(){},setItem(){}},setTimeout,clearTimeout,assert});
vm.runInContext(src,context);
context.demo=JSON.parse(fs.readFileSync(path.join(root,'demo.json'),'utf8'));
vm.runInContext(`
course=demo;list=[{id:demo.id,title:demo.title,status:demo.status,total_days:21,generated:21,completed:0,scores:[],study_minutes:270}];prefs={learn:'09:00',practice:'19:00'};
dashboard();assert(main.innerHTML.includes('Continue course'));
renderCourses();assert(main.innerHTML.includes('Open course'));
renderImport();assert(main.innerHTML.includes('YouTube video URL'));assert(main.innerHTML.includes('Upload video or audio'));assert(main.innerHTML.includes('name="youtube_url"'));
toggleImportSource('upload');assert($('#youtube_url').disabled);assert($('#videos').required);assert(!$('#local-inputs').hidden);
toggleImportSource('youtube');assert($('#videos').disabled);assert($('#youtube_url').required);assert(!$('#youtube-inputs').hidden);
$('#youtube_url').value='https://www.youtube.com/playlist?list=PLtest123';$('#import_mode').value='auto';updateImportScope();assert($('#caption-row').hidden);assert($('#captions').disabled);assert($('#pasted').disabled);
$('#import_mode').value='video';updateImportScope();assert(!$('#caption-row').hidden);assert(!$('#captions').disabled);
renderReminders();assert(main.innerHTML.includes('Download calendar'));
providers.push({id:'free',kind:'freellm',name:'FreeLLMAPI',base_url:'http://127.0.0.1:31415/v1',remote:true,has_key:true});
presets=[{kind:'freellm',name:'FreeLLMAPI',base_url:'http://127.0.0.1:31415/v1'}];
renderProviders();assert(main.innerHTML.includes('FreeLLMAPI'));assert(main.innerHTML.includes('type="password"'));assert(main.innerHTML.includes('Test / list models'));
providerStates.set('free',{connected:true,models:['auto','fusion'],message:'Model list retrieved'});
selectedProvider='free';renderImport();assert(main.innerHTML.includes('provider-consent'));assert(main.innerHTML.includes('value="auto"'));assert(main.innerHTML.includes('AI generation'));
assert(providerPicker('resume','free','auto').includes('resume-consent'));
failoverPolicy={enabled_by_default:true,discover_local:true,targets:[{provider_id:'free',model:'fusion'}],retry_rounds:2,retry_delay_seconds:30,remote_targets:[{provider_id:'free',provider_name:'FreeLLMAPI',model:'fusion'}],revision:'testrevision'};
fallbackDraft=JSON.parse(JSON.stringify(failoverPolicy));
renderFailover();assert(main.innerHTML.includes('Automatic AI failover'));assert(main.innerHTML.includes('value="fusion"'));assert(main.innerHTML.includes('Save fallback policy'));assert(main.innerHTML.includes('Load model list'));
renderImport();assert(main.innerHTML.includes('name="auto_failover"'));assert(main.innerHTML.includes('name="fallback_consent"'));assert(main.innerHTML.includes('testrevision'));assert(main.innerHTML.includes('FreeLLMAPI / fusion'));
const eventCourse={...demo,failover:{enabled:true},ai_active:{provider_name:'FreeLLMAPI',model:'fusion'},ai_events:[{day:2,event:'failed',provider_name:'FreeLLMAPI',model:'auto',message:'429'},{day:2,event:'success',provider_name:'FreeLLMAPI',model:'fusion',message:'Lesson generated'}]};
assert(failoverHistory(eventCourse).includes('429'));assert(statusBox(eventCourse).includes('FreeLLMAPI'));assert(failoverHistory(eventCourse).includes('Success'));
assert(recoveryControls('import').includes('name="auto_recovery"'));assert(recoveryControls('resume').includes('resume after server restart'));
fallbackDraft={...fallbackDraft,recovery_enabled_by_default:true,recovery_initial_delay_seconds:60,recovery_max_delay_seconds:3600};
renderFailover();assert(main.innerHTML.includes('Automatic recovery'));assert(main.innerHTML.includes('fo-recovery-initial'));
const waitingCourse={...eventCourse,status:'retry_wait',message:'Waiting for AI provider',recovery:{enabled:true},next_retry_at:Date.now()/1000+3600,retry_streak:2,retry_total:3,last_retry_reason:'429'};
assert(statusBox(waitingCourse).includes('Automatic retry scheduled'));assert(statusBox(waitingCourse).includes('Pause retries'));assert(statusBox(waitingCourse).includes('Check now'));assert(statusBox(waitingCourse).includes('Next retry:'));
assert(statusBox({...waitingCourse,status:'paused'}).includes('Continue generation'));
assert(statusBox({...waitingCourse,status:'generating'}).includes('Pause generation'));



for(tab of ['overview','practice','quiz','notes']){
 renderLesson();assert(main.innerHTML.includes('Course outline'));assert(!main.innerHTML.includes('undefined'));
}
const yt={...demo.lessons[0],youtube:'0sOvCWFmrtA',start:305.1,end:606.2};
const html=mediaMarkup(yt);assert(html.includes('?start=305&end=607'));assert(html.includes('&t=305s'));assert(!html.includes('/media/'));
const failing={...demo,status:'error',source:'youtube',youtube_url:'https://www.youtube.com/watch?v=0sOvCWFmrtA',lessons:[],message:'Captions blocked'};
assert(statusBox(failing).includes('youtube-fallback-form'));assert(statusBox(failing).includes('Save captions &amp; resume'));
const ready={...demo,source:'youtube',caption_source:'pasted transcript',caption_language:'provided',caption_coverage:600,caption_estimated_end:true,youtube_url:'https://www.youtube.com/watch?v=0sOvCWFmrtA'};
assert(statusBox(ready).includes('estimated final cue end'));
const clips=[{video_id:'v1',video_name:'First topic',youtube:'0sOvCWFmrtA',playlist_position:1,start:0,end:50},{video_id:'v2',video_name:'Second topic',youtube:'YE7VzlLtp-4',playlist_position:2,start:5,end:100}];
const multi={...yt,clips,video_seconds:145};
assert(mediaMarkup(multi).includes('First topic'));assert(mediaMarkup(multi).includes('Second topic'));assert(mediaMarkup(multi).includes('Clip 1 of 2'));assert(videoMinutes(multi)===3);
clipChoices.set(course.id+':'+multi.id,1);assert(playlistMedia(multi).includes('Clip 2 of 2'));assert(playlistMedia(multi).includes('embed/YE7VzlLtp-4?start=5&end=100'));
const pv=[{id:'v1',name:'First topic',youtube:'0sOvCWFmrtA',playlist_position:1,caption_status:'ready'},{id:'v2',name:'Second topic',youtube:'YE7VzlLtp-4',playlist_position:2,caption_status:'error'}];
const pl={...demo,source:'youtube_playlist',status:'error',youtube_url:'https://www.youtube.com/playlist?list=PLtest123',videos:pv,lessons:[],blocked_video_id:'v2'};
assert(statusBox(pl).includes('1 of 2 discovered videos captioned'));assert(statusBox(pl).includes('Provide captions for video 2'));assert(statusBox(pl).includes('playlist-skip'));
assert(statusBox({...pl,videos:[],blocked_video_id:null}).includes('playlist-links-form'));
assert(statusBox({...pl,status:'ready',videos:[pv[0],{...pv[1],caption_status:'skipped'}]}).includes('1 skipped'));
quizReview={week:1,title:'Week 1 review',days:[1,2,3],quiz:demo.lessons[0].quiz};renderLesson();assert(main.innerHTML.includes('Weekly knowledge check'));
assert(statusBox(pl).includes('Show planned generation structure'));
assert(previewMarkup({total_days:3,ready:1,days:[{day:1,source:'0–303s of source'}],estimated_remaining_seconds:900}).includes('3 planned days'));
quizReview=null;day=demo.lessons[0].id;course={...demo,ai_regenerating:demo.lessons[0].id,lessons:[{...demo.lessons[0],generated_by:{provider_name:'FreeLLMAPI',model:'auto'}}]};renderLesson();assert(main.innerHTML.includes('Regenerating day '));
course.ai_regenerating=null;renderLesson();assert(main.innerHTML.includes('Regenerate day'));
console.log('All frontend smoke checks passed.');
`,context);
