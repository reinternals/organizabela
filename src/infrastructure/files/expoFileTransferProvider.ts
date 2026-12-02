import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import type { FileTransferProvider } from '@/domain/providers';

/** Exporta/importa arquivos locais com expo-file-system, expo-sharing e expo-document-picker. */
export class ExpoFileTransferProvider implements FileTransferProvider {
  isAvailable(): Promise<boolean> {
    return Sharing.isAvailableAsync();
  }

  async shareText(fileName: string, content: string, mimeType: string): Promise<void> {
    const file = new File(Paths.cache, fileName);
    if (file.exists) file.delete();
    file.create();
    file.write(content);
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: 'Salvar backup', UTI: 'public.json' });
  }

  async pickText(mimeTypes: string[]): Promise<string | null> {
    const result = await DocumentPicker.getDocumentAsync({ type: mimeTypes, copyToCacheDirectory: true });
    if (result.canceled || !result.assets[0]) return null;
    return new File(result.assets[0].uri).text();
  }
}
