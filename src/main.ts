import { getClickVolume, setClickVolume, installButtonClicks, playButtonClick, playAudioPreview, stopAudioPreview, type PreviewKind } from './uiAudio'
import { createMetronome } from './sharedMetronome'
import './style.css'
import { idleReadout, rubeReadout, aulReadout, shizetsuReadout, formatReadout } from './timerReadout'
import {
  startAulmodTimer,
  stopAulmodTimer,
  adjustAulmodTimer,
  configureAulmodTimerAudio,
  isAulmodAudioPlaying,
  getAulmodTimerSnapshot,
} from './aulmodTimer'
import tauriConfig from '../src-tauri/tauri.conf.json'
import {
  adjustShizetsuTimer,
  getShizetsuTimerState,
  getShizetsuTimerSnapshot,
  isShizetsuAudioPlaying,
  configureShizetsuTimerVolume,
  startShizetsuTimer,
  stopShizetsuTimer,
  type ShizetsuPhase,
  type ShizetsuFirstFloorSeconds,
  type ShizetsuPartySize,
} from './shizetsuTimer'
import { getCurrentWindow } from '@tauri-apps/api/window'
import {
  adjustRuberangisTimer,
  configureRuberangisTimer,
  getRuberangisTimerSnapshot,
  isRuberangisAudioPlaying,
  startRuberangisTimer,
  stopRuberangisTimer,
  type RuberangisLevel,
} from './ruberangisTimer'

// ===== 1. 型定義 =====
// manifest.json / monster json の構造を定義する。
// 画面描画・データ読み込み・キーワード色分けで参照する。

type Manifest = {
  monsters: ManifestMonster[]
}

type ManifestMonster = {
  id: string
  name: string
  path: string
}

type RotationData = {
  version: string
  monsters: Monster[]
}

type Monster = {
  id: string
  name: string
  level?: string
  keywords?: Keyword[]
  phases: Phase[]
}

type Keyword = {
  text: string
  style: string
}

type PhaseLayout = {
  columns?: 1 | 2 | 3 | 4 | 5 | 6
  strategy?: boolean
  splitCenter?: boolean
}

type Phase = {
  id: string
  name: string
  layout?: PhaseLayout
  patterns: Pattern[]
}

type Action =
  | string
  | {
      text: string
      mark?: string
    }

type Pattern = {
  id: string
  name: string
  tag?: string
  span?: 'full' | 2
  actionColumns?: 4
  note?: string
  noteOnly?: boolean
  inline?: boolean
  actions: Action[]
}



// ===== 2. DOM / 実行環境 =====
// 画面の描画先を取得する。
// Tauriアプリとして起動している場合だけ body.overlay を付け、オーバーレイ専用CSSを有効化する。
const app = document.querySelector<HTMLDivElement>('#app')

if (!app) {
  throw new Error('#app が見つかりません')
}

installButtonClicks(app)
const commonMetronome = createMetronome()

const isTauri = '__TAURI_INTERNALS__' in window

if (isTauri) {
  document.documentElement.classList.add('overlay')
  document.body.classList.add('overlay')
}

const appWindow = isTauri ? getCurrentWindow() : null

// ===== 3. アプリ情報 =====
// 配布時に画面へ表示するアプリ本体のバージョン。
const APP_VERSION = `v${tauriConfig.version}`

let manifest: Manifest | null = null
let rotationData: RotationData | null = null
let selectedManifestMonsterIndex = 0
let selectedMonsterIndex = 0
let selectedPhaseIndex = 0
let selectedPatternIndex = 0
let isSettingsOpen = false
let showShidoTimerRotation = false
let shizetsuPartySize: ShizetsuPartySize = 4
let overlayOpacity = 50
let combatFontScale = 100
let timerAboveRotation = false
let compactTimerLayout = false
let shizetsuFirstFloorSeconds: ShizetsuFirstFloorSeconds = 5
let ruberangisLeadSeconds: 7 | 10 = 7
let ruberangisPlayNextVoice = true
let ruberangisMetronomeInterval: 0 | 5 | 10 = 0
let ruberangisVoiceVolume = 70
let ruberangisSeVolume = 85
let metroVolume = 45
let aulmodStartDelay = 500
let isDecorated = true

// ===== 4. 保存設定 localStorage =====
// 現時点では「前回選んだボス」だけ保存する。
// HP段階・ローテは、ボスごとの差異で混乱しやすいため保存しない。

const STORAGE_KEYS = {
  monsterId: 'rotation-sigil:selectedMonsterId',
  overlayOpacity: 'rotation-sigil:overlayOpacity',
  combatFontScale: 'rotation-sigil:combatFontScale',
  timerAboveRotation: 'rotation-sigil:timerAboveRotation',
  compactTimerLayout: 'rotation-sigil:compactTimerLayout',
  shizetsuFirstFloorSeconds: 'rotation-sigil:shizetsuFirstFloorSeconds',
  ruberangisLeadSeconds: 'rotation-sigil:ruberangisLeadSeconds',
  ruberangisPlayNextVoice: 'rotation-sigil:ruberangisPlayNextVoice',
  ruberangisMetronomeInterval: 'rotation-sigil:ruberangisMetronomeInterval',
  ruberangisVoiceVolume: 'rotation-sigil:ruberangisVoiceVolume',
  ruberangisSeVolume: 'rotation-sigil:ruberangisSeVolume',
  metroVolume: 'rotation-sigil:metroVolume',
  aulmodStartDelay: 'rotation-sigil:aulmodStartDelay',
  decorated: 'rotation-sigil:decorated'
}

const getSavedDecorated = () => {
  const saved = localStorage.getItem(STORAGE_KEYS.decorated)

  if (saved === null) {
    return false
  }

  return saved === 'true'
}

const getSavedOverlayOpacity = () => {
  const value = Number(localStorage.getItem(STORAGE_KEYS.overlayOpacity) ?? '50')
  return clampOpacity(value)
}

const getSavedCombatFontScale = () => {
  const value = Number(
    localStorage.getItem(STORAGE_KEYS.combatFontScale) ?? '100'
  )

  return Math.min(150, Math.max(100, value))
}

const parseShizetsuFirstFloorSeconds = (value: string | null): ShizetsuFirstFloorSeconds => {
  if (value === '6') return 6
  if (value === '4') return 4
  return 5
}

const getSavedRuberangisLeadSeconds = (): 7 | 10 => {
  const value = Number(localStorage.getItem(STORAGE_KEYS.ruberangisLeadSeconds) ?? '7')
  return value === 10 ? 10 : 7
}

const getSavedRuberangisPlayNextVoice = () => {
  return localStorage.getItem(STORAGE_KEYS.ruberangisPlayNextVoice) !== 'false'
}

const getSavedRuberangisMetronomeInterval = (): 0 | 5 | 10 => {
  const value = Number(
    localStorage.getItem(STORAGE_KEYS.ruberangisMetronomeInterval) ?? '0',
  )

  if (value === 5 || value === 10) {
    return value
  }

  return 0
}

const getSavedRuberangisVolume = (key: string, fallback: number) => {
  const value = Number(localStorage.getItem(key) ?? String(fallback))
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : fallback
}

const applyRuberangisTimerSettings = () => {
  configureAulmodTimerAudio(ruberangisVoiceVolume / 100, ruberangisSeVolume / 100)
  configureShizetsuTimerVolume(ruberangisVoiceVolume / 100, ruberangisSeVolume / 100)
  configureRuberangisTimer({
    leadSeconds: ruberangisLeadSeconds,
    playNextVoice: ruberangisPlayNextVoice,
    metronomeInterval: 0, // 共通メトロノームに一本化
    voiceVolume: ruberangisVoiceVolume / 100,
    seVolume: ruberangisSeVolume / 100,
  })
}

const isTimerActive = () => getRuberangisTimerSnapshot().running ||
  getAulmodTimerSnapshot().running || Boolean(getShizetsuTimerSnapshot().currentPhase)
const resetAudioForStart = () => { stopAudioPreview(); commonMetronome.reset() }
const pulseCommonMetronome = () => {
  const r = getRuberangisTimerSnapshot()
  const a = getAulmodTimerSnapshot()
  const sh = getShizetsuTimerSnapshot()
  const frame = r.running ? { key: 'rube:' + r.phaseIndex, ms: r.remainingMs } :
    a.running ? a.waitingForBlast ? null : a.inCircle ?
      { key: 'aul:avoid', ms: a.avoidRemainingMs } : { key: 'aul:circle', ms: a.circleRemainingMs } :
    sh.currentPhase ? { key: 'shizetsu:' + sh.kind, ms: sh.remainingMs } : null
  commonMetronome.pulse(frame, ruberangisMetronomeInterval, metroVolume,
    isRuberangisAudioPlaying() || isAulmodAudioPlaying() || isShizetsuAudioPlaying(), document.hidden)
}
const settingsVolumeHtml = (label: string, key: string, value: number, test: string, disabled = false) =>
  `<div class="settings-field"><label for="volume-${key}"><span data-volume-label="${key}">${label}：${value}%</span></label>
    <div class="settings-volume-row"><input id="volume-${key}" type="range" min="0" max="100" step="5" value="${value}" data-audio-volume="${key}" ${disabled ? 'disabled' : ''}>
    <button class="settings-preview" type="button" data-audio-preview="${test}" ${disabled || (test !== 'click' && isTimerActive()) ? 'disabled' : ''}>試聴</button></div></div>`

const applyCombatFontScale = () => {
  document.documentElement.style.setProperty(
    '--combat-font-scale',
    String(combatFontScale / 100),
  )
}

// ===== 将来用：音声読み上げ設定 =====
// const getSavedVoiceEnabled = () => {
//   return localStorage.getItem(STORAGE_KEYS.voiceEnabled) === 'true'
// }

const getSavedMonsterId = () => {
  return localStorage.getItem(STORAGE_KEYS.monsterId)
}

const saveSelectedMonsterId = () => {
  const selectedManifestMonster = manifest?.monsters[selectedManifestMonsterIndex]

  if (!selectedManifestMonster) {
    return
  }

  localStorage.setItem(STORAGE_KEYS.monsterId, selectedManifestMonster.id)
}

const findManifestMonsterIndexById = (monsterId: string | null) => {
  if (!manifest || !monsterId) {
    return 0
  }

  const index = manifest.monsters.findIndex((monster) => monster.id === monsterId)

  return index >= 0 ? index : 0
}

// ===== 5. 表示用ユーティリティ =====
// HTML文字列へ安全に埋め込むためのエスケープ処理と、JSON側のkeywordsに基づく色分け処理。

const escapeHtml = (value: string) => {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

const highlightKeywords = (value: string, keywords: Keyword[] = []) => {
  let result = escapeHtml(value)

  keywords.forEach(({ text, style }) => {
    const escapedKeyword = escapeHtml(text)
    const className = `keyword-${escapeHtml(style)}`

    result = result.replaceAll(
      escapedKeyword,
      `<span class="keyword ${className}">${escapedKeyword}</span>`,
    )
  })

  return result
}

const getActionText = (action: Action) => {
  if (typeof action === 'string') {
    return action
  }

  return action.text
}

const getActionMark = (action: Action, index: number) => {
  if (typeof action === 'string') {
    return String(index + 1)
  }

  return action.mark ?? String(index + 1)
}

const clampOpacity = (value: number) => {
  return Math.min(100, Math.max(0, value))
}

const applyOverlayOpacity = () => {
  const value = clampOpacity(overlayOpacity)
  const ratio = value / 100

  const shellBg = 0.01 + ratio * 0.17
  const panelBg = 0.04 + ratio * 0.46
  const cardBg = 0.08 + ratio * 0.52
  const rowBg = 0.16 + ratio * 0.68

  const titlebarBg = 0.08 + ratio * 0.42
  const controlBg = 0.16 + ratio * 0.60
  const controlActiveBg = 0.32 + ratio * 0.48
  const controlHoverBg = 0.42 + ratio * 0.42

  document.body.style.setProperty('--overlay-shell-bg', shellBg.toFixed(2))
  document.body.style.setProperty('--overlay-panel-bg', panelBg.toFixed(2))
  document.body.style.setProperty('--overlay-card-bg', cardBg.toFixed(2))
  document.body.style.setProperty('--overlay-row-bg', rowBg.toFixed(2))

  document.body.style.setProperty('--overlay-titlebar-bg', titlebarBg.toFixed(2))
  document.body.style.setProperty('--overlay-control-bg', controlBg.toFixed(2))
  document.body.style.setProperty('--overlay-control-active-bg', controlActiveBg.toFixed(2))
  document.body.style.setProperty('--overlay-control-hover-bg', controlHoverBg.toFixed(2))
}

const applyDecorations = async () => {
  document.body.classList.toggle('decorations-off', !isDecorated)

  if (!appWindow) {
    return
  }

  try {
    await appWindow.setDecorations(isDecorated)
  } catch (error) {
    console.error('標準タイトルバーの切り替えに失敗しました', error)
  }
}

// ===== 6. 現在選択中データの取得 =====
// selected〜Index をもとに、現在表示対象のモンスター・HP段階を取得する。

const getCurrentMonster = () => {
  return rotationData?.monsters[selectedMonsterIndex]
}

const getCurrentPhase = () => {
  const monster = getCurrentMonster()
  return monster?.phases[selectedPhaseIndex]
}

const getRuberangisLevel = (monster: Monster): RuberangisLevel | null => {
  if (monster.id === 'ruberangis_lv2') {
    return 2
  }

  if (monster.id === 'ruberangis_lv3') {
    return 3
  }

  return null
}

const moveToPhase = (phaseNamePrefix: string) => {
  const monster = getCurrentMonster()

  if (!monster) {
    return
  }

  const phaseIndex = monster.phases.findIndex((phase) =>
    phase.name.startsWith(phaseNamePrefix),
  )

  if (phaseIndex < 0) {
    console.warn(`${phaseNamePrefix} のHP段階が見つかりません`)
    return
  }

  selectedPhaseIndex = phaseIndex
  selectedPatternIndex = 0
  renderApp()
}

// ===== 6.5 ルベランギス・カラミティ開始共通処理 =====
// 画面ボタンとマウスサイドボタンの両方から同じ処理を呼ぶ。
// これにより、タイマー開始とHP段階移動の挙動を1か所で管理できる。

const startRuberangisCalamity = (
  mode: 'circle' | 'grand',
  recoverFromFirstFloor = false,
) => {
  const monster = getCurrentMonster()

  if (!monster) {
    return
  }

  const level = getRuberangisLevel(monster)

  if (!level) {
    return
  }

  resetAudioForStart()
  startRuberangisTimer(mode, level, recoverFromFirstFloor)

  if (mode === 'circle') {
    // サークルカラミティ → HP90%帯
    moveToPhase('HP90')
    return
  }

  // グランドカラミティ → HP50%帯
  moveToPhase('HP50')
}

const isShidoTimerSelected = () =>
  manifest?.monsters[selectedManifestMonsterIndex]?.id === 'shido_timer'

const startShidoBoundary = (phase: ShizetsuPhase, recoverFromFirstFloor = false) => {
  resetAudioForStart()
  startShizetsuTimer(phase, {
    partySize: shizetsuPartySize,
    firstFloorSeconds: shizetsuFirstFloorSeconds,
    recoverFromFirstFloor,
    leadSeconds: ruberangisLeadSeconds,
    voiceVolume: ruberangisVoiceVolume / 100,
    seVolume: ruberangisSeVolume / 100,
    recoveryVolumeScale: 0,
  }, renderApp)
  moveToPhase(phase)
}

// Compact controls retain the same data attributes as the standard controls.
type CompactAction = { label: string; start: string; recover: string; recoveryLabel: string; help: string; color: string; active?: boolean }
const renderCompactTimer = (kind: 'rube' | 'aulmod' | 'shizetsu', running: boolean, actions: CompactAction[], header = '') => {
  const prefix = kind === 'rube' ? 'ruberangis' : kind
  const minus = kind === 'aulmod' ? 'aulmod-minus' : prefix + '-adjust-minus'
  const plus = kind === 'aulmod' ? 'aulmod-plus' : prefix + '-adjust-plus'
  return `
    <section class="ruberangis-timer-panel compact-timer-panel" data-compact-timer="${kind}">
      ${header}
      <div class="compact-timer-grid">
        <div class="compact-timer-view">
          <div class="compact-timer-readout" data-compact-readout data-color="gray">
            <span data-compact-label hidden></span>
            <strong data-compact-number>計測開始待ち</strong>
            <span data-compact-status></span>
          </div>
          <button type="button" class="ruberangis-timer-mini-button ruberangis-timer-stop compact-timer-stop"
            data-${prefix}-stop ${running ? '' : 'disabled'}>停止</button>
        </div>
        <div class="compact-timer-actions">
          ${actions.map(action => `
            <div class="compact-timer-action">
              <button type="button" class="ruberangis-timer-button ${action.color}${action.active ? ' active' : ''}" ${action.start}>${action.label}</button>
              <button type="button" class="ruberangis-timer-adjust-button ${action.color}" ${action.recover}
                title="${escapeHtml(action.help)}" aria-label="${escapeHtml(action.recoveryLabel + '：' + action.help)}">${action.recoveryLabel}</button>
            </div>`).join('')}
          <div class="ruberangis-timer-adjust-buttons">
            <button type="button" class="ruberangis-timer-adjust-button" data-${minus} ${running ? '' : 'disabled'}>−0.5秒</button>
            <button type="button" class="ruberangis-timer-adjust-button" data-${plus} ${running ? '' : 'disabled'}>＋0.5秒</button>
          </div>
        </div>
      </div>
    </section>`
}

const updateCompactTimerDisplay = () => {
  if (!compactTimerLayout) return
  const panel = document.querySelector<HTMLElement>('[data-compact-timer]')
  if (!panel) return
  const r = getRuberangisTimerSnapshot()
  const a = getAulmodTimerSnapshot()
  const sh = getShizetsuTimerSnapshot()
  const kind = panel.dataset.compactTimer
  const readout = kind === 'rube' ? (r.running ? rubeReadout(r, ruberangisLeadSeconds) : idleReadout())
    : kind === 'aulmod' ? (a.running ? aulReadout(a) : idleReadout())
    : sh.currentPhase ? shizetsuReadout(sh) : idleReadout(sh.finished)
  const status = kind === 'rube' && r.running ? (r.mode === 'circle' ? 'サークル' : 'グランド')
    : kind === 'shizetsu' && sh.currentPhase ? sh.currentPhase + ' フェーズ' : ''
  const view = document.querySelector<HTMLElement>('[data-compact-readout]')
  const number = document.querySelector<HTMLElement>('[data-compact-number]')
  const label = document.querySelector<HTMLElement>('[data-compact-label]')
  const statusEl = document.querySelector<HTMLElement>('[data-compact-status]')
  if (view) view.dataset.color = readout.color
  if (number) {
    const value = formatReadout(readout)
    if (number.textContent !== value) number.textContent = value
    number.classList.toggle('word', Boolean(readout.word))
  }
  if (label) {
    if (label.textContent !== readout.label) label.textContent = readout.label
    label.hidden = !readout.label
  }
  if (statusEl) {
    if (statusEl.textContent !== status) statusEl.textContent = status
    statusEl.hidden = !status
  }
}

const renderShizetsuTimer = () => {
  const { currentPhase, finished } = getShizetsuTimerState()
  if (compactTimerLayout) {
    const header = `<div class="compact-shizetsu-header">
      <div class="shizetsu-party-controls">
        <span class="${shizetsuPartySize === 4 ? 'selected' : ''}">4人用</span>
        <button type="button" class="shizetsu-party-switch" role="switch"
          aria-label="8人用タイマー" aria-checked="${shizetsuPartySize === 8}"
          data-shizetsu-party ${currentPhase ? 'disabled' : ''}></button>
        <span class="${shizetsuPartySize === 8 ? 'selected' : ''}">8人用</span>
      </div>
      <label class="shizetsu-rotation-toggle"><input type="checkbox" data-shido-rotation ${showShidoTimerRotation ? 'checked' : ''}>
        <span>ローテ表を表示</span></label>
    </div>`
    return renderCompactTimer('shizetsu', Boolean(currentPhase), (['HP50', 'HP25'] as const).map(phase => ({
      label: phase + ' 死絶開始', start: 'data-shizetsu-phase="' + phase + '" aria-pressed="' + (currentPhase === phase) + '"',
      recover: 'data-shizetsu-phase="' + phase + '" data-shizetsu-recover',
      recoveryLabel: phase + ' 押し忘れ', help: '初回の床が出ている間に押す',
      color: 'shizetsu-' + phase.toLowerCase(), active: currentPhase === phase,
    })), header)
  }
  const buttons = (['HP50', 'HP25'] as const).map((phase) => `
    <button type="button" data-shizetsu-phase="${phase}"
      class="ruberangis-timer-button shizetsu-${phase.toLowerCase()}${currentPhase === phase ? ' active' : ''}"
      aria-pressed="${currentPhase === phase}">
      ${phase}の死絶タイマー
    </button>
  `).join('')
  const recoveryButtons = (['HP50', 'HP25'] as const).map((phase) => `
    <button type="button" data-shizetsu-phase="${phase}" data-shizetsu-recover
      class="ruberangis-timer-adjust-button shizetsu-${phase.toLowerCase()}">
      ${phase} 押し忘れ用｜初回の床が出ている間に押す
    </button>
  `).join('')
  const status = currentPhase ? `🔊 ${currentPhase}の死絶タイマー動作中`
    : finished ? '境界終了' : '🔇 停止中'

  return `
    <section class="ruberangis-timer-panel">
      <div class="shizetsu-party-controls">
        <span class="${shizetsuPartySize === 4 ? 'selected' : ''}">4人用</span>
        <button type="button" class="shizetsu-party-switch" role="switch"
          aria-label="8人用タイマー" aria-checked="${shizetsuPartySize === 8}"
          data-shizetsu-party ${currentPhase ? 'disabled' : ''}></button>
        <span class="${shizetsuPartySize === 8 ? 'selected' : ''}">8人用</span>
      </div>
      <div class="ruberangis-timer-main-buttons">${buttons}</div>
      <div class="ruberangis-timer-adjust-buttons">${recoveryButtons}</div>
      <div class="ruberangis-timer-adjust-buttons">
        <button type="button" class="ruberangis-timer-adjust-button"
          data-shizetsu-adjust-minus ${currentPhase ? '' : 'disabled'}>−0.5秒</button>
        <button type="button" class="ruberangis-timer-adjust-button"
          data-shizetsu-adjust-plus ${currentPhase ? '' : 'disabled'}>＋0.5秒</button>
      </div>
      <div class="ruberangis-timer-status-row">
        <p class="ruberangis-timer-status ${currentPhase ? 'is-running' : 'is-stopped'}"
          role="status">${status}</p>
        <label class="shizetsu-rotation-toggle">
          <input type="checkbox" data-shido-rotation ${showShidoTimerRotation ? 'checked' : ''}>
          <span>ローテ表を表示</span>
        </label>
        <button type="button" class="ruberangis-timer-mini-button ruberangis-timer-stop"
          data-shizetsu-stop ${currentPhase ? '' : 'disabled'}>停止</button>
      </div>
    </section>
  `
}

const getPhaseLayoutClass = (phase: Phase) => {
  if (phase.layout?.strategy) {
    return phase.layout.splitCenter ? ' layout-columns-3 strategy-grid split-center' : ' layout-columns-3 strategy-grid'
  }
  const columns = phase.layout?.columns

  if (columns === 1) {
    return ' layout-columns-1'
  }

  if (columns === 2) {
    return ' layout-columns-2'
  }

  if (columns === 4) {
    return ' layout-columns-4'
  }

  if (columns === 5) {
    return ' layout-columns-5'
  }

  if (columns === 6) {
    return ' layout-columns-6'
  }

  return ' layout-columns-3'
}

const getPatternSpanClass = (pattern: Pattern, patternIndex: number, phase: Phase) => {
  if (pattern.span === 'full') {
    return ' span-full'
  }

  if (pattern.span === 2) {
    return ' span-two'
  }

  if (!phase.layout?.columns && (patternIndex >= 3 || pattern.id === 'prison')) {
    return ' span-full'
  }

  return ''
}

// ===== 7. 描画：ローディング / エラー =====
// 初期読み込み中・データ読み込み失敗時の画面を描画する。

const renderLoading = () => {
  app.innerHTML = `
    <main class="app">
      <header class="app-header">
        <p class="eyebrow">Rotation Sigil</p>
        <p class="subtitle">ローテ表を読み込み中...</p>
      </header>
    </main>
  `
}

const renderError = (message: string) => {
  app.innerHTML = `
    <main class="app">
      <header class="app-header">
        <p class="eyebrow">Rotation Sigil</p>
        <p class="subtitle error">読み込みに失敗しました</p>
      </header>

      <section class="panel">
        <h2>エラー</h2>
        <p>${escapeHtml(message)}</p>
        <p class="hint">
          public/data/manifest.json と public/data/monsters/*.json が存在するか、JSONのカンマ抜けなどがないか確認してください。
        </p>
      </section>
    </main>
  `
}

// ===== 8. 描画：メイン画面 =====
// 現在選択中のボス・HP段階・ローテをもとに、タブ・ローテカード・ボス選択を描画する。
// Web版では一覧表示、スマホ/TauriではCSS側で選択中ローテのみ表示する。

const updateAulmodTimerDisplay = () => {
  const snapshot = getAulmodTimerSnapshot()
  const format = (ms: number) => (Math.ceil(ms / 100) / 10).toFixed(1) + '秒'
  const circle = document.querySelector<HTMLElement>('[data-aulmod-circle-time]')
  const avoid = document.querySelector<HTMLElement>('[data-aulmod-avoid-time]')
  const status = document.querySelector<HTMLElement>('[data-aulmod-status]')
  if (circle) circle.textContent = snapshot.running
    ? format(snapshot.circleRemainingMs) : '—'
  if (avoid) avoid.textContent = !snapshot.running ? '—'
    : snapshot.waitingForBlast ? '判定待ち' : format(snapshot.avoidRemainingMs)
  if (status) status.textContent = !snapshot.running ? '停止中'
    : snapshot.waitingForBlast ? '避難期限・爆発確認まで陣内'
    : snapshot.inCircle ? '円陣中・指定色へ避難' : '計測中'
}

const beginAulmodTimer = (recover: boolean) => {
  resetAudioForStart()
  startAulmodTimer(recover, updateAulmodTimerDisplay, {
    level: getCurrentMonster()?.id === 'aulmod_lv2' ? 2 : 3, startDelayMs: aulmodStartDelay,
    voiceVolume: ruberangisVoiceVolume / 100, seVolume: ruberangisSeVolume / 100, preserveSignalTail: true,
  })
  // 通常開始で95%帯から円舞帯へ。50%帯・押し忘れ時は現在のタブを維持。
  const monster = getCurrentMonster()
  if (!recover && monster?.id === 'aulmod_lv3' && getCurrentPhase()?.id === 'hp95') {
    const circlePhaseIndex = monster.phases.findIndex((phase) => phase.id === 'hp75')
    if (circlePhaseIndex >= 0) {
      selectedPhaseIndex = circlePhaseIndex
      selectedPatternIndex = 0
    }
  }
  renderApp()
}

const renderApp = () => {
  if (!rotationData) {
    renderError('rotationData が空です')
    return
  }

  const monster = getCurrentMonster()

  if (!monster) {
    renderError('monster が見つかりません')
    return
  }

  const phase = getCurrentPhase()

  if (!phase) {
    renderError('phase が見つかりません')
    return
  }

  const settingsScroll = document.querySelector<HTMLElement>('.settings-panel')?.scrollTop ?? 0
  const levelText = monster.level ? ` ${escapeHtml(monster.level)}` : ''
  const ruberangisLevel = getRuberangisLevel(monster)
  const ruberangisTimerSnapshot = ruberangisLevel
    ? getRuberangisTimerSnapshot()
    : null

  const monsterOptionsHtml = manifest?.monsters
  .map((manifestMonster, index) => {
    const selected = index === selectedManifestMonsterIndex ? ' selected' : ''

    return `
      <option value="${index}"${selected}>
        ${escapeHtml(manifestMonster.name)}
      </option>
    `
  })
  .join('') ?? ''

  const phaseTabsHtml = monster.phases
    .map((phaseItem, index) => {
      const isActive = index === selectedPhaseIndex ? ' active' : ''
      const phaseClass = ` phase-${phaseItem.id}`

      return `
        <button class="tab phase-tab${phaseClass}${isActive}" type="button" data-phase-index="${index}">
          ${escapeHtml(phaseItem.name)}
        </button>
      `
    })
    .join('')

  const isAulmodLv3 = monster.id === 'aulmod_lv3'
  const renderRotationCards = (phase: Phase, selected: number) => phase.patterns
    .map((pattern, patternIndex) => {
      const isActive = patternIndex === selected ? ' active' : ''
      const spanClass = getPatternSpanClass(pattern, patternIndex, phase)
      const actionColumnsClass = pattern.actionColumns === 4 ? ' action-columns-4' : ''
      const inlineClass = pattern.inline ? ' inline-actions' : ''
      const noteHtml = pattern.note ? '<p class="strategy-note">' + highlightKeywords(pattern.note, monster.keywords) + '</p>' : ''
      if (pattern.noteOnly) {
        return '<article class="rotation-card span-full strategy-note-only"><h4>' + highlightKeywords(pattern.name, monster.keywords) + '</h4>' + noteHtml + '</article>'
      }

  const actionsHtml = pattern.actions
    .map((action, actionIndex) => {
      const actionMark = getActionMark(action, actionIndex)
      const actionText = getActionText(action)

      return `
        <li>
          <span class="action-index">${escapeHtml(actionMark)}</span>
          <span class="action-text">${highlightKeywords(actionText, monster.keywords)}</span>
        </li>
      `
    })
    .join('')

      return `
        <article class="rotation-card${isActive}${spanClass}" data-pattern-card-index="${patternIndex}">
          <div class="rotation-card-header">
            <span class="tab-id">${escapeHtml(pattern.id)}</span>
            <h4>${escapeHtml(pattern.name)}</h4>
          </div>

          <ol class="action-list compact${actionColumnsClass}${inlineClass}">
            ${actionsHtml}
          </ol>
          ${noteHtml}
        </article>
      `
    })
    .join('')

  const rotationCardsHtml = renderRotationCards(phase, selectedPatternIndex)
  const rotationGridHtml = isAulmodLv3
    ? `<div class="aulmod-rotation-stack">${monster.phases.map((item, index) => {
        const active = index === selectedPhaseIndex
        return `<div class="rotation-list-grid${getPhaseLayoutClass(item)}${active ? '' : ' aulmod-hidden-phase'}"
          ${active ? '' : 'aria-hidden="true" inert'}>${renderRotationCards(item, active ? selectedPatternIndex : -1)}</div>`
      }).join('')}</div>`
    : `<div class="rotation-list-grid${getPhaseLayoutClass(phase)}">${rotationCardsHtml}</div>`

  const aulmodRunning = getAulmodTimerSnapshot().running
  const aulmodTimerHtml = (isAulmodLv3 || monster.id === 'aulmod_lv2') ? compactTimerLayout
    ? renderCompactTimer('aulmod', aulmodRunning, [{
      label: '終わりなき運命の円舞', start: 'data-aulmod-start', recover: 'data-aulmod-recover',
      recoveryLabel: '円舞押し忘れ', help: '円陣出現の約1秒後に押す', color: 'ruberangis-timer-circle', active: aulmodRunning,
    }]) : `
    <section class="ruberangis-timer-panel aulmod-timer-panel">
      <div class="aulmod-timer-readouts">
        <div class="aulmod-readout aulmod-circle-readout">
          <span>次の円陣出現</span>
          <strong data-aulmod-circle-time>—</strong>
        </div>
        <div class="aulmod-readout aulmod-avoid-readout">
          <span>避難期限（暫定）</span>
          <strong data-aulmod-avoid-time>—</strong>
        </div>
      </div>
      <button class="ruberangis-timer-button ruberangis-timer-circle aulmod-main-button"
        type="button" data-aulmod-start>終わりなき運命の円舞</button>
      <button class="ruberangis-timer-adjust-button aulmod-recover-button"
        type="button" data-aulmod-recover>押し忘れ用｜円陣出現の約1秒後に押す</button>
      <div class="ruberangis-timer-adjust-buttons">
        <button class="ruberangis-timer-adjust-button" type="button" data-aulmod-minus ${aulmodRunning ? '' : 'disabled'}>−0.5秒</button>
        <button class="ruberangis-timer-adjust-button" type="button" data-aulmod-plus ${aulmodRunning ? '' : 'disabled'}>＋0.5秒</button>
      </div>
      <div class="ruberangis-timer-status-row">
        <p class="ruberangis-timer-status ${aulmodRunning ? 'is-running' : 'is-stopped'}" data-aulmod-status>停止中</p>
        <button class="ruberangis-timer-mini-button ruberangis-timer-stop" type="button" data-aulmod-stop ${aulmodRunning ? '' : 'disabled'}>停止</button>
      </div>
    </section>` : ''

  const ruberangisTimerHtml = ruberangisLevel
    ? (() => {
        const isRunning = ruberangisTimerSnapshot?.running ?? false
        const mode = ruberangisTimerSnapshot?.mode ?? null

        if (compactTimerLayout) return renderCompactTimer('rube', isRunning, [
          { label: 'サークルカラミティ', start: 'data-ruberangis-circle', recover: 'data-ruberangis-recover-circle',
            recoveryLabel: 'サークル押し忘れ', help: '初回の黄色床が出ている間に押す', color: 'ruberangis-timer-circle', active: mode === 'circle' },
          { label: 'グランドカラミティ', start: 'data-ruberangis-grand', recover: 'data-ruberangis-recover-grand',
            recoveryLabel: 'グランド押し忘れ', help: '初回の虹床が出ている間に押す', color: 'ruberangis-timer-grand', active: mode === 'grand' },
        ])

        const statusText =
          isRunning && mode === 'circle'
            ? '🔊 サークルカラミティタイマー読み上げ中'
            : isRunning && mode === 'grand'
              ? '🔊 グランドカラミティタイマー読み上げ中'
              : '🔇 停止中'

        const statusClass = isRunning ? ' is-running' : ' is-stopped'

        return `
          <section class="ruberangis-timer-panel">
            <div class="ruberangis-timer-main-buttons">
              <button
                class="ruberangis-timer-button ruberangis-timer-circle"
                type="button"
                data-ruberangis-circle
              >
                サークルカラミティ
              </button>

              <button
                class="ruberangis-timer-button ruberangis-timer-grand"
                type="button"
                data-ruberangis-grand
              >
                グランドカラミティ
              </button>
            </div>

            <div class="ruberangis-timer-main-buttons ruberangis-timer-adjust-buttons">
              <button class="ruberangis-timer-adjust-button ruberangis-timer-circle"
                type="button" data-ruberangis-recover-circle>
                押し忘れ用｜初回の黄色床が出ている間に押す
              </button>
              <button class="ruberangis-timer-adjust-button ruberangis-timer-grand"
                type="button" data-ruberangis-recover-grand>
                押し忘れ用｜初回の虹床が出ている間に押す
              </button>
            </div>

            <div class="ruberangis-timer-adjust-buttons">
              <button
                class="ruberangis-timer-adjust-button"
                type="button"
                data-ruberangis-adjust-minus
                ${isRunning ? '' : 'disabled'}
              >
                -0.5秒
              </button>

              <button
                class="ruberangis-timer-adjust-button"
                type="button"
                data-ruberangis-adjust-plus
                ${isRunning ? '' : 'disabled'}
              >
                +0.5秒
              </button>
            </div>

            <div class="ruberangis-timer-status-row">
              <p class="ruberangis-timer-status${statusClass}">
                ${statusText}
              </p>

              <button
                class="ruberangis-timer-mini-button ruberangis-timer-stop"
                type="button"
                data-ruberangis-stop
                ${isRunning ? '' : 'disabled'}
              >
                停止
              </button>
            </div>
          </section>
        `
      })()
    : ''

  const shidoTimerSelected = isShidoTimerSelected()
  const shizetsuTimerHtml = shidoTimerSelected ? renderShizetsuTimer() : ''
  const rotationVisible = !shidoTimerSelected || showShidoTimerRotation
  const timerHtml = shizetsuTimerHtml + ruberangisTimerHtml + aulmodTimerHtml
  const rotationHtml = rotationVisible ? `
    <div class="list-header phase-header">
      <div class="tabs phase-tabs phase-tabs-inline">${phaseTabsHtml}</div>
    </div>
    ${rotationGridHtml}
  ` : ''

const boundedRotationHtml = timerHtml && rotationHtml
    ? '<div class="timer-rotation-scroll">' + rotationHtml + '</div>' : rotationHtml

const settingsPanelHtml = isSettingsOpen
  ? `
    <section class="settings-panel">
      <div class="settings-header">
        <h3>設定</h3>
        <button class="settings-close-button" type="button" data-settings-close>
          ×
        </button>
      </div>

      <div class="settings-body">
        <label class="settings-field">
          <span>不透明度</span>
          <input
            type="range"
            min="0"
            max="100"
            value="${overlayOpacity}"
            data-opacity-slider
          >
      </label>
      <label class="settings-field">
          <span data-font-scale-label>文字サイズ：${combatFontScale}%</span>
          <input
            type="range"
            min="100"
            max="150"
            step="5"
            value="${combatFontScale}"
            data-font-scale-slider
          >
      </label>

      <div class="settings-choice-row" role="group" aria-label="タイマーとローテーションの表示順">
        <span>表示順</span>
        <div class="settings-choice-buttons">
          ${(['rotation', 'timer'] as const).map(order => `
            <label class="layout-choice">
              <input type="radio" name="timer-position" value="${order}" ${timerAboveRotation === (order === 'timer') ? 'checked' : ''} data-timer-position>
              <span class="layout-choice-card">
                <span class="layout-preview layout-preview-order" aria-hidden="true">
                  ${(order === 'rotation' ? ['rotation', 'timer'] : ['timer', 'rotation']).map(part =>
                    `<span class="preview-part preview-${part}">${part === 'timer' ? 'タイマー' : 'ローテーション'}</span>`).join('')}
                </span>
                <span class="layout-choice-label">${order === 'rotation' ? 'ローテが上' : 'タイマーが上'}</span>
              </span>
            </label>`).join('')}
        </div>
      </div>
      <div class="settings-choice-row" role="group" aria-label="タイマー配置">
        <span>タイマー配置</span>
        <div class="settings-choice-buttons">
          ${(['standard', 'compact'] as const).map(layout => `
            <label class="layout-choice">
              <input type="radio" name="timer-layout" value="${layout}" ${compactTimerLayout === (layout === 'compact') ? 'checked' : ''} data-timer-layout>
              <span class="layout-choice-card">
                <span class="layout-preview layout-preview-${layout}" aria-hidden="true">
                  <span class="preview-readout"><strong>18.5</strong>${layout === 'compact' ? '<span class="preview-stop"></span>' : ''}</span>
                  <span class="preview-buttons"><span></span><span></span><span></span><span></span><span></span>${layout === 'standard' ? '<span class="preview-stop"></span>' : ''}</span>
                </span>
                <span class="layout-choice-label">${layout === 'standard' ? '標準（縦型）' : 'コンパクト（横型）'}</span>
              </span>
            </label>`).join('')}
        </div>
      </div>
      <section class="settings-group">
        <h4>共通音声設定</h4>
        ${settingsVolumeHtml('音声案内の音量', 'voice', ruberangisVoiceVolume, 'voice')}
        ${settingsVolumeHtml('時報の音量', 'signal', ruberangisSeVolume, 'signal')}
        <div class="settings-choice-row">
          <span>メトロノーム</span>
          <div class="settings-choice-buttons settings-choice-buttons-3">
            ${([0, 10, 5] as const).map(value => `<label class="settings-choice"><input type="radio" name="ruberangis-metronome" value="${value}" ${ruberangisMetronomeInterval === value ? 'checked' : ''} data-ruberangis-metronome><span>${value ? value + '秒毎' : 'OFF'}</span></label>`).join('')}
          </div>
        </div>
        ${settingsVolumeHtml('メトロノームの音量', 'metro', metroVolume, 'metro', !ruberangisMetronomeInterval)}
        ${settingsVolumeHtml('ボタン操作音の音量', 'click', getClickVolume(), 'click')}
        ${isTimerActive() ? '<small>計測中は音声・時報・メトロノームの試聴はできません。</small>' : ''}
      </section>
      <section class="settings-group">
        <h4>ルベランギス設定</h4>
        <div class="settings-choice-row">
          <span>事前読み上げ（ルベランギス／死絶の境界終了）</span>
          <div class="settings-choice-buttons">
            ${([7, 10] as const).map(value => `<label class="settings-choice"><input type="radio" name="ruberangis-lead" value="${value}" ${ruberangisLeadSeconds === value ? 'checked' : ''} data-ruberangis-lead><span>${value}秒前</span></label>`).join('')}
          </div>
        </div>
        <label class="settings-check"><input type="checkbox" ${ruberangisPlayNextVoice ? 'checked' : ''} data-ruberangis-next-voice><span>次床案内を再生する</span></label>
      </section>
      <section class="settings-group">
        <h4>アウルモッド設定</h4>
        <div class="settings-choice-row">
          <span>開始猶予時間</span>
          <div class="settings-choice-buttons settings-choice-buttons-5">
            ${[0,500,1000,1500,2000].map(value => `<label class="settings-choice"><input type="radio" name="aulmod-delay" value="${value}" ${aulmodStartDelay === value ? 'checked' : ''} data-aulmod-delay><span>${value ? '＋' + (value/1000).toFixed(1) + '秒' : '同時'}</span></label>`).join('')}
          </div>
          <small>吹き出しと同時なら同時、消える間際なら＋2.0秒。</small>
        </div>
      </section>
      <section class="settings-group">
        <h4>シドー死絶設定</h4>
        <div class="settings-choice-row">
          <span>初回床まで（開始猶予）</span>
          <div class="settings-choice-buttons settings-choice-buttons-3">
            ${([6, 5, 4] as const).map((seconds) => `<label class="settings-choice"><input type="radio" name="shizetsu-first-floor" value="${seconds}" ${shizetsuFirstFloorSeconds === seconds ? 'checked' : ''} data-shizetsu-first-floor><span>${seconds}秒</span></label>`).join('')}
          </div>
          <small>6秒は吹き出しの瞬間、5秒は約1秒後、4秒は消える頃が目安。</small>
        </div>
      </section>

      <label class="settings-check">
        <input
          type="checkbox"
          ${isDecorated ? 'checked' : ''}
          data-decorations-toggle
        >
        <span>標準タイトルバーを表示（非常用）</span>
      </label>

        <p class="settings-note">
            標準タイトルバー表示は、自作バーで移動・終了ができなくなった場合の退避用です。
        </p>
        <p class="settings-note" data-app-credits>
  Rotation Sigil ${APP_VERSION}<br>
  企画・開発：mentha0608<br>
  CN：マイナ・キノ・ざらめ<br>
  開発協力：ChatGPT（相棒）<br>
  音声案内：VOICEVOX:四国めたん<br>
  操作音：Kenney（CC0）
</p>
      </div>
    </section>
  `
  : ''

  app.innerHTML = `
    <main class="app">
  ${!isDecorated ? `
    <div class="custom-titlebar">
      <div class="custom-titlebar-drag" data-custom-titlebar data-tauri-drag-region>
        <span class="custom-titlebar-title">Rotation Sigil</span>
      </div>

      <div class="custom-titlebar-tools">
        <select class="custom-titlebar-select" data-monster-select>
          ${monsterOptionsHtml}
        </select>

        <button
          class="custom-titlebar-icon-button"
          type="button"
          data-settings-open
          aria-label="設定"
        >
          ⚙
        </button>

        <button
          class="custom-titlebar-icon-button"
          type="button"
          data-window-minimize
          aria-label="最小化"
        >
          −
        </button>

        <button
          class="custom-titlebar-icon-button custom-titlebar-close-button"
          type="button"
          data-window-close
          aria-label="閉じる"
        >
          ×
        </button>
      </div>
    </div>
  ` : ''}

      <header class="app-header">
        <p class="eyebrow">Rotation Sigil</p>
        <p class="subtitle">ボスローテーション確認ツール / ${APP_VERSION}</p>
      </header>

      <section class="panel">
        <div class="monster-header">
          <div>
            <h2>${shidoTimerSelected ? `シドー（死絶タイマー）｜${shizetsuPartySize}人用` : escapeHtml(monster.name) + levelText}</h2>
            <p class="version">Data version: ${escapeHtml(rotationData.version)}</p>
          </div>

          ${isDecorated ? `
          <div class="monster-tools">
            <label class="monster-select-label">
              <span>ボス選択</span>
              <select class="monster-select" data-monster-select>
                ${monsterOptionsHtml}
              </select>
            </label>

            <button class="settings-open-button" type="button" data-settings-open>
              ⚙ 設定
            </button>
          </div>
        ` : ''}
        </div>
        <section class="list-panel${timerHtml ? ' has-timer' : ''}">
          ${timerAboveRotation ? timerHtml + boundedRotationHtml : boundedRotationHtml + timerHtml}
        </section>

        ${settingsPanelHtml}

      </section>
    </main>
  `

  bindEvents()
  const settings = document.querySelector<HTMLElement>('.settings-panel')
  if (settings) settings.scrollTop = settingsScroll
  updateAulmodTimerDisplay()
  updateCompactTimerDisplay()
}

// ===== 9. スマホ用スクロール補助 =====
// スマホ表示でローテ切替時に表示位置を補正する。
// Tauri overlayでは位置固定を優先するため、必要に応じて無効化する。

const scrollToRotationPanel = () => {
  if (!window.matchMedia('(max-width: 720px)').matches) {
    return
  }

  const panel = document.querySelector<HTMLElement>('.list-panel')

  if (!panel) {
    return
  }

  panel.scrollIntoView({
    behavior: 'smooth',
    block: 'start',
  })
}

// ===== 9.5 ショートカット ======
const movePhase = (direction: 1 | -1) => {
  const monster = getCurrentMonster()

  if (!monster) {
    return
  }

  selectedPhaseIndex =
    (selectedPhaseIndex + direction + monster.phases.length) % monster.phases.length

  selectedPatternIndex = 0

  renderApp()
}

const startTimerShortcut = (isUpper: boolean) => {
  const monster = getCurrentMonster()
  if (!monster) return false

  if (isShidoTimerSelected()) {
    playButtonClick()
    startShidoBoundary(isUpper ? 'HP50' : 'HP25')
    return true
  }

  if (monster.id === 'aulmod_lv3' || monster.id === 'aulmod_lv2') {
    playButtonClick()
    beginAulmodTimer(!isUpper)
    return true
  }

  if (getRuberangisLevel(monster)) {
    playButtonClick()
    startRuberangisCalamity(isUpper ? 'circle' : 'grand')
    return true
  }

  return false
}

window.addEventListener('keydown', async (event) => {
  if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'd') {
    event.preventDefault()
    isDecorated = !isDecorated
    localStorage.setItem(STORAGE_KEYS.decorated, String(isDecorated))
    await applyDecorations()
    renderApp()
    return
  }

  const target = event.target

  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return
  }

  if (
    event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey &&
    (event.code === 'F9' || event.code === 'F10')
  ) {
    if (!event.repeat && startTimerShortcut(event.code === 'F9')) {
      event.preventDefault()
    }
    return
  }

  if (event.ctrlKey && event.key === ',') {
    event.preventDefault()
    isSettingsOpen = !isSettingsOpen
    if (!isSettingsOpen) stopAudioPreview()
    renderApp()
    return
  }

  if (event.key === '@') {
    event.preventDefault()
    movePhase(-1)
    return
  }

  if (event.key === '[') {
    event.preventDefault()
    movePhase(1)
    return
  }

  if (event.key === ',') {
    event.preventDefault()
    movePhase(-1)
    return
  }

  if (event.key === '.') {
    event.preventDefault()
    movePhase(1)
  }
})

// ===== 9.6 マウスホイールでHP段階切り替え =====
// ホイール上：前のHP段階へ
// ホイール下：次のHP段階へ
//
// マウスホイールは1回の操作で複数イベントが発生する場合があるため、
// 短いクールタイムを設けて一気に何段階も移動するのを防ぐ。

let isWheelLocked = false

window.addEventListener('wheel', (event) => {
  // 設定画面を開いている間はHP段階を切り替えない
  if (isSettingsOpen) {
    return
  }

  // 小さすぎる入力は無視する
  if (Math.abs(event.deltaY) < 10) {
    return
  }

  // 連続入力による飛びすぎ防止
  if (isWheelLocked) {
    return
  }

  isWheelLocked = true

  if (event.deltaY < 0) {
    // ホイール上 → 前のHP段階
    movePhase(-1)
  } else {
    // ホイール下 → 次のHP段階
    movePhase(1)
  }

  setTimeout(() => {
    isWheelLocked = false
  }, 150)
})

// ===== 9.7 マウスサイドボタンでタイマー開始 =====
// 上側（button 4）と下側（button 3）をボス画面の左・右の開始ボタンに対応させる。

window.addEventListener('mousedown', (event) => {
  if (event.button !== 4 && event.button !== 3) return

  if (startTimerShortcut(event.button === 4)) event.preventDefault()
})

// ===== 10. イベント設定 =====
// HP段階ボタン、ローテボタン、ローテカード、ボス選択セレクトの操作を設定する。

const bindEvents = () => {
  const phaseButtons = document.querySelectorAll<HTMLButtonElement>('[data-phase-index]')
  const patternButtons = document.querySelectorAll<HTMLButtonElement>('[data-pattern-index]')
  const patternCards = document.querySelectorAll<HTMLElement>('[data-pattern-card-index]')
  const monsterSelect = document.querySelector<HTMLSelectElement>('[data-monster-select]')
  const settingsOpenButton = document.querySelector<HTMLButtonElement>('[data-settings-open]')
  const settingsCloseButton = document.querySelector<HTMLButtonElement>('[data-settings-close]')
  const opacitySlider = document.querySelector<HTMLInputElement>('[data-opacity-slider]')
  const fontScaleSlider = document.querySelector<HTMLInputElement>('[data-font-scale-slider]')
  const ruberangisLeadRadios =
    document.querySelectorAll<HTMLInputElement>('[data-ruberangis-lead]')
  const ruberangisNextVoiceToggle =
    document.querySelector<HTMLInputElement>('[data-ruberangis-next-voice]')
  const ruberangisMetronomeRadios =
    document.querySelectorAll<HTMLInputElement>('[data-ruberangis-metronome]')
  // 将来用：音声読み上げ
  // const voiceToggle =
  //   document.querySelector<HTMLInputElement>('[data-voice-toggle]')
  const decorationsToggle = document.querySelector<HTMLInputElement>('[data-decorations-toggle]')
  const windowMinimizeButton = document.querySelector<HTMLButtonElement>('[data-window-minimize]')
  const windowCloseButton = document.querySelector<HTMLButtonElement>('[data-window-close]')
  const ruberangisCircleButton =
    document.querySelector<HTMLButtonElement>('[data-ruberangis-circle]')
  const ruberangisGrandButton =
    document.querySelector<HTMLButtonElement>('[data-ruberangis-grand]')
  const ruberangisAdjustMinusButton =
    document.querySelector<HTMLButtonElement>('[data-ruberangis-adjust-minus]')
  const ruberangisAdjustPlusButton =
    document.querySelector<HTMLButtonElement>('[data-ruberangis-adjust-plus]')
  const ruberangisStopButton =
    document.querySelector<HTMLButtonElement>('[data-ruberangis-stop]')

  windowMinimizeButton?.addEventListener('click', async () => {
    await appWindow?.minimize()
  })

  windowCloseButton?.addEventListener('click', async () => {
    await appWindow?.close()
  })

  decorationsToggle?.addEventListener('change', async () => {
    isDecorated = decorationsToggle.checked
    localStorage.setItem(STORAGE_KEYS.decorated, String(isDecorated))
    await applyDecorations()
  })

  opacitySlider?.addEventListener('input', () => {
    overlayOpacity = clampOpacity(Number(opacitySlider.value))
    localStorage.setItem(STORAGE_KEYS.overlayOpacity, String(overlayOpacity))
    applyOverlayOpacity()
  })

  const fontScaleLabel = document.querySelector<HTMLElement>('[data-font-scale-label]')
  fontScaleSlider?.addEventListener('input', () => {
    combatFontScale = Number(fontScaleSlider.value)
    localStorage.setItem(STORAGE_KEYS.combatFontScale, String(combatFontScale))
    applyCombatFontScale()

    if (fontScaleLabel) fontScaleLabel.textContent = `文字サイズ：${combatFontScale}%`
  })

  document.querySelectorAll<HTMLInputElement>('[data-timer-position]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return
      timerAboveRotation = radio.value === 'timer'
      localStorage.setItem(STORAGE_KEYS.timerAboveRotation, String(timerAboveRotation))
      // 表示順だけを変更。計測・音声には触れない。
      renderApp()
      document.querySelector<HTMLInputElement>(`[data-timer-position][value="${radio.value}"]`)?.focus()
    })
  })

  document.querySelectorAll<HTMLInputElement>('[data-timer-layout]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return
      compactTimerLayout = radio.value === 'compact'
      localStorage.setItem(STORAGE_KEYS.compactTimerLayout, String(compactTimerLayout))
      renderApp()
      document.querySelector<HTMLInputElement>(`[data-timer-layout][value="${radio.value}"]`)?.focus()
    })
  })

  document.querySelectorAll<HTMLInputElement>('[data-shizetsu-first-floor]').forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return

      shizetsuFirstFloorSeconds = parseShizetsuFirstFloorSeconds(radio.value)
      localStorage.setItem(STORAGE_KEYS.shizetsuFirstFloorSeconds, String(shizetsuFirstFloorSeconds))
    })
  })

  ruberangisLeadRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return

      ruberangisLeadSeconds = radio.value === '10' ? 10 : 7
      localStorage.setItem(
        STORAGE_KEYS.ruberangisLeadSeconds,
        String(ruberangisLeadSeconds),
      )
      applyRuberangisTimerSettings()
    })
  })

  ruberangisNextVoiceToggle?.addEventListener('change', () => {
    ruberangisPlayNextVoice = ruberangisNextVoiceToggle.checked
    localStorage.setItem(
      STORAGE_KEYS.ruberangisPlayNextVoice,
      String(ruberangisPlayNextVoice),
    )
    applyRuberangisTimerSettings()
  })

  ruberangisMetronomeRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return

      const value = Number(radio.value)
      ruberangisMetronomeInterval = value === 5 || value === 10 ? value : 0
      localStorage.setItem(
        STORAGE_KEYS.ruberangisMetronomeInterval,
        String(ruberangisMetronomeInterval),
      )
      applyRuberangisTimerSettings()
      commonMetronome.reset()
      renderApp()
    })
  })

  document.querySelectorAll<HTMLInputElement>('[data-aulmod-delay]').forEach(radio => {
    radio.addEventListener('change', () => {
      if (!radio.checked) return
      aulmodStartDelay = Number(radio.value)
      localStorage.setItem(STORAGE_KEYS.aulmodStartDelay, String(aulmodStartDelay))
    })
  })
  document.querySelectorAll<HTMLInputElement>('[data-audio-volume]').forEach(slider => {
    slider.addEventListener('input', () => {
      const value = Number(slider.value)
      const key = slider.dataset.audioVolume
      let label = ''
      if (key === 'voice') {
        ruberangisVoiceVolume = value; label = '音声案内の音量'
        localStorage.setItem(STORAGE_KEYS.ruberangisVoiceVolume, String(value))
      } else if (key === 'signal') {
        ruberangisSeVolume = value; label = '時報の音量'
        localStorage.setItem(STORAGE_KEYS.ruberangisSeVolume, String(value))
      } else if (key === 'metro') {
        metroVolume = value; label = 'メトロノームの音量'
        localStorage.setItem(STORAGE_KEYS.metroVolume, String(value))
      } else if (key === 'click') {
        setClickVolume(value); label = 'ボタン操作音の音量'
      }
      if (key === 'voice' || key === 'signal') applyRuberangisTimerSettings()
      const node = document.querySelector<HTMLElement>(`[data-volume-label="${key}"]`)
      if (node) node.textContent = label + '：' + value + '%'
    })
  })
  document.querySelectorAll<HTMLButtonElement>('[data-audio-preview]').forEach(button => {
    button.addEventListener('click', () => {
      const key = button.dataset.audioPreview
      if (key === 'click' || isTimerActive()) return
      playAudioPreview(key as PreviewKind, key === 'voice' ? ruberangisVoiceVolume : key === 'signal' ? ruberangisSeVolume : metroVolume)
    })
  })

  document.querySelectorAll<HTMLButtonElement>('[data-shizetsu-phase]').forEach((button) => {
    button.addEventListener('click', () => {
      const phase = button.dataset.shizetsuPhase as ShizetsuPhase
      startShidoBoundary(phase, button.hasAttribute('data-shizetsu-recover'))
    })
  })

  const shizetsuPartySwitch = document.querySelector<HTMLButtonElement>('[data-shizetsu-party]')
  shizetsuPartySwitch?.addEventListener('click', () => {
    if (getShizetsuTimerState().currentPhase) return

    shizetsuPartySize = shizetsuPartySize === 4 ? 8 : 4
    renderApp()
    document.querySelector<HTMLButtonElement>('[data-shizetsu-party]')?.focus()
  })

  const shidoRotationToggle = document.querySelector<HTMLInputElement>('[data-shido-rotation]')
  shidoRotationToggle?.addEventListener('change', () => {
    showShidoTimerRotation = shidoRotationToggle.checked
    renderApp()
    document.querySelector<HTMLInputElement>('[data-shido-rotation]')?.focus()
  })

  document.querySelector<HTMLButtonElement>('[data-shizetsu-adjust-minus]')?.addEventListener('click', () => {
    adjustShizetsuTimer(-1)
  })

  document.querySelector<HTMLButtonElement>('[data-shizetsu-adjust-plus]')?.addEventListener('click', () => {
    adjustShizetsuTimer(1)
  })

  document.querySelector<HTMLButtonElement>('[data-shizetsu-stop]')?.addEventListener('click', () => {
    stopShizetsuTimer()
    commonMetronome.reset()
    renderApp()
  })

  document.querySelector<HTMLButtonElement>('[data-aulmod-start]')?.addEventListener('click', () => beginAulmodTimer(false))
  document.querySelector<HTMLButtonElement>('[data-aulmod-recover]')?.addEventListener('click', () => beginAulmodTimer(true))
  document.querySelector<HTMLButtonElement>('[data-aulmod-minus]')?.addEventListener('click', () => adjustAulmodTimer(-1))
  document.querySelector<HTMLButtonElement>('[data-aulmod-plus]')?.addEventListener('click', () => adjustAulmodTimer(1))
  document.querySelector<HTMLButtonElement>('[data-aulmod-stop]')?.addEventListener('click', () => {
    stopAulmodTimer()
    commonMetronome.reset()
    renderApp()
  })

  ruberangisCircleButton?.addEventListener('click', () => {
    startRuberangisCalamity('circle')
  })

  ruberangisGrandButton?.addEventListener('click', () => {
    startRuberangisCalamity('grand')
  })

  document.querySelector<HTMLButtonElement>('[data-ruberangis-recover-circle]')?.addEventListener('click', () => {
    startRuberangisCalamity('circle', true)
  })

  document.querySelector<HTMLButtonElement>('[data-ruberangis-recover-grand]')?.addEventListener('click', () => {
    startRuberangisCalamity('grand', true)
  })

  ruberangisAdjustMinusButton?.addEventListener('click', () => {
    adjustRuberangisTimer(-1)
  })

  ruberangisAdjustPlusButton?.addEventListener('click', () => {
    adjustRuberangisTimer(1)
  })

  ruberangisStopButton?.addEventListener('click', () => {
    stopRuberangisTimer()
    commonMetronome.reset()
    renderApp()
  })

  settingsOpenButton?.addEventListener('click', () => {
    isSettingsOpen = true
    renderApp()
  })

  settingsCloseButton?.addEventListener('click', () => {
    isSettingsOpen = false
    stopAudioPreview()
    renderApp()
  })
  phaseButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const phaseIndex = Number(button.dataset.phaseIndex)

      if (Number.isNaN(phaseIndex)) {
        return
      }

      selectedPhaseIndex = phaseIndex
      selectedPatternIndex = 0
      renderApp()
    })
  })

  patternButtons.forEach((button) => {
    button.addEventListener('click', () => {
      const patternIndex = Number(button.dataset.patternIndex)

      if (Number.isNaN(patternIndex)) {
        return
      }

      selectedPatternIndex = patternIndex
      renderApp()
      setTimeout(scrollToRotationPanel, 0)
    })
  })

  patternCards.forEach((card) => {
    card.addEventListener('click', () => {
      const patternIndex = Number(card.dataset.patternCardIndex)

      if (Number.isNaN(patternIndex)) {
        return
      }

      selectedPatternIndex = patternIndex
      renderApp()
    })
  })

  monsterSelect?.addEventListener('change', async () => {
    const nextIndex = Number(monsterSelect.value)

    if (Number.isNaN(nextIndex)) {
      return
    }

    stopRuberangisTimer()
    stopShizetsuTimer()
    stopAulmodTimer()
    resetAudioForStart()

    selectedManifestMonsterIndex = nextIndex
    selectedMonsterIndex = 0
    selectedPhaseIndex = 0
    selectedPatternIndex = 0
    saveSelectedMonsterId()

    await loadSelectedMonster()
  })
}

// ===== 11. データ読み込み：選択中ボス =====
// manifest の selectedManifestMonsterIndex をもとに、対象ボスのJSONを読み込む。

const loadSelectedMonster = async () => {
  if (!manifest) {
    renderError('manifest が読み込まれていません')
    return
  }

  const selectedManifestMonster = manifest.monsters[selectedManifestMonsterIndex]

  if (!selectedManifestMonster) {
    renderError('選択されたボスが見つかりません')
    return
  }

  try {
    const response = await fetch(`${import.meta.env.BASE_URL}${selectedManifestMonster.path}`)

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    }

    const data = (await response.json()) as RotationData

    if (!data.monsters || data.monsters.length === 0) {
      throw new Error('monsters が空です')
    }

    rotationData = data
    selectedMonsterIndex = 0
    selectedPhaseIndex = 0
    selectedPatternIndex = 0

    renderApp()
  } catch (error) {
    const message = error instanceof Error ? error.message : '不明なエラー'
    renderError(message)
  }
}

// ===== 12. データ読み込み：manifest =====
// ボス一覧 manifest.json を読み込み、前回保存されたモンスターIDがあればそれを初期選択にする。

const loadRotationData = async () => {
  renderLoading()

  try {
    const response = await fetch(`${import.meta.env.BASE_URL}data/manifest.json`)

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`)
    }

    const data = (await response.json()) as Manifest

    if (!data.monsters || data.monsters.length === 0) {
      throw new Error('manifest の monsters が空です')
    }

    manifest = data
    selectedManifestMonsterIndex = findManifestMonsterIndexById(getSavedMonsterId())

    await loadSelectedMonster()
  } catch (error) {
    const message = error instanceof Error ? error.message : '不明なエラー'
    renderError(message)
  }
}

// ===== 13. 起動 =====
// アプリ起動時にmanifest読み込みを開始する。

overlayOpacity = getSavedOverlayOpacity()
combatFontScale = getSavedCombatFontScale()
timerAboveRotation = localStorage.getItem(STORAGE_KEYS.timerAboveRotation) === 'true'
compactTimerLayout = localStorage.getItem(STORAGE_KEYS.compactTimerLayout) === 'true'
shizetsuFirstFloorSeconds = parseShizetsuFirstFloorSeconds(
  localStorage.getItem(STORAGE_KEYS.shizetsuFirstFloorSeconds),
)
ruberangisLeadSeconds = getSavedRuberangisLeadSeconds()
ruberangisPlayNextVoice = getSavedRuberangisPlayNextVoice()
ruberangisMetronomeInterval = getSavedRuberangisMetronomeInterval()
ruberangisVoiceVolume = getSavedRuberangisVolume(
  STORAGE_KEYS.ruberangisVoiceVolume,
  70,
)
ruberangisSeVolume = getSavedRuberangisVolume(
  STORAGE_KEYS.ruberangisSeVolume,
  85,
)
metroVolume = getSavedRuberangisVolume(STORAGE_KEYS.metroVolume, 45)
const savedDelay = Number(localStorage.getItem(STORAGE_KEYS.aulmodStartDelay) ?? '500')
aulmodStartDelay = [0,500,1000,1500,2000].includes(savedDelay) ? savedDelay : 500
isDecorated = getSavedDecorated()

applyOverlayOpacity()
applyCombatFontScale()
applyRuberangisTimerSettings()
applyDecorations()
loadRotationData()
window.setInterval(() => { pulseCommonMetronome(); updateCompactTimerDisplay() }, 100)
