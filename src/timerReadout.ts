// Timer Edition と通常版コンパクト表示の共通表示規則。
// 音声・計測・タイマー状態には一切書き込まない。
import type { RuberangisTimerSnapshot } from './ruberangisTimer'
import type { getAulmodTimerSnapshot } from './aulmodTimer'
import type { getShizetsuTimerSnapshot } from './shizetsuTimer'

export type TimerReadout = { ms: number; label: string; color: 'green' | 'yellow' | 'red' | 'gray'; key: string; word?: string }

export function idleReadout(finished = false): TimerReadout {
  return { ms: 0, label: '', color: finished ? 'green' : 'gray', key: 'idle', word: finished ? '境界終了' : '計測開始待ち' }
}

export function rubeReadout(r: RuberangisTimerSnapshot, lead: 7 | 10): TimerReadout {
  const p = r.phase
  const current = p?.currentText.replace(/^[➀➁➂➃➄➅①②③④⑤⑥]\s*/, '') ?? ''
  let label = r.mode === 'circle' ? (r.level === 2 ? 'サークル床' : current) : (p?.noteText ?? '')
  if (r.mode === 'circle' && p?.noteText === '遅い') label += '（遅い）'
  return { ms: r.remainingMs, label: label && label !== '-' ? label : '次の床まで', color: r.remainingMs <= lead * 1000 ? 'yellow' : 'green', key: 'rube:' + r.phaseIndex }
}

export function aulReadout(a: ReturnType<typeof getAulmodTimerSnapshot>): TimerReadout {
  if (a.waitingForBlast) return { ms: 0, label: '', color: 'red', key: 'blast', word: '判定待ち' }
  if (a.inCircle) return { ms: a.avoidRemainingMs, label: '避難期限まで', color: 'yellow', key: 'avoid' }
  return { ms: a.circleRemainingMs, label: '次の円陣出現', color: 'green', key: 'circle' }
}

export function shizetsuReadout(sh: ReturnType<typeof getShizetsuTimerSnapshot>): TimerReadout {
  return { ms: sh.remainingMs, label: sh.kind === 'end' ? '境界終了まで' : '次の床まで', color: sh.remainingMs <= sh.warningMs ? 'yellow' : 'green', key: sh.kind }
}

export function formatReadout(r: TimerReadout): string {
  return r.word ?? (Math.max(0, r.ms) / 1000).toFixed(1) + ' 秒'
}
