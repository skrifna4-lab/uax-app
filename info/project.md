---
ficha_version: 2
slug: uax-app
title: uax-app
version: 0.1.0
owner: SKRIFNA
category: Software
status: activo
visibility: public
featured: false
source: github
repo: skrifna4-lab/uax-app
branch: main
license: MIT / Open-Source
build: passing
icon: smartphone
images:
  cover: cover.webp
  og: og.jpg
  card: card.webp
diagram:
  title: ARQUITECTURA ANDROID (ASTRO + CAPACITOR)
  footer: Static Astro Build · Capacitor Bridges Java · Firebase FCM
  nodes:
    - id: astro
      name: Astro Frontend
      role: Salida Estática
      tip: UI compilada en dist/ optimizada para WebView
    - id: cap
      name: Capacitor Bridge
      role: Runtime Híbrido
      tip: Plugins nativos UaxFiles, Firebase y ApkUpdater
      accent: true
    - id: android
      name: Android Studio APK
      role: Nativo Java/Gradle
      tip: Notificaciones push y descargas locales
  edges:
    - from: astro
      to: cap
      label: npm run cap:sync
    - from: cap
      to: android
      label: Plugins Java Nativos
      accent: true
specs:
  platform: Astro / Capacitor / Android
  delivery: APK + Código Fuente
  rating: 5
deliverables:
  - Proyecto Android Capacitor listo para compilar en Android Studio
  - "Plugins Java nativos: ApkUpdaterPlugin, UaxFilesPlugin y UaxFirebasePlugin"
  - Integración directa con uax-backend y uax-releases
stack:
  - name: Astro
    ext: .ASTRO
    role: UI móvil estática ultrarrápida
    version: v5
    icon: astro
  - name: Capacitor
    ext: CAP
    role: Puente Web-to-Native Android
    version: Android
    icon: typescript
  - name: Java / Gradle
    ext: .JAVA
    role: Plugins nativos UAX
    version: SDK 34
    icon: default
ecosystem:
  - Astro Static
  - Capacitor Android
  - Auto-Updater APK
cta:
  title: Iniciar implementación
  badge: Disponible
  text: ¿Necesitas adaptar o desplegar este proyecto en tu propia infraestructura? Solicita soporte directo.
  guarantees:
    - icon: shield
      label: Soporte 1-a-1
    - icon: refresh-cw
      label: Updates incluidos
request_options:
  - Instalación y configuración asistida
  - Despliegue dedicado en VPS / Docker
  - Adaptación personalizada a tu flujo
card:
  summary: Aplicación móvil personal para Android construida con Astro estático y Capacitor con plugins Java nativos y auto-actualización de APK.
  tag: Software
  icon: smartphone
---
