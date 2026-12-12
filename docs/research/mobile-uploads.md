# Mobile photo uploads

## Gallery JPEG on the device

[The gallery decision](https://github.com/JonDManningDev/birthday-photo-bingo/issues/68) supersedes the original-file recommendation. Guests can keep their normal camera settings. Choosing a photo immediately starts preparation. The picker displays the filename and **Preparing photo… / Preparando foto…**. Selection alone keeps a draft in memory for that space. A guest can return to the board or change the selection. Tap **Upload / Subir** once, even during preparation. Only the prepared JPEG goes to the signed upload URL. The server receipt determines completion and scoring eligibility.

The browser applies orientation, scales the entire frame without enlarging, paints transparency white and encodes fresh pixels without the source metadata or GPS. At a maximum edge of 2,048 px it tries JPEG quality 85%, 80% and 75%. It then tries 1,800 px and 1,600 px at 75% and continues reducing the edge by 10% as needed. The first result at or below 2,097,152 bytes wins. The typical 500 KB–1 MB range is advisory. A small or highly compressible PNG can increase in size.

## Desktop Chrome walkthrough

Run `npm run test:local:gallery` at the repository root with desktop Chrome, Docker and the local phone gateway prerequisites. The script builds the client and uses a disposable game, Fastify, PostgreSQL, Garage and the worker. It reads the outbound Blob at the browser’s fetch boundary, compares its length with the signed PUT and inspects the JPEG with Sharp.

Desktop Chrome 158.0.8127.109 with a 320 × 480 touch viewport and 125% text produced the following results. The English and Spanish controls announced preparation. Two rapid early activations triggered one attempt and one transfer. Ordinary uploads waited for the guest. A broken JPEG stayed local. The fourth acceptance completed the first row for two points including the milestone bonus.

| Fixture | Source bytes | Transferred JPEG bytes | JPEG dimensions |
| --- | ---: | ---: | ---: |
| EXIF-rotated JPEG with GPS | 31,407 | 14,641 | 1,024 × 2,048 |
| Repeated high-entropy PNG tile | 95,781 | 1,394,011 | 1,440 × 1,440 |
| Random-color landscape PNG | 9,455,513 | 1,996,907 | 2,048 × 1,536 |
| Small transparent PNG | 322 | 1,092 | 128 × 64 |
| Detailed board screenshot | 81,330 | 52,389 | 390 × 740 |

The stress tile still produced 2,100,785 bytes at 1,600 px and 75% in a separate Chrome encode. Its accepted 1,440 px result demonstrates continued reduction. Encoders vary by browser. These synthetic fixtures and the screenshot measure behavior on desktop Chrome only.

## What the platforms support

- **Camera and library.** A file input with `accept="image/*"` lets the browser offer an image picker. A separate camera action can request `capture="environment"`. The browser controls the picker and camera choice. Keep the library action available and let the API verify the received image. A capture-only photo may require a retake after interruption because the capture specification gives guests no camera-roll backup guarantee. [HTML file upload](https://html.spec.whatwg.org/multipage/input.html#file-upload-state-(type=file)), [W3C HTML Media Capture](https://www.w3.org/TR/html-media-capture/#the-capture-attribute)
- **HEIC.** Safari added HEIC display and editing in version 17. WebKit has changed when its iOS picker converts HEIC to JPEG. Either format may reach the picker. Android documents device-dependent HEIF decoding, and Chromium’s tracker provides no general HEIC display guarantee for Chrome. Use browser decoding when available. An unsupported file must stay local. A local fallback decoder is planned for browsers without native HEIC. [Safari 17](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/#heic), [WebKit picker change](https://bugs.webkit.org/show_bug.cgi?id=267277), [Android image formats](https://developer.android.com/media/platform/supported-formats#image-formats), [Chromium HEIC tracking](https://issues.chromium.org/issues/41389159), [sharp HEIC build requirements](https://sharp.pixelplumbing.com/api-output/#heif)
- **Previews and derivatives.** Once a browser decodes an image, Canvas can draw a scaled copy and export a blob. Unsupported output types fall back to PNG. Only send a successfully encoded JPEG. The server verifies the JPEG and stores its exact bytes as the permanent gallery image. The worker makes one thumbnail from that image. It continues generating both renditions for previously accepted originals. [HTML Canvas](https://html.spec.whatwg.org/multipage/canvas.html#dom-canvas-toblob-dev), [sharp orientation and resizing](https://sharp.pixelplumbing.com/api-operation/#autoorient)
- **Interruption.** iOS can suspend a background tab. Chrome can freeze callbacks, discard a page, or end its process without a final unload notification. An upload may have reached the server despite the phone missing the reply. Save a stable submission ID before transfer, query its status on return, and retry under the same ID. Show **Uploading** until durable receipt and distinguish later thumbnail work. Persistence of the prepared JPEG after an Upload tap is planned separately. If the server has no complete file and the phone has lost the bytes, offer to reselect or retake the photo. [WebKit background behavior](https://webkit.org/blog/8970/how-web-content-can-affect-power-usage/), [Chrome page lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)

## Physical-phone rehearsal

These checks are pending. Record device, OS and browser versions alongside the results.

| Exercise on iOS Safari and Android Chrome | Evidence to collect |
| --- | --- |
| Take a portrait and choose a library photo. Include an iPhone High Efficiency photo, JPEG, PNG screenshot and a large camera image. | Which picker actions appear, whether capture is available in the library afterward, the actual uploaded type and bytes, and correct orientation in both JPEG views. Check that both phones can display each other’s submissions. |
| Interrupt a slow transfer by locking the phone, switching apps, closing the tab and dropping the network. Repeat just after server receipt. | After reopening, a completed transfer resolves to the existing submission. An incomplete one offers recovery. A retry produces one submission, and a processing failure can retry from the stored file. |
| Submit from 20 teams over the intended network, including two phones on one board. | Time to receipt and to both images, board responsiveness, visible failures and successful recovery. Use measured results for party-day guidance. |
