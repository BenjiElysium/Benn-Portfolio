module.exports = {
  theme: {
    extend: {
      colors: {
        'dark-bg': '#09090b',
        // Fluxion's aqua — used only by FluxionCard to carry its brand
        fluxion: { DEFAULT: '#1a9fbf', hover: '#22b3cf' },
      },
      fontFamily: {
        // Northline's headline serif — used only by NorthlineCard to carry its brand
        serif: ['Newsreader', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
}
