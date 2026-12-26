// Vite の相対 base を維持し、ネストされた timer/ でも同じ素材を参照する。
export const timerAudioBase = () => {
  const path = window.location.pathname
  if (/\/timer(?:\/index\.html|\/)?$/.test(path)) {
    return new URL(path.endsWith('/timer') ? './audio/' : '../audio/', window.location.href).href
  }
  return `${import.meta.env.BASE_URL}audio/`
}
