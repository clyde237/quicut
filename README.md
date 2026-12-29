# QuiCut

**QuiCut** est un studio de montage vidéo local inspiré de CapCut, conçu avec une architecture **laravel-rust** (MVC en Rust avec `Axum`, `SQLite`, `Tokio`, `FFmpeg`) et une interface **React + TypeScript + Tailwind CSS**.

Sa particularité principale est de permettre **le montage libre suivi d'un export multi-format** (`16:9`, `9:16`, `1:1`, `4:5`) avec prévisualisation en direct de chaque ratio et recadrage intelligent par clip.

---

## Architecture technique

- **Backend (`backend/`) — `laravel-rust`**
  - Framework web `Axum` structuré en MVC (`models`, `controllers`, `services`, `jobs`, `routes`, `config`).
  - Base de données locale `SQLite` (`SQLx`) avec sauvegarde automatique des projets, médias et tâches d'export.
  - Workers asynchrones `Tokio` pilotant `FFmpeg` et `FFprobe` : extraction de métadonnées, génération de miniatures, création de proxies `720p`, calcul des formes d'onde audio et compilation de graphes `filter_complex`.
  - Serveur `WebSocket` (`/ws`) diffusant en temps réel l'avancement des proxies et des exports.
- **Frontend (`frontend/`) — `React + TypeScript`**
  - Interface studio sombre en français divisée en **4 zones** :
    1. **Panneau gauche** à onglets (*Médias*, *Textes*, *Effets*, *Transitions*)
    2. **Prévisualisation centrale** (moteur HTML5 Canvas temps réel + sélecteur instantané `16:9` / `9:16` / `1:1` / `4:5`)
    3. **Inspecteur d'options à droite** (contextuel selon le clip ou la transition sélectionnée)
    4. **Timeline multi-pistes en bas**
  - Modèle JSON déclaratif unique (`TimelineProject`) partagé entre le moteur Canvas de prévisualisation et le compilateur FFmpeg d'export, utilisant des coordonnées normalisées (`%`).

---

## Structure du dépôt

```text
QuiCut/
├── .env.example
├── README.md
├── backend/
│   ├── Cargo.toml
│   ├── migrations/001_init.sql
│   └── src/
│       ├── main.rs
│       ├── config.rs
│       ├── error.rs
│       ├── routes/mod.rs
│       └── app/
│           ├── state.rs
│           ├── models/          # Project, TimelineProject, MediaAsset, ExportJob
│           ├── controllers/     # REST API + WebSocket
│           ├── services/        # StorageService + FFmpeg compiler
│           └── jobs/            # Workers async (proxies, waveforms, exports)
└── frontend/
    └── src/
        ├── api/client.ts
        ├── types/timeline.ts
        ├── store/timelineHelpers.ts
        ├── engine/previewRenderer.ts
        └── components/          # ProjectHub, EditorLayout, LeftPanel, PreviewPlayer, InspectorPanel, Timeline, ExportModal
```

---

## Cahier des fonctionnalités à développer

### 1. Gestion des projets (Accueil)
- [x] Création d'un projet avec choix du format par défaut (`16:9`, `9:16`, `1:1`, `4:5`) et FPS.
- [x] Liste des projets récents, ouverture, duplication et suppression.
- [x] Sauvegarde automatique en continu (`SQLite` + disque local).
- [ ] Génération d'une miniature dynamique du projet depuis la première frame du montage.
- [ ] Export/Import d'archive projet (`.quicut.zip` incluant JSON + médias).

### 2. Importation & Bibliothèque de médias
- [x] Import par glisser-déposer ou sélecteur de fichiers : **vidéos**, **images**, **audios**.
- [x] Filtrage par type (*Tout*, *Vidéos*, *Images*, *Audios*) et suppression de médias.
- [x] Extraction automatique via `ffprobe` (durée, dimensions, présence d'audio).
- [x] Génération de miniatures, de proxies `720p` pour les vidéos lourdes et de waveforms audio.
- [ ] Support des dossiers / collections de médias par projet.
- [ ] Pré-écoute / prévisualisation rapide au survol dans la bibliothèque.

### 3. Prévisualisation & Multi-format
- [x] Lecteur Canvas temps réel synchronisé avec les pistes vidéo, images, overlays, textes et audio.
- [x] Sélecteur de ratio en direct (`16:9`, `9:16`, `1:1`, `4:5`) pour vérifier le cadrage avant export.
- [x] Modes de cadrage multi-format par clip :
  - **Remplir (Crop)** avec point focal `X/Y` ajustable
  - **Adapter avec fond flouté**
  - **Adapter avec bandes noires**
- [ ] Manipulation directe sur le Canvas (glisser-déposer et redimensionnement visuel des textes et overlays à la souris).
- [ ] Guides d'alignement / zones de sécurité (*Safe Zones* TikTok, Reels, Shorts) superposables dans le lecteur.

### 4. Timeline & Outils de montage
- [x] Structure multi-pistes façon CapCut : piste principale magnétique + pistes superposables illimitées (*Superpositions*, *Textes*, *Effets*, *Audio*).
- [x] Zoom / Dézoom progressif et bouton *Ajuster à l'écran*.
- [x] Outils : **Couper** (*Split* `S`), **Rogner** (*Trim* via poignées gauche/droite), **Effacer** (*Ripple Delete* `Suppr`), **Dupliquer**, **Déplacer** avec aimant (*Snap*).
- [x] **Vitesse** (`0.25x` à `4.0x`) avec recalcul automatique de durée et préservation audio (`atempo`).
- [x] **Historique** Annuler / Rétablir (`Ctrl+Z` / `Ctrl+Y`).
- [x] Mute individuel par piste et affichage des waveforms sur les clips audio.
- [ ] Glisser-déposer de médias directement depuis le panneau gauche vers une piste précise.
- [ ] Réordonnancement par glisser-déposer entre clips de la piste principale et déplacement inter-pistes.
- [ ] Copie/collage de clips et sélection multiple.

### 5. Textes, Effets, Transitions & Audio
- [x] **Textes** : modèles (Titre, Sous-titre, Badge), contenu multiligne, taille normalisée (`%`), couleur, fond *pill*, ombre, animations d'entrée/sortie (`fade`, `slide_up`, `pop`).
- [x] **Transitions** entre clips adjacents de la piste principale : **482 shaders GLSL** issus de [`gl-transitions`](https://github.com/gl-transitions/gl-transitions), prévisualisés en WebGL avec durée réglable. L'export FFmpeg utilise la transition `xfade` équivalente la plus proche (voir note ci-dessous).
- [x] **Effets & Ajustements** : luminosité, contraste, saturation, flou, préréglages (*Noir & Blanc*, *Sépia*, *Vignette*), retournement horizontal et *Ken Burns* sur images.
- [x] **Audio** : volume (`0%` à `200%`), mute par clip, fondu d'entrée/sortie (*Fade In/Out*) et **détachement de l'audio** d'une vidéo vers une piste audio dédiée.
- [ ] Polices personnalisées embarquées + rendu pixel-identique texte via rasterisation SVG/PNG à l'export.
- [ ] Keyframes d'animation (position, échelle, opacité, rotation dans le temps).
- [ ] Sous-titres automatiques (intégration locale `Whisper`).
- [ ] Chroma Key (fond vert) et stickers animés.

### 6. Exportation multi-format
- [x] Fenêtre d'export avec sélection multiple de ratios (`16:9`, `9:16`, `1:1`, `4:5`) en un clic.
- [x] Choix de la résolution (`720p` / `1080p`) et du framerate (`30` / `60 fps`), encodage `MP4` (`H.264` / `AAC`).
- [x] Suivi de progression en temps réel par tâche via WebSocket et téléchargement direct.
- [ ] Export 4K (`2160p`), GIF animé, WebM et extraction audio seule (`MP3`/`WAV`).
- [ ] Export ZIP groupé lorsqu'on génère plusieurs formats en batch.

---

## Prérequis

- `rustc` / `cargo` (Rust 1.80+)
- `ffmpeg` et `ffprobe` disponibles dans le `PATH`
- `node` (v20+) et `npm`

---

## Installation et lancement

### 1. Configuration

```bash
cp .env.example .env
```

### 2. Lancer le backend (`laravel-rust`)

```bash
cd backend
cargo run
```

Le serveur démarre sur `http://127.0.0.1:8080` et crée automatiquement la base SQLite et les dossiers dans `storage/`.

### Montage par agent IA

Ouvrez un projet puis **Assistant IA**. Importez les fichiers dans **Médias** avant de décrire le résultat. Par exemple, « Assemble les trois photos dans leur ordre d’import, quatre secondes chacune. Ajoute un zoom lent, deux fondus de 400 ms et le titre animé “Notre voyage”. Place le son à 20 % pendant douze secondes. »

- **ChatGPT · Forfait** ouvre [la connexion officielle](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) pour une application locale. Autorisez l’utilisation du forfait ou des crédits si le compte est éligible. Le serveur utilise le premier modèle visible proposé au compte. Les jetons restent en mémoire jusqu’à la déconnexion ou l’arrêt du serveur. La base garde uniquement l’identifiant de l’installation, le dernier identifiant client et l’empreinte du sujet vérifié. Une nouvelle connexion est nécessaire après un redémarrage. « Utiliser un autre compte » lance un nouvel enregistrement. [Gérer l’utilisation](https://chatgpt.com/settings/usage).
- **Claude · API**, **Gemini · API** et **FreeModel · API** utilisent les variables de la section correspondante de `.env.example`. Renseignez la clé et un modèle accessible à votre compte dans `.env`, puis redémarrez le backend. La consommation API est distincte du forfait grand public. Aucun basculement automatique vers un autre fournisseur.
- **Agent externe · MCP** permet de garder la connexion et la conversation dans le client officiel sur ce poste. Choisissez le client et suivez la commande affichée. Ouvrez un nouveau chat dans ce client, générez le code dans QuiCut puis copiez le message de liaison et complétez la consigne. Ne partagez ce code qu’avec l’agent choisi. La première lecture associe la session MCP à cet onglet. La liaison expire après 30 minutes ou à la fermeture du projet. « Déconnecter l’agent » coupe la liaison immédiatement. Réduire le panneau la laisse active.

Exécutez seulement la commande du client installé ([Claude Code](https://code.claude.com/docs/en/mcp), [Antigravity](https://antigravity.google/docs/mcp/?tab=cli) pour Gemini ou [Codex](https://developers.openai.com/codex/mcp/)). Les droits et quotas dépendent du compte et du client.

```bash
claude mcp add --transport http quicut http://127.0.0.1:8080/api/assistant/mcp
agy mcp add --type http quicut http://127.0.0.1:8080/api/assistant/mcp
codex mcp add quicut --url http://127.0.0.1:8080/api/assistant/mcp
```

Gardez le serveur local sur `127.0.0.1:8080` et ouvrez l’adresse locale affichée par Vite. Le pont HTTP MCP utilise `quicut_context` (code au premier appel) puis `quicut_edit` (révision courante et actions). L’éditeur valide les actions avant de les appliquer ensemble. Un conflit de révision, une piste verrouillée, un média manquant ou une option inconnue annule tout le lot. Demandez alors à l’agent de relire le projet.

Le chat intégré envoie les consignes récentes, le nom du projet, les métadonnées des médias, les textes et les réglages au fournisseur choisi. Le pont MCP expose le même résumé de projet au client associé. Les fichiers originaux restent locaux. L’agent se fie aux noms et aux durées. Pour des sous-titres fidèles aux paroles, fournissez le texte et ses repères temporels. Les actions autorisées couvrent l’ajout d’extraits, de superpositions, de pistes son, de textes, de transitions et le réglage des clips. L’agent ne supprime pas les fichiers et ne déclenche aucun export.

Dans le chat intégré, décochez **Appliquer le montage automatiquement** pour obtenir des conseils. Chaque montage validé entre dans l’historique et la sauvegarde normale du projet. Utilisez **Annuler le montage** ou **Ctrl+Z** dans l’éditeur pour revenir en arrière.

### 3. Lancer le frontend (`React + Vite`)

```bash
cd frontend
npm install
npm run dev
```

Ouvrez l’adresse locale indiquée par Vite, généralement `http://localhost:5173`. Si le port est occupé, Vite en choisit un autre.

Si **Continuer avec ChatGPT** affiche un refus local (403) avant l’ouverture de la page OpenAI, redémarrez les deux serveurs après la mise à jour. Utilisez le lien local de Vite sur le même poste, par exemple `http://localhost:5174`. Le proxy de l’assistant doit conserver l’en-tête `Host` de l’éditeur pour que QuiCut puisse vérifier l’origine de la demande.

### Transitions GLSL (gl-transitions)

- L'aperçu utilise les **482 transitions** de [`gl-transitions`](https://github.com/gl-transitions/gl-transitions) compilées en WebGL (chunk chargé à la demande).
- L'export passe par FFmpeg : chaque transition est convertie vers la transition **`xfade`** la plus proche (`CircleOpen` → `circleopen`, `GlitchMemories` → `dissolve`, `Pixelize` → `pixelize`, etc.), avec un repli sur `fade` sans équivalent.
- Pour un export pixel-identique aux shaders, il faudrait un FFmpeg compilé avec [`ffmpeg-gl-transition`](https://github.com/transitive-bullshit/ffmpeg-gl-transition) (`--enable-filter=gltransition`), non requis par défaut.

---

## Tests et vérification

```bash
# Tests unitaires Rust (compilateur FFmpeg, dimensions, atempo)
cd backend && cargo test

# Vérification TypeScript et build production frontend
cd frontend && npm run build
```
