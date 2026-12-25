// Sign-in, data and files, the same for the client portal and Ayah Studio.
import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider, connectAuthEmulator, createUserWithEmailAndPassword, getAuth, onAuthStateChanged, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut, type User,
} from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import { CONFIG, local, ready } from './config.ts';

if (!ready) throw new Error('Signing in is not set up yet.');
const app = initializeApp(local ? { apiKey: 'demo', projectId: 'demo-ayah', storageBucket: 'demo-ayah.appspot.com' } : CONFIG);
export const auth = getAuth(app), db = getFirestore(app), files = getStorage(app);
files.maxUploadRetryTime = 3_600_000; // a lost connection: it goes on by itself for an hour
if (local) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectStorageEmulator(files, '127.0.0.1', 9199);
}
export type { User };
export const onUser = (f: (u: User | null) => void): (() => void) => onAuthStateChanged(auth, f);
export const withGoogle = (): Promise<unknown> => signInWithPopup(auth, new GoogleAuthProvider());
export const withEmail = (email: string, password: string): Promise<unknown> => signInWithEmailAndPassword(auth, email, password);
export async function register(email: string, password: string): Promise<void> { await sendEmailVerification((await createUserWithEmailAndPassword(auth, email, password)).user); }
export const confirmAgain = (u: User): Promise<void> => sendEmailVerification(u);
/** After the link in the email was opened: the new state reaches the rules only with a new token. */
export async function confirmed(u: User): Promise<boolean> { await u.reload(); if (u.emailVerified) await u.getIdToken(true); return u.emailVerified; }
export const forgot = (email: string): Promise<void> => sendPasswordResetEmail(auth, email);
export const leave = (): Promise<void> => signOut(auth);
export const codeOf = (e: unknown): string => String((e as { code?: string })?.code ?? '');
