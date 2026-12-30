# Necklace try-on demo

Run `node server.mjs` in this folder (Node 18 or newer, nothing to install), then open http://localhost:5177 in Chrome or Edge.

- **Version 1, Photo try-on** (`index.html`): upload or take a photo and see the necklace on it. Trial: layer up to 3 necklaces, and add earrings. Nose pins and rings are built too, but hidden for now (see below).
- **Version 2, Live AR, beta** (`ar.html`): the necklace follows the person on the camera picture. The page also has a 3D view and the list of what we need to make AR better.

| File | What it does |
| --- | --- |
| `engine.js` | Finds the face, neck and shoulder line, works out real size, reads how the body is turned, and folds the necklace over the shoulders in line with it |
| `jewels.js` | Trial: finds the ear lobes and nostrils, and draws earrings, nose pins and nose rings |
| `app.js`, `index.html`, `style.css` | Version 1: the demo shop page and the try-on window |
| `ar.html`, `ar.js` | Version 2: the live page |
| `live.js` | Follows the face, shoulders, hair and hands from frame to frame, and gives the "Come closer" style messages. Version 1 uses the same messages before taking a photo |
| `gl.js` | Draws the necklace on the graphics chip, with the same shape and shading rules as `engine.js` |
| `view3d.js`, `assets/3d/` | The 3D view and its sample model |
| `catalogue.js` | The list of necklaces, earrings, nose pieces and sample models |
| `compare.html` | Every necklace on every model, for checking changes (`?zoom` for close-ups, `?debug` for the detected shoulder line in green and body centre in yellow, `?looks` for layered necklaces with earrings) |
| `vendor/`, `models/` | Google MediaPipe Tasks Vision 1.5.0 (Apache 2.0) with its three models, and three.js r188 (MIT) |

## Add a necklace

1. Take a straight-on photo of the necklace laid out in its worn shape on a plain background.
2. Remove the background, including inside every gap in the design, and save it as a transparent `.webp` in `assets/necklaces/`.
3. Add an entry to `catalogue.js`. The comments at the top explain each number.
   `pxPerCm` is the picture width in pixels divided by the real width in centimetres.

### Chokers

A choker goes round the neck, so it needs a different picture: the whole band, straight and flat, in one long strip.

1. Lay the band out straight on a plain background and photograph it from directly above. Measure its height and length.
2. Remove the background and save it as `name.webp`. Save a normal product picture beside it as `name-front.webp`; the shop page shows that one.
3. Add an entry with `wrap: true`, `pxPerCm`, `centerX` and `midY`.

## Add earrings or a nose piece (trial)

1. Take a straight-on photo of each earring hanging, or of the nose piece lying flat, on a plain background. Measure the real width and height.
2. Remove the background and save it as a transparent `.webp` in `assets/bridal/`.
3. Add an entry to `earrings` or `noses` in `catalogue.js`. `hook` is the point in the picture that sits in the piercing.

Nose pieces are hidden until there is a real one to show. To bring them back, set `showNose` to `true` in `catalogue.js`.

## Add a 3D model

Save it as `.glb`, at real size in metres, in `assets/3d/`, and add `model3d: './assets/3d/name.glb'` to that necklace in `catalogue.js`. The page shows the first necklace that has one. Live AR still uses the flat picture; using the 3D model there is the next step.

The gold bead model was made in Blender from one museum photo. Its back and depth are estimated.

## Good to know

- Layering: the page puts the shortest necklace on top and lowers the longer ones to leave a gap. Necklaces of nearly the same length overlap, and the page says so. Dragging a row in the Wearing list changes the order; the heights are then worked out again, and "Use automatic order" undoes it.
- A choker always stays above the other necklaces, whatever order is chosen. Two chokers together overlap, and the page says so.
- Earrings show only on an ear that can be seen. Hair over the ear or a turned head hides that earring, and the page says why.
- When a sample photo was shrunk, tilted, darkened or brightened, the ear lobe point moved by up to 1.6 mm and the nose point by up to 1.1 mm. That shows the points are steady, not that they match a real piercing.
- Earrings are drawn 10% smaller than the face scale, because ears are further from the camera. A close-up selfie would need a little less, a photo from far away a little more.
- Earrings and nose pieces are flat pictures. They do not turn with the head, and they are not in live AR.
- Live AR works best facing the camera. Past about 35 degrees the page asks the person to face the camera.
- Live AR was checked on recorded video on one Windows PC. It has not been tried on phones yet.

- Size is an estimate from average face measurements, not a measurement of the person.
- Turned bodies are drawn up to about 75 degrees. From about 60 degrees the page suggests facing the camera.
- A neckline is used to find the middle of the chest only when both sides match. One-shoulder tops, saris and scarves are ignored.
- The camera only works on `localhost` or an `https://` address.
- Photos stay in the browser. MediaPipe may send technical usage data to Google.
- Necklace, earring and nose ring photos: The Met Museum, public domain, except `pearl-fringe`, `flower-choker` and `teardrop-choker`, which are the shop's own trial photos (sizes estimated, replace them when the studio photos and measurements arrive). The two chokers were photographed on a round stand, so their strips are flattened and joined from several photos. On `teardrop-choker` the left end is a mirror image of the right end, one hanging ball is copied from the one beside it because the photo cut it off, and the cord at the back is extended. The jhumka photo is black and white, so its gold colour is added. `flower-pin` is a test piece cut from the jhumka pattern, not a real nose pin. Model photos: Unsplash licence. Sample video: [Mixkit](https://mixkit.co/free-stock-video/young-confident-woman-looking-into-camera-32007/), free licence. Replace them before going live.
