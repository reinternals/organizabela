# Release Android (build local)

Gera um APK assinado, em **modo local** (sem integrações, armazenamento só no aparelho).

## Ambiente (já configurado nesta máquina)

| Item | Onde |
|---|---|
| JDK 17 (Microsoft OpenJDK) | `C:\Program Files\Microsoft\jdk-17.0.21.103-hotspot` → `JAVA_HOME` |
| Android SDK (cmdline-tools, platform-tools, `platforms/android-37.0`, NDK 27.1) | `%LOCALAPPDATA%\Android\Sdk` → `ANDROID_HOME` |
| Chave de assinatura | `C:\Users\melomorte\.isabela-release\` (fora do repositório) |
| Credenciais da chave | `~/.gradle/gradle.properties` (`ISABELA_UPLOAD_*`) |

> **Faça backup da pasta `.isabela-release`.** Sem a chave e a senha não é possível instalar
> atualizações por cima da versão já instalada (o Android exige a mesma assinatura).

## Gerar uma nova versão

1. Atualize a versão em `app.json`: `expo.version` (ex.: `1.1.0`) e **incremente**
   `expo.android.versionCode` (ex.: `2`).
2. Confirme que **não** existe `.env` com integrações (sem `.env` = modo local).
3. Rode:

```bash
npm run check                                     # typecheck + lint + testes
npx expo prebuild -p android --clean --no-install # regenera android/ (aplica plugins/withReleaseSigning.js)
cd android && ./gradlew assembleRelease           # no PowerShell: .\gradlew.bat assembleRelease
```

4. O APK fica em `android/app/build/outputs/apk/release/app-release.apk`. Copie para
   `release/Organizabela-<versão>.apk`.

A pasta `android/` é gerada (Continuous Native Generation) e está no `.gitignore`: não edite à mão.
A assinatura é aplicada pelo config plugin `plugins/withReleaseSigning.js`, que lê as propriedades
`ISABELA_UPLOAD_*`; sem elas, o build usa a chave de debug.

## Instalar no celular

Copie o APK para o celular (cabo USB, Google Drive, e-mail…) e abra o arquivo. O Android pedirá
para permitir "instalar apps desconhecidos" para o app usado para abrir o arquivo. Ou, com depuração
USB ativada: `"%ANDROID_HOME%\platform-tools\adb" install -r release\Organizabela-1.1.0.apk`.

O APK de release é independente do Expo Go: os dados ficam no app instalado. (Os dados criados
durante os testes no Expo Go ficam no Expo Go e não são transferidos — use Exportar/Restaurar
backup em Configurações se quiser levá-los.)
