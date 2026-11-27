# Spotfix

A mobile-first civic issue reporter for the **Community Impact** track. Photograph a pothole, damaged streetlight, dumped material, or blocked storm drain. Spotfix suggests a category, locates the issue, and drafts a maintenance request you can edit and send to your city.

## Try the project

Open the private preview with its owner ChatGPT account to see the original animated landing page. Explore its four cards, **How it works**, and the **Issue guide** freely. The first time you open the reporter, try a demo, open drafts, or enter the forum or publishing settings, you can **Continue with Google** or **Continue as guest**. Onboarding introduces a sample report and a neighborhood thread, with an optional six-step guided board tour. Afterward, your original link opens in member or guest mode.

The owner can open **Set up Google sign-in** on the welcome screen, register the displayed origin in Google Auth Platform, and save the public Web client ID. The owner can revisit this panel at `/welcome/?setup=1`. Member sign-in becomes available once Google recognizes that origin and client. Guests can open four sample tickets and threads immediately after their introduction. Creating reports and drafts, reading member posts, replying, saving, and connecting a publishing account require Google sign-in.

Select one of the four colored cards on the cover to explore a step. **Capture** opens photo intake. Under **Classify**, choose **Run the sample scan** to see what the on-device model finds in a pothole photo. **Locate** opens the sample map for pin placement, and **Send** opens the finished sample ticket. Swipe the preview or use the left and right arrow keys to switch cards. Choose **All cards** or press Escape to return to the ribbon.

Choose **Try the demo**, then **Scan photo** to run the real vision model on a field example. Edit the maintenance ticket and select **Preview ticket**. The JSON download includes the photo. All four examples use clearly marked illustrative Jacksonville locations.

To report an actual problem, choose **Start a report**. Center the issue in the frame or pick a saved photo. Turn off **Locate this photo with GPS** when uploading an image taken somewhere else. Check the location, category, and wording before opening your email or city form. **My drafts** reopens your reports in the same browser.

## Run locally

Run the reporter and forum from the project directory with Node.js 24 LTS. The project has no npm dependencies.

```sh
npm ci
npm run dev
```

Open the local preview, select **Open reporter**, and choose **Continue as guest**. The local server uses SQLite and disk-based photo storage. To test member accounts locally, register the localhost origin with Google and supply its Web client ID in `GOOGLE_SIGN_IN_CLIENT_ID` when starting the server. [Local preview](http://127.0.0.1:5173)

```sh
npm test
npm run build
```

## GitHub and deployment

The project includes a lockfile, a GitHub build check, a Vercel configuration for the landing page, and a Cloudflare Workers configuration for the full site. The full site uses D1 for accounts, onboarding, and forum records and private R2 for photos. [Step-by-step GitHub and deployment guide](DEPLOY.md)

## Neighborhood forum

Sign in with Google and choose a display name during onboarding. You can replay the guided walkthrough from **Board tour**. Start a photo thread from **New post**, add replies, filter by issue, or bookmark a conversation in **Saved**. The board shows labeled field examples until members add photographs. Each forum post and bookmark persists across signed-in sessions.

Open your profile and choose **Publishing connections** to configure a destination and authorize its account. On your own photo, choose **Share**, review its caption, attachment and destination, and confirm. Device sharing and file downloads are also available. [Provider setup and account requirements](docs/social-setup.md)

## Features and implementation

1. **Capture.** The camera control requests the rear camera on supporting phones. The file picker and desktop drop zone accept browser-decodable images. Real photos are resized to a maximum edge of 1,440 pixels, and the new JPEG omits the original EXIF metadata.
2. **Classify.** A Web Worker runs a quantized TinyCLIP visual encoder using ONNX Runtime Web. It compares the image to precomputed text vectors. A clear match suggests a category, and some photos also produce a tentative visible observation. An ambiguous result asks for a category. The first scan downloads about 20 MB of first-party model and runtime assets. The classifier and photo processing run on the device. [Model implementation, sources, and licenses](dist/vision/README.md)
3. **Locate.** GPS records the coordinate and device accuracy when permission is granted. Photon uses OpenStreetMap data to look up the nearest address. A resident can drop a pin, choose an address search result, or type an intersection. GPS and map precision vary. A pin remains usable even if address lookup fails. The bundled Jacksonville field map displays local streets and the river without an online tile dependency. [Photon](https://github.com/komoot/photon) · [U.S. Census Bureau TIGERweb](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb)
4. **Review and hand off.** The resident can edit the subject and description. A city email opens with the reviewed content prefilled. City forms open with the ticket copied for pasting. Residents can copy the text or download the photo and JSON. Native sharing can include the photo when the device supports file sharing. City case numbers and submission confirmations come from the city after the resident submits.

| Service area | Handoff |
| --- | --- |
| Jacksonville, FL | Prefilled MyJax email or the MyJax portal. [Jacksonville city contacts](https://www.jacksonville.gov/mayor/contact-us) |
| Boston, MA | Prefilled Boston 311 email or its new-ticket form. [Boston 311](https://www.boston.gov/departments/boston-311) |
| New York City, NY | The matching NYC311 issue page for the four supported categories, or the issue directory for other maintenance. [NYC311 directory](https://portal.311.nyc.gov/report-problems/) |
| Other municipalities | Enter a city service email, copy the ticket into a local form, or export its full payload. |

Email handoffs prefill the recipient, subject, and body. Attach the photo in the mail app or city form. JSON includes the photo data, editable description, address or coordinates, source, accuracy when available, and creation time.

## Privacy and storage

Reporter drafts are saved per Google member in the browser’s IndexedDB and can be deleted from **My drafts**. Existing drafts from before Google sign-in can be imported only by the verified original owner. GPS uses the device’s current position. Address lookup sends coordinates or search text to Photon. Online maps request tiles for the area in view. Residents choose when to send or share their report. The app records no official submission or repair status.

## AI development disclosure and credits

**OpenAI Codex** assisted with the application code, responsive design, map and geolocation workflow, image preprocessing, vision model integration, editable tickets, tests, and submission copy. It also created the original card geometry and screen-print illustrations, animated the transitions between cards, and connected each card to its working reporter tool. OpenAI ImageGen created the fictional street scene on the forum welcome screen. Blender rendered the animated ribbon and still image. FFmpeg encoded the compatible video loops.

The working AI feature is **TinyCLIP** by Wu and colleagues, using the ONNX Community model conversion and Microsoft ONNX Runtime Web. It determines a visual category and sometimes suggests a visible cue. Polite ticket wording comes from editable templates. [TinyCLIP and runtime attribution](dist/vision/README.md)

The landing page draws motion inspiration from the supplied Short and product presentation inspiration from Huly. FireFly Lens informed the map-first workspace. The artwork, animation, and branding are original to this project. [Short](https://www.youtube.com/shorts/yVXsS59LYJ0) · [Huly](https://huly.io/) · [FireFly Lens](https://firefly-lens.vercel.app/)

Textura Agency’s **Codescan**, shown on the fourth slide of its Instagram carousel, inspired three moments in the card walkthrough. The ribbon falls out of focus around a selected card. The view moves through outlined lettering on entry. A square-pixel wipe reveals the next step. [Instagram carousel](https://www.instagram.com/p/DfHzvg_mTiU/) · [Codescan on GetLayers](https://www.getlayers.ai/layer/codescan)

The interface uses Leaflet, public U.S. Census map data, and online OpenStreetMap tiles. Instrument Sans and IBM Plex Mono include their font licenses. The four field photographs are credited in the app’s **Credits** dialog and in the attribution file with the source, author, license, and modifications for each. [Leaflet license](dist/vendor/leaflet/LICENSE) · [OpenStreetMap attribution](https://www.openstreetmap.org/copyright) · [Photograph credits](dist/assets/photos/credits.json) · [Font licenses](dist/assets/fonts)

## Source layout

| Path | Contents |
| --- | --- |
| `views/`, `dist/entry/` | Server-delivered pages, Google setup, site onboarding, and the guest field examples |
| `dist/index.html`, `dist/landing.js`, `dist/art/`, `dist/field/` | Landing page, navigation, animated ribbon, card walkthrough, and motion fallbacks |
| `views/reporter.html`, `dist/app.js`, `dist/reporter.js`, `dist/core.js` | Protected workspace, capture and review, city routing, email links, and structured exports |
| `dist/map.js`, `dist/assets/map/` | Interactive map, field data, and forward and reverse geocoding |
| `dist/photo.js`, `dist/storage.js` | Photo normalization and persistent browser drafts |
| `dist/vision/` | Model, worker, precomputed prompts, runtime, and licenses |
| `dist/forum/`, `server/`, `drizzle/` | Forum, private media, provider integrations, account settings and database migrations |
| `tests/` | Reporter, forum, account separation and social publishing checks |
| `DEPLOY.md` | GitHub upload, Vercel, and full Cloudflare Worker instructions |
| `DEVPOST.md` | Submission-ready Devpost description and AI disclosure |
