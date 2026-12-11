import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { absoluteUrl, authHeaders, ApiError } from './api';

/**
 * Downloads an authenticated file from the API (invoice/receipt/agreement PDFs, CSV reports).
 * Web: saves through the browser. Native: writes to the cache folder and opens the share sheet.
 */
export async function downloadFile(apiPath: string, fileName: string): Promise<void> {
  const url = await absoluteUrl(`/api/v1${apiPath}`);
  const headers = await authHeaders();

  if (Platform.OS === 'web') {
    const res = await fetch(url, { headers, credentials: 'include' });
    if (!res.ok) throw new ApiError(res.status, 'DOWNLOAD_FAILED', `Download failed (${res.status}).`);
    const blob = await res.blob();
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
    return;
  }

  const target = new File(Paths.cache, fileName);
  if (target.exists) target.delete();
  const downloaded = await File.downloadFileAsync(url, target, { headers });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(downloaded.uri, {
      mimeType: fileName.endsWith('.csv') ? 'text/csv' : 'application/pdf',
      dialogTitle: fileName,
    });
  }
}

/** Lets the person pick an .xlsx/.xls/.csv file and returns its name and base64 content. */
export async function pickSpreadsheetBase64(): Promise<{ name: string; base64: string } | null> {
  const DocumentPicker = await import('expo-document-picker');
  const result = await DocumentPicker.getDocumentAsync({
    type: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
    ],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled || !result.assets?.[0]) return null;
  const asset = result.assets[0];

  if (Platform.OS === 'web') {
    const webFile = asset.file;
    if (!webFile) return null;
    const bytes = new Uint8Array(await webFile.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return { name: asset.name, base64: btoa(binary) };
  }

  const base64 = await new File(asset.uri).base64();
  return { name: asset.name, base64 };
}
