# AloyTV Resolver API — Cloudflare Worker

تم تحويل جزء الـ API من سكريبت Python إلى Cloudflare Worker باستخدام JavaScript.
هذه النسخة API فقط؛ لم يتم نقل واجهة HTML أو مشغل الفيديو.

## المسارات

- `GET /` — حالة الخدمة.
- `GET /api/resolve?slug=POST_SLUG` — محاولة استخراج بيانات السيرفرات وروابط MP4/HLS.

مثال:
`https://YOUR-WORKER.workers.dev/api/resolve?slug=example-post`

## النشر

1. ارفع محتويات هذا المشروع إلى مستودع GitHub جديد.
2. من Cloudflare افتح Workers & Pages ثم Create Worker / Connect to Git.
3. اختر المستودع.
4. اجعل Build command فارغًا، وDeploy command:
   `npx wrangler deploy`
5. تأكد أن Root directory هو جذر المشروع، ثم انشر.

أو محليًا باستخدام Wrangler:
```bash
npm install -D wrangler
npx wrangler deploy
```

## ملاحظات

- لا يحتاج هذا الـ API إلى KV أو D1.
- واجهة الموقع الأصلية لم تُنقل؛ المطلوب هنا API فقط.
- يعتمد الاستخراج على بنية صفحات AloyTV وبيانات OK.ru، وقد يتوقف إذا غيّر أحد الموقعين طريقة عرض البيانات أو منع طلبات Cloudflare.
- روابط الفيديو المباشرة قد تكون مؤقتة أو مرتبطة بقيود المصدر.
- تم تفعيل CORS للسماح باستدعاء الـ API من واجهة ويب لاحقًا. يفضّل تقييده بنطاق موقعك عند إطلاق الواجهة.
