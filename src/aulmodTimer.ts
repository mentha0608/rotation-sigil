import { Howl } from 'howler'
import { timerAudioBase } from './timerAudioPath'

// 2026.12.25 動画実測に基づく暫定値（円陣ダメージ発生を周期終点とする）。
export const AULMOD_TIMING = {
  cycleMs: 51_750,
  circleMs: 37_000,
  avoidMs: 49_000,
  firstStartMs: 29_000, // 吹き出し確認からの平均的な反応遅延を0.5秒補正
  recoverStartMs: 38_000,
  circleVoiceMs: 34_000,
  firstLightningVoiceMs: 36_500,
  loopLightningVoiceMs: 35_500,
  firstLightningSignalMs: 38_500,
  loopLightningSignalMs: 37_500,
  avoidVoiceMs: 44_000,
  avoidSignalMs: 46_000,
} as const

const audio = {
  circle: new Howl({ src: [`${timerAudioBase()}au_jinshutsugen.wav`] }),
  lightning: new Howl({ src: [`${timerAudioBase()}au_kaminari5.wav`] }),
  avoid: new Howl({ src: [`${timerAudioBase()}au_hinan5.wav`] }),
  signal: new Howl({ src: [`${timerAudioBase()}timeSignal.mp3`] }),
}
type Cue = keyof typeof audio
type Event = { at: number; cue: Cue }

let anchor = 0
let running = false
let interval: number | null = null
let nextEvent = 0
let recovered = false
let seVolume = 0.85
let voiceVolume = 0.85
let level: 2 | 3 = 3
let preserveSignalTail = false
let onUpdate: (() => void) | null = null
const { cycleMs, circleMs, avoidMs } = AULMOD_TIMING

const makeEvents = (first: boolean): Event[] => [
  { at: AULMOD_TIMING.circleVoiceMs, cue: 'circle' },
  { at: first ? AULMOD_TIMING.firstLightningVoiceMs : AULMOD_TIMING.loopLightningVoiceMs, cue: 'lightning' },
  { at: first ? AULMOD_TIMING.firstLightningSignalMs : AULMOD_TIMING.loopLightningSignalMs, cue: 'signal' },
  { at: AULMOD_TIMING.avoidVoiceMs, cue: 'avoid' },
  { at: AULMOD_TIMING.avoidSignalMs, cue: 'signal' },
]
const firstEvents = makeEvents(true)
const loopEvents = makeEvents(false)
const getEvents = (first: boolean) => {
  const events = first ? firstEvents : loopEvents
  // Lv2 では雷のボイスと専用時報を省略。
  return level === 3 ? events : events.filter((_, i) => i !== 1 && i !== 2)
}

// 単調増加のイベント番号。補正で時間を戻しても同じ通知を再生しない。
function eventAt(index: number) {
  const eventsPerCycle = getEvents(false).length
  const cycle = Math.floor(index / eventsPerCycle)
  const list = getEvents(cycle === 0 && !recovered)
  const event = list[index % eventsPerCycle]
  return { deadline: cycle * cycleMs + event.at, cue: event.cue }
}

function stopAudio() {
  for (const howl of Object.values(audio)) howl.stop()
}

function playCue(cue: Cue, offsetMs = 0) {
  const volume = cue === 'signal' ? seVolume : voiceVolume
  if (preserveSignalTail) {
    if (volume <= 0) return
    // スマホ版: 次のボイスは前のボイスを止めるが、時報の余韻は残す。
    for (const key of ['circle', 'lightning', 'avoid'] as const) audio[key].stop()
    if (cue === 'signal') audio.signal.stop()
  } else {
    // 既存PC版: ボイスが想定より長くても時報を重ねない。
    stopAudio()
    if (volume <= 0) return
  }
  const howl = audio[cue]
  howl.volume(volume)
  const id = howl.play()
  // 押し忘れ時は既に過ぎた時報の冒頭だけ飛ばし、ポーンを同期させる。
  if (offsetMs > 0) howl.seek(offsetMs / 1000, id)
}

export function getAulmodTimerSnapshot(now = performance.now()) {
  if (!running) return { running: false, circleRemainingMs: 0, avoidRemainingMs: 0, inCircle: false, waitingForBlast: false, cycleElapsedMs: 0 }
  const elapsed = Math.max(0, now - anchor)
  const phase = elapsed % cycleMs
  return {
    running: true,
    circleRemainingMs: phase < circleMs ? circleMs - phase : cycleMs + circleMs - phase,
    avoidRemainingMs: Math.max(0, avoidMs - phase),
    inCircle: phase >= circleMs,
    waitingForBlast: phase >= avoidMs,
    cycleElapsedMs: phase,
  }
}

export function configureAulmodTimerAudio(voice: number, signal: number) {
  seVolume = Math.min(1, Math.max(0, signal))
  voiceVolume = Math.min(1, Math.max(0, voice))
  for (const [key, howl] of Object.entries(audio)) howl.volume(key === 'signal' ? seVolume : voiceVolume)
}
export function configureAulmodTimerVolume(volume: number) {
  configureAulmodTimerAudio(volume, volume)
}

function tick() {
  if (!running) return
  const elapsed = performance.now() - anchor
  let event = eventAt(nextEvent)
  while (event.deadline <= elapsed) {
    const late = elapsed - event.deadline
    nextEvent++
    // スリープや大きな遅延の後に古い通知をまとめて鳴らさない。
    if (late <= 350) playCue(event.cue)
    event = eventAt(nextEvent)
  }
  onUpdate?.()
}

export type AulmodTimerOptions = {
  level: 2 | 3
  startDelayMs: number
  voiceVolume: number
  seVolume: number
  preserveSignalTail?: boolean
}

export const isAulmodAudioPlaying = () => Object.values(audio).some(h => h.playing())

export function startAulmodTimer(recover: boolean, update: () => void, options?: AulmodTimerOptions) {
  stopAulmodTimer()
  recovered = recover
  level = options?.level ?? 3
  preserveSignalTail = options?.preserveSignalTail ?? false
  if (options) {
    voiceVolume = Math.min(1, Math.max(0, options.voiceVolume))
    seVolume = Math.min(1, Math.max(0, options.seVolume))
  }
  const initial = recover ? AULMOD_TIMING.recoverStartMs :
    options ? AULMOD_TIMING.firstStartMs - 500 + options.startDelayMs : AULMOD_TIMING.firstStartMs
  anchor = performance.now() - initial
  nextEvent = recover ? (level === 3 ? 3 : 1) : 0
  onUpdate = update
  running = true
  interval = window.setInterval(tick, 50)
  if (recover && level === 3) {
    // 円陣出現の1秒後。5秒前ボイスは省略し、雷時報を途中から流す。
    // 初回かどうかは判別できないので早めのループ用時報を採用。
    playCue('signal', initial - AULMOD_TIMING.loopLightningSignalMs)
  }
  tick()
}

export function adjustAulmodTimer(direction: 1 | -1) {
  if (!running) return
  anchor += direction * 500
  tick()
}

export function stopAulmodTimer() {
  if (interval !== null) window.clearInterval(interval)
  interval = null
  stopAudio()
  running = false
  onUpdate = null
}
