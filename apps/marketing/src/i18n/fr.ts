import type { Messages } from "./en";

export const fr: Messages = {
  layout: {
    defaultTitle: "VENATOR",
    defaultDescription: "VENATOR. Le poste de pilotage open source pour agents de codage.",
    socialImageAlt:
      "VENATOR : le poste de pilotage open source pour agents de codage, avec Claude Code, Codex, OpenCode, Grok Build, Muse Code et Antigravity.",
    homeLabel: "Accueil VENATOR",
    docs: "Docs",
    download: "Télécharger",
    starsLabel: "Mettre une étoile à VENATOR sur GitHub, {stars} étoiles",
    githubStars: "{stars} étoiles sur GitHub",
    language: "Langue",
    mitLicensed: "Licence MIT",
    terms: "Conditions",
    privacy: "Confidentialité",
    security: "Sécurité",
  },
  home: {
    title: "VENATOR | Le poste de pilotage open source pour agents de codage",
    description: "VENATOR. Le poste de pilotage open source pour agents de codage.",
    heroTitle: ["Le poste de pilotage", "open source", "pour agents de codage."],
    heroSub:
      "Orchestrez Claude Code, Codex, Antigravity, OpenCode, Grok Build et Muse Code depuis une seule interface. Utilisez votre propre abonnement. Forkez tout le projet.",
    downloadForMac: "Télécharger pour macOS",
    downloadForWindows: "Télécharger pour Windows",
    downloadForLinux: "Télécharger pour Linux",
    sourceLink: "Volez notre code (légalement)",
    screenshotAlt:
      "VENATOR exécutant des sous-agents Claude, Codex, Muse et Gemini dans un même fil",
    harnessTitle: "Apportez votre abonnement",
    harnessBody:
      "VENATOR ne revend pas de tokens. Branchez Claude Code, Codex, Antigravity, OpenCode, Grok Build ou Muse Code avec les identifiants que vous avez déjà. Nous les orchestrons, vous gardez votre abonnement.",
    googleSignIn: "Connexion Google",
    harnessPoints: [
      "Aucune clé revendue. Aucun quota imposé.",
      "Changez de modèle en cours de fil.",
      "De nouveaux agents chaque semaine.",
    ],
    gitVisualLabel:
      "Illustration du flux Git de VENATOR : relire un diff, commiter et pousser les modifications, puis ouvrir une pull request.",
    prReady: "Prête",
    prCommits: "3 commits",
    viewDiff: "Voir le diff",
    openPullRequest: "Ouvrir la pull request",
    commitPush: "Commit et push",
    gitTitle: "Un bouton pour commiter, pousser et ouvrir une PR.",
    gitBody:
      "Chaque fil d'agent écrit dans sa propre branche. Quand c'est bon, un bouton ouvre la PR sur GitHub avec un titre, une description et un changelog générés. Plus besoin de jongler dans le terminal.",
    gitPoints: [
      "Titres et descriptions de PR générés automatiquement",
      "Revue du diff intégrée avant de pousser",
      "PR en brouillon, empilées ou amendées",
      "Fonctionne avec votre authentification GitHub actuelle",
    ],
    openTitle: "Si quelque chose ne vous plaît pas, forkez-le.",
    openPoints: [
      { lead: "Changez l'interface.", rest: "Personnalisez chaque écran à votre goût." },
      { lead: "Ajoutez un agent.", rest: "Branchez vos propres outils, modèles et workflows." },
      {
        lead: "Publiez votre propre version.",
        rest: "Hébergez-la vous-même ou distribuez-la sous votre nom.",
      },
    ],
    stars: "{stars} étoiles",
    forkOnGithub: "Forker sur GitHub",
    browseSource: "Parcourir le code",
    ctaTitle: "Vos agents méritent mieux qu'un terminal.",
    ctaSub:
      "VENATOR est gratuit, open source et rapide. Installez-le, branchez l'outil auquel vous êtes déjà abonné et laissez vos agents se mettre au travail.",
    otherPlatforms: "Autres plateformes",
  },
  download: {
    title: "Télécharger VENATOR pour macOS, Windows et Linux | VENATOR",
    description:
      "VENATOR est disponible depuis les releases GitHub du projet, ou peut être compilé à partir du code source.",
    breadcrumb: "Télécharger",
    heading: "Télécharger VENATOR",
    channelLabel: "Canal de publication",
    stable: "Stable",
    nightly: "Nightly",
    intelNote: "Sur un Mac Intel ? {link}.",
    intelLink: "Téléchargez la version x64",
    armNote: "Sur ARM ? Téléchargez le {deb} ou l'{appimage} arm64.",
    mobile: "Mobile",
    terminal: "Terminal",
    tryOnce: "Ou essayez-le sans rien installer :",
    allBuilds: "Toutes les versions sont sur la {link}",
    releasesPage: "page des releases GitHub",
    builtAgo: "Compilé {age}",
    releasesFallback: "Versions",
  },
};
