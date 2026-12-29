# Explore & Plan replacement cards

Replaced the previous four cards with International Packages, Indian Packages, Destinations and Experience. Existing header, service icons, club banner, remaining home content and footer are preserved.

Separate 512 x 512 PNG assets created using built-in image_gen are saved in apps/mobile/assets/images/explore-plan/:

- international-packages-v2.png: first card artwork only: travel montage with Eiffel Tower centered, Big Ben to right, snowy Mount Fuji in background, pink cherry blossoms to left, clear blue sky; match supplied composition
- indian-packages-v2.png: second card artwork only: India Gate at center, warm golden sunset and peach sky, tree-lined promenade, a few tiny birds; match supplied composition
- destinations-v2.png: third card artwork only: idyllic turquoise tropical bay, palm trees on right, bright sand beach curving around shore, blue sky with small fluffy clouds; match supplied composition
- experience-v2.png: fourth card artwork only: traveler seen from behind at right wearing blue jacket, tan hat and orange backpack, overlooking layered green mountains at golden sunrise; match supplied composition

Native Flutter controls render the navy labels, pastel panels and arrow buttons. Globe and location icons use Material; the India Gate and binocular illustrations are code-native painters. Cards scroll horizontally on narrow phones with a minimum width of 152 dp so labels and icons remain readable; wider layouts show all four together.

## Navigation

- International Packages: /search?type=package&q=international
- Indian Packages: /search?type=package&q=India
- Destinations: /destinations
- Experience: /search?type=experience

View All and club membership navigation retain their previous behavior.

## Final generation prompts

One built-in image_gen call per description above, using output/explore-plan-replacement-reference.png as the visual reference. Prompt template:

Use case: compositing. Reference-guided individual travel card artwork. Recreate {description}. Polished photographic travel advertising style, saturated natural colors. Square edge-to-edge composition, main landmarks and subjects clearly visible, generous headroom for landscape crop. NO words, labels, UI, icons, borders or rounded frames. Produce only one image, not a composite of cards.

## Validation

22 home/category/navigation tests pass, including independent taps for each replacement card, search queries, destination navigation, membership behavior and small-screen overflow checks. Rendered previews: output/home-plan-replacement-390.png, output/home-plan-replacement-390-end.png and output/home-plan-replacement-800.png.

