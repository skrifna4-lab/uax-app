---
tab: 1) Información
title: Cliente Móvil UAX para Android
icon: file-text
callout:
  label: WebView + Plugins Nativos
  text: Combina la velocidad de compilación estática de Astro con módulos nativos en Java para Firebase Messaging, archivos locales y auto-updater.
grid_title: Plugins Nativos Incluidos
grid:
  - icon: download
    title: ApkUpdaterPlugin.java
    text: Verifica e instala nuevas versiones publicadas en uax-releases.
  - icon: folder
    title: UaxFilesPlugin.java
    text: Gestión nativa de descargas y apertura de documentos académicos.
  - icon: bell
    title: UaxFirebasePlugin.java
    text: Notificaciones push y eventos vía UaxMessagingService.
  - icon: smartphone
    title: UX Adaptativa
    text: Navegación fluida orientada a móviles Android modernos.
---

**uax-app** es el cliente Android del ecosistema UAX.

### Plugins Nativos en `android/.../com/skrifna/uax/`

| Plugin Java | Función |
| :--- | :--- |
| `ApkUpdaterPlugin.java` | Auto-actualización de APK desde canal público |
| `UaxFilesPlugin.java` | Manejo nativo de archivos y almacenamiento |
| `UaxFirebasePlugin.java` | Suscripción FCM y token de dispositivo |
| `MainActivity.java` | Puente principal Capacitor Activity |

### Carrusel de Muestras

![Splash Landscape UAX](https://storage-sp.skrifna.uk/storage/v1/object/public/skrifna-bucket/projects/uax-app/media/fd260da03ca73c6141c8e9b2.webp)
