import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

declare global {
  interface Window {
    IMSAndroidDownloads?: {
      saveToDownloads: (base64Data: string, fileName: string, mimeType: string) => string;
    };
  }
}

export interface FileSaveResult {
  fileName: string;
  savedLocation: string;
  platform: 'android-mediastore' | 'capacitor-filesystem' | 'web-download';
  uri?: string;
}

/**
 * Converts a Blob into a pure base64 payload (without the data URL prefix)
 * using FileReader to avoid call-stack limits on large PDFs and backups.
 */
export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Falha ao preparar arquivo para gravação.'));
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.readAsDataURL(blob);
    });
  }
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Sanitizes an export file name to prevent path traversal or invalid filesystem characters.
 */
export function sanitizeExportFileName(fileName: string): string {
  const cleaned = fileName
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_')
    .replace(/^\.+/, '');
  return cleaned.length > 0 ? cleaned : `ims-arquivo-${Date.now()}`;
}

function triggerWebBrowserDownload(blob: Blob, fileName: string, mimeType: string): void {
  const typedBlob = blob.type ? blob : new Blob([blob], { type: mimeType });
  const url = URL.createObjectURL(typedBlob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();

  // Keep link briefly in DOM and retain ObjectURL for 60s so mobile Chrome/Android
  // Download Manager never cancels the transfer mid-flight.
  window.setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
  }, 500);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

/**
 * Saves any generated report (PDF, CSV) or backup (JSON) reliably across:
 * 1. Capacitor Android APK via native MediaStore.Downloads bridge -> public Downloads folder
 * 2. Capacitor Native via @capacitor/filesystem (ExternalStorage/Download or Documents/IMS) + optional Share
 * 3. Web / PWA / Desktop / Mobile Browser via Blob ObjectURL download into the browser Downloads folder
 */
export async function saveFileToDownloads(
  blob: Blob,
  rawFileName: string,
  mimeType: string,
  options?: { shareAfterFallback?: boolean },
): Promise<FileSaveResult> {
  const fileName = sanitizeExportFileName(rawFileName);

  // Tier 1: Native Android MediaStore.Downloads bridge (Android 10-15 zero-permission public Downloads)
  if (
    typeof window !== 'undefined' &&
    window.IMSAndroidDownloads &&
    typeof window.IMSAndroidDownloads.saveToDownloads === 'function'
  ) {
    try {
      const base64 = await blobToBase64(blob);
      const rawResponse = window.IMSAndroidDownloads.saveToDownloads(base64, fileName, mimeType);
      const parsed = JSON.parse(rawResponse) as { ok?: boolean; uri?: string; error?: string };
      if (parsed.ok) {
        return {
          fileName,
          savedLocation: 'pasta Downloads do Android',
          platform: 'android-mediastore',
          uri: parsed.uri,
        };
      }
    } catch {
      // Fall through to Capacitor Filesystem
    }
  }

  // Tier 2: Capacitor Native Platform (@capacitor/filesystem)
  if (Capacitor.isNativePlatform()) {
    const base64 = await blobToBase64(blob);

    // Try writing directly to public Download/ folder on ExternalStorage first
    try {
      const res = await Filesystem.writeFile({
        path: `Download/${fileName}`,
        data: base64,
        directory: Directory.ExternalStorage,
        recursive: true,
      });
      return {
        fileName,
        savedLocation: 'pasta Downloads (Download/)',
        platform: 'capacitor-filesystem',
        uri: res.uri,
      };
    } catch {
      // Scoped storage fallback: write to Documents/IMS and open native Share sheet if desired
      const docRes = await Filesystem.writeFile({
        path: `IMS/${fileName}`,
        data: base64,
        directory: Directory.Documents,
        recursive: true,
      });

      if (options?.shareAfterFallback !== false) {
        try {
          const cacheRes = await Filesystem.writeFile({
            path: fileName,
            data: base64,
            directory: Directory.Cache,
            recursive: true,
          });
          await Share.share({
            title: fileName,
            text: `Arquivo IMS gerado: ${fileName}`,
            url: cacheRes.uri,
            dialogTitle: 'Salvar ou abrir arquivo IMS',
          });
        } catch {
          // User may cancel share dialog; file is still safely persisted in Documents/IMS
        }
      }

      return {
        fileName,
        savedLocation: 'pasta Documentos/IMS',
        platform: 'capacitor-filesystem',
        uri: docRes.uri,
      };
    }
  }

  // Tier 3: Web / Desktop / Mobile Browser / PWA
  triggerWebBrowserDownload(blob, fileName, mimeType);
  return {
    fileName,
    savedLocation: 'pasta Downloads',
    platform: 'web-download',
  };
}
