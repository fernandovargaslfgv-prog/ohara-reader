# Compilar para Android

Requisitos: Node 22, Rust con el target `aarch64-linux-android`, JDK 17, Android SDK (API 37) y NDK.

```sh
export JAVA_HOME=... ANDROID_HOME=... NDK_HOME=$ANDROID_HOME/ndk/<versión>
npm ci
npm run tauri -- android build --debug --apk --target aarch64
```

Para una versión firmada, crea tu clave y el archivo `src-tauri/gen/android/keystore.properties` (no lo subas al repositorio):

```properties
storeFile=/ruta/a/tu-clave.jks
keyAlias=tu-alias
password=tu-contraseña
```

Y compila sin `--debug`.

## Pruebas

```sh
npm run lint && npm run build
npm run test:pacing && npm run test:catalog && npm run test:catalog:search
npx playwright install chromium
npm run test:offline && npm run test:offline:shell && npm run test:ui:suwayomi
cargo test --manifest-path crates/suwayomi-client/Cargo.toml
```
