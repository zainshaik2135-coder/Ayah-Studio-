// Everything the portal says, in English and Arabic. A missing Arabic text does not compile.
const EN = {
  tag: 'Quran videos for reciters', signIn: 'Sign in', signUp: 'Create account', google: 'Continue with Google', or: 'or', email: 'Email', password: 'Password', passwordNew: 'Password (at least 8 characters)',
  forgot: 'Forgot password?', forgotSent: 'If this email has an account, a link to choose a new password is on its way.', needEmail: 'Write your email first.',
  haveAccount: 'Already have an account?', noAccount: 'New here?', signOut: 'Sign out',
  checkEmail: 'Check your email', checkEmailText: 'We sent a link to {0}. Open it, then come back here. It may be in the spam folder.', iConfirmed: 'I opened the link', sendAgain: 'Send it again', sent: 'Sent.', notYet: 'Not confirmed yet. Open the link in the email first.',
  about: 'About you', name: 'Your name', page: 'Your page (Instagram, TikTok or YouTube)', save: 'Continue',
  waiting: 'We are looking at your account', waitingText: 'You can send videos as soon as we approve it. This page changes by itself.',
  hello: 'Assalamu alaikum, {0}', newVideo: 'Send a recitation', month: '{0} minutes sent this month', none: 'Nothing sent yet', noneText: 'Send your first recitation and we will make the video.',
  choose: 'Choose a video or sound', drop: 'or drop it here. Up to 5 minutes and 1 GB.', title: 'Name', note: 'Anything we should know? (optional)', notePlace: 'For example: which translation, or a word to look at',
  rights: 'I have the right to use this recitation and video, and I agree to the {0}.', termsLink: 'terms and privacy policy', improve: 'You may use the sound to improve our caption tool. (optional)', send: 'Send', cancel: 'Cancel', back: 'Back',
  sending: 'Sending', keepOpen: 'Keep this page open. If the connection drops, it goes on by itself.', stop: 'Stop', stopped: 'Stopped. Nothing was sent.', done: 'Sent. We will work on it now.', reading: 'Reading the file',
  s_sending: 'Not finished', s_uploaded: 'Received', s_captioning: 'In work', s_ready: 'In work', s_failed: 'In work', s_sent: 'Ready for you', s_approved: 'Approved', s_change: 'Change asked',
  unfinished: 'This upload did not finish. Send the file again, and remove this one.', remove: 'Remove', working: 'We are making your video. You will see it here.', watch: 'Your video is ready', download: 'Download', yes: 'I like it', wantChange: 'Ask for a change', whatChange: 'What should we change?', ask: 'Send', thanks: 'Thank you. Your video is approved.', asked: 'We got it: "{0}"',
  tooBig: 'This file is larger than 1 GB.', tooLong: 'This is longer than 5 minutes. Send a shorter part.', wrongKind: 'Choose a video or a sound file.', empty: 'This file is empty.', unread: 'This file could not be read. Try an MP4 video or an MP3 sound.',
  offline: 'No internet connection. Try again.', badLogin: 'The email or the password is not right.', weak: 'Use at least 8 characters.', badEmail: 'This is not an email address.', used: 'This email already has an account. Sign in instead.', many: 'Too many tries. Wait a few minutes.', blocked: 'The Google window was blocked. Allow pop-ups for this page.', wrong: 'That did not work. Try again.', notSetUp: 'The portal is not open yet.', playFail: 'The video could not be loaded.',
};
export type Word = keyof typeof EN;
const AR: Record<Word, string> = {
  tag: 'مقاطع قرآنية للقراء', signIn: 'تسجيل الدخول', signUp: 'إنشاء حساب', google: 'المتابعة باستخدام Google', or: 'أو', email: 'البريد الإلكتروني', password: 'كلمة المرور', passwordNew: 'كلمة المرور (8 أحرف على الأقل)',
  forgot: 'نسيت كلمة المرور؟', forgotSent: 'إذا كان لهذا البريد حساب فسيصلك رابط لاختيار كلمة مرور جديدة.', needEmail: 'اكتب بريدك الإلكتروني أولًا.',
  haveAccount: 'لديك حساب؟', noAccount: 'جديد هنا؟', signOut: 'تسجيل الخروج',
  checkEmail: 'راجع بريدك الإلكتروني', checkEmailText: 'أرسلنا رابطًا إلى {0}. افتحه ثم عد إلى هنا. قد تجده في الرسائل غير المرغوب فيها.', iConfirmed: 'فتحت الرابط', sendAgain: 'أرسله مرة أخرى', sent: 'تم الإرسال.', notYet: 'لم يتم التأكيد بعد. افتح الرابط في البريد أولًا.',
  about: 'معلومات عنك', name: 'اسمك', page: 'صفحتك (إنستغرام أو تيك توك أو يوتيوب)', save: 'متابعة',
  waiting: 'نراجع حسابك', waitingText: 'يمكنك إرسال المقاطع فور الموافقة على حسابك. تتغير هذه الصفحة تلقائيًا.',
  hello: 'السلام عليكم، {0}', newVideo: 'إرسال تلاوة', month: 'أرسلت {0} دقيقة هذا الشهر', none: 'لم ترسل شيئًا بعد', noneText: 'أرسل أول تلاوة وسنصنع لك المقطع.',
  choose: 'اختر مقطع فيديو أو صوت', drop: 'أو أفلته هنا. حتى 5 دقائق و1 غيغابايت.', title: 'الاسم', note: 'هل هناك ما ينبغي أن نعرفه؟ (اختياري)', notePlace: 'مثلًا: الترجمة المطلوبة، أو كلمة تحتاج إلى مراجعة',
  rights: 'لدي الحق في استخدام هذه التلاوة وهذا المقطع، وأوافق على {0}.', termsLink: 'الشروط وسياسة الخصوصية', improve: 'أسمح باستخدام الصوت لتحسين أداة النصوص لدينا. (اختياري)', send: 'إرسال', cancel: 'إلغاء', back: 'رجوع',
  sending: 'جارٍ الإرسال', keepOpen: 'أبقِ هذه الصفحة مفتوحة. إذا انقطع الاتصال فسيستمر الإرسال تلقائيًا.', stop: 'إيقاف', stopped: 'تم الإيقاف. لم يُرسل شيء.', done: 'تم الإرسال. سنبدأ العمل عليه الآن.', reading: 'جارٍ قراءة الملف',
  s_sending: 'لم يكتمل', s_uploaded: 'تم الاستلام', s_captioning: 'قيد العمل', s_ready: 'قيد العمل', s_failed: 'قيد العمل', s_sent: 'جاهز لك', s_approved: 'تمت الموافقة', s_change: 'طُلب تعديل',
  unfinished: 'لم يكتمل هذا الإرسال. أرسل الملف مرة أخرى واحذف هذا.', remove: 'حذف', working: 'نعمل على مقطعك. سيظهر هنا.', watch: 'مقطعك جاهز', download: 'تنزيل', yes: 'أعجبني', wantChange: 'طلب تعديل', whatChange: 'ما الذي تريد تعديله؟', ask: 'إرسال', thanks: 'شكرًا لك. تمت الموافقة على مقطعك.', asked: 'وصلنا طلبك: "{0}"',
  tooBig: 'حجم الملف أكبر من 1 غيغابايت.', tooLong: 'المدة أطول من 5 دقائق. أرسل جزءًا أقصر.', wrongKind: 'اختر ملف فيديو أو صوت.', empty: 'هذا الملف فارغ.', unread: 'تعذرت قراءة الملف. جرّب فيديو MP4 أو صوت MP3.',
  offline: 'لا يوجد اتصال بالإنترنت. حاول مرة أخرى.', badLogin: 'البريد أو كلمة المرور غير صحيحة.', weak: 'استخدم 8 أحرف على الأقل.', badEmail: 'هذا ليس عنوان بريد إلكتروني.', used: 'لهذا البريد حساب بالفعل. سجّل الدخول.', many: 'محاولات كثيرة. انتظر بضع دقائق.', blocked: 'تم حظر نافذة Google. اسمح بالنوافذ المنبثقة لهذه الصفحة.', wrong: 'لم ينجح ذلك. حاول مرة أخرى.', notSetUp: 'البوابة ليست مفتوحة بعد.', playFail: 'تعذر تحميل المقطع.',
};
export type Lang = 'en' | 'ar';
const kept = (): string | null => { try { return localStorage.getItem('ayah-portal.lang'); } catch { return null; } };
export let lang: Lang = kept() === 'ar' || (!kept() && navigator.language.startsWith('ar')) ? 'ar' : 'en';
export function setLang(l: Lang): void { lang = l; try { localStorage.setItem('ayah-portal.lang', l); } catch { /* private window */ } apply(); }
export function apply(): void { document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }
export const t = (w: Word, ...put: string[]): string => (lang === 'ar' ? AR : EN)[w].replace(/\{(\d)\}/g, (_, i: string) => put[Number(i)] ?? '');
