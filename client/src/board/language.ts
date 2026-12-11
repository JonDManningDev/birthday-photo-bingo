export const boardCopy = {
  en: {
    board: 'Our board', detail: 'Photo challenge', free: 'Free space', freeDescription: 'This space starts complete.',
    incomplete: 'Incomplete', complete: 'Complete', close: 'Close', back: 'Go back', boardLink: 'Board',
    progress: (complete: number, total: number) => complete + ' of ' + total + ' spaces complete',
    before_start: 'Before Start', playing: 'Playing', ended: 'Game ended',
  },
  es: {
    board: 'Nuestro tablero', detail: 'Reto fotográfico', free: 'Casilla libre', freeDescription: 'Esta casilla empieza completa.',
    incomplete: 'Incompleta', complete: 'Completa', close: 'Cerrar', back: 'Volver', boardLink: 'Tablero',
    progress: (complete: number, total: number) => complete + ' de ' + total + ' casillas completas',
    before_start: 'Antes del inicio', playing: 'En juego', ended: 'Juego terminado',
  },
}
