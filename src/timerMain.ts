import tauriConfig from '../src-tauri/tauri.conf.json'
import { Howl } from 'howler'
import { startRuberangisTimer, stopRuberangisTimer, adjustRuberangisTimer, configureRuberangisTimer, getRuberangisTimerSnapshot, isRuberangisAudioPlaying } from './ruberangisTimer'
import { startAulmodTimer, stopAulmodTimer, adjustAulmodTimer, getAulmodTimerSnapshot, isAulmodAudioPlaying } from './aulmodTimer'
import { startShizetsuTimer, stopShizetsuTimer, adjustShizetsuTimer, getShizetsuTimerSnapshot, isShizetsuAudioPlaying } from './shizetsuTimer'
import type { CalamityMode } from './ruberangisTimer'
import type { ShizetsuPhase } from './shizetsuTimer'
import { timerAudioBase } from './timerAudioPath'
import './timer.css'

type Boss = 'rube' | 'aulmod' | 'shizetsu'
type Preset = 'rube2' | 'rube3' | 'aulmod2' | 'aulmod3' | 'shizetsu4' | 'shizetsu8'
type Settings = { voice: number; signal: number; metroVolume: number; metro: 0|5|10; lead: 7|10; next: boolean; aulDelay: number; firstFloor: 4|5|6 }
const defaults: Settings = { voice: 70, signal: 85, metroVolume: 45, metro: 0, lead: 7, next: true, aulDelay: 500, firstFloor: 5 }
const presets: Preset[] = ['rube2','rube3','aulmod2','aulmod3','shizetsu4','shizetsu8']
const bosses: Boss[] = ['rube','aulmod','shizetsu']
const titles: Record<Boss,string> = {rube:'ルベタイマー', aulmod:'アウルタイマー', shizetsu:'シドー死絶タイマー'}
const storage = 'rotation-sigil:timer-edition:v1'
const clamp = (v: unknown, d: number) => typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : d
function checkedSettings(raw: unknown): Settings {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>
  return {
    voice: clamp(v.voice,70), signal:clamp(v.signal,85), metroVolume:clamp(v.metroVolume,45),
    metro: v.metro===5 || v.metro===10 ? v.metro : 0,
    lead: v.lead===10 ? 10 : 7, next: v.next!==false,
    aulDelay: [0,500,1000,1500,2000].includes(v.aulDelay ?? -1) ? v.aulDelay! : 500,
    firstFloor: v.firstFloor===4 || v.firstFloor===6 ? v.firstFloor : 5,
  }
}
let saved: { last?: Preset; choices?: Partial<Record<Boss,Preset>>; settings?: Partial<Record<Preset,Settings>> } = {}
try { const parsed = JSON.parse(localStorage.getItem(storage) || '{}'); if (parsed && typeof parsed === 'object') saved = parsed } catch { /* private browsing */ }
const isPreset = (v: unknown): v is Preset => presets.includes(v as Preset)
const bossOf = (p: Preset): Boss => p.startsWith('rube') ? 'rube' : p.startsWith('aulmod') ? 'aulmod' : 'shizetsu'
const choices: Record<Boss,Preset> = {rube:'rube2', aulmod:'aulmod3', shizetsu:'shizetsu4'}
for (const b of bosses) { const p = saved.choices?.[b]; if (isPreset(p) && bossOf(p)===b) choices[b]=p }
const settings = Object.fromEntries(presets.map(p=>[p,checkedSettings(saved.settings?.[p])])) as Record<Preset,Settings>
const query = new URLSearchParams(location.search).get('boss')
let selected: Preset|null = isPreset(query) ? query : isPreset(saved.last) ? saved.last : null
let last: Preset|undefined = selected ?? undefined
let screen: 'choose'|'timer'|'settings' = selected ? 'timer':'choose'
let settingsReturn: 'choose'|'timer' = 'timer'
let active = false
let activeMode = ''
let finished = false
let frame = 0
let wake: WakeLockSentinel|null = null
let wakePending = false
let wakeUnavailable = false
let metroKey = ''
let metroLast = Infinity
let metroPrevious = 0
const app = document.querySelector<HTMLElement>('#timer-app')!
const sound = (name: string) => new Howl({src:[timerAudioBase()+name], preload:true})
const beep = sound('metronomeBeep.mp3')
const chime = sound('metronomeChime.mp3')
const testVoice = sound('setvoice.wav')
const testSignal = sound('timeSignal.mp3')
// 押したことを知らせる短い確認音。通常の時報より控えめにする。
const startSignal = sound('sh_recovery.wav')
const s = () => selected ? settings[selected] : defaults
const boss = () => selected ? bossOf(selected) : null
const pickLevel = () => selected?.endsWith('2') ? 2 : 3
function persist() {
  try { localStorage.setItem(storage,JSON.stringify({last,choices,settings})) } catch { /* private browsing */ }
}
function setPreset(p: Preset) {
  selected=p; last=p; choices[bossOf(p)]=p; persist()
  const url=new URL(location.href); url.searchParams.set('boss',p); history.replaceState(null,'',url)
  screen='timer'; finished=false; render()
}
function selectionUrl() { const url=new URL(location.href); url.searchParams.delete('boss'); history.replaceState(null,'',url) }
function stopTest() { testVoice.stop();testSignal.stop();startSignal.stop();beep.stop();chime.stop() }
function resetMetro() { metroKey='';metroLast=Infinity;metroPrevious=0;beep.stop();chime.stop() }
function releaseWake() { if (wake) void wake.release().catch(()=>{}); wake=null }
async function requestWake() {
  if (!active || document.hidden || wake || wakePending) return
  if (!('wakeLock' in navigator)) { wakeUnavailable=true; renderWake(); return }
  wakePending=true
  try {
    const lock=await navigator.wakeLock.request('screen')
    if (!active || document.hidden) { await lock.release(); return }
    wake=lock
    wakeUnavailable=false
    lock.addEventListener('release',()=>{ if(wake===lock){wake=null; if(active && !document.hidden){wakeUnavailable=true;renderWake()}} })
  } catch { wakeUnavailable=true } finally { wakePending=false; renderWake() }
}
function renderWake() {
  const node=app.querySelector<HTMLElement>('[data-wake]')
  if(node) { node.hidden=!active||!wakeUnavailable; node.textContent='画面消灯防止を利用できません。端末の自動ロックにご注意ください。' }
}
function stopAll() {
  active=false; activeMode=''; finished=false
  cancelAnimationFrame(frame); frame=0
  stopRuberangisTimer(); stopAulmodTimer(); stopShizetsuTimer()
  resetMetro(); stopTest(); releaseWake()
}
function confirmStop() {
  if(active && !window.confirm('計測を停止して移動しますか？')) return false
  stopAll(); return true
}
function back() {
  if(screen==='settings') { stopTest(); screen=settingsReturn; render(); return }
  if(!confirmStop()) return
  selected=null; selectionUrl(); screen='choose'; render()
}
function start(mode: string, recover: boolean) {
  if(!selected) return
  stopAll()
  const p=selected, cfg=s()
  active=true;activeMode=mode;finished=false;wakeUnavailable=false
  const b=bossOf(p)
  if(b==='rube') {
    configureRuberangisTimer({leadSeconds:cfg.lead,playNextVoice:cfg.next,metronomeInterval:0,voiceVolume:cfg.voice/100,seVolume:cfg.signal/100,audioBasePath:timerAudioBase()})
    startRuberangisTimer(mode as CalamityMode,pickLevel(),recover)
  } else if(b==='aulmod') {
    startAulmodTimer(recover,()=>{}, {level:pickLevel(),startDelayMs:cfg.aulDelay,voiceVolume:cfg.voice/100,seVolume:cfg.signal/100,preserveSignalTail:true})
    // Lv3押し忘れは既に雷の時報が鳴るため確認音を重ねない。
    if(!recover || pickLevel()===2) playStartSignal(cfg)
  } else {
    startShizetsuTimer(mode as ShizetsuPhase,{partySize:p==='shizetsu4'?4:8,firstFloorSeconds:cfg.firstFloor,recoverFromFirstFloor:recover,leadSeconds:7,voiceVolume:cfg.voice/100,seVolume:cfg.signal/100,recoveryVolumeScale:0.5},()=>{
      if(!active || selected!==p) return
      active=false; finished=true; resetMetro(); releaseWake(); render()
    })
    // 6秒設定は音声予報が1秒後になる。4/5秒設定はすぐ予報が鳴る。
    if(!recover && (cfg.firstFloor===6 || cfg.voice===0)) playStartSignal(cfg)
  }
  render();void requestWake(); frame=requestAnimationFrame(tick)
}
function adjust(dir:1|-1) {
  if(!active) return
  if(boss()==='rube') adjustRuberangisTimer(dir)
  else if(boss()==='aulmod') adjustAulmodTimer(dir)
  else adjustShizetsuTimer(dir)
  void requestWake()
}
type Readout = { ms:number; label:string; color:'green'|'yellow'|'red'|'gray'; key:string; word?:string }
function readout(): Readout {
  if(!active) return {ms:0,label:'',color:finished?'green':'gray',key:'idle',word:finished?'境界終了':'計測開始待ち'}
  const b=boss()
  if(b==='rube'){
    const r=getRuberangisTimerSnapshot(), p=r.phase
    const current=p?.currentText.replace(/^[➀➁➂➃➄➅①②③④⑤⑥]\s*/,'') ?? ''
    let label=r.mode==='circle' ? (r.level===2?'サークル床':current) : (p?.noteText??'')
    if(r.mode==='circle' && p?.noteText==='遅い') label+='（遅い）'
    return {ms:r.remainingMs,label:label&&label!=='-'?label:'次の床まで',color:r.remainingMs<=s().lead*1000?'yellow':'green',key:'rube:'+r.phaseIndex}
  }
  if(b==='aulmod'){
    const a=getAulmodTimerSnapshot()
    if(a.waitingForBlast) return {ms:0,label:'',color:'red',key:'blast',word:'判定待ち'}
    if(a.inCircle) return {ms:a.avoidRemainingMs,label:'避難期限まで',color:'yellow',key:'avoid'}
    return {ms:a.circleRemainingMs,label:'次の円陣出現',color:'green',key:'circle'}
  }
  const sh=getShizetsuTimerSnapshot()
  return {ms:sh.remainingMs,label:sh.kind==='end'?'境界終了まで':'次の床まで',color:sh.remainingMs<=sh.warningMs?'yellow':'green',key:sh.kind}
}
function playStartSignal(cfg: Settings) {
  if(cfg.signal<=0) return
  startSignal.volume(cfg.signal/100*0.5)
  startSignal.play()
}
function audioBusy() {
  return startSignal.playing() || (boss()==='rube'?isRuberangisAudioPlaying():boss()==='aulmod'?isAulmodAudioPlaying():isShizetsuAudioPlaying())
}
function pulse(r:Readout) {
  const cfg=s()
  if(!cfg.metro || !cfg.metroVolume || r.word || r.ms<=3000 || document.hidden) { beep.stop();chime.stop();return }
  if(r.key!==metroKey || r.ms>metroPrevious+2000){ metroKey=r.key;metroLast=Infinity }
  metroPrevious=r.ms
  const whole=Math.ceil(r.ms/1000)
  // 音声/時報中もリズムを欠落させず、音量だけ80%減衰させる。
  const volume=cfg.metroVolume/100*(audioBusy()?0.2:1)
  if(beep.playing()) beep.volume(volume)
  if(chime.playing()) chime.volume(volume)
  if(whole>=metroLast) return
  const first=metroLast===Infinity;metroLast=whole
  if(first || whole<=3) return
  const h=whole%cfg.metro===0?chime:beep
  h.volume(volume);h.play()
}
function refreshReadout(r:Readout) {
  const el=app.querySelector<HTMLElement>('[data-readout]')
  if(!el) return
  el.dataset.color=r.color
  const num=el.querySelector<HTMLElement>('[data-number]')!
  const lab=el.querySelector<HTMLElement>('[data-label]')!
  const value=r.word ?? (Math.max(0,r.ms)/1000).toFixed(1)+' 秒'
  if(num.textContent!==value) num.textContent=value
  num.classList.toggle('word',Boolean(r.word))
  if(lab.textContent!==r.label) lab.textContent=r.label
  lab.hidden=!r.label
}
function tick() {
  if(!active) return
  const r=readout(); refreshReadout(r);pulse(r)
  frame=requestAnimationFrame(tick)
}

const nav=(settingsPage=false)=>`<header class="top"><button data-action="back" aria-label="${settingsPage?'戻る':'タイマー選択'}">‹ <span>${settingsPage?'戻る':'タイマー選択'}</span></button>${settingsPage?'': '<button data-action="settings" aria-label="設定">⚙</button>'}</header>`
function chooser() {
  return `<section class="chooser"><header class="brand"><h1>Rotation Sigil</h1><p>Timer Edition</p></header>${bosses.map(b=>`<button class="choose" data-boss="${b}">${titles[b]}<small>${b==='shizetsu'?'4人用 / 8人用':'Lv2 / Lv3'}</small></button>`).join('')}</section>`
}
function switchRow() {
  const b=boss()!, right=selected!.endsWith('3')||selected!.endsWith('8')
  return `<div class="bossbar"><span class="bossname">${titles[b]}</span><button class="switch ${right?'right':''}" data-action="toggle" role="switch" aria-checked="${right}" aria-label="${b==='shizetsu'?'8人用':'Lv3'}" ${active?'disabled':''}><span class="left-label">${b==='shizetsu'?'4人用':'Lv2'}</span><span class="track"><span class="knob"></span></span><span class="right-label">${b==='shizetsu'?'8人用':'Lv3'}</span></button></div>`
}
function group(mode:string,label:string,color:string,recoverText:string,help:string) {
  return `<section class="action-set ${color}"><button class="start ${activeMode===mode?'active':''}" data-start="${mode}">${label}</button><button class="recover" data-recover="${mode}" aria-label="${recoverText}：${help}">${recoverText}<small>${help}</small></button></section>`
}
function timerScreen() {
  const b=boss()!
  const groups=b==='rube'?
    group('circle','サークルカラミティ','blue','サークル押し忘れ','1回目の円環表示中')+group('grand','グランドカラミティ','gold','グランド押し忘れ','1回目の虹床表示中'):
    b==='aulmod'?group('aulmod','終わりなき運命の円舞','blue','押し忘れ','円陣出現の約1秒後'):
    group('HP50','HP50 死絶開始','gold','HP50 押し忘れ','初回の床が表示されている間')+group('HP25','HP25 死絶開始','crimson','HP25 押し忘れ','初回の床が表示されている間')
  return `<section class="timer-screen ${b}">${nav()}${switchRow()}<div class="readout" data-readout data-color="gray"><div data-number></div><div data-label></div></div><div class="groups">${groups}</div><div class="adjust"><button data-adjust="-1" ${active?'':'disabled'}>−0.5秒</button><button data-adjust="1" ${active?'':'disabled'}>＋0.5秒</button></div><button class="stop" data-action="stop" ${active?'':'disabled'}>停止</button><p class="wake" data-wake hidden></p></section>`
}
function slider(label:string,key:'voice'|'signal'|'metroVolume',test:string) {
  return `<div class="setting"><div class="setting-row"><label for="${key}">${label}</label><output data-output="${key}">${s()[key]}%</output></div><div class="slider-row"><input id="${key}" type="range" min="0" max="100" step="5" data-setting="${key}" value="${s()[key]}" ${key==='metroVolume'&&!s().metro?'disabled':''}><button class="test" data-test="${test}" ${key==='metroVolume'&&!s().metro?'disabled':''}>試聴</button></div></div>`
}
function segmented(key:keyof Settings,label:string,choices:{value:string,text:string}[]) {
  return `<fieldset class="setting"><legend>${label}</legend><div class="segments">${choices.map(o=>`<button data-setting-choice="${key}" data-value="${o.value}" aria-pressed="${String(s()[key])===o.value}">${o.text}</button>`).join('')}</div></fieldset>`
}
function settingsScreen(){
  const b=boss()!
  const specific=b==='rube'?
    segmented('lead','足元予報',[{value:'7',text:'7秒前'},{value:'10',text:'10秒前'}])+(s().lead===10?'<small>5秒前のお知らせあり</small>':'')+
    segmented('next','次床案内',[{value:'true',text:'ON'},{value:'false',text:'OFF'}]):
    b==='aulmod'?segmented('aulDelay','開始猶予時間',[{value:'0',text:'±0秒・同時'},{value:'500',text:'＋0.5秒'},{value:'1000',text:'＋1.0秒'},{value:'1500',text:'＋1.5秒'},{value:'2000',text:'＋2.0秒・消える間際'}]):
    segmented('firstFloor','開始猶予時間',[{value:'6',text:'6秒・同時'},{value:'5',text:'5秒・約1秒猶予'},{value:'4',text:'4秒・消える間際'}])
  return `<section class="settings-screen">${nav(true)}<h1>設定</h1><div class="setting-panel"><h2>共通音声設定</h2>${slider('音声案内の音量','voice','voice')}${slider('時報の音量','signal','signal')}${segmented('metro','メトロノーム',[{value:'0',text:'OFF'},{value:'10',text:'10秒毎'},{value:'5',text:'5秒毎'}])}${slider('メトロノームの音量','metroVolume','metro')}</div><div class="setting-panel"><h2>${titles[b]}設定</h2>${specific}</div><p class="saved">設定は自動保存</p><p class="saved" data-app-credits>Rotation Sigil v${tauriConfig.version}<br>企画・開発：mentha0608<br>CN：マイナ・キノ・ざらめ<br>開発協力：ChatGPT（相棒）<br>音声案内：VOICEVOX:四国めたん</p></section>`
}
function render(){
  app.innerHTML=screen==='choose'?chooser():screen==='settings'?settingsScreen():timerScreen()
  if(screen==='timer'){refreshReadout(readout());renderWake()}
}
app.addEventListener('click',e=>{
  const btn=(e.target as HTMLElement).closest<HTMLButtonElement>('button')
  if(!btn||btn.disabled) return
  const d=btn.dataset
  if(d.boss){setPreset(choices[d.boss as Boss]);return}
  if(d.start){start(d.start,false);return}
  if(d.recover){start(d.recover,true);return}
  if(d.adjust){adjust(Number(d.adjust) as 1|-1);return}
  if(d.settingChoice && selected){
    const key=d.settingChoice as keyof Settings
    const value=key==='next'?d.value==='true':Number(d.value)
    settings[selected]=checkedSettings({...s(),[key]:value});persist();render();return
  }
  if(d.test){
    // 計測中の試聴は、実際の案内と混同しないよう不可。
    if(active) return
    stopTest();const h=d.test==='voice'?testVoice:d.test==='signal'?testSignal:chime
    h.volume((d.test==='voice'?s().voice:d.test==='signal'?s().signal:s().metroVolume)/100);h.play();return
  }
  if(d.action==='back'){back();return}
  if(d.action==='settings'){
    if(active && !confirmStop())return
    settingsReturn='timer';screen='settings';render();return
  }
  if(d.action==='stop'){stopAll();render();return}
  if(d.action==='toggle'&&!active&&selected){
    const b=boss()!, pair=presets.filter(p=>bossOf(p)===b)
    setPreset(pair.find(p=>p!==selected)!);return
  }
})
app.addEventListener('input',e=>{
  const el=e.target as HTMLInputElement
  if(!el.dataset.setting||!selected)return
  const key=el.dataset.setting as 'voice'|'signal'|'metroVolume'
  settings[selected][key]=Number(el.value);persist()
  const output=app.querySelector<HTMLOutputElement>(`[data-output="${key}"]`)
  if(output) output.value=el.value+'%'
})
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&active){void requestWake();refreshReadout(readout())}})
window.addEventListener('pagehide',()=>{stopAll()})
if(selected) {choices[bossOf(selected)]=selected;persist()}
render()
