module.exports = {
  theme: {
    extend: {
      colors: {
        'dark-bg': '#09090b',
        // Fluxion's aqua — used only by FluxionCard to carry its brand
        fluxion: { DEFAULT: '#1a9fbf', hover: '#22b3cf' },
        // Hopeflo's sun amber (the top of its slider ramp) — used only by HopefloCard
        hopeflo: { DEFAULT: '#EBA636', hover: '#F6C35C' },
      },
      fontFamily: {
        // Northline's headline serif — used only by NorthlineCard to carry its brand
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
