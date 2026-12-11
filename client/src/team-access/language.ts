export const copy = {
  en: {
    title: 'Birthday Photo Bingo', choose: 'Choose your team', already: 'Already joined',
    pin: '4-digit team PIN', join: 'Join team', joining: 'Joining…', back: 'Choose another team',
    loading: 'Opening your game…', retry: 'Try again', empty: 'There are no teams at this party link.',
    invalid_pin: 'Incorrect PIN. Check your team card and try again.',
    too_many_guesses: 'Too many guesses. Wait one minute and try again.',
    session_expired: 'Your session has ended. Join your team again.',
    unavailable: 'Couldn’t reach the game. Check your connection and try again.',
    board: 'Your team board',
  },
  es: {
    title: 'Bingo de fotos de cumpleaños', choose: 'Elige tu equipo', already: 'Ya se unieron',
    pin: 'PIN de 4 dígitos del equipo', join: 'Unirme al equipo', joining: 'Uniéndote…', back: 'Elegir otro equipo',
    loading: 'Abriendo tu juego…', retry: 'Volver a intentar', empty: 'No hay equipos en este enlace de la fiesta.',
    invalid_pin: 'PIN incorrecto. Revisa la tarjeta de tu equipo e inténtalo de nuevo.',
    too_many_guesses: 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.',
    session_expired: 'Tu sesión terminó. Vuelve a unirte a tu equipo.',
    unavailable: 'No se pudo conectar con el juego. Revisa tu conexión y vuelve a intentarlo.',
    board: 'El tablero de tu equipo',
  },
}

export type Language = keyof typeof copy

export function savedPreference(key: string) {
  try { return localStorage.getItem(key) } catch { return null }
}
export function savePreference(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* The current page still works without persistence. */ }
}
export function initialLanguage(): Language {
  const saved = savedPreference('bingo.language')
  if (saved === 'en' || saved === 'es') return saved
  for (const locale of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const language = locale.toLowerCase().split('-')[0]
    if (language === 'es' || language === 'en') return language
  }
  return 'en'
}
