# Travel category assets

Eight illustrations were recreated with built-in image_gen using the uploaded reference, then proportionally reduced to separate 512 x 512 PNGs. They are reference-matched recreations rather than pixel-exact extractions. All other home components are preserved.

Saved in apps/mobile/assets/images/categories/:
- flights.png: first row first card: blue and white passenger airplane flying diagonally toward upper right, small gold star on blue tail, light blue gradient
- hotels.png: first row second card: colorful three-star hotel building, pink HOTEL sign, orange and aqua facade, palm trees, soft pink gradient
- cabs.png: first row third card: yellow taxi car front three-quarter view, warm cream gradient
- buses.png: first row fourth card: blue luxury coach bus front three-quarter view facing right, pale blue gradient
- self_drive.png: second row first card: white SUV front three-quarter view facing right, light cyan gradient
- cruises.png: second row second card: blue and white cruise liner sailing toward right, bright blue water, soft lavender gradient
- offers.png: second row third card: tilted red discount tag with white percent sign, small orange accent rays, light peach gradient
- club_membership.png: second row fourth card: gold crown with central white star, soft pink gradient

Cards are square with 22 dp corners, 12 dp column spacing and 26 dp row spacing, on white. Existing header spacing plus category padding leaves 28 dp below search. Labels are separate navy 14 sp Baloo2 semibold text; Club Membership uses two lines. Existing routes and availability handlers are retained.

Previews: output/home-categories-320.png, home-categories-390.png, home-categories-430.png. Preview captures are transparent outside the category section; the actual category section has a white background.

## Final prompt set

One built-in image_gen call for each description above, using output/category-reference.png as reference, with this template:

Use case: compositing. Recreate ONLY the {description} from the supplied category reference as one separate high-quality square travel category asset. Match the reference illustration, viewing angle, colors, 3D rendering and pastel background faithfully. A single centered subject at 80% of canvas width with comfortable margins, no clipping. Square 512x512 composition. Fill entire square edge-to-edge with the specified soft pastel gradient; rounding is applied in Flutter so no white corners or external border. Do not include category labels, other tiles, UI, search bars, new objects, watermarks. Hotel building may retain its HOTEL sign; taxi its small TAXI sign. No other text.

