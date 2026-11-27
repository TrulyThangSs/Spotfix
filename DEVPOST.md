# Spotfix

**Track** · Community Impact

**Tagline** · Turn one street photo into a maintenance report your city can act on.

## Inspiration

A resident walking past a pothole can already show the city what the damage looks like and where it is. The frustrating part comes later, when they have to find the right service portal, figure out what the city calls the problem, and describe it from memory. Spotfix starts the report while the resident is still standing on the block.

## What it does

Take a photo of damaged pavement, a streetlight, dumped material, or a blocked storm drain. On-device vision suggests an issue type. With permission, GPS pins the location and looks up the nearest street address. The resident gets a polite maintenance request and can correct the category, move the pin, or rewrite any part of the ticket.

Jacksonville and Boston residents can open a prefilled city email. In New York City, the app can open the NYC311 page for the issue and copy the report for pasting. Residents elsewhere can enter a local service email or use their existing city form. A JSON export packages the ticket and image together. Drafts stay on the device until the resident deletes them.

## How it was built

The app uses HTML, CSS, JavaScript, Leaflet, HTML5 geolocation, Photon, and IndexedDB. A Web Worker runs TinyCLIP through ONNX Runtime Web. Precomputing text embeddings lets the browser download just the vision encoder and its runtime. Image analysis requires no API credits.

The four colored cards on the cover tell the story of one pothole report. Select **Capture** and a card lifts out of the ribbon to frame the damaged pavement. Swipe across to see the suggested category, the map pin, and the finished ticket. Each card opens that step in the working reporter. Textura Agency’s **Codescan** inspired the shift in focus and the square-pixel wipe. The walkthrough supports touch, keyboard navigation, and reduced motion. [Codescan on GetLayers](https://www.getlayers.ai/layer/codescan)

Browsers with WebGL render the ribbon live. Other devices can play a seamless video of the same sculpture or display a still frame. The reporter opens into a full-screen map with a panel that becomes a bottom sheet on phones.

## A challenge we addressed

A photo can identify a streetlight without telling us whether it works at night. Spotfix asks residents to confirm uncertain classifications and gives them the final wording. A GPS point can also be more useful than the nearest mapped address. The app keeps both when available and lets the resident enter an intersection when GPS is unavailable.

## Demo

Choose **Try the demo**, press **Scan photo**, edit the ticket, and download the JSON. The example photographs use clearly labeled illustrative locations. Choose **Start a report** to test a separate photo. The resident completes any real submission in their email app or city portal.

## AI tools and attribution

OpenAI Codex assisted with the original landing artwork, card animations, mobile interface, reporting flow, model integration, tests, README, and this submission description. It also connected the four cover cards to the photo, scan, map, and ticket tools. OpenAI ImageGen created the fictional street scene on the forum welcome screen. Blender rendered the ribbon and FFmpeg encoded the playback assets. The working classifier is TinyCLIP by Wu et al., using the ONNX Community conversion and Microsoft ONNX Runtime Web. The ticket combines editable templates with a visual observation when the model supports one. Photo credits, model sources, and licenses are included in the source package. [TinyCLIP paper](https://openaccess.thecvf.com/content/ICCV2023/html/Wu_TinyCLIP_CLIP_Distillation_via_Affinity_Mimicking_and_Weight_Inheritance_ICCV_2023_paper.html)
