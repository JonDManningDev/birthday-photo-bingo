const ordinals = new Intl.PluralRules('en', {type: 'ordinal'})
const suffixes = {one: 'st', two: 'nd', few: 'rd', other: 'th', zero: 'th', many: 'th'}

export const leaderboardCopy = {
  en: {
    refresh: 'Refresh',
    title: 'Leaderboard', rank: 'Rank', team: 'Team', bingos: 'Bingos', bonus: 'Bonus', total: 'Total',
    yours: 'Your team', tied: 'Tied', ordinal: (rank: number) => rank + suffixes[ordinals.select(rank)],
  },
  es: {
    refresh: 'Actualizar',
    title: 'Posiciones', rank: 'Puesto', team: 'Equipo', bingos: 'Bingos', bonus: 'Bonos', total: 'Total',
    yours: 'Tu equipo', tied: 'Empate', ordinal: (rank: number) => rank + '.º',
  },
}
