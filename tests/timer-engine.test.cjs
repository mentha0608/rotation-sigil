// Deterministic timer logic smoke tests, with Howler/audio and browser time mocked.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const ts=require('typescript')
const base=path.resolve(__dirname,'..')
function harness({preset,monster}={}){
 let now=0,id=0
 const tasks=new Map(),events=[],stops=[],mods=new Map()
 function add(fn,ms,interval=0){const token=++id;tasks.set(token,{fn,at:now+Math.max(0,ms),interval});return token}
 const href=monster?'https://test.invalid/rotation-sigil/':'https://test.invalid/rotation-sigil/timer/'+(preset?'?boss='+preset:'')
 const window={location:new URL(href),setTimeout:(f,m)=>add(f,m),setInterval:(f,m)=>add(f,m,m),clearTimeout:id=>tasks.delete(id),clearInterval:id=>tasks.delete(id),requestAnimationFrame:f=>add(()=>f(now),16),cancelAnimationFrame:id=>tasks.delete(id)}
 class Howl {
  constructor(o){this.url=o.src[0];this.vol=o.volume??1;const asset=this.url.split('/').pop();assert.ok(fs.existsSync(path.join(base,'public/audio',asset)),this.url)}
  play(){const playback=++id;events.push({url:this.url,at:now,volume:this.vol,id:playback});return playback}
  volume(v,playback){if(v!==undefined){if(playback!==undefined){const e=events.find(x=>x.id===playback);if(e)e.volume=v}else this.vol=v}return this.vol}
  seek(){} stop(){stops.push({url:this.url,at:now})} playing(){return false} state(){return 'loaded'}
  once(name,fn){if(name==='end')queueMicrotask(fn);return this}
  on(){return this}
  off(){return this}
 }
 const stored=new Map(monster?[['rotation-sigil:selectedMonsterId',monster]]:[])
 let root
 class Node {
  constructor(tag='',attrs={}){this.tag=tag;this.attrs=attrs;this.dataset={};this.listeners={};this.value=attrs.value??'';this.checked='checked' in attrs;this.disabled='disabled' in attrs;this.classList={add(){},toggle(){}};this.style={setProperty(){}};this.textContent='';for(const [k,v] of Object.entries(attrs))if(k.startsWith('data-'))this.dataset[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=v}
  getAttribute(k){return this.attrs[k]??null} hasAttribute(k){return k in this.attrs}
  closest(s){return s==='button'&&this.tag==='button'?this:null}
  addEventListener(type,fn,capture=false){(this.listeners[type]??=[]).push({fn,capture})}
  set innerHTML(html){this.html=html;this.nodes=[...html.matchAll(/<([a-z][a-z0-9-]*)\b([^<>]*)>/gi)].map(m=>{const attrs={};for(const a of m[2].matchAll(/([\w:-]+)(?:="([^"]*)")?/g))attrs[a[1]]=a[2]??'';return new Node(m[1].toLowerCase(),attrs)})}
  get innerHTML(){return this.html??''}
  querySelectorAll(s){const match=s.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);return (this.nodes??root?.nodes??[]).filter(x=>match?match[1] in x.attrs&&(match[2]===undefined||x.attrs[match[1]]===match[2]):s.startsWith('#')?x.attrs.id===s.slice(1):s.startsWith('.')?(x.attrs.class??'').split(' ').includes(s.slice(1)):x.tag===s)}
  querySelector(s){return this.querySelectorAll(s)[0]??null}
  focus(){} scrollIntoView(){}
  async emit(type){if(type==='click'&&this.disabled)return;const e={target:this,preventDefault(){},stopPropagation(){}};for(const l of root.listeners[type]??[])if(l.capture)await l.fn(e);for(const l of this.listeners[type]??[])await l.fn(e);for(const l of root.listeners[type]??[])if(!l.capture)await l.fn(e)}
 }
 root=new Node('div')
 const document={querySelector:s=>s==='#app'||s==='#timer-app'?root:root.querySelector(s),querySelectorAll:s=>root.querySelectorAll(s),documentElement:new Node(),body:new Node(),hidden:false,addEventListener(){}}
 const localStorage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,String(v))}
 Object.assign(window,{addEventListener(){},matchMedia:()=>({matches:false}),confirm:()=>true})
 const sandbox=vm.createContext({window,location:window.location,performance:{now:()=>now},URL,URLSearchParams,console,setTimeout:window.setTimeout,clearTimeout:window.clearTimeout,requestAnimationFrame:window.requestAnimationFrame,cancelAnimationFrame:window.cancelAnimationFrame,document,localStorage,history:{replaceState(){}},navigator:{},Element:Node,HTMLElement:Node,HTMLInputElement:Node,HTMLTextAreaElement:Node,HTMLSelectElement:Node,fetch:async url=>({ok:true,json:async()=>JSON.parse(fs.readFileSync(path.join(base,'public',url),'utf8'))})})
 function load(name){
  if(name==='howler')return {Howl}
  if(name.endsWith('.css'))return {}
  if(name.endsWith('tauri.conf.json'))return JSON.parse(fs.readFileSync(path.join(base,'src-tauri/tauri.conf.json'),'utf8'))
  if(name==='@tauri-apps/api/window')return {getCurrentWindow:()=>null}
  const file=path.join(base,'src',name.replace(/^\.\//,'')+'.ts')
  if(mods.has(file))return mods.get(file).exports
  const module={exports:{}};mods.set(file,module)
  const code=ts.transpileModule(fs.readFileSync(file,'utf8').replaceAll('import.meta.env.BASE_URL',JSON.stringify('./')),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  vm.runInContext('(function(require,module,exports){'+code+'\n})',sandbox)(load,module,module.exports)
  return module.exports
 }
 function advance(ms){const end=now+ms;let steps=0
  while(true){const next=[...tasks].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break
   assert.ok(++steps<100000,'runaway timer')
   const [i,t]=next;now=t.at;tasks.delete(i);if(t.interval)tasks.set(i,{...t,at:now+t.interval});t.fn()
  }now=end
 }
 return {load,advance,events,stops,root,stored}
}
test('rube all modes start, adjust, recover, stop',()=>{
 for(const level of [2,3])for(const mode of ['circle','grand']){
  const h=harness(),r=h.load('ruberangisTimer')
  r.configureRuberangisTimer({audioBasePath:'https://test.invalid/rotation-sigil/audio/',leadSeconds:7})
  r.startRuberangisTimer(mode,level)
  const start=r.getRuberangisTimerSnapshot().remainingMs
  assert.ok(start>0)
  r.adjustRuberangisTimer(1);assert.equal(r.getRuberangisTimerSnapshot().remainingMs,start+500)
  h.advance(start+550);assert.ok(r.getRuberangisTimerSnapshot().running)
  r.startRuberangisTimer(mode,level,true)
  assert.ok(r.getRuberangisTimerSnapshot().remainingMs>start)
  r.stopRuberangisTimer();assert.equal(r.getRuberangisTimerSnapshot().running,false)
 }
})
test('aul 5 start delays plus both difficulty notifications and colors phase inputs',()=>{
 for(const level of [2,3])for(const delay of [0,500,1000,1500,2000]){
  const h=harness(),a=h.load('aulmodTimer')
  a.startAulmodTimer(false,()=>{}, {level,startDelayMs:delay,voiceVolume:.7,seVolume:.85})
  assert.equal(a.getAulmodTimerSnapshot().circleRemainingMs,8500-delay)
  h.advance(8500-delay);assert.equal(a.getAulmodTimerSnapshot().inCircle,true)
  assert.equal(a.getAulmodTimerSnapshot().avoidRemainingMs,12000)
  h.advance(12000);assert.equal(a.getAulmodTimerSnapshot().waitingForBlast,true)
  h.advance(2750);assert.equal(a.getAulmodTimerSnapshot().inCircle,false)
  const lightning=h.events.filter(x=>x.url.endsWith('au_kaminari5.wav'))
  assert.equal(lightning.length,level===3?1:0)
  assert.equal(h.events.filter(x=>x.url.endsWith('timeSignal.mp3')).length,level===3?2:1)
  assert.equal(h.events.find(x=>x.url.endsWith('au_hinan5.wav')).volume,.7)
  assert.equal(h.events.find(x=>x.url.endsWith('timeSignal.mp3')).volume,.85)
  a.startAulmodTimer(true,()=>{}, {level,startDelayMs:delay,voiceVolume:.7,seVolume:.85})
  assert.equal(a.getAulmodTimerSnapshot().avoidRemainingMs,11000)
  a.adjustAulmodTimer(1);assert.equal(a.getAulmodTimerSnapshot().avoidRemainingMs,11500)
  a.stopAulmodTimer();assert.equal(a.getAulmodTimerSnapshot().running,false)
 }
})
test('shizetsu all parties phases, next floor to end and recovery',()=>{
 for(const partySize of [4,8])for(const phase of ['HP50','HP25'])for(const firstFloorSeconds of [4,5,6]){
  const h=harness(),s=h.load('shizetsuTimer')
  let finished=false
  const options={partySize,firstFloorSeconds,leadSeconds:7,voiceVolume:.7,seVolume:.85}
  s.startShizetsuTimer(phase,options,()=>finished=true)
  assert.equal(s.getShizetsuTimerSnapshot().remainingMs,firstFloorSeconds*1000)
  s.adjustShizetsuTimer(1);assert.equal(s.getShizetsuTimerSnapshot().remainingMs,firstFloorSeconds*1000+500)
  const duration=partySize===4&&phase==='HP25'?89000:59000
  h.advance(duration-1000+500)
  assert.equal(s.getShizetsuTimerSnapshot().kind,'end')
  assert.equal(s.getShizetsuTimerSnapshot().remainingMs,1000)
  h.advance(1000);assert.equal(finished,true)
  s.startShizetsuTimer(phase,{...options,recoverFromFirstFloor:true},()=>{})
  assert.equal(s.getShizetsuTimerSnapshot().remainingMs,phase==='HP50'?12500:11000)
  s.stopShizetsuTimer();assert.equal(s.getShizetsuTimerSnapshot().currentPhase,null)
 }
})

test('mobile aul signal tail is not stopped by next voice',()=>{
  const h=harness(),a=h.load('aulmodTimer')
  a.startAulmodTimer(false,()=>{}, {level:3,startDelayMs:500,voiceVolume:.7,seVolume:.85,preserveSignalTail:true})
  h.advance(15000) // phase 44s, avoid voice begins
  const sig=h.events.find(e=>e.url.endsWith('timeSignal.mp3'))
  const avoid=h.events.find(e=>e.url.endsWith('au_hinan5.wav'))
  assert.ok(sig&&avoid&&avoid.at>sig.at)
  assert.equal(h.stops.filter(e=>e.url.endsWith('timeSignal.mp3') && e.at>sig.at && e.at<=avoid.at).length,0)
  a.stopAulmodTimer()
  assert.ok(h.stops.some(e=>e.url.endsWith('timeSignal.mp3')&&e.at===15000))
})
test('mobile shizetsu recovery confirmation is half signal volume',()=>{
  const h=harness(),s=h.load('shizetsuTimer')
  s.startShizetsuTimer('HP50',{partySize:4,firstFloorSeconds:5,recoverFromFirstFloor:true,leadSeconds:7,voiceVolume:.7,seVolume:.8,recoveryVolumeScale:.5},()=>{})
  assert.equal(h.events.find(e=>e.url.endsWith('sh_recovery.wav')).volume,.4)
  s.stopShizetsuTimer()
})


test('operation clicks overlap without stopping previews or other clicks; volume is per playback',()=>{
  const h=harness(),audio=h.load('uiAudio')
  audio.playAudioPreview('voice',70)
  const before=h.stops.length
  audio.playButtonClick()
  audio.setClickVolume(45)
  audio.playButtonClick()
  assert.equal(h.stops.length,before)
  const clicks=h.events.filter(e=>e.url.endsWith('buttonClick.wav'))
  assert.deepEqual(clicks.map(e=>e.volume),[.3,.45])
  audio.stopAudioPreview()
  assert.equal(h.stops.filter(e=>e.url.endsWith('buttonClick.wav')).length,0)
  audio.setClickVolume(0);audio.playButtonClick()
  assert.equal(h.events.filter(e=>e.url.endsWith('buttonClick.wav')).length,2)
})
test('voice previews use only three new voices and never repeat consecutively',()=>{
  const h=harness(),audio=h.load('uiAudio')
  for(let i=0;i<20;i++)audio.playAudioPreview('voice',70)
  const names=h.events.map(e=>e.url.split('/').pop())
  assert.equal(names.length,20)
  assert.ok(names.every(n=>/^setvoice[123]\.wav$/.test(n)))
  assert.ok(names.every((n,i)=>i===0||n!==names[i-1]))
})
test('shared metronome ducks by 80 percent, remains audible, skips final 3 seconds',()=>{
  const h=harness(),metro=h.load('sharedMetronome').createMetronome()
  const p=(ms,busy=false)=>metro.pulse({key:'floor',ms},5,50,busy)
  p(6100);p(6000);p(5000,true);p(4000);p(3000);p(2000)
  assert.deepEqual(h.events.map(e=>[e.url.split('/').pop(),e.volume]),[
    ['metronomeBeep.mp3',.5],['metronomeChime.mp3',.1],['metronomeBeep.mp3',.5]
  ])
})
test('new click replaces shizetsu recovery confirmation but keeps subsequent warnings',()=>{
  const h=harness(),s=h.load('shizetsuTimer')
  s.startShizetsuTimer('HP50',{partySize:4,firstFloorSeconds:5,recoverFromFirstFloor:true,leadSeconds:7,voiceVolume:.7,seVolume:.85,recoveryVolumeScale:0},()=>{})
  h.advance(12000)
  assert.equal(h.events.filter(e=>e.url.endsWith('sh_recovery.wav')).length,0)
  assert.ok(h.events.some(e=>e.url.endsWith('sh_kimasu.wav')))
  assert.ok(h.events.some(e=>e.url.endsWith('timeSignal.mp3')))
})


test('ordinary UI shows all sound settings, supports Aulmod Lv2 and saves controls (mock DOM)',async()=>{
 const h=harness({monster:'aulmod_lv2'});h.load('main')
 await new Promise(resolve=>setImmediate(resolve))
 assert.ok(h.root.querySelector('[data-aulmod-start]'),h.root.innerHTML.slice(0,300))
 await h.root.querySelector('[data-settings-open]').emit('click')
 for(const key of ['voice','signal','metro','click'])assert.ok(h.root.querySelector('[data-audio-volume="'+key+'"]'))
 const slider=h.root.querySelector('[data-audio-volume="click"]');slider.value='40';await slider.emit('input')
 assert.equal(h.stored.get('rotation-sigil:buttonClickVolume'),'40')
 const radio=h.root.querySelector('[data-aulmod-delay]');radio.value='1000';radio.checked=true;await radio.emit('change')
 assert.equal(h.stored.get('rotation-sigil:aulmodStartDelay'),'1000')
 await h.root.querySelector('[data-audio-preview="voice"]').emit('click')
 await h.root.querySelector('[data-settings-close]').emit('click')
 await h.root.querySelector('[data-aulmod-start]').emit('click')
 assert.equal(h.load('aulmodTimer').getAulmodTimerSnapshot().circleRemainingMs,7500)
 h.advance(21000)
 assert.equal(h.events.filter(e=>e.url.endsWith('au_kaminari5.wav')).length,0)
 await h.root.querySelector('[data-aulmod-stop]').emit('click')
 assert.equal(h.load('aulmodTimer').getAulmodTimerSnapshot().running,false)
})
test('Timer Edition all 6 presets save click volume and retain start/adjust/stop (mock DOM)',async()=>{
 for(const preset of ['rube2','rube3','aulmod2','aulmod3','shizetsu4','shizetsu8']){
  const h=harness({preset});h.load('timerMain')
  await h.root.querySelector('[data-action="settings"]').emit('click')
  const slider=h.root.querySelector('[data-setting="clickVolume"]');assert.ok(slider)
  slider.value='40';await slider.emit('input')
  assert.equal(h.stored.get('rotation-sigil:buttonClickVolume'),'40')
  await h.root.querySelector('[data-test="voice"]').emit('click')
  await h.root.querySelector('[data-test="voice"]').emit('click')
  const voice=h.events.filter(e=>/setvoice[123]\.wav$/.test(e.url));assert.equal(voice.length,2);assert.notEqual(voice[0].url,voice[1].url)
  await h.root.querySelector('[data-action="back"]').emit('click')
  await h.root.querySelector('[data-start]').emit('click')
  assert.equal(h.root.querySelector('[data-action="stop"]').disabled,false)
  await h.root.querySelector('[data-adjust="1"]').emit('click')
  await h.root.querySelector('[data-action="stop"]').emit('click')
  assert.equal(h.root.querySelector('[data-action="stop"]').disabled,true)
 }
})
