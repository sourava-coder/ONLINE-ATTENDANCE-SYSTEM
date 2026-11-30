# Setup, Configuration, Android APK Build, Deployment aur Testing Guide

## 1. Local Setup aur VS Code
1. Zaroori cheezein: Node.js 20+, npm 10+, Flutter SDK 3.24+ (Android app ke liye), Android Studio / Android SDK 34.
2. Repository clone karke dependencies install karein:
   ```bash
   npm install
   ```
   Windows PowerShell mein `.env` file banane ke liye yeh command chalayein:
   `Copy-Item .env.example .env`.
3. Express API aur Vite React frontend ko port 3001 par start karein:
   ```bash
   npm run dev
   ```
   Phone par app kholne ke liye phone aur computer ko ek hi Wi-Fi network se connect karein,
   phir terminal mein dikhaya gaya `Network` URL use karein. Agar Windows Firewall
   Node.js ke liye permission maange, to private networks par access allow karein.
   Phone par `localhost` ya port `5173` use na karein.
4. VS Code ke liye useful extensions: `ESLint`, `Tailwind CSS IntelliSense`, `Dart`,
   `Flutter`, `SQLTools PostgreSQL`.

## 2. Accounts
Local app apne SQLite account store ka use karti hai. Demo data apne aap add nahi hota.
Naye local database mein pehla Admin banane ke liye ignored `.env` file mein
`INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL` aur `INITIAL_ADMIN_PASSWORD` ko temporary
set karke `npm run create-admin` chalayein. Password 12–128 characters ka hona chahiye.
Command successful hone ke baad password ko `.env` se hata dein. Agar database mein pehle
se Admin hai, to command doosra initial Admin banane se mana kar degi. Uske baad Admin
portal mein sign in karke baaki accounts banayein.

Students banane se pehle **Academics** mein academic session, department, us session ka
semester, aur department/semester ke liye section banayein. Faculty account ke liye
department zaroori hai. Student form mein sirf wahi sections dikhte hain jo selected
department aur semester se match karte hain.

Supabase Auth app mein connected nahi hai. Isliye Supabase dashboard mein banaye gaye
users is app mein sign in nahi kar sakte.

## 3. Supabase PostgreSQL Setup (Vercel Database)
App apna custom ID/email aur password login use karti hai; Supabase Auth use nahi hota.
`DATABASE_URL` set hone par app PostgreSQL use karti hai. Local development mein yeh
unset ho to app SQLite par chalti hai. Local SQLite file ka data Supabase mein
automatically copy nahi hota.

1. Supabase project banayein aur database password ko password manager mein save karein.
2. Supabase project mein **SQL Editor** kholkar neeche di gayi files isi order mein run karein:
   - `database/migrations/001_initial_schema.sql`
   - `database/policies/rls_policies.sql`

   `database/functions/` ke andar wala SQL function abhi app call nahi karti; deployment
   ke liye uski zaroorat nahi hai.
3. **Project Settings → Database → Connection string** mein **Transaction pooler** chunein
   aur uska URI copy karein. Is URI ko `DATABASE_URL` mein use karein aur password
   placeholder ko apne database password se replace karein. Password mein reserved URI
   characters hon to unka percent-encoded form use karein. Is value ko sirf server-side
   par rakhein.
4. Database URL, database password, ya Supabase service-role key ko browser code,
   Android app, Git, screenshots, ya chat mein share na karein. Frontend ko Supabase Auth
   key ki zaroorat nahi hai.

PostgreSQL schema ko SQL Editor mein migration files run karke banana hota hai. App
production database ka schema khud se create ya migrate nahi karti.

## 4. Student Face Check-in aur Browser Permissions
QR attendance use karne ke liye student ko apni clear consent dene ke baad face descriptor
enroll karna hota hai. Face detection aur embedding browser mein `public/face-models` se
serve hone wali model files ke saath hoti hai; camera image upload nahi hoti. QR scan ke
baad front camera blink prompt dikhata hai, phir server student ke enrolled descriptor
ke saath embedding compare karta hai. Live-session popup mein alag se sirf campus location
ya 4-digit PIN ka option hota hai.

Blink prompt basic liveness interaction hai; yeh high-security anti-spoof protection
nahi hai. High-risk deployment mein is local face matcher ko audited biometric provider
ka replacement na samjhein.

Mobile browsers mein camera aur location access ke liye HTTPS zaroori hai
(`localhost` exception hai). Valid domain/certificate ke saath Vercel HTTPS deta hai.
App permissions apne aap allow nahi kar sakti: students ko browser prompt ya site settings
mein camera/location access allow karna hoga.

## 5. Android Push Notifications
Firebase Cloud Messaging abhi app se connected nahi hai. FCM credentials add karne ki
zaroorat nahi hai aur push notifications aane ki umeed na karein; Android dashboards API
polling se update hote hain. Push notifications bhejne ke liye alag implementation aur
database fields add karne honge.

## 6. Android APK Build (`android/`)
```bash
cd android
flutter pub get
flutter analyze
flutter build apk --release --dart-define=API_BASE_URL=https://your-production-domain.com
```
Release APK yahan milega: `android/build/app/outputs/flutter-apk/app-release.apk`.

## 7. Supabase ke saath Vercel par Deploy
Deployment mein `api/index.ts` wala Vercel function aur persistent Supabase PostgreSQL
use hota hai. Production mein WebSocket connections nahi hain; dashboards polling se
refresh hote hain aur QR/OTP credentials request aane par rotate hote hain. Is guide se
live Vercel project ya PostgreSQL connection test nahi hua hai, isliye real attendance
data add karne se pehle neeche diye gaye smoke tests zaroor karein.

### A. Production database taiyaar karein aur Admin banayein
1. **Section 3** ke steps complete karke dono SQL files naye Supabase project mein run
   karein. Naya/empty project use karein; local SQLite database import nahi hota.
2. Project root se dependencies install karke checks chalayein:
   ```bash
   npm ci
   npm run lint
   npm test
   npm run build
   ```
3. `.env.example` ko copy karke `.env` banayein. PowerShell mein:
   `Copy-Item .env.example .env`.
   `.env` mein Supabase Transaction Pooler URI ko `DATABASE_URL` mein set karein.
   `SESSION_SECRET` aur `QR_SIGNING_SECRET` ke liye do alag random secrets banayein.
   PowerShell mein har secret ko locally generate karne ke liye yeh command chalayein:
   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
   Is command ko do baar chalayein. Generated values chat mein paste na karein aur `.env`
   ko Git mein commit na karein.
4. Pehla Admin provision karne ke liye `.env` mein temporary
   `INITIAL_ADMIN_NAME`, `INITIAL_ADMIN_EMAIL` aur `INITIAL_ADMIN_PASSWORD` set karein.
   Unique Admin password 12–128 characters ka rakhein, phir yeh command chalayein:
   ```bash
   npm run create-admin
   ```
   Script `DATABASE_URL` mein diye database ke andar initial Admin banati hai aur pehle
   se Admin hone par doosra initial Admin banane se mana karti hai. Command successful
   hone ke baad teeno `INITIAL_ADMIN_*` values `.env` se hata dein. `.env` ko private
   aur Git se ignored rakhein.

### B. GitHub ko Vercel se connect karein
1. Project source ko GitHub repository par push karein. Confirm karein ki `.env`,
   `data/attendance.db` jaisi local database files, aur credentials Git mein track ya
   commit na hue hon.
2. Vercel mein **Add New → Project** chunein, repository import karein, aur repository
   root ko project root set karein. Yeh wahi folder hai jahan `package.json` aur
   `vercel.json` hain.
3. Vercel ko Vite project detect karna chahiye. Yeh settings confirm karein:
   - Build command: `npm run build`
   - Output directory: `dist`
   - Install command: `npm install` (ya Vercel ka detected default)

   Repository mein maujood `vercel.json` ko rehne dein. Yeh `/api/*` requests ko Express
   function aur baaki paths ko built frontend tak bhejta hai. Persistent server start
   command set na karein.
4. **Project → Settings → Environment Variables** mein **Production** ke liye yeh
   server-side values add karein:
   - `DATABASE_URL` — Supabase Transaction Pooler URI
   - `SESSION_SECRET` — pehla generated secret
   - `QR_SIGNING_SECRET` — doosra generated secret

   Vercel production builds/functions ke liye `NODE_ENV` set karta hai. Vercel par
   `INITIAL_ADMIN_PASSWORD` add na karein; Admin one-time script se database mein ban
   chuka hoga. Preview deployments enable karein to alag staging Supabase project aur
   alag secrets use karein; Preview ko production data se connect na karein.
5. **Deploy** par click karein. Aage chal kar GitHub par push karne par Vercel connected
   branch/environment ke hisaab se build aur deploy karega.

### C. Real data use karne se pehle verify karein
1. `https://<your-vercel-domain>/api/health` kholein. Response mein
   `"status":"ok"` aur `"database":"ok"` aana chahiye.
2. Step A mein banaye Admin se sign in karein. Test ke liye academic session,
   department, semester aur section banayein; phir test student aur faculty account
   banayein.
3. Alag browser sessions mein sign-out/sign-in, Admin CRUD, data-wipe safeguards
   (production data par wipe **na** chalayein), aur student/faculty dashboards test karein.
4. HTTPS phone browser par attendance test karein: camera/location permissions, QR
   refresh, PIN/location verification, aur attendance submission. Browser developer
   tools aur Vercel function logs mein failed `/api/*` requests check karein.
5. Admin interface se sirf test records delete karein. Uske baad apne Supabase plan ke
   hisaab se backups configure karein aur restore karna test karein. Real users ko invite
   karne se pehle Vercel/Supabase ki current limits aur pricing confirm karein.

Demo data apne aap add nahi hota. Vercel ka filesystem temporary hai, isliye deployed
records ke liye SQLite ya local files par bharosa na karein. Admin ka **Delete All
Application Data** option Admin accounts ko bachata hai, lekin baaki application data
delete karta hai. Yeh option backup ya recovery ka replacement nahi hai.

## 8. Testing Checklist
Logic unit tests (Haversine GPS, QR HMAC signing/expiry/replay, attendance math, cosine
similarity, CSV formula escaping) chalane ke liye:
```bash
npm test
```
TypeScript typecheck aur production bundle verify karne ke liye:
```bash
npm run lint
npm run build
```
