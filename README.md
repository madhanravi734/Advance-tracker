# Advance Tracker

Employee advance ledger, EMI recovery tracker, employee photo directory, month-end Excel & PDF reporting, and installable offline desktop/mobile PWA.

## 1. MongoDB Atlas Setup (Free M0 Cluster)

1. Sign in at [MongoDB Atlas](https://www.mongodb.com/atlas) and create a Free M0 cluster.
2. Go to **Database Access** → **Add New Database User** → choose Password authentication and grant **Read and write to any database**.
3. Go to **Network Access** → **Add IP Address** → select **Allow Access from Anywhere** (`0.0.0.0/0`) so Vercel serverless functions can connect.
4. Click **Database → Connect → Drivers**, copy your connection string, and replace `<db_password>` with your database user password:
   `mongodb+srv://<username>:<password>@<cluster>.mongodb.net/advance_tracker?retryWrites=true&w=majority`

## 2. Deploy to Vercel (via GitHub)

1. Extract this project ZIP and push the folder to a GitHub repository.
2. Open [Vercel](https://vercel.com/new) and import that GitHub repository (Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`).
3. Add **Environment Variables** in Vercel:
   - `MONGODB_URI`: your MongoDB Atlas connection string
   - `MONGODB_DB`: `advance_tracker`
   - **For 2-Step Verification Email ("Forgot password?")**, add **either**:
     - Gmail App Password (`SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=yourgmail@gmail.com`, `SMTP_PASS=16-char-app-password`)
     - **OR** `RESEND_API_KEY`
4. Click **Deploy**.

## 3. Create Admin & 2 Separate Users Under Admin

1. Open your deployed Vercel URL — it lands directly on the **Login Page**.
2. On first launch, choose **Admin Login** → enter your **Admin Username**, **Admin Email**, and **Password** → click **Create Admin & Enter**.
3. Sign in as Admin and click **+ Add User (0/2)** in the top bar (or use **User (Staff) → + Create New User** on the login page) to create up to **2 separate Staff Users under Admin**.
4. Both Staff Users share the live company employees & ledger, can add new employees and advance amounts, while only Admin can set monthly salary deductions and view who entered or modified each record with date & time.

## 4. Install as Offline Software (Desktop & Mobile)

1. Open your live Vercel URL in **Chrome** or **Microsoft Edge** (or Safari on iPhone/iPad).
2. Click **Install Offline App** in the app bar (or the install icon in the browser address bar) → click **Install**.
3. Advance Tracker now runs as a standalone desktop/mobile app with offline caching (`vite-plugin-pwa`). While offline, you can sign in with your saved account, browse/add advances locally, and edits automatically sync back to MongoDB when internet reconnects.
