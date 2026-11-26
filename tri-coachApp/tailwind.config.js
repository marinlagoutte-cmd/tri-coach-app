/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './pages/**/*.{js,ts,jsx,tsx}',
    './components/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // "ink" — refonte façon Strava : canvas gris très clair, cartes blanches,
        // texte quasi-noir. Même structure 50→950 qu'avant (donc zéro changement
        // à faire dans les composants) mais la direction est inversée : 950 est
        // désormais la teinte la plus CLAIRE (fond de page) et 50 la plus SOMBRE
        // (texte). Neutre pur, sans dominante de couleur — sobriété d'abord.
        //
        // MODE SOMBRE : chaque teinte pointe maintenant vers une variable CSS
        // (définie dans globals.css, valeurs différentes selon .dark sur <html>)
        // au lieu d'un hex fixe. Comme TOUT le code existant utilise déjà ces
        // classes (bg-ink-950, text-ink-50, border-ink-800/40...) de façon
        // cohérente (nombre haut = fond/surface, nombre bas = texte), le thème
        // sombre s'applique automatiquement à toute l'app sans toucher un seul
        // composant. <alpha-value> préserve les usages avec opacité (ex: bg-ink-900/90).
        ink: {
          50: 'rgb(var(--ink-50) / <alpha-value>)',
          100: 'rgb(var(--ink-100) / <alpha-value>)',
          200: 'rgb(var(--ink-200) / <alpha-value>)',
          300: 'rgb(var(--ink-300) / <alpha-value>)',
          400: 'rgb(var(--ink-400) / <alpha-value>)',
          500: 'rgb(var(--ink-500) / <alpha-value>)',
          600: 'rgb(var(--ink-600) / <alpha-value>)',
          700: 'rgb(var(--ink-700) / <alpha-value>)',
          800: 'rgb(var(--ink-800) / <alpha-value>)',
          900: 'rgb(var(--ink-900) / <alpha-value>)',
          950: 'rgb(var(--ink-950) / <alpha-value>)',
        },
        // "volt" = accent de marque : bleu Étel du brand book UTR (#307bbf, légèrement assombri en 500
        // pour tenir 5:1 sous texte blanc). Une seule couleur d'action : boutons, onglet actif, liens.
        // Le nom « volt » est gardé pour ne toucher aucun composant (voir DESIGN.md).
        volt: {
          50: '#EAF2FA',
          100: '#D3E5F5',
          200: '#A9CBE9',
          300: '#7AB0DE',
          400: '#4F93CC',
          500: '#2C73B3',
          600: '#245F96',
          700: '#1D4D7A',
          800: '#0C4270', // Étel F2
          900: '#0A3558',
          950: '#072640',
        },
        // "flare" = voisin foncé du volt, uniquement pour les dégradés de boutons.
        flare: {
          400: '#3A86C8',
          500: '#2A6CAA',
          600: '#1F5A92',
        },
        // Palette UTR (brand book V1, 10/2026) : forêt = repos / validation, terrain = effort / alerte,
        // versions F2 = fonds sous texte blanc, crème = papier des écrans de lecture.
        etel: { DEFAULT: '#307BBF', f2: '#0C4270' },
        foret: { DEFAULT: '#566331', f2: '#3C441E', light: '#8DA55A' },
        terrain: { DEFAULT: '#6E3D25', f2: '#472E1D', light: '#C9855F' },
        creme: '#F5F1EA',
        ria: {
          bg: '#F5F1EA',
          surface: '#FFFFFF',
          border: '#E2DCCE',
          neon: '#2C73B3',
          neonHover: '#245F96',
          sub: '#6A655C',
          ocean: '#0C4270',
          coral: '#6E3D25',
        },
      },
      fontFamily: {
        display: ['var(--font-body)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        body: ['var(--font-body)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        // « mono » = chiffres et valeurs d'instrument : Technor (police des chiffres d'UTR)
        mono: ['var(--font-technor)', 'var(--font-body)', 'ui-sans-serif', 'sans-serif'],
        technor: ['var(--font-technor)', 'var(--font-body)', 'ui-sans-serif', 'sans-serif'],
        comico: ['var(--font-comico)', 'ui-serif', 'Georgia', 'serif'],
      },
      // Formes : presque carrées comme les cartes d'UTR (la signature est l'inclinaison de 10°, voir globals.css)
      borderRadius: {
        sm: '2px',
        DEFAULT: '3px',
        md: '4px',
        lg: '4px',
        xl: '5px',
        '2xl': '6px',
        '3xl': '8px',
      },
      spacing: {
        'safe-b': 'env(safe-area-inset-bottom)',
        'safe-t': 'env(safe-area-inset-top)',
      },
      minHeight: {
        tap: '44px',
      },
      boxShadow: {
        // Profondeur plate et chaude (teinte crème/noir) : décalage vertical + flou, jamais de halo coloré.
        glow: '0 1px 2px rgba(20,20,18,0.10), 0 6px 14px -6px rgba(20,20,18,0.22)',
        'glow-sm': '0 1px 2px rgba(20,20,18,0.12)',
      },
      backgroundImage: {
        // Liseré 3 disciplines : natation Étel, course forêt, vélo terrain (palette UTR)
        'tri-spectrum': 'linear-gradient(90deg, #307BBF 0%, #6B8C30 50%, #8B4E2A 100%)',
      },
    },
  },
  plugins: [],
};
