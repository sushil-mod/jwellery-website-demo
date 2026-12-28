# Necklace try-on demo

Run `node server.mjs` in this folder (Node 18 or newer, nothing to install), then open http://localhost:5177 in Chrome or Edge.

- **Version 1, Photo try-on** (`index.html`): upload or take a photo and see the necklace on it.
- **Version 2, Live AR, beta** (`ar.html`): the necklace follows the person on the camera picture. The page also has a 3D view and the list of what we need to make AR better.

| File | What it does |
| --- | --- |
| `engine.js` | Finds the face, neck and shoulder line, works out real size, reads how the body is turned, and folds the necklace over the shoulders in line with it |
| `app.js`, `index.html`, `style.css` | Version 1: the demo shop page and the try-on window |
| `ar.html`, `ar.js` | Version 2: the live page |
| `live.js` | Follows the face, shoulders, hair and hands from frame to frame, and gives the "Come closer" style messages. Version 1 uses the same messages before taking a photo |
| `gl.js` | Draws the necklace on the graphics chip, with the same shape and shading rules as `engine.js` |
| `view3d.js`, `assets/3d/` | The 3D view and its sample model |
| `catalogue.js` | The list of necklaces and sample models |
| `compare.html` | Every necklace on every model, for checking changes (`?zoom` for close-ups, `?debug` for the detected shoulder line in green and body centre in yellow) |
| `vendor/`, `models/` | Google MediaPipe Tasks Vision 1.5.0 (Apache 2.0) with its three models, and three.js r188 (MIT) |

## Add a necklace

1. Take a straight-on photo of the necklace laid out in its worn shape on a plain background.
2. Remove the background, including inside every gap in the design, and save it as a transparent `.webp` in `assets/necklaces/`.
3. Add an entry to `catalogue.js`. The comments at the top explain each number.
   `pxPerCm` is the picture width in pixels divided by the real width in centimetres.

## Add a 3D model

Save it as `.glb`, at real size in metres, in `assets/3d/`, and add `model3d: './assets/3d/name.glb'` to that necklace in `catalogue.js`. The page shows the first necklace that has one. Live AR still uses the flat picture; using the 3D model there is the next step.

The gold bead model was made in Blender from one museum photo. Its back and depth are estimated.

## Good to know

- Live AR works best facing the camera. Past about 35 degrees the page asks the person to face the camera.
- Live AR was checked on recorded video on one Windows PC. It has not been tried on phones yet.

- Size is an estimate from average face measurements, not a measurement of the person.
- Turned bodies are drawn up to about 75 degrees. From about 60 degrees the page suggests facing the camera.
- A neckline is used to find the middle of the chest only when both sides match. One-shoulder tops, saris and scarves are ignored.
- The camera only works on `localhost` or an `https://` address.
- Photos stay in the browser. MediaPipe may send technical usage data to Google.
- Necklace photos: The Met Museum, public domain, except `pearl-fringe`, which is the shop's own trial photo (size estimated, replace it when the studio photo and measurements arrive). Model photos: Unsplash licence. Sample video: [Mixkit](https://mixkit.co/free-stock-video/young-confident-woman-looking-into-camera-32007/), free licence. Replace them before going live.
