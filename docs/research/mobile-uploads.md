# Mobile photo uploads

## Gallery JPEG on the device

[The gallery decision](https://github.com/JonDManningDev/birthday-photo-bingo/issues/68) supersedes the original-file recommendation. Guests can keep their normal camera settings. Choosing a photo immediately starts preparation. The picker displays the filename and **Preparing photo… / Preparando foto…**. Selection alone keeps a draft in memory for that space. A guest can return to the board or change the selection. Tap **Upload / Subir** once, even during preparation. Only the prepared JPEG goes to the signed upload URL. The server receipt determines completion and scoring eligibility.

Reopen a space from the board to return to its draft, even after queuing Upload. Choosing another photo cancels the previous selection and its Upload request. Tap Upload again for the replacement. Closing or reloading the page before preparation finishes can require reselection. A teammate completing the space or leaving the team discards that draft. Leaving is blocked during transfer.

A reusable worker and OffscreenCanvas handle conversion where available. Browsers without them use the same conversion steps on the page. Web Locks serialize conversions across tabs of the same origin and browser profile. Without Web Locks, each page queues its own conversions. The next photo can prepare while a previous one transfers.

The app checks PNG dimensions in the header and follows JPEG markers in 256 KiB windows until it finds the frame dimensions. A JPEG without readable dimensions stays local. At 32 MiB or 64 megapixels, it requests a smaller decode. WebCodecs can subsample JPEGs during decoding. Other native bitmap decoders may allocate full-size pixels before resizing, so the app skips that path above 100 megapixels when dimensions are known. Browser memory limits can still prevent decoding. Guests can choose another image or retake the photo.

The browser applies orientation, scales the entire frame without enlarging, paints transparency white and encodes fresh pixels without the source metadata or GPS. At a maximum edge of 2,048 px it tries JPEG quality 85%, 80% and 75%. It then tries 1,800 px and 1,600 px at 75% and continues reducing the edge by 10% as needed. The client removes encoder-added metadata, including color profiles, before measuring the JPEG. The first result at or below 2,097,152 bytes wins. The typical 500 KB–1 MB range is advisory. A small or highly compressible PNG can increase in size.

## iPhone 14 gallery test, December 14, 2026

**Keep the current settings.** All four photos passed server validation on the first encode at 2,048 px on the long edge and 85% JPEG quality. The phone sent 4.48 MiB from 12.45 MiB of input, a 64.0% reduction. The largest upload was 1.26 MiB, comfortably below the 2 MiB limit.

The host took two new photos and selected two earlier photos from the library in Safari on an iPhone 14. A temporary HTTPS page used the converter and server validator from `ad6ec03` over home Wi-Fi. Safari supplied four JPEGs. All four ran in the preparation worker without downloading the HEIC decoder. The PC received exactly the bytes measured on the phone for each prepared JPEG and discarded the images after validation.

| Photo | Picker bytes | Received bytes | JPEG dimensions | Encode attempts |
| --- | ---: | ---: | ---: | ---: |
| Camera 1 | 3,151,485 | 1,085,160 | 1,536 × 2,048 | 1 |
| Camera 2 | 3,196,681 | 1,211,103 | 1,536 × 2,048 | 1 |
| Library 1 | 3,038,448 | 1,086,940 | 1,536 × 2,048 | 1 |
| Library 2 | 3,670,572 | 1,318,080 | 2,048 × 1,536 | 1 |

All times are in milliseconds. Preparation ran from the picker returning a file until the gallery JPEG was ready. It includes decoding, resizing, encoding, metadata removal and worker overhead. The upload timer started separately on **Upload** and includes server validation and the response. The total adds preparation and upload, excluding time in the camera, picker and waiting for the guest to tap Upload.

| Photo | Decode | Resize, encode and strip metadata | Preparation | Validation alone | Upload including validation | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Camera 1 | 66 | 88 | 189 | 17 | 152 | 341 |
| Camera 2 | 67 | 45 | 115 | 16 | 150 | 265 |
| Library 1 | 1,115 | 41 | 1,157 | 16 | 165 | 1,322 |
| Library 2 | 82 | 56 | 157 | 18 | 174 | 331 |

Three photos took less than 200 ms to prepare. Decoding accounted for 1,115 ms of Library 1’s 1,157 ms preparation time. The cause of that delay is unknown. This small test did not measure cellular performance, signed storage, game acceptance, scoring or thumbnail generation. The phone’s OS and Safari versions were not recorded for this run.

## Desktop Chrome walkthrough

Run `npm run test:local:gallery` at the repository root with desktop Chrome, Docker and the local phone gateway prerequisites. The script builds the client and uses a disposable game, Fastify, PostgreSQL, Garage and the worker. It reads the outbound Blob at the browser’s fetch boundary, compares its length with the signed PUT and inspects the JPEG with Sharp.

Desktop Chrome 158.0.8127.109 with a 320 × 480 touch viewport and 125% text produced the following results. The English and Spanish controls announced preparation. Two rapid early activations triggered one attempt and one transfer. Ordinary uploads waited for the guest. A broken JPEG stayed local. The fourth acceptance completed the first row for two points including the milestone bonus.

| Fixture | Source bytes | Transferred JPEG bytes | JPEG dimensions |
| --- | ---: | ---: | ---: |
| EXIF-rotated JPEG with GPS | 31,407 | 14,167 | 1,024 × 2,048 |
| Repeated high-entropy PNG tile | 95,781 | 1,393,537 | 1,440 × 1,440 |
| Random-color landscape PNG | 9,455,513 | 1,996,433 | 2,048 × 1,536 |
| Small transparent PNG | 322 | 618 | 128 × 64 |
| Detailed board screenshot | 81,330 | 51,915 | 390 × 740 |
| 72-megapixel EXIF-rotated JPEG | 422,833 | 12,576 | 1,024 × 2,048 |
| EXIF-rotated JPEG with 32 MiB of comments | 33,586,351 | 14,037 | 1,024 × 2,048 |
| Uncompressed solid-color PNG | 37,812,325 | 18,720 | 2,048 × 1,536 |

With the worker script delayed, a guest returned to a queued draft, replaced it and sent only the replacement after tapping Upload again. A second tab reloaded before preparation finished and required reselection. Another team member completed a queued space first and the delayed page sent no attempt for it. During a held transfer the next portrait finished preparing while **Leave team** stayed disabled. In a browser configured without workers and with simulated failure of full-size bitmap allocation for large inputs, the JPEG with extended comments retained its orientation and framing. Sharp found no EXIF, XMP, IPTC or ICC data in the ten inspected transfers.

The stress tile produced 2,100,785 bytes at 1,600 px and 75% in a separate Chrome encode before removing the 474-byte profile segment. Its accepted 1,440 px result demonstrates continued reduction. Encoders vary by browser. These synthetic fixtures and the screenshot measure behavior on desktop Chrome only.

## HEIC fallback

When native decoding fails for HEIC or HEIF, the preparation worker loads [libheif-js](https://github.com/catdad-experiments/libheif-js) from the app. It decodes the primary image with the container’s transformations applied. The same gallery encoder handles those pixels. The WebAssembly build needs full-resolution planes, so the app estimates three copies of the input plus ten bytes per pixel and stops before decoding if that exceeds 512 MiB. This estimate cannot guarantee a phone has enough free memory. If a file cannot be decoded, select or take another photo.

If the download fails, keep the page open, check the connection and choose **Retry preparation / Reintentar preparación**. This reuses the selected file and still waits for Upload. If Upload was already queued, **Retry upload / Reintentar subida** resumes that request. Selecting a replacement cancels the earlier request.

The built site serves a separate, versioned module. The local HTTPS gateway compresses it and marks just that asset as immutable for one year. Use the same settings for this asset on a static host. Keep the [decoder notices, license texts and replacement instructions](../../client/public/heic-license.txt) with the site. Cache eviction, private browsing restrictions or a new asset hash can require another download.

Run `npm.cmd run test:local:heic` from the repository root with the same prerequisites as the gallery walkthrough. In Chrome 158.0.8127.109 the native JPEG and PNG selections transferred zero decoder bytes. Overlapping and repeated HEIC selections shared one download with a 719,043-byte compressed body. Resource Timing reported zero bytes transferred after reloading and selecting again. The test allows the disposable gateway’s public key in that Chrome process only. It exercises interrupted downloads after the cache measurements because Playwright routing disables the HTTP cache.

The 544-byte rotated HEIC became a 328-byte 64 × 96 JPEG with red above blue. The 22,655-byte synthetic 4,032 × 3,024 HEIC became a 25,090-byte 2,048 × 1,536 JPEG with both edge strips visible. Sharp found no EXIF, XMP, IPTC or ICC data in either transfer. The board accepted both, including an interrupted early Upload. These checks leave camera capture, color rendering and memory on physical phones to rehearsal.

## What the platforms support

- **Camera and library.** A file input with `accept="image/*"` lets the browser offer an image picker. A separate camera action can request `capture="environment"`. The browser controls the picker and camera choice. Keep the library action available and let the API verify the received image. A capture-only photo may require a retake after interruption because the capture specification gives guests no camera-roll backup guarantee. [HTML file upload](https://html.spec.whatwg.org/multipage/input.html#file-upload-state-(type=file)), [W3C HTML Media Capture](https://www.w3.org/TR/html-media-capture/#the-capture-attribute)
- **HEIC.** Safari added HEIC display and editing in version 17. WebKit has changed when its iOS picker converts HEIC to JPEG. Either format may reach the picker. Android documents device-dependent HEIF decoding, and Chromium’s tracker provides no general HEIC display guarantee for Chrome. Use browser decoding when available. An unsupported file must stay local. When native HEIC decoding fails, the app loads the [local decoder](#heic-fallback) on demand. [Safari 17](https://webkit.org/blog/14445/webkit-features-in-safari-17-0/#heic), [WebKit picker change](https://bugs.webkit.org/show_bug.cgi?id=267277), [Android image formats](https://developer.android.com/media/platform/supported-formats#image-formats), [Chromium HEIC tracking](https://issues.chromium.org/issues/41389159), [sharp HEIC build requirements](https://sharp.pixelplumbing.com/api-output/#heif)
- **Previews and derivatives.** Once a browser decodes an image, Canvas can draw a scaled copy and export a blob. Unsupported output types fall back to PNG. Only send a successfully encoded JPEG. The server verifies the JPEG and stores its exact bytes as the permanent gallery image. The worker makes one thumbnail from that image. It continues generating both renditions for previously accepted originals. [HTML Canvas](https://html.spec.whatwg.org/multipage/canvas.html#dom-canvas-toblob-dev), [sharp orientation and resizing](https://sharp.pixelplumbing.com/api-operation/#autoorient)
- **Interruption.** iOS can suspend a background tab. Chrome can freeze callbacks, discard a page, or end its process without a final unload notification. An upload may have reached the server despite the phone missing the reply. Save a stable submission ID before transfer, query its status on return, and retry under the same ID. Show **Uploading** until durable receipt and distinguish later thumbnail work. After an Upload tap the browser tries to save the prepared JPEG for up to 24 hours in IndexedDB. [Recovery](../operations/local-development.md#submit-a-guest-photo) requires the original team session. If the app warns that storage failed, keep the page open until acceptance. If the server has no complete file and the phone has lost the bytes, offer to reselect or retake the photo. [WebKit background behavior](https://webkit.org/blog/8970/how-web-content-can-affect-power-usage/), [Chrome page lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)

## Physical-phone rehearsal

The [iPhone 14 gallery test](#iphone-14-gallery-test-december-14-2026) covers local JPEG preparation and validation. The following end-to-end checks remain pending. Record device, OS and browser versions alongside the results.

| Exercise on iOS Safari and Android Chrome | Evidence to collect |
| --- | --- |
| Take a portrait and choose a library photo. Include an iPhone High Efficiency photo, JPEG, PNG screenshot and a large camera image. | Which picker actions appear, whether capture is available in the library afterward, the actual uploaded type and bytes, and correct orientation in both JPEG views. Check that both phones can display each other’s submissions. |
| Interrupt a slow transfer by locking the phone, switching apps, closing the tab and dropping the network. Repeat just after server receipt. | After reopening, a completed transfer resolves to the existing submission. An incomplete one offers recovery. A retry produces one submission, and a processing failure can retry from the stored file. |
| Submit from 20 teams over the intended network, including two phones on one board. | Time to receipt and to both images, board responsiveness, visible failures and successful recovery. Use measured results for party-day guidance. |
