import { Howl } from 'howler'
import { timerAudioBase } from './timerAudioPath'

export type MetroFrame = { key: string; ms: number; word?: string }
// One shared scheduler for both UI entry points; never reads UI clicks as busy.
export function createMetronome() {
  const beep = new Howl({ src: [timerAudioBase() + 'metronomeBeep.mp3'] })
  const chime = new Howl({ src: [timerAudioBase() + 'metronomeChime.mp3'] })
  let key = '', last = Infinity, previous = 0
  const reset = () => { key = ''; last = Infinity; previous = 0; beep.stop(); chime.stop() }
  return {
    reset,
    pulse(frame: MetroFrame | null, interval: 0 | 5 | 10, volume: number, busy: boolean, hidden = false) {
      if (!frame || !interval || !volume || hidden || frame.word || frame.ms <= 3000) {
        if (key) reset()
        return
      }
      if (frame.key !== key || frame.ms > previous + 2000) { key = frame.key; last = Infinity }
      previous = frame.ms
      const whole = Math.ceil(frame.ms / 1000)
      const gain = volume / 100 * (busy ? .2 : 1)
      if (beep.playing()) beep.volume(gain)
      if (chime.playing()) chime.volume(gain)
      if (whole >= last) return
      const first = last === Infinity
      last = whole
      if (first || whole <= 3) return
      const h = whole % interval === 0 ? chime : beep
      h.volume(gain); h.play()
    },
  }
}
