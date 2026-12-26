// The Firebase project of Ayah Studio. These values are not secret (every visitor's browser gets them): the rules in
// firebase/firestore.rules decide who may do what.
export const CONFIG = {
  apiKey: 'AIzaSyD5ZAoDf2KR8YPQe5lB1dEBV-4lCnfIV-I', authDomain: 'ayahstudio.firebaseapp.com',
  projectId: 'ayahstudio', appId: '1:17576738258:web:fa4054dd8823c1d4205c0b',
};
/** On this computer the emulator is used (`npm run emulators` in firebase/), unless ?live is in the address. */
export const local = ['localhost', '127.0.0.1'].includes(location.hostname) && !new URLSearchParams(location.search).has('live');
export const ready = local || !!CONFIG.projectId;
