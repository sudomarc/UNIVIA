import * as SecureStore from "expo-secure-store";
import {
  parseCachedScannerIdentity,
  type ScannerIdentity,
} from "../lib/scannerIdentity";

const SCANNER_IDENTITY_KEY = "vc.mobile.scanner.identity.v1";

export async function saveScannerIdentity(identity: ScannerIdentity): Promise<void> {
  await SecureStore.setItemAsync(SCANNER_IDENTITY_KEY, JSON.stringify(identity));
}

export async function loadScannerIdentity(userId: string): Promise<ScannerIdentity | null> {
  try {
    const serialized = await SecureStore.getItemAsync(SCANNER_IDENTITY_KEY);
    return parseCachedScannerIdentity(serialized, userId);
  } catch {
    return null;
  }
}

export async function clearScannerIdentity(): Promise<void> {
  await SecureStore.deleteItemAsync(SCANNER_IDENTITY_KEY);
}
