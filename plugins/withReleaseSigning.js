/**
 * Config plugin: assina o build de release com a chave própria do app.
 *
 * A chave e as senhas NÃO ficam no repositório. Elas são lidas das propriedades do Gradle
 * do usuário (~/.gradle/gradle.properties):
 *
 *   ISABELA_UPLOAD_STORE_FILE=C:/caminho/isabela-release.keystore
 *   ISABELA_UPLOAD_STORE_PASSWORD=...
 *   ISABELA_UPLOAD_KEY_ALIAS=isabela
 *   ISABELA_UPLOAD_KEY_PASSWORD=...
 *
 * Sem essas propriedades, o release continua usando a chave de debug (o build não quebra).
 * Veja docs/RELEASE.md.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const RELEASE_SIGNING = `
        release {
            if (project.hasProperty('ISABELA_UPLOAD_STORE_FILE')) {
                storeFile file(ISABELA_UPLOAD_STORE_FILE)
                storePassword ISABELA_UPLOAD_STORE_PASSWORD
                keyAlias ISABELA_UPLOAD_KEY_ALIAS
                keyPassword ISABELA_UPLOAD_KEY_PASSWORD
            }
        }`;

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes('ISABELA_UPLOAD_STORE_FILE')) return cfg; // já aplicado

    // 1) Adiciona signingConfigs.release logo após o bloco debug.
    const signingDebug = /signingConfigs\s*\{\s*debug\s*\{[^}]*\}/;
    if (!signingDebug.test(gradle)) {
      throw new Error('withReleaseSigning: bloco signingConfigs.debug não encontrado em app/build.gradle');
    }
    gradle = gradle.replace(signingDebug, (match) => `${match}${RELEASE_SIGNING}`);

    // 2) No buildType release, usa a chave própria quando configurada.
    const releaseUsesDebug = /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;
    if (!releaseUsesDebug.test(gradle)) {
      throw new Error('withReleaseSigning: signingConfig do release não encontrado em app/build.gradle');
    }
    gradle = gradle.replace(
      releaseUsesDebug,
      "$1signingConfig project.hasProperty('ISABELA_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
    );

    cfg.modResults.contents = gradle;
    return cfg;
  });
};
