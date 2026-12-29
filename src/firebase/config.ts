import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc as rtDoc,
  getDocFromServer,
  getFirestore as getRealtimeFirestore,
} from 'firebase/firestore';
import { getFirestore } from 'firebase/firestore/lite';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Use Firestore Lite (REST transport) for one-shot reads/writes so they never stall on WebChannel streams,
// and export realtimeDb (full Firestore SDK) for onSnapshot live listeners on the same provisioned database.
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const realtimeDb = getRealtimeFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(rtDoc(realtimeDb, 'test', 'connection'));
  } catch (error) {
    const code =
      typeof error === 'object' && error && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'permission-denied') {
      // Expected under default-deny rules; confirms Firestore responded.
      return;
    }
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (
      msg.includes('client is offline') ||
      msg.includes('not found') ||
      msg.includes('api key') ||
      msg.includes('invalid argument')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    window.addEventListener(
      'online',
      () => {
        void testConnection();
      },
      { once: true }
    );
  } else {
    void testConnection();
  }
}
