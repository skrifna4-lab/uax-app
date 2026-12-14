---
tab: 2) Instalación
title: Compilación & Sync Android
badge: Node 20+ · Android Studio
icon: terminal-square
---

### Paso 1: Instalar dependencias y compilar Astro

```bash
git clone https://github.com/skrifna4-lab/uax-app.git
cd uax-app
npm install
npm run build
```

### Paso 2: Sincronizar con proyecto Android Capacitor

```bash
npm run cap:sync
npm run cap:open
```
