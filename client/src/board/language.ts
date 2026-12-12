export const boardCopy = {
  en: {
    bingos: (count: number) => count + (count === 1 ? ' bingo' : ' bingos'),
    points: (count: number) => count + (count === 1 ? ' point' : ' points'),
    opening: (bingos: string, bonus: number) => 'Free spaces gave us ' + bingos +
      (bonus ? ' and ' + bonus + (bonus === 1 ? ' bonus point' : ' bonus points') : '') + ' at the start.',
    board: 'Our board', detail: 'Photo challenge', free: 'Free space', freeDescription: 'This space starts complete.',
    incomplete: 'Incomplete', complete: 'Complete', close: 'Close', back: 'Go back', boardLink: 'Board',
    progress: (complete: number, total: number) => complete + ' of ' + total + ' spaces complete',
    cutoff: 'You can still add photos, but no more points will be awarded.',
    before_start: 'Before Start', playing: 'Playing', ended: 'Game ended',
  },
  es: {
    bingos: (count: number) => count + (count === 1 ? ' bingo' : ' bingos'),
    points: (count: number) => count + (count === 1 ? ' punto' : ' puntos'),
    opening: (bingos: string, bonus: number) => 'Las casillas libres nos dieron ' + bingos +
      (bonus ? ' y ' + bonus + (bonus === 1 ? ' punto extra' : ' puntos extra') : '') + ' al empezar.',
    board: 'Nuestro tablero', detail: 'Reto fotográfico', free: 'Casilla libre', freeDescription: 'Esta casilla empieza completa.',
    incomplete: 'Incompleta', complete: 'Completa', close: 'Cerrar', back: 'Volver', boardLink: 'Tablero',
    progress: (complete: number, total: number) => complete + ' de ' + total + ' casillas completas',
    cutoff: 'Puedes seguir subiendo fotos sin sumar puntos.',
    before_start: 'Antes del inicio', playing: 'En juego', ended: 'Juego terminado',
  },
}
