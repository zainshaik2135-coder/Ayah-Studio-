// The Firebase project of Ayah Studio. These values are not secret (every visitor's browser gets them): the rules in
// firebase/*.rules decide who may do what. Until the project exists they are empty and only the emulator works.
export const CONFIG = { apiKey: '', authDomain: '', projectId: '', storageBucket: '', appId: '' };
/** On this computer the emulator is used (`npm run emulators` in firebase/), unless ?live is in the address. */
export const local = ['localhost', '127.0.0.1'].includes(location.hostname) && !new URLSearchParams(location.search).has('live');
export const ready = local || !!CONFIG.projectId;
