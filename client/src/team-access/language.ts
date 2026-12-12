import {readStoredValue} from '../storage'

export const copy = {
  en: {
    status: 'Game status', statusLink: 'Status', hostOnly: 'Your team is hosting without competing. You can follow the leaderboard.',
    waiting: 'Waiting for the host',
    hostWaiting: 'Get ready to host!',
    hostJoined: 'Open Host controls to review your teams and photo challenges, choose whether to compete, and start the game when everyone is ready.',
    joined: 'You’re on the team! You can upload photos when the host starts the game.',
    title: 'Birthday Photo Bingo', choose: 'Choose your team', already: 'Already joined',
    pin: '4-digit team PIN', join: 'Join team', joining: 'Joining…', back: 'Choose another team',
    loading: 'Opening your game…', retry: 'Try again', empty: 'No teams yet.',
    party_not_ready: 'The party isn’t ready yet. Ask the host to finish setup and try again.',
    invalid_pin: 'Incorrect PIN. Check your team card and try again.',
    too_many_guesses: 'Too many guesses. Wait one minute and try again.',
    session_expired: 'Your session has ended. Join your team again.',
    unavailable: 'Couldn’t reach the game. Check your connection and try again.',
  },
  es: {
    status: 'Estado del juego', statusLink: 'Estado', hostOnly: 'Tu equipo organiza el juego sin competir. Puedes consultar las posiciones.',
    waiting: 'Esperando al anfitrión',
    hostWaiting: '¡Prepara el juego!',
    hostJoined: 'Abre Anfitrión para revisar los equipos y los retos fotográficos, decidir si tu equipo va a competir e iniciar el juego cuando todos estén listos.',
    joined: '¡Ya eres parte del equipo! Podrás subir fotos cuando el anfitrión inicie el juego.',
    title: 'Bingo de fotos de cumpleaños', choose: 'Elige tu equipo', already: 'Ya se unieron',
    pin: 'PIN de 4 dígitos del equipo', join: 'Unirme al equipo', joining: 'Uniéndote…', back: 'Elegir otro equipo',
    loading: 'Abriendo tu juego…', retry: 'Volver a intentar', empty: 'Aún no hay equipos.',
    party_not_ready: 'La fiesta aún no está lista. Pide al anfitrión que termine de prepararla y vuelve a intentarlo.',
    invalid_pin: 'PIN incorrecto. Revisa la tarjeta de tu equipo e inténtalo de nuevo.',
    too_many_guesses: 'Demasiados intentos. Espera un minuto y vuelve a intentarlo.',
    session_expired: 'Tu sesión terminó. Vuelve a unirte a tu equipo.',
    unavailable: 'No se pudo conectar con el juego. Revisa tu conexión y vuelve a intentarlo.',
  },
}

export type Language = keyof typeof copy

export function initialLanguage(): Language {
  const saved = readStoredValue('bingo.language')
  if (saved === 'en' || saved === 'es') return saved
  for (const locale of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const language = locale.toLowerCase().split('-')[0]
    if (language === 'es' || language === 'en') return language
  }
  return 'en'
}
