import type { SceneAdvisor } from './scenes/index'

// Jev's advisor: the referee a scene gets when it brings none.

const BLACK = 0x1a1a1a
const SKIN = 0xe2b48c
const WHITE = 0xf4f4f4

/** Black-and-white stripes, a cap and a whistle; it faces left, toward the field and its props. */
export const REFEREE: SceneAdvisor = {
  name: { en: 'Referee', es: 'Árbitro' },
  frames: [
    ['..KKKK..', '.KKKKK..', '.GSESS..', '.WKWKWK.', 'SWKWKWKS', '..KKKK..', '..K..K..'],
    ['..KKKK..', '.KKKKK..', '.GSESS..', '.WKWKWK.', 'SWKWKWKS', '..KKKK..', '..K..K..'],
    ['..KKKK..', '.KKKKK..', '.GSESS..', '.WKWKWK.', 'SWKWKWKS', '..KKKK..', '..K..K..'],
    ['..KKKK..', '.KKKKK..', '.GSSSS..', '.WKWKWK.', 'SWKWKWKS', '..KKKK..', '..K..K..']
  ],
  gestures: {
    stopped: ['..KKKK..', '.KKKKK..', '.GSESS..', 'SWKWKWK.', 'WWKWKWKS', '..KKKK..', '..K..K..']
  },
  colors: { K: BLACK, S: SKIN, E: BLACK, W: WHITE, G: 0xc3ccd6 }
}
