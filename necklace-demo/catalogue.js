// One entry per necklace. The numbers describe the cut-out image, in its own pixels:
//   pxPerCm   pixels in one real centimetre (this is what makes the size correct)
//   contactY  row where the necklace meets the sides of the neck
//   innerL/R  inner edges of the left and right strands on that row
//   joinY     row where the two sides meet in the middle;  centerX  the middle column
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
  { id: 'pearl-fringe', name: 'Pearl fringe bridal necklace', detail: 'Antique gold tone, clear stones and pearl-look drops', size: 'About 25 cm wide, 29 cm tall (estimated)', heavy: true, estimated: true, credit: 'from the shop. Trial picture, size estimated from the photo.', pxPerCm: 54.6, contactY: 280, centerX: 701, innerL: 203, innerR: 1187, joinY: 745 },
].map((n) => ({ ...n, file: `./assets/necklaces/${n.id}.webp` }));

const u = 'https://unsplash.com/photos/';
export const models = [
  { id: 'model-1', by: 'Himanshu Dewangan', page: u + 'a-young-woman-poses-wearing-a-purple-dress-9-1CH4FbeTw', alt: 'Woman in a purple dress' },
  { id: 'model-2', by: 'Filipp Romanovski', page: u + 'woman-in-black-scoop-neck-shirt-CGKYNN3uuVo', alt: 'Woman in a black scoop-neck top' },
  { id: 'model-3', by: 'Raamin ka', page: u + 'woman-in-white-off-shoulder-dress-0f9et7fge84', alt: 'Woman in a white off-shoulder top' },
  { id: 'model-4', by: 'Subhra Jyoti Paul', page: u + 'a-smiling-woman-in-a-red-outfit-with-patterned-scarf-gF4lxwikPNM', alt: 'Woman in a red kurta with a scarf' },
  { id: 'model-5', by: 'Evgeny Bauder', page: u + 'woman-in-white-crew-neck-shirt-POtlM7Oa0mE', alt: 'Woman in a white top' },
].map((m) => ({ ...m, file: `./assets/models/${m.id}.jpg` }));
