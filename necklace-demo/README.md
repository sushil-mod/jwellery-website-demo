# Necklace try-on demo

Run `node server.mjs` in this folder (Node 18 or newer, nothing to install), then open http://localhost:5177.

| File | What it does |
| --- | --- |
| `engine.js` | Finds the face, neck and shoulder line, works out real size, reads how the body is turned, and folds the necklace over the shoulders in line with it |
| `app.js`, `index.html`, `style.css` | The demo shop page and the try-on window |
| `catalogue.js` | The list of necklaces and sample models |
| `compare.html` | Every necklace on every model, for checking changes (`?zoom` for close-ups, `?debug` for the detected shoulder line in green and body centre in yellow) |
| `vendor/`, `models/` | Google MediaPipe Tasks Vision 1.5.0 (Apache 2.0) and its three models |

## Add a necklace

1. Take a straight-on photo of the necklace laid out in its worn shape on a plain background.
2. Remove the background, including inside every gap in the design, and save it as a transparent `.webp` in `assets/necklaces/`.
3. Add an entry to `catalogue.js`. The comments at the top explain each number.
   `pxPerCm` is the picture width in pixels divided by the real width in centimetres.

## Good to know

- Size is an estimate from average face measurements, not a measurement of the person.
- Turned bodies are drawn up to about 75 degrees. From about 60 degrees the page suggests facing the camera.
- A neckline is used to find the middle of the chest only when both sides match. One-shoulder tops, saris and scarves are ignored.
- The camera only works on `localhost` or an `https://` address.
- Photos stay in the browser. MediaPipe may send technical usage data to Google.
- Necklace photos: The Met Museum, public domain. Model photos: Unsplash licence. Replace both before going live.
