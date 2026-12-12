const ordinals = new Intl.PluralRules('en', {type: 'ordinal'})
const suffixes = {one: 'st', two: 'nd', few: 'rd', other: 'th', zero: 'th', many: 'th'}

export const ordinal = {
  en: (count: number) => count + suffixes[ordinals.select(count)],
  es: (count: number) => count + '.º',
}
