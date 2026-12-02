/**
 * Config plugin: ajustes do build nativo Android para builds locais no Windows.
 *
 * Problema: o código gerado do react-native-gesture-handler cria pastas de objeto com ~300
 * caracteres, acima do limite clássico de 260 do Windows (MAX_PATH), e o ninja falha com
 * "mkdir(...): No such file or directory".
 *
 * Solução (sem exigir mudanças de registro/administrador):
 * - CMAKE_OBJECT_PATH_MAX=128: o CMake troca caminhos de objeto longos por um hash curto.
 * - CMake 3.31.6 (ninja 1.12) no app.
 * - No Windows, pasta de staging nativa curta (C:/ib).
 * - Apenas ABIs de celulares reais (ARM), o que também reduz bastante o tempo de build.
 */
const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

const MARKER = '// isabela:native-build';

const NATIVE_BLOCK = `
    ${MARKER}
    externalNativeBuild {
        cmake {
            version "3.31.6"
            if (System.getProperty('os.name').toLowerCase().contains('windows')) {
                buildStagingDirectory file('C:/ib')
            }
        }
    }`;

const ARGS_BLOCK = `
        externalNativeBuild {
            cmake {
                arguments "-DCMAKE_OBJECT_PATH_MAX=128"
            }
        }`;

function withNativeGradle(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes(MARKER)) return cfg;

    const androidBlock = /\nandroid\s*\{/;
    if (!androidBlock.test(gradle)) throw new Error('withAndroidNativeBuild: bloco android { } não encontrado');
    gradle = gradle.replace(androidBlock, (m) => `${m}${NATIVE_BLOCK}`);

    const defaultConfig = /defaultConfig\s*\{/;
    if (!defaultConfig.test(gradle)) throw new Error('withAndroidNativeBuild: defaultConfig { } não encontrado');
    gradle = gradle.replace(defaultConfig, (m) => `${m}${ARGS_BLOCK}`);

    cfg.modResults.contents = gradle;
    return cfg;
  });
}

function withArchitectures(config) {
  return withGradleProperties(config, (cfg) => {
    const key = 'reactNativeArchitectures';
    cfg.modResults = cfg.modResults.filter((item) => !(item.type === 'property' && item.key === key));
    cfg.modResults.push({ type: 'property', key, value: 'armeabi-v7a,arm64-v8a' });
    return cfg;
  });
}

module.exports = function withAndroidNativeBuild(config) {
  return withArchitectures(withNativeGradle(config));
};
