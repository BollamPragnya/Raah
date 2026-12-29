# Explore & Plan assets and implementation

Built-in image_gen created five separate reference-guided illustrations. Images are saved in apps/mobile/assets/images/explore-plan/; titles, arrows and buttons remain native Flutter controls. Existing header, category icons and footer are unchanged.

## Saved assets and final prompts

Reference: output/explore-plan-reference.png. One built-in call per item using the following description in the template below:

- holiday-packages.png: Square illustration matching ONLY the first card photograph: orange beach umbrella above two wooden sun loungers, turquoise sea and clear blue sky, tropical holiday. No card labels or borders.
- weekend-getaways.png: Square illustration matching ONLY the second card photograph: peaceful green rolling mountain hills, layered valleys and soft morning mist, warm pastel peach sky. No labels or borders.
- festive-specials.png: Square illustration matching ONLY the third card photograph: luminous golden floating lanterns in a rich purple twilight sky above a warmly illuminated festive temple scene. No labels or borders.
- international-trips.png: Square illustration matching ONLY the fourth card photograph: red and gold hot air balloon over layered purple mountains at a pastel pink and golden sunset. No labels or borders.
- club-banner.png: Wide landscape 5:1 promotional BACKGROUND matching the purple club banner ONLY. Rich deep violet on left transitioning to magenta at right, golden crown with white star floating above purple podium on far RIGHT, small gold laurel leaves, gold satin ribbon at top right corner. Left 65% must remain calm empty dark violet for native app text. No letters, words, heading, buttons, labels, icons on left, no UI or border.

Use case: compositing. Use uploaded UI reference as visual style guide. {description} Match the polished colorful 3D illustration style, lighting and composition closely. Render only this individual artwork, never the full screenshot or multiple cards. Edge-to-edge art, no typography, watermark or rounded white frame.

The four card assets are optimized to 512 px wide; the club background is 1024 px wide. All resize operations preserve source aspect ratios.

## Interaction

- Holiday Packages opens /search?type=package.
- Weekend Getaways, Festive Specials and International Trips use the same package search with q=weekend, q=festive and q=international respectively.
- View All opens /explore.
- Join Now opens /club when membership is enabled; otherwise it keeps the user on home and shows the existing unavailable message.

The club illustration occupies the right; the copy and action are native controls to its left. Card arrows have dedicated space beside the second label line to avoid covering text on narrow phones.

Rendered previews: output/home-explore-plan-320.png and output/home-explore-plan-390.png. Test coverage verifies all four search destinations, View All, membership navigation, unavailable membership, small screens, and existing category navigation.

