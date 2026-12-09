# QuiCut

Éditeur vidéo studio local inspiré de CapCut avec export multi-format (`16:9`, `9:16`, `1:1`, `4:5`) après montage.

## Architecture (`laravel-rust` + React)

- **Backend (`backend/`)** : Architecture MVC inspirée de Laravel en Rust (`Axum`, `SQLx/SQLite`, `Tokio`, `FFmpeg`/`FFprobe`).
- **Frontend (`frontend/`)** : SPA `React` + `TypeScript` + `Vite` + `Tailwind CSS` avec prévisualisation Canvas temps réel et timeline multi-pistes.

## Prérequis

- `rustc` / `cargo`
- `ffmpeg` et `ffprobe` dans le `PATH`
- `node` (v20+) et `npm`

## Lancement en développement

### 1. Configuration

```bash
cp .env.example .env
```

### 2. Backend (`laravel-rust`)

```bash
cd backend
cargo run
```

### 3. Frontend (`React + Vite`)

```bash
cd frontend
npm install
npm run dev
```

L'interface est accessible sur `http://localhost:5173` (proxy API/WebSocket vers `http://127.0.0.1:8080`).
