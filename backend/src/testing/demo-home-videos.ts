/**
 * Demo drone footage for the home page, from Pexels (Pexels License: free to use; credited on /photo-credits anyway).
 * Each clip is cut into a short silent loop with a poster frame when the demo database is seeded.
 * Keyed by destination slug; the first clip is the destination's cover.
 */
export interface DemoClip {
  src: string;
  alt: string;
  author: string;
  page: string;
}

export const HOME_VIDEOS: Record<string, DemoClip[]> = {
  goa: [
    { src: "https://videos.pexels.com/video-files/15455610/15455610-hd_1920_1080_30fps.mp4", alt: "Drone View of a Beach Resort in Goa, India", author: "kartik naik", page: "https://www.pexels.com/video/drone-view-of-a-beach-resort-in-goa-india-15455610/" },
    { src: "https://videos.pexels.com/video-files/34191299/14492547_2560_1440_30fps.mp4", alt: "Aerial View of a Scenic Beach Cove", author: "Jaspal Khalsa", page: "https://www.pexels.com/video/aerial-view-of-a-scenic-beach-cove-34191299/" },
    { src: "https://videos.pexels.com/video-files/17358404/17358404-uhd_2560_1440_30fps.mp4", alt: "An aerial view of a beach and the ocean", author: "Vaughan Fernandes", page: "https://www.pexels.com/video/an-aerial-view-of-a-beach-and-the-ocean-17358404/" },
  ],
  kerala: [
    { src: "https://videos.pexels.com/video-files/34732715/14723613_2560_1440_60fps.mp4", alt: "Aerial View of Lush Agricultural Fields in Kerala", author: "OvO Films", page: "https://www.pexels.com/video/aerial-view-of-lush-agricultural-fields-in-kerala-34732715/" },
    { src: "https://videos.pexels.com/video-files/38964537/16574767_2560_1440_60fps.mp4", alt: "Aerial View of Kerala Mangrove Forests and River", author: "Vijay R", page: "https://www.pexels.com/video/aerial-view-of-kerala-mangrove-forests-and-river-38964537/" },
    { src: "https://videos.pexels.com/video-files/34497932/14617241_2560_1440_60fps.mp4", alt: "Aerial View of Lush Green Paddy Fields in Kerala", author: "OvO Films", page: "https://www.pexels.com/video/aerial-view-of-lush-green-paddy-fields-in-kerala-34497932/" },
  ],
  rajasthan: [
    { src: "https://videos.pexels.com/video-files/34923354/14793489_2560_1440_60fps.mp4", alt: "Stunning Aerial View of Lake Pichola, Udaipur", author: "Amit Rai", page: "https://www.pexels.com/video/stunning-aerial-view-of-lake-pichola-udaipur-34923354/" },
    { src: "https://videos.pexels.com/video-files/33587399/14277276_1920_1080_30fps.mp4", alt: "Aerial View of Scenic Lake City in Udaipur", author: "Hindustani  Lens", page: "https://www.pexels.com/video/aerial-view-of-scenic-lake-city-in-udaipur-33587399/" },
    { src: "https://videos.pexels.com/video-files/34923352/14793493_2560_1440_60fps.mp4", alt: "Aerial View of Udaipur's Scenic Lake and Cityscape", author: "Amit Rai", page: "https://www.pexels.com/video/aerial-view-of-udaipur-s-scenic-lake-and-cityscape-34923352/" },
  ],
  ladakh: [
    { src: "https://videos.pexels.com/video-files/18765949/18765949-uhd_2560_1440_60fps.mp4", alt: "Confluence of the Indus and Zanskar Rivers. Aerial view from drone fly over along the beautiful river and mountain. Tourist attraction in Leh , Ladahk , India", author: "Vikash Singh", page: "https://www.pexels.com/video/confluence-of-the-indus-and-zanskar-rivers-aerial-view-from-drone-fly-over-along-the-beautiful-river-and-mountain-tourist-attraction-in-leh-ladahk-india-18765949/" },
    { src: "https://videos.pexels.com/video-files/9783271/9783271-uhd_2560_1440_24fps.mp4", alt: "Aerial View of a Tibetan Monastery on a Mountain ", author: "Hac Hai", page: "https://www.pexels.com/video/aerial-view-of-a-tibetan-monastery-on-a-mountain-9783271/" },
    { src: "https://videos.pexels.com/video-files/39802770/16974341_2560_1440_50fps.mp4", alt: "Scenic Drive Through Zanskar Valley Mountains", author: "SANJIV JOSHI", page: "https://www.pexels.com/video/scenic-drive-through-zanskar-valley-mountains-39802770/" },
  ],
  kashmir: [
    { src: "https://videos.pexels.com/video-files/37322466/15808664_2560_1440_24fps.mp4", alt: "Aerial View of Scenic Kashmir Valley Road", author: "Imad Clicks", page: "https://www.pexels.com/video/aerial-view-of-scenic-kashmir-valley-road-37322466/" },
    { src: "https://videos.pexels.com/video-files/16270462/16270462-uhd_2560_1440_24fps.mp4", alt: "MUSTARD FEILDS PAMPORE KASHMIR", author: "Imad Clicks", page: "https://www.pexels.com/video/mustard-feilds-pampore-kashmir-16270462/" },
    { src: "https://videos.pexels.com/video-files/30567410/13091669_2560_1440_30fps.mp4", alt: "Scenic Aerial View of Kashmir Valley", author: "TR Studio", page: "https://www.pexels.com/video/scenic-aerial-view-of-kashmir-valley-30567410/" },
  ],
  himachal: [
    { src: "https://videos.pexels.com/video-files/31476513/13421169_2560_1440_60fps.mp4", alt: "Aerial Winter Landscape in Himalayan Town", author: "Utkarsh Modgil", page: "https://www.pexels.com/video/aerial-winter-landscape-in-himalayan-town-31476513/" },
    { src: "https://videos.pexels.com/video-files/35758771/15159023_2560_1440_60fps.mp4", alt: "Dramatic Aerial View of Snowy Manali Mountains", author: "Prince Rai", page: "https://www.pexels.com/video/dramatic-aerial-view-of-snowy-manali-mountains-35758771/" },
    { src: "https://videos.pexels.com/video-files/37815785/16041064_2560_1440_50fps.mp4", alt: "Breathtaking Drone View of Manali Town in Himachal", author: "RUDRA MOVIES⭐", page: "https://www.pexels.com/video/breathtaking-drone-view-of-manali-town-in-himachal-37815785/" },
  ],
  sikkim: [
    { src: "https://videos.pexels.com/video-files/38490117/16346521_2560_1440_60fps.mp4", alt: "Scenic Aerial View of Lush Mountain Landscapes", author: "Bibek Bohara", page: "https://www.pexels.com/video/scenic-aerial-view-of-lush-mountain-landscapes-38490117/" },
    { src: "https://videos.pexels.com/video-files/36537935/15493536_2560_1440_60fps.mp4", alt: "Aerial View of Buddha Statue in Scenic Town", author: "VINIT   AGARWAL", page: "https://www.pexels.com/video/aerial-view-of-buddha-statue-in-scenic-town-36537935/" },
    { src: "https://videos.pexels.com/video-files/38490122/16346468_2560_1440_30fps.mp4", alt: "Aerial View of Scenic Mountain Valley with Flag", author: "Bibek Bohara", page: "https://www.pexels.com/video/aerial-view-of-scenic-mountain-valley-with-flag-38490122/" },
  ],
  meghalaya: [
    { src: "https://videos.pexels.com/video-files/28998961/12541938_2560_1440_30fps.mp4", alt: "Stunning Waterfall in Lush Meghalaya Landscape", author: "Vikash Singh", page: "https://www.pexels.com/video/stunning-waterfall-in-lush-meghalaya-landscape-28998961/" },
    { src: "https://videos.pexels.com/video-files/28998958/12541932_2560_1440_60fps.mp4", alt: "Aerial View of Misty Hills at Sunrise", author: "Vikash Singh", page: "https://www.pexels.com/video/aerial-view-of-misty-hills-at-sunrise-28998958/" },
    { src: "https://videos.pexels.com/video-files/28998959/12542054_2560_1440_60fps.mp4", alt: "Scenic Aerial View of Meghalaya's Misty Hills", author: "Vikash Singh", page: "https://www.pexels.com/video/scenic-aerial-view-of-meghalaya-s-misty-hills-28998959/" },
  ],
  andaman: [
    { src: "https://videos.pexels.com/video-files/28883674/12503622_1920_1080_24fps.mp4", alt: "Stunning Aerial View of Andaman Sea", author: "HUAHIN PILOT LAND & REAL ESTATE  DRONER", page: "https://www.pexels.com/video/stunning-aerial-view-of-andaman-sea-28883674/" },
    { src: "https://videos.pexels.com/video-files/28838885/12492027_1920_1080_24fps.mp4", alt: "Aerial View of Tropical Beach and Turquoise Sea", author: "HUAHIN PILOT LAND & REAL ESTATE  DRONER", page: "https://www.pexels.com/video/aerial-view-of-tropical-beach-and-turquoise-sea-28838885/" },
  ],
  bali: [
    { src: "https://videos.pexels.com/video-files/8336666/8336666-uhd_2732_1440_25fps.mp4", alt: "Aerial View of a Temple in the Jungle ", author: "Mikhail Nilov", page: "https://www.pexels.com/video/aerial-view-of-a-temple-in-the-jungle-8336666/" },
    { src: "https://videos.pexels.com/video-files/35902964/15228874_2560_1440_60fps.mp4", alt: "Aerial View of Lush Green Rice Paddies", author: "Tom Fisk", page: "https://www.pexels.com/video/aerial-view-of-lush-green-rice-paddies-35902964/" },
    { src: "https://videos.pexels.com/video-files/36422824/15444450_2560_1440_60fps.mp4", alt: "Aerial View of Uluwatu Temple Cliffs at Sunrise", author: "Tom Fisk", page: "https://www.pexels.com/video/aerial-view-of-uluwatu-temple-cliffs-at-sunrise-36422824/" },
  ],
  dubai: [
    { src: "https://videos.pexels.com/video-files/8464868/8464868-hd_1920_1080_30fps.mp4", alt: "Drone Footage of Burj Al Arab Hotel in Dubai", author: "Yash Rao", page: "https://www.pexels.com/video/drone-footage-of-burj-al-arab-hotel-in-dubai-8464868/" },
    { src: "https://videos.pexels.com/video-files/6826177/6826177-uhd_2560_1440_30fps.mp4", alt: "Drone Footage of a Car on Road in the Middle of Desert", author: "Yash Rao", page: "https://www.pexels.com/video/drone-footage-of-a-car-on-road-in-the-middle-of-desert-6826177/" },
    { src: "https://videos.pexels.com/video-files/8396910/8396910-uhd_2560_1440_25fps.mp4", alt: "Drone Footage of a Highway in a City", author: "Mikhail Nilov", page: "https://www.pexels.com/video/drone-footage-of-a-highway-in-a-city-8396910/" },
  ],
  maldives: [
    { src: "https://videos.pexels.com/video-files/4010511/4010511-hd_1920_1080_25fps.mp4", alt: "Aerial Footage of a Beach Resort", author: "Videographer Shiyaz", page: "https://www.pexels.com/video/aerial-footage-of-a-beach-resort-4010511/" },
    { src: "https://videos.pexels.com/video-files/4701090/4701090-hd_1920_1080_30fps.mp4", alt: "Resort in the Sea", author: "Amos", page: "https://www.pexels.com/video/resort-in-the-sea-4701090/" },
    { src: "https://videos.pexels.com/video-files/10490627/10490627-hd_1920_1080_30fps.mp4", alt: "Aerial View on Sandy Peninsula", author: "Pok Rie", page: "https://www.pexels.com/video/aerial-view-on-sandy-peninsula-10490627/" },
  ],
  thailand: [
    { src: "https://videos.pexels.com/video-files/35875154/15214442_2560_1440_30fps.mp4", alt: "Breathtaking Aerial View of Phi Phi Islands in Thailand", author: "RUBEN Villafana Hernandez", page: "https://www.pexels.com/video/breathtaking-aerial-view-of-phi-phi-islands-in-thailand-35875154/" },
    { src: "https://videos.pexels.com/video-files/4351257/4351257-hd_1920_1080_17fps.mp4", alt: "Drone Shot of an Island in the Ocean", author: "Lai  Nguyen", page: "https://www.pexels.com/video/drone-shot-of-an-island-in-the-ocean-4351257/" },
    { src: "https://videos.pexels.com/video-files/11719472/11719472-uhd_2560_1440_30fps.mp4", alt: "Boats Sailing at Pileh Lagoon in Thailand ", author: "Silent Sightseer", page: "https://www.pexels.com/video/boats-sailing-at-pileh-lagoon-in-thailand-11719472/" },
  ],
  singapore: [
    { src: "https://videos.pexels.com/video-files/14372137/14372137-uhd_2560_1440_25fps.mp4", alt: "Drone Footage of Marina Bay Sands, Singapore ", author: "Maksim Romashkin", page: "https://www.pexels.com/video/drone-footage-of-marina-bay-sands-singapore-14372137/" },
    { src: "https://videos.pexels.com/video-files/12959593/12959593-uhd_2560_1440_30fps.mp4", alt: "Architecture in Singapore", author: "Edward Ng", page: "https://www.pexels.com/video/architecture-in-singapore-12959593/" },
    { src: "https://videos.pexels.com/video-files/14371847/14371847-uhd_2560_1440_25fps.mp4", alt: "Singapore Drone Footage", author: "Maksim Romashkin", page: "https://www.pexels.com/video/singapore-drone-footage-14371847/" },
  ],
  switzerland: [
    { src: "https://videos.pexels.com/video-files/3544463/3544463-hd_1920_1080_25fps.mp4", alt: "Aerial Footage Of The City Besides The Mountain", author: "SwissHumanity Stories", page: "https://www.pexels.com/video/aerial-footage-of-the-city-besides-the-mountain-3544463/" },
    { src: "https://videos.pexels.com/video-files/9973873/9973873-hd_1920_1080_30fps.mp4", alt: "Sunlight and Shadow on Mountain Slopes", author: "Vitaliy Todo", page: "https://www.pexels.com/video/sunlight-and-shadow-on-mountain-slopes-9973873/" },
    { src: "https://videos.pexels.com/video-files/15399066/15399066-uhd_2560_1440_25fps.mp4", alt: "Drone Footage of the Town of Interlaken, Switzerland", author: "KIM ASWANI", page: "https://www.pexels.com/video/drone-footage-of-the-town-of-interlaken-switzerland-15399066/" },
  ],
  vietnam: [
    { src: "https://videos.pexels.com/video-files/40066386/17102595_1920_1080_30fps.mp4", alt: "Stunning Aerial View of Ha Long Bay Landscapes", author: "Toon Van Dyck", page: "https://www.pexels.com/video/stunning-aerial-view-of-ha-long-bay-landscapes-40066386/" },
    { src: "https://videos.pexels.com/video-files/37887192/16074705_2560_1440_25fps.mp4", alt: "Aerial View of Ha Long Bay's Majestic Karsts", author: "Giste Producciones", page: "https://www.pexels.com/video/aerial-view-of-ha-long-bay-s-majestic-karsts-37887192/" },
    { src: "https://videos.pexels.com/video-files/3120322/3120322-uhd_2560_1440_24fps.mp4", alt: "A Boat Anchored At Sea Besides The Rocky Hills Islands ", author: "Taryn Elliott", page: "https://www.pexels.com/video/a-boat-anchored-at-sea-besides-the-rocky-hills-islands-3120322/" },
  ],
};

/** Clips of the exact place a stop is named after (Gate 03 and trip stops); stops without a true match keep their photo. */
export const PLACE_VIDEOS: Record<string, DemoClip> = {
  "Anjuna beach shacks": { src: "https://videos.pexels.com/video-files/15455609/15455609-hd_1920_1080_30fps.mp4", alt: "candelim beach shack and waves crashing", author: "kartik naik", page: "https://www.pexels.com/video/candelim-beach-shack-and-waves-crashing-15455609/" },
  "Anjuna's rocky shore": { src: "https://videos.pexels.com/video-files/19314427/19314427-hd_1920_1080_30fps.mp4", alt: "Aerial View of Rocks near Sea and Sunset", author: "Hindustani  Lens", page: "https://www.pexels.com/video/aerial-view-of-rocks-near-sea-and-sunset-19314427/" },
  "Eravikulam, Munnar": { src: "https://videos.pexels.com/video-files/30557539/13087753_1920_1080_60fps.mp4", alt: "Aerial View of Lush Green Tea Plantations", author: "Anil  Sharma ", page: "https://www.pexels.com/video/aerial-view-of-lush-green-tea-plantations-30557539/" },
  "Mattupetty Lake": { src: "https://videos.pexels.com/video-files/20203525/20203525-hd_1920_1080_60fps.mp4", alt: "Drone View, Lake and Mountains footage", author: "Abdul Wahab", page: "https://www.pexels.com/video/drone-view-lake-and-mountains-footage-20203525/" },
  "Alleppey backwaters": { src: "https://videos.pexels.com/video-files/35576146/15075156_2560_1440_30fps.mp4", alt: "Serene Kerala Backwaters Boat Journey", author: "Dhyey Patel", page: "https://www.pexels.com/video/serene-kerala-backwaters-boat-journey-35576146/" },
  "A night on a houseboat": { src: "https://videos.pexels.com/video-files/35097635/14868725_1920_1080_25fps.mp4", alt: "Serene Houseboat Cruise on Kerala Backwaters", author: "Ravi Kant", page: "https://www.pexels.com/video/serene-houseboat-cruise-on-kerala-backwaters-35097635/" },
  "Lake Palace, Udaipur": { src: "https://videos.pexels.com/video-files/34923354/14793489_2560_1440_60fps.mp4", alt: "Stunning Aerial View of Lake Pichola, Udaipur", author: "Amit Rai", page: "https://www.pexels.com/video/stunning-aerial-view-of-lake-pichola-udaipur-34923354/" },
  "City Palace, Udaipur": { src: "https://videos.pexels.com/video-files/34923352/14793493_2560_1440_60fps.mp4", alt: "Aerial View of Udaipur's Scenic Lake and Cityscape", author: "Amit Rai", page: "https://www.pexels.com/video/aerial-view-of-udaipur-s-scenic-lake-and-cityscape-34923352/" },
  "The road to Leh": { src: "https://videos.pexels.com/video-files/40291255/17210295_2562_1440_30fps.mp4", alt: "Scenic Ladakh Mountain Road Trip Adventure", author: "NiAksh Prit", page: "https://www.pexels.com/video/scenic-ladakh-mountain-road-trip-adventure-40291255/" },
  "Nubra Valley": { src: "https://videos.pexels.com/video-files/35324157/14966434_2560_1440_60fps.mp4", alt: "Adventure in Scenic Nubra Valley River", author: "Shubhrox Films", page: "https://www.pexels.com/video/adventure-in-scenic-nubra-valley-river-35324157/" },
  "Leh to Nubra": { src: "https://videos.pexels.com/video-files/38660476/16421886_1920_1080_30fps.mp4", alt: "Scenic Drive through the Majestic Himalayas", author: "NiAksh Prit", page: "https://www.pexels.com/video/scenic-drive-through-the-majestic-himalayas-38660476/" },
  "Dal Lake, Srinagar": { src: "https://videos.pexels.com/video-files/26592632/11967699_2560_1440_25fps.mp4", alt: "“Kashmir’s snow-draped peaks and the tranquil waters of Dal Lake create a landscape that feels like a dream.”", author: "Haziq Farooqi", page: "https://www.pexels.com/video/kashmir-s-snow-draped-peaks-and-the-tranquil-waters-of-dal-lake-create-a-landscape-that-feels-like-a-dream-26592632/" },
  "Houseboats of Dal Lake": { src: "https://videos.pexels.com/video-files/16026025/16026025-hd_1920_1080_25fps.mp4", alt: "A row of boats on the water with a lot of houses", author: "shalender kumar", page: "https://www.pexels.com/video/a-row-of-boats-on-the-water-with-a-lot-of-houses-16026025/" },
  "Gulmarg Gondola": { src: "https://videos.pexels.com/video-files/10528055/10528055-hd_2560_1440_24fps.mp4", alt: "Drone Footage of a Ski Lift in Kashmir", author: "Imad Clicks", page: "https://www.pexels.com/video/drone-footage-of-a-ski-lift-in-kashmir-10528055/" },
  "Gulmarg in winter": { src: "https://videos.pexels.com/video-files/10760752/10760752-uhd_2560_1440_24fps.mp4", alt: "Drone Footage of Gulmarg", author: "Imad Clicks", page: "https://www.pexels.com/video/drone-footage-of-gulmarg-10760752/" },
  "Beas Valley": { src: "https://videos.pexels.com/video-files/31476513/13421169_2560_1440_60fps.mp4", alt: "Aerial Winter Landscape in Himalayan Town", author: "Utkarsh Modgil", page: "https://www.pexels.com/video/aerial-winter-landscape-in-himalayan-town-31476513/" },
  "Old Manali": { src: "https://videos.pexels.com/video-files/37815785/16041064_2560_1440_50fps.mp4", alt: "Breathtaking Drone View of Manali Town in Himachal", author: "RUDRA MOVIES⭐", page: "https://www.pexels.com/video/breathtaking-drone-view-of-manali-town-in-himachal-37815785/" },
  "Solang Valley": { src: "https://videos.pexels.com/video-files/30144011/12926404_2560_1440_30fps.mp4", alt: "Winter Tubing Adventure in Snowy Mountains", author: "Siddharth Pandit", page: "https://www.pexels.com/video/winter-tubing-adventure-in-snowy-mountains-30144011/" },
  "Paragliding at Solang": { src: "https://videos.pexels.com/video-files/39021990/16604531_2560_1440_30fps.mp4", alt: "Aerial Paragliding Adventure Over Snowy Mountains", author: "Marek Piwnicki", page: "https://www.pexels.com/video/aerial-paragliding-adventure-over-snowy-mountains-39021990/" },
  "Buddha Park, Ravangla": { src: "https://videos.pexels.com/video-files/36537935/15493536_2560_1440_60fps.mp4", alt: "Aerial View of Buddha Statue in Scenic Town", author: "VINIT   AGARWAL", page: "https://www.pexels.com/video/aerial-view-of-buddha-statue-in-scenic-town-36537935/" },
  "Nohkalikai Falls": { src: "https://videos.pexels.com/video-files/28398824/12375255_2560_1440_60fps.mp4", alt: "Tallest Plunge Waterfall In Sheer Mountains - NohKaLikai Falls In Meghalaya, Near Cherrapunji, India. Aerial Drone Shot", author: "Vikash Singh", page: "https://www.pexels.com/video/tallest-plunge-waterfall-in-sheer-mountains-nohkalikai-falls-in-meghalaya-near-cherrapunji-india-aerial-drone-shot-28398824/" },
  "The Nohkalikai gorge": { src: "https://videos.pexels.com/video-files/28998961/12541938_2560_1440_30fps.mp4", alt: "Stunning Waterfall in Lush Meghalaya Landscape", author: "Vikash Singh", page: "https://www.pexels.com/video/stunning-waterfall-in-lush-meghalaya-landscape-28998961/" },
  "The Andaman Sea": { src: "https://videos.pexels.com/video-files/6198159/6198159-hd_1920_1080_30fps.mp4", alt: "Video of Boat on the Beach", author: "Anna Bondarenko", page: "https://www.pexels.com/video/video-of-boat-on-the-beach-6198159/" },
  "Tanah Lot": { src: "https://videos.pexels.com/video-files/17576161/17576161-uhd_2560_1440_30fps.mp4", alt: "Tanah Lot 6", author: "Zane Holmes", page: "https://www.pexels.com/video/tanah-lot-6-17576161/" },
  "Ubud rice fields": { src: "https://videos.pexels.com/video-files/37597375/15935001_1920_1080_24fps.mp4", alt: "Aerial View of Lush Rice Terraces in Bali", author: "Agung Pandit Wiguna", page: "https://www.pexels.com/video/aerial-view-of-lush-rice-terraces-in-bali-37597375/" },
  "Desert dune drive": { src: "https://videos.pexels.com/video-files/19348572/19348572-uhd_2560_1440_25fps.mp4", alt: "ÇÖL", author: "Volkan Yılmaz", page: "https://www.pexels.com/video/col-19348572/" },
  "Island resorts": { src: "https://videos.pexels.com/video-files/8356893/8356893-uhd_2560_1440_25fps.mp4", alt: "Aerial Footage of a Luxurious Resort in an Island", author: "Mikhail Nilov", page: "https://www.pexels.com/video/aerial-footage-of-a-luxurious-resort-in-an-island-8356893/" },
  "White-sand beaches": { src: "https://videos.pexels.com/video-files/4010511/4010511-hd_1920_1080_25fps.mp4", alt: "Aerial Footage of a Beach Resort", author: "Videographer Shiyaz", page: "https://www.pexels.com/video/aerial-footage-of-a-beach-resort-4010511/" },
  "Ko Phi Phi": { src: "https://videos.pexels.com/video-files/35875154/15214442_2560_1440_30fps.mp4", alt: "Breathtaking Aerial View of Phi Phi Islands in Thailand", author: "RUBEN Villafana Hernandez", page: "https://www.pexels.com/video/breathtaking-aerial-view-of-phi-phi-islands-in-thailand-35875154/" },
  "Krabi islands": { src: "https://videos.pexels.com/video-files/15981094/15981094-uhd_2560_1440_25fps.mp4", alt: "Aerial Footage of Phra Nang Cave Beach, Thailand", author: "Maksim Romashkin", page: "https://www.pexels.com/video/aerial-footage-of-phra-nang-cave-beach-thailand-15981094/" },
  "Marina Bay Sands": { src: "https://videos.pexels.com/video-files/34339350/14547809_2560_1440_24fps.mp4", alt: "Marina Bay Sands at Night in Singapore", author: "Shlok Rana", page: "https://www.pexels.com/video/marina-bay-sands-at-night-in-singapore-34339350/" },
  "Gardens by the Bay": { src: "https://videos.pexels.com/video-files/35061520/14852256_2560_1440_30fps.mp4", alt: "Aerial View of Singapore's Gardens by the Bay", author: "Nirjhar Basak", page: "https://www.pexels.com/video/aerial-view-of-singapore-s-gardens-by-the-bay-35061520/" },
  "The Matterhorn, Zermatt": { src: "https://videos.pexels.com/video-files/7397652/7397652-uhd_2560_1440_25fps.mp4", alt: "Drone Footage of Snow Capped Mountains", author: "SwissHumanity Stories", page: "https://www.pexels.com/video/drone-footage-of-snow-capped-mountains-7397652/" },
  "Eiger and Mönch": { src: "https://videos.pexels.com/video-files/2021806/2021806-hd_1920_1080_24fps.mp4", alt: "View Of A Snowy Mountain Under Blue Sky", author: "Ricky Esquivel", page: "https://www.pexels.com/video/view-of-a-snowy-mountain-under-blue-sky-2021806/" },
  "Hoi An old town": { src: "https://videos.pexels.com/video-files/12690645/12690645-uhd_2560_1440_24fps.mp4", alt: "Boats on a River with Lanterns During an Asian Festival", author: "khanhhoangminh  ", page: "https://www.pexels.com/video/boats-on-a-river-with-lanterns-during-an-asian-festival-12690645/" },
};

/** The brightest clip of each destination, used as its cover. */
export const COVER_VIDEOS: Record<string, DemoClip> = {
  goa: { src: "https://videos.pexels.com/video-files/15455610/15455610-hd_1920_1080_30fps.mp4", alt: "Drone View of a Beach Resort in Goa, India", author: "kartik naik", page: "https://www.pexels.com/video/drone-view-of-a-beach-resort-in-goa-india-15455610/" },
  kerala: { src: "https://videos.pexels.com/video-files/30557539/13087753_1920_1080_60fps.mp4", alt: "Aerial View of Lush Green Tea Plantations", author: "Anil  Sharma ", page: "https://www.pexels.com/video/aerial-view-of-lush-green-tea-plantations-30557539/" },
  rajasthan: { src: "https://videos.pexels.com/video-files/18983874/18983874-uhd_2560_1440_25fps.mp4", alt: "The city of jaipur is surrounded by water and mountains", author: "Nitin Khajotia", page: "https://www.pexels.com/video/the-city-of-jaipur-is-surrounded-by-water-and-mountains-18983874/" },
  ladakh: { src: "https://videos.pexels.com/video-files/40291255/17210295_2562_1440_30fps.mp4", alt: "Scenic Ladakh Mountain Road Trip Adventure", author: "NiAksh Prit", page: "https://www.pexels.com/video/scenic-ladakh-mountain-road-trip-adventure-40291255/" },
  kashmir: { src: "https://videos.pexels.com/video-files/26592632/11967699_2560_1440_25fps.mp4", alt: "“Kashmir’s snow-draped peaks and the tranquil waters of Dal Lake create a landscape that feels like a dream.”", author: "Haziq Farooqi", page: "https://www.pexels.com/video/kashmir-s-snow-draped-peaks-and-the-tranquil-waters-of-dal-lake-create-a-landscape-that-feels-like-a-dream-26592632/" },
  himachal: { src: "https://videos.pexels.com/video-files/31657899/13488073_2560_1440_60fps.mp4", alt: "Aerial View of Snow-Capped Himalayan Mountains", author: "Utkarsh Modgil", page: "https://www.pexels.com/video/aerial-view-of-snow-capped-himalayan-mountains-31657899/" },
  sikkim: { src: "https://videos.pexels.com/video-files/36537935/15493536_2560_1440_60fps.mp4", alt: "Aerial View of Buddha Statue in Scenic Town", author: "VINIT   AGARWAL", page: "https://www.pexels.com/video/aerial-view-of-buddha-statue-in-scenic-town-36537935/" },
  meghalaya: { src: "https://videos.pexels.com/video-files/28398824/12375255_2560_1440_60fps.mp4", alt: "Tallest Plunge Waterfall In Sheer Mountains - NohKaLikai Falls In Meghalaya, Near Cherrapunji, India. Aerial Drone Shot", author: "Vikash Singh", page: "https://www.pexels.com/video/tallest-plunge-waterfall-in-sheer-mountains-nohkalikai-falls-in-meghalaya-near-cherrapunji-india-aerial-drone-shot-28398824/" },
  andaman: { src: "https://videos.pexels.com/video-files/6198159/6198159-hd_1920_1080_30fps.mp4", alt: "Video of Boat on the Beach", author: "Anna Bondarenko", page: "https://www.pexels.com/video/video-of-boat-on-the-beach-6198159/" },
  bali: { src: "https://videos.pexels.com/video-files/17576161/17576161-uhd_2560_1440_30fps.mp4", alt: "Tanah Lot 6", author: "Zane Holmes", page: "https://www.pexels.com/video/tanah-lot-6-17576161/" },
  maldives: { src: "https://videos.pexels.com/video-files/4010511/4010511-hd_1920_1080_25fps.mp4", alt: "Aerial Footage of a Beach Resort", author: "Videographer Shiyaz", page: "https://www.pexels.com/video/aerial-footage-of-a-beach-resort-4010511/" },
  thailand: { src: "https://videos.pexels.com/video-files/35875154/15214442_2560_1440_30fps.mp4", alt: "Breathtaking Aerial View of Phi Phi Islands in Thailand", author: "RUBEN Villafana Hernandez", page: "https://www.pexels.com/video/breathtaking-aerial-view-of-phi-phi-islands-in-thailand-35875154/" },
  singapore: { src: "https://videos.pexels.com/video-files/35061520/14852256_2560_1440_30fps.mp4", alt: "Aerial View of Singapore's Gardens by the Bay", author: "Nirjhar Basak", page: "https://www.pexels.com/video/aerial-view-of-singapore-s-gardens-by-the-bay-35061520/" },
  switzerland: { src: "https://videos.pexels.com/video-files/7397652/7397652-uhd_2560_1440_25fps.mp4", alt: "Drone Footage of Snow Capped Mountains", author: "SwissHumanity Stories", page: "https://www.pexels.com/video/drone-footage-of-snow-capped-mountains-7397652/" },
  vietnam: { src: "https://videos.pexels.com/video-files/40066386/17102595_1920_1080_30fps.mp4", alt: "Stunning Aerial View of Ha Long Bay Landscapes", author: "Toon Van Dyck", page: "https://www.pexels.com/video/stunning-aerial-view-of-ha-long-bay-landscapes-40066386/" },
};
