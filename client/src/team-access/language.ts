import {readStoredValue} from '../storage'

export const copy = {
  en: {
    status: 'Game status', statusLink: 'Status', hostOnly: 'Your team is hosting without competing. You can follow the leaderboard.',
    created: 'Team created! To share your PIN, tap your team name in the footer and choose Show PIN.',
    dismiss: 'Got it',
    waiting: 'Waiting for the host',
    hostWaiting: 'Get ready to host!',
    hostJoined: 'Open Host controls to review your teams and photo challenges, choose whether to compete, and start the game when everyone is ready.',
    joined: 'You’re on the team! You can upload photos when the host starts the game.',
    title: 'Birthday Photo Bingo', choose: 'Choose your team', already: 'Already joined',
    create: 'Create a team', submit: 'Create team', creating: 'Creating…', teamName: 'Team name', confirmPin: 'Confirm PIN',
    joinQuestion: (name: string) => `Join ${name}?`, continue: 'Continue', cancel: 'Cancel',
    invalid_name: 'Enter a team name with 2–30 characters.', name_taken: 'This name is already taken. Try a different one.',
    invalid_format: 'Enter a four-digit PIN.', pin_mismatch: 'The PINs do not match. Check both entries.',
    creation_closed: 'Team creation is closed. Choose an existing team.',
    already_joined: 'You already joined a team on this device. Reload to return to it.',
    team_unavailable: 'This team is no longer available. Choose another team.',
    pin: '4-digit team PIN', join: 'Join team', joining: 'Joining…', back: 'Choose another team',
    loading: 'Opening your game…', retry: 'Try again', empty: 'No teams yet.',
    party_not_ready: 'The party isn’t ready yet. Ask the host to finish setup and try again.',
    invalid_pin: 'Incorrect PIN. Check it with your team and try again.',
    too_many_guesses: 'Too many guesses. Wait one minute and try again.',
    session_expired: 'Your session has ended. Join your team again.',
    unavailable: 'Couldn’t reach the game. Check your connection and try again.',
  },
  es: {
    status: 'Estado del juego', statusLink: 'Estado', hostOnly: 'Tu equipo organiza el juego sin competir. Puedes consultar las posiciones.',
    created: '¡Equipo creado! Para compartir el PIN, toca el nombre de tu equipo al pie de la página y elige Mostrar PIN.',
    dismiss: 'Entendido',
    waiting: 'Esperando al anfitrión',
    hostWaiting: '¡Prepara el juego!',
    hostJoined: 'Abre Anfitrión para revisar los equipos y los retos fotográficos, decidir si tu equipo va a competir e iniciar el juego cuando todos estén listos.',
    joined: '¡Ya eres parte del equipo! Podrás subir fotos cuando el anfitrión inicie el juego.',
    title: 'Bingo de fotos de cumpleaños', choose: 'Elige tu equipo', already: 'Ya se unieron',
    create: 'Crear un equipo', submit: 'Crear equipo', creating: 'Creando…', teamName: 'Nombre del equipo', confirmPin: 'Confirma el PIN',
    joinQuestion: (name: string) => `¿Quieres unirte a ${name}?`, continue: 'Continuar', cancel: 'Cancelar',
    invalid_name: 'Escribe un nombre de equipo de 2 a 30 caracteres.', name_taken: 'Ya hay otro equipo con ese nombre. Elige uno diferente.',
    invalid_format: 'Escribe un PIN de cuatro dígitos.', pin_mismatch: 'Los PIN no coinciden. Revisa los dos.',
    creation_closed: 'Ya no se pueden crear equipos. Elige un equipo existente.',
    already_joined: 'Ya te uniste a un equipo en este dispositivo. Recarga la página para volver.',
    team_unavailable: 'Este equipo ya no está disponible. Elige otro equipo.',
    pin: 'PIN de 4 dígitos del equipo', join: 'Unirme al equipo', joining: 'Uniéndote…', back: 'Elegir otro equipo',
    loading: 'Abriendo tu juego…', retry: 'Volver a intentar', empty: 'Aún no hay equipos.',
    party_not_ready: 'La fiesta aún no está lista. Pide al anfitrión que termine de prepararla y vuelve a intentarlo.',
    invalid_pin: 'PIN incorrecto. Consulta con tu equipo e inténtalo de nuevo.',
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
