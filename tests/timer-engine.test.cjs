// Deterministic timer logic smoke tests, with Howler/audio and browser time mocked.
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const ts=require('typescript')
const base=path.resolve(__dirname,'..')
function harness(){
 let now=0,id=0
 const tasks=new Map(),events=[],stops=[],mods=new Map()
 function add(fn,ms,interval=0){const token=++id;tasks.set(token,{fn,at:now+Math.max(0,ms),interval});return token}
 const window={location:{pathname:'/timer/',href:'https://test.invalid/rotation-sigil/timer/'},setTimeout:(f,m)=>add(f,m),setInterval:(f,m)=>add(f,m,m),clearTimeout:id=>tasks.delete(id),clearInterval:id=>tasks.delete(id),requestAnimationFrame:f=>add(()=>f(now),16),cancelAnimationFrame:id=>tasks.delete(id)}
 class Howl {
  constructor(o){this.url=o.src[0];this.vol=o.volume??1;const asset=this.url.split('/').pop();assert.ok(fs.existsSync(path.join(base,'public/audio',asset)),this.url)}
  play(){events.push({url:this.url,at:now,volume:this.vol});return 1}
  volume(v){if(v!==undefined)this.vol=v;return this.vol}
  seek(){} stop(){stops.push({url:this.url,at:now})} playing(){return false} state(){return 'loaded'}
  once(name,fn){if(name==='end')queueMicrotask(fn);return this}
  on(){return this}
  off(){return this}
 }
 const sandbox=vm.createContext({window,location:window.location,performance:{now:()=>now},URL,console,setTimeout:window.setTimeout,clearTimeout:window.clearTimeout})
 function load(name){
  if(name==='howler')return {Howl}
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
 return {load,advance,events,stops}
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
