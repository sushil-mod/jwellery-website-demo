// One entry per necklace. The numbers describe the cut-out image, in its own pixels:
//   pxPerCm   pixels in one real centimetre (this is what makes the size correct)
//   contactY  row where the necklace meets the sides of the neck
//   innerL/R  inner edges of the left and right strands on that row
//   joinY     row where the two sides meet in the middle;  centerX  the middle column
//   spare     (optional) how many cm lower it can hang before its end pieces show on the shoulders; worked out from contactY when left out
//   wrap      (optional) true for a choker, which goes round the neck. Its picture is the band laid out flat in one straight strip,
//             and only needs pxPerCm, centerX and midY (the row through the middle of the band). It also needs a second picture
//             for the shop page, named with -front at the end
//   estimated (optional) true when nobody has measured the real piece yet; the page then says the size is an estimate
//   credit    (optional) who the photo is from, when it is not The Met Museum; leave source out if there is no page to link
//   model3d   (optional) a 3D file of the necklace, .glb at real size in metres; shown in the 3D view and ready for future AR
const met = (n) => `https://www.metmuseum.org/art/collection/search/${n}`;
export const catalogue = [
  { id: 'kundan-bridal', name: 'Kundan bridal necklace', detail: 'Gold, diamonds, rubies and emerald-coloured stones', size: '30 cm tall, 15 cm wide', heavy: true, source: met(446767), pxPerCm: 74.93, contactY: 637, centerX: 647, innerL: 414, innerR: 842, joinY: 1643 },
  { id: 'gold-collar', name: 'Gold bead collar', detail: 'Gold filigree and beads', size: '22 cm tall, 20 cm wide', heavy: true, source: met(446755), pxPerCm: 55.75, contactY: 497, centerX: 648, innerL: 255, innerR: 1051, joinY: 1004 },
  { id: 'ruby-gold-bib', name: 'Red stone gold bib', detail: 'Gold with red and green stones', size: '24 cm long', heavy: true, source: met(447082), pxPerCm: 76.09, contactY: 542, centerX: 657, innerL: 170, innerR: 1122, joinY: 1134 },
  { id: 'ruby-pearl-v', name: 'Enamel and pearl V necklace', detail: 'Gold, precious stones, pearls, glass and enamel', size: '18 cm tall, 24 cm wide', heavy: true, source: met(446765), pxPerCm: 51.57, contactY: 217, centerX: 657, innerL: 203, innerR: 1088, joinY: 938 },
  { id: 'gold-bead-pendant', name: 'Gold bead strand with pendant', detail: 'Gold', size: '28 cm wide', heavy: false, source: met(446772), pxPerCm: 43.62, contactY: 321, centerX: 622, innerL: 156, innerR: 1145, joinY: 920, model3d: './assets/3d/gold-bead-pendant.glb' },
  { id: 'emerald-pearl', name: 'Emerald and pearl strands', detail: 'Gold, pearls and emeralds', size: '58 cm around', heavy: false, source: met(446748), pxPerCm: 68.56, contactY: 600, centerX: 666, innerL: 242, innerR: 1110, joinY: 1475 },
  { id: 'pearl-fringe', name: 'Pearl fringe bridal necklace', detail: 'Antique gold tone, clear stones and pearl-look drops', size: 'About 25 cm wide, 29 cm tall (estimated)', heavy: true, estimated: true, credit: 'from the shop. Trial picture, size estimated from the photo.', pxPerCm: 54.6, contactY: 280, centerX: 701, innerL: 203, innerR: 1187, joinY: 745, spare: 2.2 },
  { id: 'flower-choker', name: 'Gold bead choker with flowers', detail: 'Gold-tone beads, green and red stone flowers', size: 'Band about 2 cm tall (estimated)', wrap: true, heavy: true, estimated: true, credit: 'from the shop. Trial picture joined from three photos, size estimated.', pxPerCm: 95, centerX: 1506, midY: 116, spare: 1.2 },
  { id: 'teardrop-choker', name: 'Teardrop choker with gold balls', detail: 'Gold tone, pearl edging, red, green and clear stones', size: 'About 3.5 cm tall with the hanging balls (estimated)', wrap: true, heavy: true, estimated: true, credit: 'from the shop. Trial picture joined from two photos, size estimated.', pxPerCm: 95, centerX: 1600, midY: 124, spare: 1.2 },
].map((n) => ({ ...n, file: `./assets/necklaces/${n.id}.webp`, thumb: `./assets/necklaces/${n.id}${n.wrap ? '-front' : ''}.webp` }));

// Trial pieces for a bridal set. Sides are the sides of the picture.
//   pxPerCm   set so that the piece is never wider or taller than the museum's measurements
//   hook      the point in the picture that sits in the piercing;  mirror  the same picture is flipped for this side
//   hang      how far a nose ring tilts when worn, in degrees;  chain.from  where the chain joins the ring
//   note      shown to the shopper when the picture is not a plain photo of the piece
const bridal = (f) => `./assets/bridal/${f}.webp`;
export const earrings = [
  { id: 'jhumka', name: 'Gold jhumka earrings', detail: 'Gold', size: '4 cm tall, 3.5 cm wide', source: met(446795), pxPerCm: 118, note: 'The museum photo is black and white, so the gold colour is added.', file: bridal('jhumka-r'), l: { file: bridal('jhumka-l'), hook: [195, 46] }, r: { file: bridal('jhumka-r'), hook: [204, 53] } },
  { id: 'green-bead', name: 'Hoop earrings with green beads', detail: 'Gold and glass beads', size: '6 cm tall, 4 cm wide', source: met(446792), pxPerCm: 127, note: 'One earring was photographed; the other side is its mirror image.', file: bridal('green-bead'), l: { file: bridal('green-bead'), hook: [345, 120] }, r: { file: bridal('green-bead'), hook: [345, 120], mirror: true } },
];
// Nose pieces are hidden until the shop sends a real one with its width and height. Set this to true to bring them back everywhere.
export const showNose = false;
export const noses = [
  { id: 'flower-pin', name: 'Small flower nose pin', detail: 'Test piece', size: '5.5 mm wide', kind: 'pin', source: met(446795), pxPerCm: 280, hook: [80, 64], note: 'A test piece, made from the flower pattern on the jhumka earrings.', file: bridal('flower-pin') },
  { id: 'nath', name: 'Silver nose ring', detail: 'Silver', size: '4.7 cm wide, 6 cm tall', kind: 'ring', source: met(446855), pxPerCm: 130, hook: [590, 314], hang: 45, file: bridal('nath') },
  { id: 'nath-chain', name: 'Silver nose ring with chain', detail: 'Silver', size: '4.7 cm wide, 6 cm tall, chain hooks into the hair', kind: 'ring', source: met(446855), pxPerCm: 130, hook: [590, 314], hang: 20, note: 'The real chain also has a second half with five coins, left out here.', file: bridal('nath'), chain: { file: bridal('nath-chain'), pxPerCm: 86.5, from: [59, 391], plain: 560 } },
];

const u = 'https://unsplash.com/photos/';
export const models = [
  { id: 'model-1', by: 'Himanshu Dewangan', page: u + 'a-young-woman-poses-wearing-a-purple-dress-9-1CH4FbeTw', alt: 'Woman in a purple dress' },
  { id: 'model-2', by: 'Filipp Romanovski', page: u + 'woman-in-black-scoop-neck-shirt-CGKYNN3uuVo', alt: 'Woman in a black scoop-neck top' },
  { id: 'model-3', by: 'Raamin ka', page: u + 'woman-in-white-off-shoulder-dress-0f9et7fge84', alt: 'Woman in a white off-shoulder top' },
  { id: 'model-4', by: 'Subhra Jyoti Paul', page: u + 'a-smiling-woman-in-a-red-outfit-with-patterned-scarf-gF4lxwikPNM', alt: 'Woman in a red kurta with a scarf' },
  { id: 'model-5', by: 'Evgeny Bauder', page: u + 'woman-in-white-crew-neck-shirt-POtlM7Oa0mE', alt: 'Woman in a white top' },
].map((m) => ({ ...m, file: `./assets/models/${m.id}.jpg` }));
