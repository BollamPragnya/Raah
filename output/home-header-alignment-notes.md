# Header alignment correction

The promotional copy is embedded in the existing four image assets. A global cover crop previously moved that copy into the header at some widths and status-bar insets.

The header now participates in the layout column: safe area plus a 56 dp toolbar band, a proportional promotional band, 24 dp for indicators, and a 52 dp search field. The search overlaps the image edge by 26 dp; content continues below it with 8 dp spacing.

Hero-only image rendering partitions the single existing asset into contiguous sky, promotional and lower-scenery regions. The promotional region preserves its aspect ratio; changing status-bar height affects the sky band instead of moving the embedded heading. Default ReferenceArtwork rendering elsewhere is unchanged. There is no new artwork or duplicated text.

The logo, travel categories, remaining sections and footer are preserved. Rendered previews for all four slides at 390 dp and 320 dp are named home-aligned-{width}-{slide}.png in this directory. Earlier previews show superseded layouts.

Layout regression checks cover all slides at widths/status insets (320,44), (390,24), and (430,59), including safe-area clearance, menu/logo spacing, section separation, search height/margins and overlap at the image edge.
