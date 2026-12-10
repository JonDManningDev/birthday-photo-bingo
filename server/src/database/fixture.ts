// Numeric fixture keys keep local identities stable when wording or sort order changes.
export function fixtureId(key: number) {
  return '00000000-0000-4000-8000-' + String(key).padStart(12, '0')
}

export const fixtureCategories = [
  {
    id: fixtureId(101), name_en: 'Party people', name_es: 'Nuestra gente', default_chapter_order: 1,
    host_intro_en: 'Look who came to celebrate!', host_intro_es: '¡Miren quién vino a celebrar!',
    team_intro_en: 'The people we met', team_intro_es: 'Las personas que conocimos',
  },
  {
    id: fixtureId(102), name_en: 'Party details', name_es: 'Detalles de la fiesta', default_chapter_order: 2,
    host_intro_en: 'Little things from the party', host_intro_es: 'Los detalles de la fiesta',
    team_intro_en: 'Our birthday discoveries', team_intro_es: 'Nuestros hallazgos de cumpleaños',
  },
]

type ChallengeFixture = [key: number, chapter: number, titleEn: string, titleEs: string, descriptionEn: string, descriptionEs: string, artwork: string]
const challenges: ChallengeFixture[] = [
  [1, 1, 'Camera crew', 'En cámara', 'Take a photo with someone who usually takes the pictures.', 'Tómate una foto con alguien que suele tomar las fotos.', 'camera'],
  [2, 2, 'Birthday wish', 'Un deseo', 'Ask someone from another team for a birthday wish. Take a picture together.', 'Pídele a alguien de otro equipo un deseo de cumpleaños. Tómense una foto.', 'cake'],
  [3, 2, 'Party colors', 'Colores', 'Find someone wearing a color that matches yours and pose together.', 'Encuentra a alguien que lleve tu mismo color y posen juntos.', 'flag'],
  [4, 1, 'New friends', 'Amistades', 'Meet someone who knows the birthday kid from a different part of his life. Take a photo together.', 'Conoce a alguien que conozca al cumpleañero de otro lugar. Tómense una foto juntos.', 'heart'],
  [5, 2, 'Taco break', 'Un taco', 'Find someone who likes your favorite taco filling and take a photo together.', 'Busca a alguien a quien le guste tu mismo relleno de taco y tómense una foto.', 'taco'],
  [6, 1, 'Team cheer', 'La porra', 'Join another team for a photo of your best cheer.', 'Únete a otro equipo y tómense una foto haciendo una porra.', 'flag'],
  [7, 2, 'Gift hunt', 'Un regalo', 'Find a gift with a teammate and pose beside it.', 'Encuentren un regalo y posen a su lado.', 'gift'],
  [8, 1, 'Big smiles', 'Sonrisas', 'Get three people from different teams smiling in one photo.', 'Reúne a tres personas de distintos equipos sonriendo en una foto.', 'smile'],
  [9, 2, 'Balloon pals', 'Con globos', 'Pose with a guest and a balloon that matches their outfit.', 'Posa con alguien y un globo del color de su ropa.', 'balloon'],
  [10, 2, 'Best slice', 'El pastel', 'Ask another guest to show you their favorite part of the cake.', 'Pídele a otro invitado que te muestre su parte favorita del pastel.', 'cake'],
  [11, 1, 'High five', 'Choca cinco', 'Catch a high five with someone you just met.', 'Choca los cinco con alguien que acabas de conocer y toma una foto.', 'hand'],
  [12, 1, 'Dance duo', 'A bailar', 'Teach someone a dance move and pose together.', 'Enséñale un paso de baile a alguien y posen juntos.', 'music'],
  [13, 2, 'Party hats', 'Sombreros', 'Try on party hats with someone from another team.', 'Ponte un sombrero de fiesta con alguien de otro equipo.', 'hat'],
  [14, 1, 'Wish star', 'La estrella', 'Make a star with your hands and a friend’s hands for a photo.', 'Forma una estrella con tus manos y las de otra persona para una foto.', 'star'],
  [15, 1, 'Group photo', 'En grupo', 'Gather guests from three teams for a photo.', 'Reúne a invitados de tres equipos para una foto.', 'camera'],
  [16, 1, 'Mirror pose', 'Como un espejo', 'Copy another guest’s pose and have a friend take your picture.', 'Imita la pose de otro invitado y pídele a alguien que les tome una foto.', 'camera'],
  [17, 1, 'Grandparents', 'Los abuelos', 'Take a photo with the birthday kid’s grandparents.', 'Tómate una foto con los abuelos del cumpleañero.', 'heart'],
]

export const fixtureChallenges = challenges.map(([key, chapter, title_en, title_es, description_en, description_es, artwork_key]) => ({
  library: {
    id: fixtureId(200 + key), title_en, title_es, description_en, description_es, artwork_key,
    default_required: key === 1 || key === 2,
    is_guest_dependent: key === 17,
  },
  categoryId: fixtureId(100 + chapter),
  gameChallengeId: fixtureId(400 + key),
}))

export const optionalBirthdayWish = fixtureId(202)
export const excludedGrandparents = fixtureId(217)

export function fixtureRandom(seed: number) {
  // A seeded Park–Miller generator gives each team a repeatable shuffle.
  let state = seed
  return () => {
    state = (state * 16807) % 2147483647
    return (state - 1) / 2147483646
  }
}
