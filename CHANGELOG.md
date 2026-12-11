# Changelog

## v0.116.13 — 2026-12-11

### Fixes
- **api**: a command printing binary bytes no longer stops a code session from saving (#272)

## v0.116.12 — 2026-12-11

### Fixes
- **api**: connectors that stop come back in code sessions (#271)

## v0.116.11 — 2026-12-11

### Fixes
- **desktop**: the window keeps its live updates while hidden (#270)

## v0.116.10 — 2026-12-10

### Fixes
- **web**: long threads stay fluid in the desktop app (#269)

## v0.116.9 — 2026-12-08

### Fixes
- **hermes**: the agent screen no longer blanks the browser, and stays open while watched (#268)

## v0.116.8 — 2026-12-08

### Fixes
- **hermes**: the agent screen follows a relaunched browser (#267)

## v0.116.7 — 2026-12-08

### Fixes
- **web**: the shimmer text is a CSS animation, not a per-frame style write (#266)
- **api**: a code session works in its own worktree only (#265)

## v0.116.6 — 2026-12-08

### Fixes
- **hermes**: the agent screen finds Hermes's browser again (#264)

## v0.116.5 — 2026-12-08

### Fixes
- **api**: a review waits for the session that has its branch instead of failing (#263)

## v0.116.4 — 2026-12-08

### Fixes
- **web,desktop**: files drop in the desktop app, queue inside the composer (#262)

## v0.116.3 — 2026-12-07

### Fixes
- **api**: a review session on Orca takes the PR branch from an idle session (#261)

## v0.116.2 — 2026-12-07

### Fixes
- **api**: code sessions started by their person can use the vault (#260)

## v0.116.1 — 2026-12-07

### Fixes
- **web**: keyboard shortcuts on every card that asks for an answer (#259)

## v0.116.0 — 2026-12-07

### Features
- **api**: Orca shows a session's Claude Code with its real state (#257)

## v0.115.1 — 2026-12-07

### Other
- **web**: agents' figures no longer keep WebKit busy (#256)

## v0.115.0 — 2026-12-07

### Features
- code sessions run on your Mac or the server too, all in Orca (#255)

## v0.114.0 — 2026-12-07

### Features
- **browser**: a browser inside Agora, as in Cursor (#254)

## v0.113.1 — 2026-12-07

### Fixes
- **desktop**: the agents' browser on the Mac has no window of its own (#253)

## v0.113.0 — 2026-12-07

### Features
- code sessions on a machine, in worktrees made by its Orca (#252)

## v0.112.0 — 2026-12-07

### Features
- **browser**: the agents' browser runs on your Mac while the desktop app is open (#251)

## v0.111.0 — 2026-12-04

### Features
- **web**: Cursor-style keys to validate decisions (#249)

## v0.110.0 — 2026-12-04

### Features
- **home**: what is going on on the left, what waits for a decision on the right (#250)

## v0.109.1 — 2026-12-04

### Fixes
- **web**: keep the Accueil badge count white on hover (#248)

## v0.109.0 — 2026-12-04

### Features
- **home**: agents' replies widget, a customize icon instead of « + » (#247)
- **video**: an AI video editor beside the conversation, with templates (#246)

## v0.108.1 — 2026-12-03

### Fixes
- **home**: faster, no « Terminé », a panel that stays and closes (#245)

## v0.108.0 — 2026-12-03

### Features
- **web**: an Accueil in widgets replaces the inbox (#244)

## v0.107.3 — 2026-12-03

### Fixes
- **code**: no usage warning over a session, a clear notice once it is paused (#243)

## v0.107.2 — 2026-12-03

### Fixes
- **desktop**: release build, traffic lights placed by AppKit, header on their line (#242)

## v0.107.1 — 2026-12-03

### Fixes
- **engines**: Claude Code and Codex act on their own in conversations (#241)

## v0.107.0 — 2026-12-03

### Features
- **desktop**: a native macOS app for Agora, built on Tauri (#238)

### Fixes
- **web**: people avatars are the stock shadcn Avatar (#240)

## v0.106.1 — 2026-12-03

### Fixes
- **ui**: no loader beside shimmering text, no blue spinners (#239)

## v0.106.0 — 2026-12-03

### Features
- **engines**: code sessions and SSH on Claude Code and Codex (#237)

## v0.105.0 — 2026-12-03

### Features
- **agents**: agents set up their own triggers, scheduled ones included (#236)

## v0.104.3 — 2026-12-03

### Fixes
- **mail**: an agent asked for its mail gives its address (#235)

## v0.104.2 — 2026-12-03

### Fixes
- **agents**: new agents visible to their creator; new discussion in v3 (#234)

## v0.104.1 — 2026-12-03

### Fixes
- **mail**: read received mail with the receiving domain's own Resend account (#233)

## v0.104.0 — 2026-12-03

### Features
- **mail**: every agent gets a mail address colleagues forward mail to (#232)

## v0.103.1 — 2026-12-03

### Fixes
- **bot-files**: a connector's image on Claude Code is sent with the reply (#231)

## v0.103.0 — 2026-12-03

### Features
- **vault**: technical secrets for everyone, shared with chosen colleagues (#230)

## v0.102.1 — 2026-12-03

### Fixes
- **blocks**: a card's title stays on one line, its description takes only what's left (#229)

## v0.102.0 — 2026-12-02

### Features
- **auth**: v3 sign-in, first-run setup and new agent (#228)

## v0.101.2 — 2026-12-02

### Fixes
- **browser**: bots sign in to sites — login card first, refusals in one sentence, a way out through an SSH machine (#227)

## v0.101.1 — 2026-12-02

### Fixes
- **browser**: a blank page has a name, a finished or closed window says so (#226)

## v0.101.0 — 2026-12-02

### Features
- **memory**: the memory page is the graph alone, titled, with page and keyword search (#224)

### Fixes
- **imessage**: signed app links that sign in on their own, sign-in link on demand (#225)

## v0.100.1 — 2026-12-02

### Fixes
- **agents**: agent settings act in place, as the Users page (#223)

## v0.100.0 — 2026-12-02

### Features
- **brand**: new app icon, a monochrome glass orb with two eyes (#222)

## v0.99.0 — 2026-12-02

### Features
- **agents**: master agent, shaped figures with faces and moods, v3 agent settings (#221)

## v0.98.0 — 2026-12-02

### Features
- **browser**: a browser for every bot — windows in the thread, « C'est fait », the agent's computer, the vault on Claude Code and Codex (#218)

## v0.97.1 — 2026-12-02

### Fixes
- **usage**: count each Claude Code run once; avatars in the usage filters (#220)

## v0.97.0 — 2026-12-02

### Features
- **marketplace**: Dropbox signs in with Agora's built-in app, offline tokens (#219)

## v0.96.0 — 2026-12-02

### Features
- **marketplace**: sign OAuth connectors in from the app, built-in clients via the e-do relay; Marketplace back at the bottom of the sidebar (#217)

## v0.95.0 — 2026-12-02

### Features
- **vault**: share with chosen colleagues, standing permissions, routines that log in alone (#216)
- **imessage**: rich replies — views as text, charts as images, answers by « oui » or number (#215)

## v0.94.0 — 2026-12-02

### Features
- **connectors**: a bot's own credentials for a shared local connector (#214)

### Fixes
- **blocks**: read reply blocks models get slightly wrong (#213)

## v0.93.0 — 2026-12-02

### Features
- voice messages are transcribed before the bot reads them (#211)

### Fixes
- **imessage**: photos keep their real type (#212)

## v0.92.0 — 2026-12-02

### Features
- **vault**: personal vaults shared item by item, bots open by default (#210)
- **bots**: @mention a bot from a direct conversation, recent agents in the sidebar (#209)

## v0.91.1 — 2026-12-02

### Fixes
- **models**: keep Claude Code and Codex in the picker while Hermes is down (#208)

## v0.91.0 — 2026-12-02

### Features
- **imessage**: typing indicator and read receipts (#207)

## v0.90.0 — 2026-12-02

### Features
- **claude-code**: Auto model, GLM picks Haiku, Sonnet or Opus per message (#206)

## v0.89.2 — 2026-12-02

### Fixes
- **imessage**: /new keeps the conversation's model (#205)

## v0.89.1 — 2026-12-02

### Fixes
- **imessage**: tell the phone when a turn fails

## v0.89.0 — 2026-12-02

### Features
- admins sign in as a member and share iMessage links

## v0.88.1 — 2026-12-02

### Fixes
- **imessage**: also poll the bridge for new messages

## v0.88.0 — 2026-12-02

### Features
- talk to your assistant over iMessage

## v0.87.0 — 2026-12-02

### Features
- **web**: follow an agent's work in code sessions

### Fixes
- **web**: no status band over the composers

## v0.86.0 — 2026-12-02

### Features
- Agora v3 redesign

## v0.85.1 — 2026-12-01

### Fixes
- **code**: a session takes a branch an idle session has checked out

## v0.85.0 — 2026-12-01

### Features
- **code**: bots start a session with an effort

## v0.84.6 — 2026-12-01

### Fixes
- **deps**: require cross-spawn 7.1 (GHSA-ghv9-86vm-4v8m)
- **hermes**: reload the gateway when a bot's plugin toolset is not loaded

## v0.84.5 — 2026-11-30

### Other
- **update**: keep the api build cache by size, wrap browsers before the app copy

## v0.84.4 — 2026-11-30

### Fixes
- **backup**: the updater runs the off-site backup when the timer missed it
- **backup**: alert admins when the off-site backup stops or stops purging

## v0.84.3 — 2026-11-26

### Fixes
- **mobile**: text sizes, keyboard at launch and blocks, checked in the simulator

## v0.84.2 — 2026-11-26

### Fixes
- **mobile**: lists, rows, composer and empty chat as in the Figma frames
- **mobile**: the drawer screens' header and the thread's text as in the Figma

## v0.84.1 — 2026-11-26

### Fixes
- **api**: code sessions keep their GitHub access past the hour (#190)

## v0.84.0 — 2026-11-26

### Features
- **mobile**: ChatGPT-style app — drawer, thread, reply blocks and artifacts as on the web

## v0.83.3 — 2026-11-26

### Fixes
- **web**: subscriptions pinned in the sidebar's footer

## v0.83.2 — 2026-11-26

### Fixes
- **api**: Claude limits fall back to headers when the usage endpoint throttles

## v0.83.1 — 2026-11-26

### Fixes
- subscription limits show on a setup-token and in the simple sidebar

## v0.83.0 — 2026-11-25

### Features
- admins choose their own simple interface

## v0.82.0 — 2026-11-25

### Features
- simple interface, per-person default model, routine results in the chat

## v0.81.2 — 2026-11-25

### Fixes
- GitHub access of code sessions

## v0.81.1 — 2026-11-23

### Fixes
- GitHub organization typed as its display name

## v0.81.0 — 2026-11-23

### Features
- connect GitHub in one click, through Agora's own GitHub App

## v0.80.1 — 2026-11-23

### Fixes
- **web**: empty states use the screen's icon, not a bot orb

## v0.80.0 — 2026-11-23

### Features
- GitHub as an Agora integration, repository picked from it

## v0.79.0 — 2026-11-23

### Features
- delete a project from its menu, in the sidebar and on its page

## v0.78.2 — 2026-11-23

### Fixes
- **web**: bots and members can be added to a project from its page

## v0.78.1 — 2026-11-20

### Fixes
- **web**: menu icons keep their colour on hover

## v0.78.0 — 2026-11-20

### Features
- **web**: « Nouveau projet » in the ⌘K palette

### Fixes
- **web**: no « Créer un projet » in a new conversation
- **web**: a project's name opens its page; its fold moves onto its logo

## v0.77.0 — 2026-11-20

### Features
- **web**: a « Nouveau projet » row at the end of the sidebar's projects

## v0.76.0 — 2026-11-20

### Features
- create a project from a dialog, with just a name

## v0.75.0 — 2026-11-20

### Features
- a project page with its context, data and activity, read and written by its bots

## v0.74.0 — 2026-11-20

### Features
- coding subscriptions' limits in the sidebar

## v0.73.0 — 2026-11-20

### Features
- one composer and one model menu for chats and code sessions

## v0.72.0 — 2026-11-20

### Features
- a discussion's project in the mobile header; search keeps discussions in their folder

## v0.71.0 — 2026-11-20

### Features
- discussions inside projects
- projects show a folder when they have no logo

## v0.70.0 — 2026-11-20

### Features
- **api**: code sessions can post Agora artifacts

## v0.69.1 — 2026-11-20

### Fixes
- show the thinking effort as its own chip in the composer

## v0.69.0 — 2026-11-19

### Features
- choose the thinking effort and fast mode in chats and code sessions

## v0.68.0 — 2026-11-17

### Features
- a project has a logo and a description

## v0.67.0 — 2026-11-17

### Features
- groups are projects — sidebar splits Projects and Messages, a project needs a name

### Fixes
- **mobile**: code session reads as the chat — same composer, no indent, 15 pt text

## v0.66.0 — 2026-11-14

### Features
- **mobile**: formulaires et recherches iOS natifs, session de code au look du chat

### Fixes
- **mobile**: carré gris des menus, champs des cartes du fil, haut des feuilles

## v0.65.0 — 2026-11-13

### Features
- **web**: la décision d'une session de code au bout de son flux

### Fixes
- **mobile**: en-têtes de conversation et de session bornés entre les boutons

## v0.64.0 — 2026-11-13

### Features
- **mobile**: balayage profil, réglages, admin, agents et marketplace à l'image du web
- **mobile**: conversations alignées sur le web Geist

### Fixes
- **mobile**: boîte de réception et tâches alignées sur le web

## v0.63.1 — 2026-11-13

### Fixes
- **mobile**: en-tête de conversation lisible sur deux lignes

## v0.63.0 — 2026-11-13

### Features
- **mobile**: descriptions sous les options des menus natifs (modes, fusion, estimation du coût)

## v0.62.0 — 2026-11-13

### Features
- **mobile**: menus iOS natifs, avatars du web et sessions de code portées

## v0.61.3 — 2026-11-13

### Fixes
- **web**: l'état des sessions de code dans leurs onglets

## v0.61.2 — 2026-11-13

### Fixes
- **release**: construire l'app web sur la plateforme native du runner
- **updater**: ne proposer une version qu'une fois ses trois images publiées

## v0.61.1 — 2026-11-13

### Fixes
- **web**: nettoyage anti-slop du second cerveau, des blocs de question, des Machines SSH et du panneau Groupe

## v0.61.0 — 2026-11-13

### Features
- mobile Geist, statut des machines SSH, retour depuis une session de code

## v0.60.0 — 2026-11-13

### Features
- **mobile**: app alignée sur la refonte Geist du web

## v0.59.0 — 2026-11-13

### Features
- refonte Geist, artefacts partageables et machines SSH

## v0.58.0 — 2026-11-12

### Features
- **api**: brancher toutes les alertes de logs PostHog sur un déclencheur

### Fixes
- **updater**: lire toutes les pages de tags du registre

## v0.57.0 — 2026-11-12

### Features
- **web**: conversation à plat comme la maquette

## v0.56.0 — 2026-11-12

### Features
- vues de données, marketplace, écrans de connexion et app mobile dans la refonte sombre
- **web**: boîte façon Linear, blocs du fil, tâches en tableau, consommation, palette et réglages

## v0.55.0 — 2026-11-10

### Features
- **web**: refonte sombre, orbes, sessions de code vivantes et barre latérale

## v0.54.0 — 2026-11-09

### Features
- **bots**: merge automatique des PR lancées par un déclencheur

## v0.53.0 — 2026-11-06

### Features
- **bots**: déclencheurs webhook pour lancer un bot depuis un service externe

## v0.52.3 — 2026-11-04

### Fixes
- **infra**: les sessions de code ne peuvent plus faire tomber le serveur

## v0.52.2 — 2026-11-04

### Fixes
- **code**: la file ne bloque plus une session qui attend une tâche de fond

## v0.52.1 — 2026-11-04

### Fixes
- **api**: les listes de sessions de code ne lisent plus leurs étapes

## v0.52.0 — 2026-11-04

### Features
- file d'attente des messages pendant que l'agent travaille

## v0.51.0 — 2026-11-04

### Features
- **code**: sous-agents visibles et shimmer dans les flux agentiques

### Fixes
- **web**: en-tête des sessions, bouton Installés, cartes des connecteurs

## v0.50.0 — 2026-11-04

### Features
- coffre-fort, GitHub, sessions de code héritées, écran de l'agent et refonte shadcn du web

## v0.49.3 — 2026-11-02

### Fixes
- **backup**: sauvegarde hors site dédupliquée, 3 jours de rétention

## v0.49.2 — 2026-10-30

### Fixes
- **code-sessions**: une plage de ports par session, au lieu du réseau partagé

## v0.49.1 — 2026-10-29

### Fixes
- **updater**: la purge des dépendances couvre aussi les worktrees des sessions Claude Code

## v0.49.0 — 2026-10-29

### Features
- **updater**: purge quotidienne des dépendances que les bots laissent sur le volume Hermes

## v0.48.2 — 2026-10-29

### Other
- **updater**: une mise à jour d'Agora ne sauvegarde plus que la base

## v0.48.1 — 2026-10-29

### Fixes
- **updater**: garder les 2 dernières sauvegardes locales au lieu de 7
- **updater**: sauvegarde refusée d'emblée si l'archive ne tient pas, vraie cause affichée

## v0.48.0 — 2026-10-29

### Features
- pièces jointes jusqu'à 2 Go, envoyées en streaming

### Fixes
- **deps**: seroval 1.6.12, corrige les advisories high du gate d'audit web

## v0.47.0 — 2026-10-27

### Features
- **mobile**: onglet Sessions, la recherche passe dans les Discussions

## v0.46.1 — 2026-10-27

### Fixes
- **deps**: better-auth 1.7.13 (GHSA-965c-763c-88jm, GHSA-r4xp-prcw-77qf)
- **web**: une session s'ouvre dans son onglet depuis Sessions, priorité nommée dans l'en-tête

## v0.46.0 — 2026-10-27

### Features
- sessions de code à la Linear — priorité, états, vues, issues GitHub, toasts

### Fixes
- **web**: menu « + » des onglets de session lisible
- **web**: fiche bot avec « Écrire » et « Modifier », comme le panneau agent

## v0.45.13 — 2026-10-27

### Fixes
- **mobile**: plus de flou sur le fil quand le clavier est ouvert, composer aux cotes Figma

## v0.45.12 — 2026-10-27

### Fixes
- **web**: Avancement montre le fil de la session en direct

## v0.45.11 — 2026-10-27

### Fixes
- **web**: une demande d'accord reste visible en haut d'Avancement
- **web**: Avancement s'ouvre en bas, suit la session et propose « Derniers échanges » quand on remonte

## v0.45.10 — 2026-10-27

### Fixes
- **web,mobile**: sessions de code sans jargon, mises à jour lisibles, composer sans autoremplissage

## v0.45.9 — 2026-10-27

### Fixes
- **updater**: sauvegarder les bases WAL inactives depuis le volume en lecture seule

## v0.45.8 — 2026-10-27

### Fixes
- **code-sessions**: connecteurs du bot pour les sessions lancées depuis le panneau

## v0.45.7 — 2026-10-27

### Fixes
- **web**: accent du bot appelé dans les groupes, dépôt de fichiers en session de code, sessions neutres

## v0.45.6 — 2026-10-27

### Fixes
- **integrations**: réutiliser le probe MCP direct pour les tests administrateur

## v0.45.5 — 2026-10-27

### Fixes
- **updater**: vérifier les références locales de rollback sous Docker containerd

## v0.45.4 — 2026-10-27

### Fixes
- **backups**: gérer les fichiers runtime et vérifier les snapshots SQLite

## v0.45.3 — 2026-10-27

### Fixes
- sauvegardes à chaud, rétention disque et retour arrière fiable

## v0.45.2 — 2026-10-26

### Fixes
- **mobile**: no blurred panel over the thread, composer as the Figma
- **code-sessions**: open on the Journal, at its last step

## v0.45.1 — 2026-10-26

### Fixes
- stabiliser les réponses, les intégrations MCP et les sauvegardes web

## v0.45.0 — 2026-10-26

### Features
- **mobile**: new design from the Figma file, on every screen
- **web**: new design from the Figma file (Grok Bot × Agora)
- **code-sessions**: a session wakes the bot that started it

### Fixes
- message ordering, OAuth connector finalisation and backups reliability
- **deps**: patch high-severity advisories (vite, zod, body-parser, undici)

## v0.44.1 — 2026-10-15

### Fixes
- **infra**: backup cleanup trap survives errexit, CrowdSec attachments whitelist

## v0.44.0 — 2026-10-13

### Features
- **api**: bots' MCP connectors on Claude Code, Codex and Cursor

## v0.43.1 — 2026-10-12

### Fixes
- **infra**: off-site backup no longer fills the disk

## v0.43.0 — 2026-10-07

### Features
- **ui**: align web and mobile with the Figma design system

## v0.42.0 — 2026-10-06

### Features
- @all in groups calls only the bots the message concerns

## v0.41.2 — 2026-10-06

### Fixes
- **web**: a conversation's Claude Code tabs survive switching conversations

## v0.41.1 — 2026-10-06

### Fixes
- **web**: no blank area to scroll under the composer
- **web**: the thread no longer slides up under the tab bar

## v0.41.0 — 2026-10-06

### Features
- code sessions on Codex and Cursor, wider agent CLI detection

## v0.40.0 — 2026-10-06

### Features
- structured ask_bot questions with options to pick
- one-line typing indicator, shimmering on web

### Fixes
- **web**: conversation header and pane titles in narrow panes
- **web**: keep repository chips on one line

## v0.39.0 — 2026-10-05

### Features
- optional setting giving new bots every tool
- bots can ask to create other bots (bot-create block)

## v0.38.3 — 2026-10-05

### Fixes
- **web**: prompt fields keep drafts, stop overlapping and lagging

## v0.38.2 — 2026-10-02

### Fixes
- **web**: readable second brain graph, fills its pane, opens in a window

## v0.38.1 — 2026-10-02

### Fixes
- **web**: Claude Code panel fits narrow panes, lighter question and header

## v0.38.0 — 2026-10-02

### Features
- **web**: notification sounds for replies, actions needed and messages

## v0.37.0 — 2026-10-02

### Features
- **mobile**: start and delete Claude Code sessions, as on the web
- **mobile**: start and delete Claude Code sessions, as on the web
- delete Claude Code sessions, color their statuses

### Fixes
- **mobile**: rework the Claude Code session screen around the thread
- **mobile**: rework the Claude Code session screen around the thread
- **web**: go further on the Claude Code session UI
- **web**: compose the Claude Code session UI from shadcn primitives
- **web**: align shadcn primitives and screens on one look per role

## v0.36.0 — 2026-10-01

### Features
- the Claude Code panel's "+" opens an existing session too

### Fixes
- show a session's question to its bot in the Claude Code panel
- duplicated imports after merging main
- keep the pane rule for dropped files after merging main

## v0.35.0 — 2026-10-01

### Features
- tabs, split view and resizable panels on desktop
- files and images in Claude Code sessions

### Fixes
- restore the tab imports of the Claude Code panel lost in a merge

## v0.34.1 — 2026-10-01

### Fixes
- the updater reclaims disk space after each update

## v0.34.0 — 2026-09-30

### Features
- a Claude Code session can ask the bot that started it a question

## v0.33.0 — 2026-09-30

### Features
- plan mode, questions, tasks and skills in the Claude Code panel

## v0.32.1 — 2026-09-30

### Fixes
- worktrees for project clones, and "Done" only once the PR is merged

## v0.32.0 — 2026-09-30

### Features
- let bots send files, with video and audio players

## v0.31.0 — 2026-09-30

### Features
- a git worktree per Claude Code session, with the project's credentials

## v0.30.0 — 2026-09-30

### Features
- add a "latest messages" button to the chat

## v0.29.0 — 2026-09-30

### Features
- keep a session's Claude Code process warm between replies

## v0.28.0 — 2026-09-30

### Features
- a lasting browser for Claude Code sessions, so the screen survives their replies

## v0.27.0 — 2026-09-29

### Features
- take control of the agent's screen, full-window view, and skip dead browsers

## v0.26.1 — 2026-09-29

### Fixes
- show the screen in every conversation and record a browser's fixed DevTools port

## v0.26.0 — 2026-09-29

### Features
- show a Claude Code session's browser live on the conversation's screen

## v0.25.1 — 2026-09-29

### Fixes
- instant bot creation and reliable renaming during setup

## v0.25.0 — 2026-09-29

### Features
- start a new Claude Code session from its panel, repo picked from a list

## v0.24.0 — 2026-09-29

### Features
- bots write HTML mockups shown live in the conversation

## v0.23.0 — 2026-09-29

### Features
- start a Claude Code session from the panel, named automatically

## v0.22.0 — 2026-09-29

### Features
- install skills.sh skills anyway after Hermes's security check flags them

## v0.21.0 — 2026-09-29

### Features
- add https:// to integration URLs typed without a scheme

## v0.20.0 — 2026-09-28

### Features
- admin Server tab with machine and instance metrics

## v0.19.1 — 2026-09-28

### Fixes
- **updater**: leave package caches out of the Hermes backup

## v0.19.0 — 2026-09-28

### Features
- **mobile**: sessions list shows each session's last instruction
- **code-sessions**: show who put a session to work, one session per task

## v0.18.0 — 2026-09-28

### Features
- **mobile**: Claude Code sessions, as on the web

## v0.17.0 — 2026-09-28

### Features
- **web**: Claude Code's logo hops while a session works

## v0.16.3 — 2026-09-28

### Fixes
- **code-sessions**: bots with the Claude Code tools delegate code to a session

## v0.16.2 — 2026-09-28

### Fixes
- **code-sessions**: branch and pull request state follows GitHub live

## v0.16.1 — 2026-09-28

### Fixes
- **code-sessions**: cards for sessions a reply puts back to work, one session per task

## v0.16.0 — 2026-09-28

### Features
- **web**: header button listing a conversation's Claude Code sessions

## v0.15.0 — 2026-09-28

### Features
- **code-sessions**: IDE-style panel, agent PRs, generated commit messages

## v0.14.0 — 2026-09-28

### Features
- Claude Code sessions on GitHub, and bots that know what happened

## v0.13.0 — 2026-09-28

### Features
- delete a message for everyone

## v0.12.0 — 2026-09-28

### Features
- Claude Code sessions bots start, watched and driven live

## v0.11.0 — 2026-09-28

### Features
- reconfigure an installed MCP connector

## v0.10.0 — 2026-09-25

### Features
- connector forms adapt to each field

## v0.9.0 — 2026-09-25

### Features
- bot charts people can read — funnels, key figures, several series

## v0.8.2 — 2026-09-25

### Fixes
- report a CLI update that leaves the running binary behind as failed

## v0.8.1 — 2026-09-25

### Fixes
- coalesce streamed tokens so chats stop hitting React error #185 (#23)

## v0.8.0 — 2026-09-25

### Features
- several subscription accounts for Claude Code, and a Codex engine

## v0.7.1 — 2026-09-25

### Fixes
- **web**: center the 2FA code boxes

## v0.7.0 — 2026-09-25

### Features
- toasts for loading and for the outcome of actions
- bots can answer with charts; oversized tables no longer show as raw JSON

### Fixes
- **mobile**: every mention of a message shows as a chip

## v0.6.3 — 2026-09-24

### Fixes
- **api**: MCP connectors actually reach the bots

## v0.6.2 — 2026-09-24

### Fixes
- **api**: install skills.sh skills without the GitHub API

## v0.6.1 — 2026-09-24

### Fixes
- **api**: hand the Claude Code token to Claude Code only
- **web,mobile**: show installed skills and keep them in the "/" menu

## v0.6.0 — 2026-09-24

### Features
- **web**: name the browser tab after the current page

## v0.5.2 — 2026-09-24

### Fixes
- **web,mobile**: keep the live stream alive and messages in order

## v0.5.1 — 2026-09-24

### Fixes
- **api**: keep bot question forms instead of showing raw JSON

## v0.5.0 — 2026-09-24

### Features
- admins can delete a user

### Fixes
- **web**: align status badges on rows without a menu

## v0.4.0 — 2026-09-24

### Features
- two-step verification required for every account, Security tab
- **mobile**: Security screen and required two-step verification
- **mobile**: demo space for App Review
- **infra**: internal network for Postgres, capabilities dropped on web
- **updater**: move the server's checkout to each installed version

### Fixes
- **web**: load images from other sites only on a click
- **api**: drop the public /api/version route
- **updater**: keep .env private when rewriting it
- **infra**: consistent Hermes SQLite databases in off-site backups

## v0.3.1 — 2026-09-24

### Fixes
- **api**: offer OpenRouter as an API-key provider

## v0.3.0 — 2026-09-24

### Features
- **admin**: manage AI providers and the default model in Admin › Models
- **infra**: Caddy access logs for CrowdSec, SSH through Tailscale

### Fixes
- **api**: wait for the Hermes gateway before restarting it

## v0.2.0 — 2026-09-24

- Shared skills: ask any bot to "make it a skill" and it writes a SKILL.md (```skill-create``` block) that every bot, present and future, can use. Stored in `shared-skills/` at the Hermes root, listed in every profile's `skills.external_dirs` (set at startup and on bot creation). Asked by an admin, it is shared right away; otherwise an admin reads it and approves it from the card in the conversation or from Marketplace › Installed. A shared skill is never overwritten by a different one with the same name.
- Rich messages: every message (bots and people) is rendered as markdown — tables, code, quotes, lists; for people, a line break stays a line break and HTML shows as typed. Recognized in the text: links, bare domains, emails, phone numbers (tel:), file and folder paths (`/…`, `~/…`, `./…`, `C:\…`, quoted paths with spaces; a click copies them), hex colors (swatch), repositories (GitHub, GitLab, Bitbucket, Codeberg, `git@…` included) shown as `owner/repo` with the logo, plus `#12` for an issue or pull request, ports (`port 3001`, `ports 3000 et 5173`, `:3001`) and local addresses (`localhost:5173`, `127.0.0.1:3000/api`), opened as `http://localhost:<port>` in a new tab. Files are recognized by name (`rapport.pdf`, `'Rapport final.xlsx'`), path or web address, with an icon per kind (image, video, audio, document, spreadsheet, slides, archive, code, design); a name matching a file sent in the conversation opens it, images and videos previewing on hover. A conversation pasted in a quote (`> Marie: …`) or with timestamps (`[10:47] Marie: …`) shows as a mini thread; a quote ending in `— Author` shows its signature.
- What's new dialog: after an update, each member sees the release once (version, date, summary, tags), remembered on their account; reopened from the user menu › What's new. Content lives in `apps/web/src/lib/whats-new.ts`.
- User profiles: first name, last name and role (spouse, developer… depending on context) required; username, bio and profile photo optional. Everyone edits their own in Settings › General.
- Email invitations: the admin invites (email, first name, last name, role, access) instead of creating the account with a temporary password; the invitee completes their profile and chooses their password from the link (valid 7 days, single use). Sent via Resend (`RESEND_API_KEY`, `MAIL_FROM`); without a key, the link is shown in the admin to be passed on by hand. Pending invitations: resend or cancel.
- Token usage: Settings › Usage. Tokens (input, output, cache) and estimated cost over time (24 h to 12 months), broken down by member, bot, task (Hermes cron jobs, memory curation…) and model. An admin sees everything and can filter; a member only sees their own usage. Hermes usage is read from each profile's `state.db` (cron included), Claude Code usage from each reply. Costs are estimated from models.dev prices, which an admin can override per model.
- Claude Code engine: in their private conversations, the holder of the Claude subscription logged in on the machine can have a bot answered by Claude Code instead of Hermes. Models detected from Claude Code, chosen in the model picker. See `docs/claude-code.md`.
- Agent screen: the right panel shows, live, the browser a Hermes bot is driving (click to enlarge). Streamed from the agent's headless Chromium (CDP screencast, at most 5 images/s) only while a member has the panel open and the tab visible; nothing runs otherwise, and the stream ends when Hermes closes the browser. Relies on the Hermes plugin `agora_screen`, installed in every profile at startup (one clean gateway restart the first time), checked by the updater's contract.

## v0.1.0

First release: Grok Bot-style messenger wired to Hermes (agents, attachments, model choice, "/" commands, MCP/skills/plugins marketplace, organization memory and wiki, personalities, bot creation through conversation), administration, Docker deployment and automatic updates with canary.
