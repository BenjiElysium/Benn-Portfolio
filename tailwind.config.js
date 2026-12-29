module.exports = {
  theme: {
    extend: {
      colors: {
        'dark-bg': '#09090b',
        // Fluxion's aqua — used only by FluxionCard to carry its brand
        fluxion: { DEFAULT: '#1a9fbf', hover: '#22b3cf' },
        // Hopeflo's sun amber (the top of its slider ramp) — used only by HopefloCard
        hopeflo: { DEFAULT: '#EBA636', hover: '#F6C35C' },
        // Dimensional Neri's sea — used only by its page and card. The aqua
        // default marks one thing: the way into the game.
        neri: { DEFAULT: '#86e3dc', hover: '#b4f2ec', silver: '#dcebec', soft: '#a5c0c6', reef: '#062530', deep: '#02070c' },
      },
      fontFamily: {
        // The headline serif Northline, Fluxion and Dimensional Neri share — used only where their brand shows
        serif: ['Newsreader', 'Georgia', 'serif'],
        // Hopeflo's headline serif — used only by HopefloCard
        hopeflo: ['"Instrument Serif"', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
}
