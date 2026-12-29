// Dimensional Neri (dimensionalneri.synthemo.com): what the feature page and the
// featured card show. Titles, lines, loglines and running times are copied from
// the site's own episode list (its site.js); when a new episode goes out, upload
// its poster to Cloudinary as Dimensional-Neri/ep<n> and add its row here. Every
// count on the page is worked out from this list.
export const NERI_SITE = 'https://dimensionalneri.synthemo.com'
export const NERI_PLAY = `${NERI_SITE}/play/`
export const NERI_MAKING = 'https://app.synthemo.com/series/dimensional-neri'

const CLOUD = 'https://res.cloudinary.com/doj03xgr2'
const FOLDER = 'Dimensional-Neri'

// Footage mirrored from the site. The game clips are recordings of the game.
export const neriImage = (name, width) => `${CLOUD}/image/upload/f_auto,q_auto,w_${width}/${FOLDER}/${name}.jpg`
export const neriClip = (name, width) => `${CLOUD}/video/upload/q_auto,w_${width}/${FOLDER}/${name}.mp4`
/** A still from a clip, `at` seconds in. */
export const neriStill = (name, width, at = 0) => `${CLOUD}/video/upload/so_${at},f_auto,q_auto,w_${width}/${FOLDER}/${name}.jpg`
/** The films play from the series' own site, so there is one copy of each. */
export const neriFilm = n => `${NERI_SITE}/films/ep${n}.mp4`

export const neriEpisodes = [
  { title: 'The Other Side of Water', line: 'That’s not my reflection.', about: 'A mirror shard on the reef shows a sea that is moving faster than the real one.', seconds: 33 },
  { title: 'What the Light Leaves', line: 'Wait for me.', about: 'The reef is gone. Her shadow on the sand is holding something she isn’t.', seconds: 39 },
  { title: 'Where the Water Dreams', line: 'Don’t wake me.', about: 'Light comes from below and nothing in the water moves. Something has been waiting to give back what she left behind.', seconds: 70 },
  { title: 'The Shape of a Breath', line: 'Is this yours?', about: 'One bubble won’t rise, because it is a door. Something built like a wheel comes through.', seconds: 63 },
  { title: 'The Seam', line: 'Which of us is the reflection?', about: 'Behind the reef is another reef, and another, each a changed copy of the last. In one of them, someone is swimming toward her.', seconds: 50 },
  { title: 'The Higher Water', line: 'There is one more way to go.', about: 'The water has gained a direction. Fish slip along it and seem to turn inside out.', seconds: 53 },
  { title: 'Held Still', line: 'The light arrives only when I stop.', about: 'However hard she swims, the silver ledge stays just as far away.', seconds: 42 },
  { title: 'Drifts of Light', line: 'It’s so incredibly heavy.', about: 'Light has weight. It sinks like sand and buries what she wants, while shadows float up off the seabed.', seconds: 48 },
  { title: 'What the Hand Keeps', line: 'I can’t put it down.', about: 'Whatever she reaches for comes apart into light. Whatever comes to her stays whole.', seconds: 61 },
].map((episode, i) => ({ n: i + 1, ...episode }))

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
/** "nine", or "13" past twelve. */
export const neriCount = WORDS[neriEpisodes.length] ?? String(neriEpisodes.length)
export const neriTime = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
