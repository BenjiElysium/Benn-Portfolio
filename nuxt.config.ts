// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    '@nuxtjs/tailwindcss',
    'nuxt-icon',
    '@nuxt/content',
    '@nuxtjs/cloudinary',
    '@vueuse/motion/nuxt',
    '@vercel/analytics'
  ],
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME,
  },
  runtimeConfig: {
    githubToken: process.env.GITHUB_TOKEN,
    cloudinaryApiKey: process.env.CLOUDINARY_API_KEY,
    cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET,
    finnhubApiKey: process.env.FINNHUB_API_KEY || '', // server-only — never sent to browser
    notionApiKey: process.env.NOTION_API_KEY || '',   // server-only, read-only integration scoped to AI Complex DBs
    public: {
      formspreeEndpoint: process.env.NUXT_PUBLIC_FORMSPREE_ENDPOINT || '',
    }
  },
  routeRules: {
    // Was a feature page here for a day; the series' own site replaced it
    '/dimensional-neri': { redirect: { to: 'https://dimensionalneri.synthemo.com/', statusCode: 302 } },
  },
  app: {
    head: {
      titleTemplate: '%s | Philip Benn',
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/x-icon', sizes: '32x32', href: '/favicon.ico' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Poppins:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;1,300;1,400&family=Newsreader:ital,opsz,wght@0,6..72,300..400;1,6..72,300..400&family=Instrument+Serif:ital@0;1&display=swap' },
      ],
    }
  },
  content: {
    // https://content.nuxtjs.org/api/configuration
    highlight: {
      theme: 'nord',
      preload: ['ts','js','css','java','json','bash','vue', 'python']
    }
  },
  css: [
    '@/assets/css/main.css',
    '@/assets/css/gradients.css'
  ]
})
  