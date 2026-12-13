import { Howl } from 'howler'

export type ShizetsuPhase = 'HP50' | 'HP25'
type TimerOptions = {
  leadSeconds: 7 | 10
  voiceVolume: number
  seVolume: number
}

const timing = {
  HP50: { floorInterval: 14_000, duration: 59_000 },
  HP25: { floorInterval: 12_500, duration: 89_000 },
} satisfies Record<ShizetsuPhase, { floorInterval: number; duration: number }>

const voices = {
  floor: 'sh_kimasu.wav',
  end: 'sh_shuryo.wav',
}
const voiceSounds = new Map<string, Howl>()
type ScheduledEvent = {
  deadline: number
  action: () => void
  tolerance: number
}
const scheduled = new Map<number, ScheduledEvent>()
const timeSignal = new Howl({
  src: [`${import.meta.env.BASE_URL}audio/timeSignal.mp3`],
})
let currentPhase: ShizetsuPhase | null = null
let finished = false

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
  currentPhase = null
  finished = false
}

export function startShizetsuTimer(
  phase: ShizetsuPhase,
  options: TimerOptions,
  onFinish: () => void,
) {
  const startedAt = performance.now()
  stopShizetsuTimer()
  currentPhase = phase

  for (const file of Object.values(voices)) {
    if (!voiceSounds.has(file)) {
      voiceSounds.set(file, new Howl({
        src: [`${import.meta.env.BASE_URL}audio/${file}`],
      }))
    }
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

  const { floorInterval, duration } = timing[phase]
  for (let floor = 6000; floor < duration; floor += floorInterval) {
    schedule(floor - 5000, () => playVoice(voices.floor), 750)
    scheduleSignal(floor)
  }

  schedule(duration - options.leadSeconds * 1000, () => playVoice(voices.end), 750)
  scheduleSignal(duration)
  schedule(duration, () => {
    currentPhase = null
    finished = true
    onFinish()
  })
}
