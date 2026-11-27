# Connect social publishing

A resident signs in to Spotfix, opens a photo they posted, chooses a destination under **Share**, and reviews the caption and account. **Connect** opens that provider’s authorization screen. Publishing takes a separate click. The account shown on the confirmation belongs to the signed-in resident. Facebook and Instagram let the resident choose among the Pages or professional accounts they authorized.

Direct publishing is optional per destination. The forum, downloadable JPEG, caption copy, and supported device share options work without provider credentials. Each direct option appears as available after the host has configured its provider. Keep secret values in the Worker’s runtime settings.

## In the forum

Open **Your profile → Publishing connections**. Pick a service to see its account requirements, exact callback URL and app registration link. Save your developer app credentials there, then authorize the account with the provider. Your settings are encrypted for your forum identity. You can replace or remove them on the same page. A site operator can also provide shared app registration settings as Worker secrets.

## Worker settings

Generate a random 32-byte key with `openssl rand -base64 32`. Set it as `SOCIAL_TOKEN_KEY` on the server and keep the same value across releases. The Worker encrypts each resident’s grant and associated Page tokens with AES-256-GCM. Changing the key requires residents to reconnect. Removing a connection deletes the stored grant and invalidates an unfinished connection request. Residents can also revoke the app from the provider’s connected-app settings.

Register the exact HTTPS callback for each enabled destination. Use the URL shown in **Publishing connections**, or append the callback path in the table to the HTTPS origin of your Spotfix Worker. Register each development or custom domain separately with the provider.

| Destination | Runtime settings | Callback path |
| --- | --- | --- |
| X | `X_CLIENT_ID`, `X_CLIENT_SECRET` | `/api/social/callback/x` |
| Facebook Page | `META_APP_ID`, `META_APP_SECRET`, optional `FACEBOOK_CONFIG_ID` | `/api/social/callback/facebook` |
| Instagram professional account connected to a Facebook Page | The Meta settings above, optional `INSTAGRAM_CONFIG_ID`, and the four staging settings below | `/api/social/callback/instagram` |
| YouTube | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, plus `YOUTUBE_COMMUNITY_POSTS=true` for a pilot-approved Google project | `/api/social/callback/youtube` |

## Provider setup

**X.** Enable OAuth 2.0 for a confidential web app with write access. Enable the endpoints in your developer plan and arrange any required credits. The consent request includes `tweet.read`, `tweet.write`, `users.read`, `media.write`, and `offline.access`. The Worker uses a proof key, queries the signed-in handle, uploads the selected JPEG through `POST /2/media/upload`, and attaches its returned media ID to `POST /2/tweets`. The editor accepts up to 280 characters. X applies its own weighted length and posting rules. [X OAuth and permissions](https://docs.x.com/fundamentals/authentication/oauth-2-0/authorization-code) · [Media upload](https://docs.x.com/x-api/media/upload-media) · [Create a post](https://docs.x.com/x-api/posts/create-post)

**Facebook Pages.** Create a Meta app with Facebook Login for Business. Configure a user access token and grant `pages_show_list`, `pages_read_engagement`, and `pages_manage_posts`. If Meta issues a login configuration ID, set `FACEBOOK_CONFIG_ID` so visitors use that configuration. Enable the app and complete Meta’s review for people outside your app roles as required. The Worker lists Pages where the user can create content, then sends the selected Page a JPEG attachment and caption. Meta’s production permissions and Page roles determine who can publish. [Business login](https://developers.facebook.com/docs/facebook-login/facebook-login-for-business/) · [Page photo API](https://developers.facebook.com/docs/graph-api/reference/page/photos/)

**Instagram.** Use the Facebook Login integration in the same Meta app. Configure user permissions `pages_show_list`, `pages_read_engagement`, `instagram_basic`, and `instagram_content_publish`. An Instagram Business or Creator account must be linked to a Facebook Page that the resident can grant access to. Supply `INSTAGRAM_CONFIG_ID` if using a saved business-login configuration. The Worker creates an Instagram image container with the resident’s caption, checks its processing state, and publishes it after Instagram marks it ready. When processing takes longer, the Share panel can check the same container again. Instagram applies its current photo format, aspect ratio, permission, and publishing limits. [Instagram setup with Facebook Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/get-started/) · [Content publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing)

Instagram fetches the image from a network-accessible URL. Create a separate **private** R2 staging bucket in Cloudflare’s default jurisdiction, choose an object read/write S3 credential scoped to that bucket, and set `SOCIAL_R2_ACCOUNT_ID`, `SOCIAL_R2_BUCKET`, `SOCIAL_R2_ACCESS_KEY_ID`, and `SOCIAL_R2_SECRET_ACCESS_KEY`. Apply a one-day expiry rule to the prefix `social-exports/` for abandoned operations. At the resident’s request the Worker copies that single JPEG from private forum storage, issues Instagram a one-hour signed GET URL, and removes the staged object after acknowledged publication or a definite failure. The forum’s audience and the original photo’s access controls are independent of that temporary transfer. [Presigned R2 URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) · [Object lifecycle rules](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)

**YouTube.** Enable the YouTube Data API in a Google Cloud project, configure the OAuth consent screen, and create a web application OAuth client. Add authorized test accounts during Google OAuth testing. In the Share panel, a resident chooses one of two formats. [Google web OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)

- **Community photo.** Any channel with Posts access can use the JPEG download, copy its caption, and finish on YouTube under **Create → Create post → Image**. Direct photo publishing currently requires Google’s Community posts API pilot approval for the app’s Cloud project. For an approved project, enable `YOUTUBE_COMMUNITY_POSTS=true` and allow the Google OAuth scope `https://www.googleapis.com/auth/youtube.force-ssl`. Choosing **Authorize photo posts** asks for this permission and identifies the channel. **Publish public photo on YouTube** uploads the selected JPEG with `posts.imageUpload` and uses the returned token in `posts.insert`. YouTube publishes it publicly and immediately. [Create a post on YouTube](https://support.google.com/youtube/answer/7124474) · [Image upload](https://developers.google.com/youtube/data/reference/rest/v3/posts/imageUpload) · [Publish a photo post](https://developers.google.com/youtube/data/reference/rest/v3/posts/insert)
- **Private video.** A video-only connection requests `youtube.upload` and `youtube.readonly`. The resident previews a five-second silent clip and can upload it privately with subscriber notifications off. YouTube Studio handles processing and later visibility changes. A Community photo and a private video of the same forum post have separate receipts. [Channel lookup](https://developers.google.com/youtube/data/reference/rest/v3/channels/list) · [Video upload](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert)

## Check a deployment

1. Open the forum, complete the profile, and post a photo you own. Direct social publishing uses that stored photo and needs an authenticated author.
2. Open the post’s share menu and select a configured provider. Connect a test or managed account. The share menu should show the destination account after the redirect.
3. Review the caption, attachment, and chosen destination before selecting its publish action. X, Facebook, and YouTube return a link when the post is accepted. Instagram returns the media receipt. For YouTube video, open Studio to check processing and play the private clip. For a pilot Community photo post, open the returned post link.
4. If the result is uncertain after a network failure, check the destination account. The server retains the operation to prevent duplicate posts. Reopening an acknowledged share with the same caption returns its existing receipt.

Run `node --test tests/social.test.mjs` to exercise OAuth, photo-post consent, actual JPEG transfer, private video upload, staging, and duplicate handling with SQLite and simulated providers.
