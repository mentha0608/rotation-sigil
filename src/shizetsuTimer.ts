import { Howl } from 'howler'
import { timerAudioBase } from './timerAudioPath'

export type ShizetsuPhase = 'HP50' | 'HP25'
export type ShizetsuFirstFloorSeconds = 4 | 5 | 6
export type ShizetsuPartySize = 4 | 8
type TimerOptions = {
  partySize: ShizetsuPartySize
  firstFloorSeconds: ShizetsuFirstFloorSeconds
  recoverFromFirstFloor?: boolean
  leadSeconds: 7 | 10
  voiceVolume: number
  seVolume: number
  recoveryVolumeScale?: number
}

const timing = {
  HP50: { floorInterval: 14_000, duration: 59_000 },
  HP25: { floorInterval: 12_500, duration: 89_000 },
} satisfies Record<ShizetsuPhase, { floorInterval: number; duration: number }>

const RECOVERY_ELAPSED_MS = 1500

const voices = {
  floor: 'sh_kimasu.wav',
  end: 'sh_shuryo.wav',
}
const voiceSounds = new Map(Object.values(voices).map((file) => [
  file,
  new Howl({ src: [`${timerAudioBase()}${file}`] }),
]))
type ScheduledEvent = {
  deadline: number
  action: () => void
  tolerance: number
}
const scheduled = new Map<number, ScheduledEvent>()
const timeSignal = new Howl({
  src: [`${timerAudioBase()}timeSignal.mp3`],
})
const recoverySignal = new Howl({
  src: [`${timerAudioBase()}sh_recovery.wav`],
})
let currentPhase: ShizetsuPhase | null = null
let finished = false
let floorDeadlines: number[] = []
let endDeadline = 0
let endLeadMs = 7000
let activeOptions: TimerOptions | null = null
export function configureShizetsuTimerVolume(voice: number, signal: number) {
  if (activeOptions) { activeOptions.voiceVolume = voice; activeOptions.seVolume = signal }
  voiceSounds.forEach(h => h.volume(voice))
  timeSignal.volume(signal)
}

export function getShizetsuTimerSnapshot(now = performance.now()) {
  const { currentPhase, finished } = getShizetsuTimerState()
  const floor = floorDeadlines.find(deadline => deadline > now)
  const kind = floor === undefined ? 'end' : 'floor'
  return { currentPhase, finished, kind,
    remainingMs: currentPhase ? Math.max(0, (floor ?? endDeadline) - now) : 0,
    warningMs: kind === 'floor' ? 5000 : endLeadMs }
}
export const isShizetsuAudioPlaying = () =>
  [...voiceSounds.values(), timeSignal, recoverySignal].some(h => h.playing())

export function getShizetsuTimerState() {
  return { currentPhase, finished }
}

function queueEvent(event: ScheduledEvent) {
  const timeout = window.setTimeout(() => {
    scheduled.delete(timeout)
    if (performance.now() <= event.deadline + event.tolerance) event.action()
  }, Math.max(0, event.deadline - performance.now()))
  scheduled.set(timeout, event)
}

export function adjustShizetsuTimer(direction: 1 | -1) {
  if (!currentPhase) return

  const now = performance.now()
  floorDeadlines = floorDeadlines.filter(deadline => deadline > now).map(deadline => deadline + direction * 500)
  endDeadline += direction * 500
  const pending = [...scheduled]
  scheduled.clear()
  for (const [timeout, event] of pending) {
    window.clearTimeout(timeout)
    queueEvent({ ...event, deadline: event.deadline + direction * 500 })
  }
}

export function stopShizetsuTimer() {
  scheduled.forEach((_, timeout) => window.clearTimeout(timeout))
  scheduled.clear()
  voiceSounds.forEach((sound) => sound.stop())
  timeSignal.stop()
  recoverySignal.stop()
  currentPhase = null
  activeOptions = null
  finished = false
  floorDeadlines = []
  endDeadline = 0
}

export function startShizetsuTimer(
  phase: ShizetsuPhase,
  options: TimerOptions,
  onFinish: () => void,
) {
  const startedAt = performance.now()
  stopShizetsuTimer()
  currentPhase = phase
  activeOptions = options

  if (options.recoverFromFirstFloor && options.seVolume > 0 && (options.recoveryVolumeScale ?? 1) > 0) {
    recoverySignal.volume(options.seVolume * (options.recoveryVolumeScale ?? 1))
    recoverySignal.play()
  }

  const schedule = (elapsed: number, action: () => void, tolerance = Infinity) => {
    queueEvent({ deadline: startedAt + elapsed, action, tolerance })
  }

  const playVoice = (file: string) => {
    const sound = voiceSounds.get(file)
    if (sound?.state() === 'loaded' && options.voiceVolume > 0) {
      sound.volume(options.voiceVolume)
      sound.play()
    }
  }

  const scheduleSignal = (elapsed: number) => {
    schedule(elapsed - 3000, () => {
      if (options.seVolume <= 0) return
      timeSignal.volume(options.seVolume)
      timeSignal.play()
    }, 350)
  }

  const { floorInterval, duration: fourPlayerDuration } = timing[phase]
  const duration = options.partySize === 8 && phase === 'HP25' ? 59_000 : fourPlayerDuration
  const firstFloorMs = options.firstFloorSeconds * 1000
  const offset = options.recoverFromFirstFloor ? firstFloorMs + RECOVERY_ELAPSED_MS : 0
  const firstScheduledFloor = options.recoverFromFirstFloor
    ? firstFloorMs + floorInterval
    : firstFloorMs

  for (let floor = firstScheduledFloor; floor < duration; floor += floorInterval) {
    const remaining = floor - offset
    floorDeadlines.push(startedAt + remaining)
    schedule(Math.max(0, remaining - 5000), () => playVoice(voices.floor), 750)
    scheduleSignal(remaining)
  }

  const end = duration - offset
  endDeadline = startedAt + end
  endLeadMs = options.leadSeconds * 1000
  schedule(end - options.leadSeconds * 1000, () => playVoice(voices.end), 750)
  scheduleSignal(end)
  schedule(end, () => {
    currentPhase = null
    activeOptions = null
    finished = true
    onFinish()
  })
}
