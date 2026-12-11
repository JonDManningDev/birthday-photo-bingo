export const boardCopy = {
  en: {
    bingos: (count: number) => count + (count === 1 ? ' bingo' : ' bingos'),
    points: (count: number) => count + (count === 1 ? ' point' : ' points'),
    lineName: (key: string) => key === 'diagonal_down' ? 'falling diagonal' : key === 'diagonal_up' ? 'rising diagonal' : key.replace('_', ' '),
    board: 'Our board', detail: 'Photo challenge', free: 'Free space', freeDescription: 'This space starts complete.',
    incomplete: 'Incomplete', complete: 'Complete', close: 'Close', back: 'Go back', boardLink: 'Board',
    progress: (complete: number, total: number) => complete + ' of ' + total + ' spaces complete',
    before_start: 'Before Start', playing: 'Playing', ended: 'Game ended',
  },
  es: {
    bingos: (count: number) => count + (count === 1 ? ' bingo' : ' bingos'),
    points: (count: number) => count + (count === 1 ? ' punto' : ' puntos'),
    lineName: (key: string) => key === 'diagonal_down' ? 'diagonal descendente' : key === 'diagonal_up' ? 'diagonal ascendente'
      : key.replace('row_', 'fila ').replace('column_', 'columna '),
    board: 'Nuestro tablero', detail: 'Reto fotográfico', free: 'Casilla libre', freeDescription: 'Esta casilla empieza completa.',
    incomplete: 'Incompleta', complete: 'Completa', close: 'Cerrar', back: 'Volver', boardLink: 'Tablero',
    progress: (complete: number, total: number) => complete + ' de ' + total + ' casillas completas',
    before_start: 'Antes del inicio', playing: 'En juego', ended: 'Juego terminado',
  },
}
