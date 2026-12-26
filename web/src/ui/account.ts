// Signing in to Ayah Studio. Projects stay on the device either way.
import { codeOf, confirmAgain, confirmed, forgot, leave, register, withEmail, withGoogle, type User } from '../cloud/firebase.ts';
import { button, el, toast } from './kit.ts';

const SAY: Record<string, string> = {
  'auth/invalid-credential': 'The email or the password is not right.', 'auth/wrong-password': 'The email or the password is not right.', 'auth/user-not-found': 'The email or the password is not right.', 'auth/invalid-email': 'This is not an email address.', 'auth/missing-email': 'Write your email first.', 'auth/missing-password': 'Write your password.',
  'auth/weak-password': 'Use at least 8 characters.', 'auth/email-already-in-use': 'This email already has an account. Sign in instead.', 'auth/too-many-requests': 'Too many tries. Wait a few minutes.', 'auth/popup-blocked': 'The Google window was blocked. Allow pop-ups for this page.', 'auth/network-request-failed': 'No internet connection.',
};
const act = (text: string, work: () => Promise<unknown>, cls = '') => {
  const b = button(text, () => {
    b.disabled = true;
    void work().catch(e => { const c = codeOf(e); if (c !== 'auth/popup-closed-by-user' && c !== 'auth/cancelled-popup-request') { console.error(e); toast(SAY[c] ?? 'That did not work. Try again.', true); } }).finally(() => { b.disabled = false; });
  }, cls);
  return b;
};
const page = (...body: (HTMLElement | null)[]): HTMLElement => { const logo = el<'img'>('img'); Object.assign(logo, { src: 'brand/mark.svg', alt: '' }); return el('main.home.account', el('div.brand', logo, el('span', 'AYAH STUDIO')), el('section.account-card', ...body)); };
export function signInPage(joining: boolean, swap: () => void): HTMLElement {
  const box = (label: string, type: string, auto: AutoFill) => { const i = el<'input'>('input.field'); Object.assign(i, { type, autocomplete: auto }); return { row: el<'label'>('label.account-row', el('span', label), i), i }; };
  const email = box('Email', 'email', 'email'), pass = box(joining ? 'Password (at least 8 characters)' : 'Password', 'password', joining ? 'new-password' : 'current-password');
  const go = act(joining ? 'Create account' : 'Sign in', async () => { if (joining && pass.i.value.length < 8) { toast('Use at least 8 characters.', true); return; } await (joining ? register : withEmail)(email.i.value.trim(), pass.i.value); }, 'primary');
  const f = el<'form'>('form.account-form', email.row, pass.row, go);
  go.type = 'submit'; f.noValidate = true; f.onsubmit = e => e.preventDefault();
  return page(el('h2', joining ? 'Create account' : 'Sign in'), act('Continue with Google', withGoogle), f, joining ? null : act('Forgot password?', async () => { await forgot(email.i.value.trim()); toast('If this email has an account, a link is on its way.'); }, 'plain'),
    button(joining ? 'I have an account' : 'Create account', swap, 'plain'), el('p.muted', 'Your projects and videos stay on this device.'));
}
export const confirmPage = (u: User, ok: () => void): HTMLElement => page(el('h2', 'Check your email'), el('p.muted', `We sent a link to ${u.email}. Open it, then come back here.`),
  act('I opened the link', async () => { if (await confirmed(u)) ok(); else toast('Not confirmed yet. Open the link in the email first.', true); }, 'primary'), act('Send it again', async () => { await confirmAgain(u); toast('Sent.'); }), act('Sign out', leave, 'plain'));
