import { Howl } from 'howler'
import { timerAudioBase } from './timerAudioPath'

const sound = (file: string) => new Howl({ src: [timerAudioBase() + file], preload: true })
const CLICK_KEY = 'rotation-sigil:buttonClickVolume'
const clamp = (value: number) => Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 30
let clickVolume = 30
try { clickVolume = clamp(Number(localStorage.getItem(CLICK_KEY) ?? '30')) } catch { /* private browsing */ }
const click = new Howl({ src: [timerAudioBase() + 'buttonClick.wav'], preload: true, volume: 0 })
export const getClickVolume = () => clickVolume
export const setClickVolume = (value: number) => {
  clickVolume = clamp(value)
  try { localStorage.setItem(CLICK_KEY, String(clickVolume)) } catch { /* private browsing */ }
}
// Never stop, duck, or include this sound in timer audio busy checks.
// Set the volume on the new playback instance only, leaving earlier clicks intact.
export function playButtonClick() {
  if (!clickVolume) return
  const id = click.play()
  click.volume(clickVolume / 100, id)
}
export function installButtonClicks(root: HTMLElement) {
  root.addEventListener('click', event => {
    const target = event.target
    if (!(target instanceof Element)) return
    const button = target.closest('button')
    if (button && !button.disabled && button.getAttribute('aria-disabled') !== 'true') playButtonClick()
    else if (target instanceof HTMLInputElement && !target.disabled &&
      (target.type === 'radio' || target.type === 'checkbox')) playButtonClick()
  }, true)
}
// Preview sounds use their own Howls, never actual timer Howls.
const voices = [1, 2, 3].map(n => sound('setvoice' + n + '.wav'))
const previewSignal = sound('timeSignal.mp3')
const previewMetro = sound('metronomeChime.mp3')
const previewMetroBeep = sound('metronomeBeep.mp3')
let previewTimer = 0
let lastVoice = -1
export type PreviewKind = 'voice' | 'signal' | 'metro'
export function stopAudioPreview() {
  if (previewTimer) { window.clearTimeout(previewTimer); previewTimer = 0 }
  for (const h of [...voices, previewSignal, previewMetro, previewMetroBeep]) h.stop()
}
export function playAudioPreview(kind: PreviewKind, volume: number) {
  stopAudioPreview()
  if (volume <= 0) return
  if (kind === 'metro') {
    previewMetroBeep.volume(volume / 100); previewMetroBeep.play()
    previewTimer = window.setTimeout(() => {
      previewTimer = 0; previewMetro.volume(volume / 100); previewMetro.play()
    }, 450)
    return
  }
  let h: Howl
  if (kind === 'voice') {
    const candidates = [0, 1, 2].filter(n => n !== lastVoice)
    lastVoice = candidates[Math.floor(Math.random() * candidates.length)]
    h = voices[lastVoice]
  } else h = previewSignal
  h.volume(volume / 100)
  h.play()
}
