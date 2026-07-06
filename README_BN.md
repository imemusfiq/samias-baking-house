# Samia's Baking House — Netlify Final Version

এই version-টি PHP নয়। এটি **Netlify Functions + Netlify Blobs** দিয়ে বানানো, তাই Netlify-তে deploy করার পর `/admin/` থেকে কেকের ছবি, নাম, দাম ও অর্ডার পরিচালনা করা যাবে।

## এই project-এ যা কাজ করবে

- Mobile-first customer website
- Jhenaidah Sadar Google Map ও service-area notice
- Cake add, edit, hide, featured ও delete
- Mobile/desktop থেকে image upload
- Browser-side image resize + server-side WebP conversion
- Uploaded image Netlify Blobs-এ স্থায়ীভাবে save
- Customer order save এবং WhatsApp confirmation
- Admin order list ও status update
- Phone, WhatsApp, email, headline, map ও service area change
- Secure HttpOnly admin session
- Admin password change

## খুব জরুরি

**শুধু `public` folder drag-and-drop করলে admin panel কাজ করবে না।** Functions এবং package build হওয়ার জন্য নিচের Git deployment অথবা Netlify CLI পদ্ধতি ব্যবহার করুন।

---

## পদ্ধতি ১: GitHub দিয়ে deploy — সবচেয়ে ভালো

### ১. Debian terminal-এ project folder খুলুন

```bash
cd samias-baking-house-netlify-final
npm install
npm run build
```

### ২. GitHub repository-তে upload করুন

```bash
git init
git add .
git commit -m "Samia's Baking House Netlify version"
git branch -M main
git remote add origin YOUR_GITHUB_REPOSITORY_URL
git push -u origin main
```

### ৩. Netlify-তে repository connect করুন

Netlify Dashboard থেকে:

```text
Add new project
→ Import an existing project
→ GitHub
→ Repository select করুন
```

Project-এর `netlify.toml` নিজে থেকে এই settings ব্যবহার করবে:

```text
Build command: npm run build
Publish directory: public
Functions directory: netlify/functions
```

### ৪. Admin username এবং password সেট করুন

Netlify project-এ যান:

```text
Project configuration
→ Environment variables
→ Add a variable
```

এই দুইটি variable যোগ করুন:

```text
ADMIN_USERNAME = admin
ADMIN_PASSWORD = আপনার শক্তিশালী password
```

Password অন্তত ১০ অক্ষরের রাখুন। সম্ভব হলে password variable-টি **Secret** হিসেবে mark করুন।

Environment variable যোগ করার পর:

```text
Deploys
→ Trigger deploy
→ Deploy site
```

নতুন deploy না দিলে function নতুন variable পাবে না।

### ৫. প্রথম login

```text
https://YOUR-SITE.netlify.app/admin/
```

Netlify Environment Variables-এ দেওয়া username ও password ব্যবহার করুন। প্রথম সফল login-এর পর encrypted password information Netlify Blobs-এ save হবে। পরে admin panel-এর **Security** tab থেকে password পরিবর্তন করা যাবে।

---

## পদ্ধতি ২: Netlify CLI দিয়ে deploy

Project folder-এ terminal খুলে:

```bash
npm install
npx netlify-cli@latest login
npx netlify-cli@latest init
```

তারপর environment variables set করুন:

```bash
npx netlify-cli@latest env:set ADMIN_USERNAME admin
npx netlify-cli@latest env:set ADMIN_PASSWORD 'আপনার-শক্তিশালী-password'
```

Production deploy:

```bash
npx netlify-cli@latest deploy --build --prod
```

Live URL পাওয়ার পর admin panel:

```text
https://YOUR-SITE.netlify.app/admin/
```

---

## Debian-এ local test

```bash
cd samias-baking-house-netlify-final
npm install
cp .env.example .env
```

`.env` file খুলে password বদলান:

```env
ADMIN_USERNAME=admin
ADMIN_PASSWORD=YourStrongPassword123!
```

তারপর:

```bash
npm run dev
```

Browser-এ:

```text
http://localhost:8888
http://localhost:8888/admin/
```

Local Netlify Blobs data production data থেকে আলাদা sandbox-এ থাকে।

---

## ছবি upload-এর নিয়ম

- JPG, PNG অথবা WebP
- Browser upload-এর আগে ছবিকে সর্বোচ্চ 1600px-এ resize করার চেষ্টা করবে
- Function আবার WebP format-এ convert করবে
- Function request limit-এর জন্য original ছবি ৪ MB-এর নিচে রাখা সবচেয়ে নিরাপদ
- Upload করা ছবি `sbh-images` Blob store-এ থাকে

## Data কোথায় থাকবে

Netlify project-এর Blobs page-এ store দেখা যাবে:

```text
sbh-data    → products, settings, admin credential hash
sbh-images  → uploaded WebP cake images
sbh-orders  → customer orders
```

নতুন deploy দিলে এই site-wide Blob data মুছে যাবে না।

## Password ভুলে গেলে

1. Netlify project-এর **Blobs** page খুলুন।
2. `sbh-data` store থেকে `admin-auth` object delete করুন।
3. `ADMIN_USERNAME` ও `ADMIN_PASSWORD` environment variables ঠিক আছে কি না দেখুন।
4. নতুন deploy trigger করুন।
5. Environment variable-এর credential দিয়ে আবার প্রথম login করুন।

## গুরুত্বপূর্ণ নিরাপত্তা

- Password source code-এ লিখবেন না।
- `.env` GitHub-এ upload করবেন না। `.gitignore` ইতিমধ্যে এটি block করে।
- প্রথম login-এর পর password পরিবর্তন করুন।
- Admin URL public হলেও password ছাড়া admin data access করা যাবে না।

## Project structure

```text
public/                    Customer এবং admin UI
public/admin/              Admin panel
netlify/functions/api.mjs  Backend API
netlify/lib/seed.mjs       প্রথমবারের cake/settings data
netlify.toml               Build, Functions ও routing settings
package.json               Required packages
```
