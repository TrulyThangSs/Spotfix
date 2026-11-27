# Put Spotfix on GitHub and deploy it

Use **Node.js 24 LTS** and **Git**. Open PowerShell in the extracted `Spotfix` folder. You should see `package.json`, `package-lock.json`, `dist`, `views`, and `server` at that level.

## 1. Check it on your computer

```powershell
npm ci
npm test
npm run dev
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/). The Spotfix landing page opens first. Choose **Open reporter**, then **Continue as guest** to try onboarding and a sample. Press **Ctrl+C** in PowerShell to stop the preview.

## 2. Upload the source to GitHub

1. On GitHub, create a new private repository called **spotfix**. Leave the README, .gitignore, and license options empty. The download already contains the project README and .gitignore.
2. In PowerShell, run these commands in the extracted `Spotfix` folder. Replace `YOUR-USERNAME` with your GitHub username or use the repository URL GitHub displays.

   ```powershell
   git init -b main
   git add .
   git commit -m "Launch Spotfix"
   git remote add origin https://github.com/YOUR-USERNAME/spotfix.git
   git push -u origin main
   ```

3. Refresh the repository. Check that `package.json` and `dist/` appear at the top level. The **Actions** tab shows the test and build check after the push. [GitHub upload guide](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github?platform=windows)

## 3. Choose a deployment

| Goal | Host | What visitors get |
| --- | --- | --- |
| Put the landing page online quickly | Vercel | The animated cover and issue guide. App links open the configured Spotfix host. |
| Run your own complete Spotfix instance | Cloudflare Workers | Landing page, onboarding, guest samples, reporter, and a shared photo forum with Google sign-in once configured. |

### Vercel for the landing page

1. In Vercel, choose **Add New → Project** and import your **spotfix** GitHub repository.
2. Keep **Root Directory** at the repository root and use the **Other** preset if prompted. The included configuration runs `npm ci`, builds with `npm run build:vercel`, and serves `dist/client`.
3. Click **Deploy**. The landing page opens at your Vercel URL. **Open reporter**, **Forum**, and the demo links use the existing private Spotfix host by default.
4. If you have your own Worker, set the Vercel environment variable `SPOTFIX_APP_ORIGIN` to its HTTPS origin and redeploy. Enter just the origin, such as `https://spotfix.example`. The build carries each app link's path, query, and section over to that host. [Vercel Git import](https://vercel.com/docs/getting-started-with-vercel/import) · [Project configuration](https://vercel.com/docs/project-configuration)

### Cloudflare Workers for the full app

1. Set up a Cloudflare account, enable Workers and R2, then run these commands once. Wrangler opens Cloudflare sign-in in a browser.

   ```powershell
   npx --yes wrangler@4 login
   npx --yes wrangler@4 d1 create spotfix-community
   npx --yes wrangler@4 r2 bucket create spotfix-photos
   ```

2. From the D1 command output, copy the value of `database_id` into the `database_id` field in `wrangler.jsonc`. Keep the binding names `DB` and `BUCKET`. Leave the photo bucket private.
3. Create the database tables and deploy the Worker.

   ```powershell
   npx --yes wrangler@4 d1 migrations apply spotfix-community --remote
   npm run deploy:cloudflare
   ```

4. Open the HTTPS URL printed by Wrangler. Try the guest walkthrough first. Your instance has its own database and photo bucket. Its landing page and guest examples are accessible by link, while posting and member threads require Google sign-in. [Worker assets](https://developers.cloudflare.com/workers/static-assets/binding/) · [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) · [Wrangler commands](https://developers.cloudflare.com/workers/wrangler/commands/workers/)

#### Enable Google sign-in

1. In **Google Auth Platform**, set the app display name to **Spotfix**. Create an OAuth client with application type **Web application**.
2. Under **Authorized JavaScript origins**, add the exact HTTPS origin of your Worker or custom domain. For local Google testing, register `http://localhost` and `http://localhost:5173` and open the project at `http://localhost:5173`.
3. Copy the Web client ID ending in `.apps.googleusercontent.com`. Run the command below and paste the ID into Wrangler's prompt.

   ```powershell
   npx --yes wrangler@4 secret put GOOGLE_SIGN_IN_CLIENT_ID
   ```

4. Reload the deployed site, choose **Open reporter**, and select **Sign in with Google**. Follow your Google project's Audience settings for test access or production. The application verifies Google ID tokens on the server. It uses the Web client ID for sign-in. [Google Sign-In setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) · [Worker runtime secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

Direct publishing requires provider credentials. Keep them in Worker secrets or the signed-in **Publishing connections** settings. See the supported account types, callbacks, and setup steps in [Social publishing setup](docs/social-setup.md).

After making local changes, push them to GitHub with `git push`. Vercel builds the connected branch automatically. For your full Worker, run `npm run deploy:cloudflare` again, or connect the existing Worker to GitHub under its **Build** settings. The Cloudflare build command is `npm run build` and the deploy command is `npx wrangler deploy`. Use the repository root and apply any new D1 migrations before deploying the corresponding code. [Cloudflare GitHub integration](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/github-integration/)
