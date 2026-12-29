/**
 * Imports the India experience catalogue (treks, sunrise treks, tours, camping, stays, water sports...):
 *   npm run db:seed:experiences-india            (dry run, prints the plan)
 *   npm run db:seed:experiences-india -- --apply (writes)
 *   add --publish to publish the rows instead of leaving them as DRAFT
 *
 *  - Only the facts are imported: title, location, duration, price and category. Descriptions, itineraries,
 *    ratings and reviews are NOT imported; each row gets a one-line placeholder summary to replace in the admin portal.
 *    Photos are not imported either: run seed-experience-images.ts afterwards for the real ones. Add --wikimedia-photos for
 *    stand-ins from Wikimedia Commons instead (needs the internet, ~1s per place; also covers rows imported earlier).
 *  - Prices are INR rupees in the source; stored as paise. `basePricePaise` is the selling price, `originalPricePaise`
 *    the struck-through price (only when it is higher).
 *  - Destinations are matched by slug or name and created when missing (state / country level).
 *  - No batches are created; add departures in the admin portal.
 *
 * Existing slugs and titles are skipped, so re-running only adds new rows. Afterwards reindex search
 * (admin portal > Search > Reindex) or restart the API.
 */
import { PrismaClient } from '@prisma/client';
import { config as loadEnv } from 'dotenv';
import { uuid7 } from '../src/common/ids/uuid7';

loadEnv();
const prisma = new PrismaClient();
const apply = process.argv.includes('--apply');
const publish = process.argv.includes('--publish');
/** Stand-in photos from Wikimedia Commons (internet, ~1s per place). The real ones come from seed-experience-images.ts. */
const wikimediaPhotos = process.argv.includes('--wikimedia-photos');

/** title | location | original price (INR) | selling price (INR) | [days, nights] when not the block default */
type Row = [title: string, location: string, mrp: number, sell: number, dn?: [number, number]];
interface Block {
  category: string;
  tag: string;
  days: number;
  nights: number;
  rows: Row[];
}

const BLOCKS: Block[] = [
  {
    category: 'One Day Outing', tag: 'One Day Trips', days: 1, nights: 0,
    rows: [
      ['Adiyogi One Day Trip', 'Chikkaballapur', 2141, 1499],
      ['Hogenakkal Falls Trip With Coracle Ride', 'Pennagaram, Dharmapuri', 2141, 1499],
      ['Shivanasamudra One Day Trip', 'Malavalli, Mandya', 2427, 1699],
      ['Mysore One Day Trip From Bangalore', 'Mysore', 2427, 1699],
      ['Kotilingeshwara Temple One Day Trip', 'Kolar', 2141, 1499],
      ['Adiyogi and Lepakshi Temple One Day Trip From Bangalore', 'Chikkaballapur, Anantapur', 2284, 1799],
      ['Kanva Dam Day Outing Package 1 - 08:00 AM to 05:00 PM', 'Channapatna, Ramanagara', 1855, 1299],
      ['Mandaragiri Trip with DD Hills Trek', 'Tumkur', 2141, 1499],
      ['Kanva Dam Day Outing Package 2 - 11:00 AM to 05:00 PM', 'Channapatna, Ramanagara', 1435, 1149],
      ['Ramanagara Day Outing With Water Activities', 'Ramanagara', 1427, 999],
      ['Savandurga Day Outing With Water Activities', 'Magadi, Ramanagara', 1427, 999],
      ['Art of Living and Bannerghatta Safari Day Trip', 'Bangalore Urban', 1955, 1499],
      ['Melukote and Mysore One Day Trip From Bangalore', 'Mandya, Melkote', 2427, 1699],
      ['Anthargange Day Outing With Rappelling', 'Kolar', 2284, 1599],
      ['Mekedatu One Day Trip With Water Activities', 'Kanakapur, Ramanagara', 2141, 1499],
      ['Devkund Waterfall Trek', 'Raigad, Maharashtra', 1998, 1399],
      ['Pyramid Valley and Pet Sanctuary Day Trip', 'Kanakapura, Ramanagara', 1955, 1499],
      ['Kanva Dam Day Outing Package 3 - 08:00 AM to 10:00 PM', 'Channapatna, Ramanagara', 2284, 1799],
      ['Andharban Trek', 'Pimpri, Maharashtra', 2570, 1799],
      ['Kalu Waterfall Trek', 'Malshej Ghat, Maharashtra', 2141, 1499],
    ],
  },
  {
    category: 'Sunrise Treks', tag: 'Sunrise Treks', days: 1, nights: 1,
    rows: [
      ['Skandagiri Sunrise Trek', 'Chikkaballapur', 2141, 1499],
      ['Anthargange Sunrise Trek With Cave Exploration', 'Kolar', 1927, 1347],
      ['Uttari Betta Sunrise Trek with Water Activities', 'Kunigal, Tumkur', 1855, 1299],
      ['Kunti Betta Sunrise Trek With Water Activities', 'Pandavapura, Mandya', 1998, 1399],
      ['Savandurga Sunrise Trek', 'Magadi, Ramanagara', 1998, 1399],
      ['Kaiwara Hills Sunrise Trek', 'Chintamani, Chikkaballapur', 1998, 1399],
      ['Makalidurga Sunrise Trek', 'Doddaballapur, Bangalore', 2070, 1449],
      ['Narayanagiri Sunrise Trek with Water Activities', 'Jalamangala, Ramanagara', 427, 299],
      ['Nandi Hills Sunrise Trek', 'Nandi Village, Chikkaballapur', 1998, 1399],
      ['Madhugiri Betta Sunrise Trek with Water Activities', 'Madhugiri, Tumkur', 1998, 1399],
      ['Kalsubai Trek', 'Akola, Maharashtra', 1999, 1399],
      ['Shivagange Sunrise Trek', 'Nalamangala, Bangalore', 427, 299],
      ['Aadrai Jungle Trek', 'Akola, Maharashtra', 2141, 1499, [1, 0]],
      ['Kabbaladurga Sunrise Trek with Water Activities', 'Chanapatna, Ramanagara', 1855, 1299],
      ['Ravugodlu Sunrise Trek With Water Activities', 'Kanakapur, Ramanagara', 1998, 1399],
      ['Ramanagara Sunrise Trek With Water Activities', 'Ramanagara', 1998, 1399],
      ['Harihar Fort Trek', 'Nirgudpada, Maharashtra', 2213, 1549],
      ['Bidarakatte Sunrise Trek', 'Magadi, Ramanagara', 1998, 1399],
      ['Bilikal Rangaswamy Betta Sunrise Trek', 'Kanakapura, Ramanagara', 1855, 1299],
      ['SRS Hills Sunrise Trek With Water Activities', 'Ramanagara', 427, 299],
      ['Bananthimari Betta Sunrise Trek with Water Activities', 'Kanakapura, Ramanagara', 1989, 1349],
      ['Harishchandragad Trek', 'Harishachandragad, Maharashtra', 2141, 1499],
      ['Bheemana Kindi Sunrise Trek with Water Activities', 'Kanakapura, Ramanagara', 1898, 1349],
      ['Channarayana Durga Sunrise Trek with Water Activities', 'Tumakuru', 641, 449],
      ['Kaurava Kunda Sunrise Trek With Water Activities', 'Chikkaballapur, Bangalore', 1927, 1349],
      ['Gudibande Fort Sunrise Trek', 'Gudibande, Chikkaballapur', 641, 449],
      ['Siddara Betta Sunrise Trek with Water Activities', 'Koratagere, Tumkur', 641, 449],
      ['Ramadevara Betta Sunrise Trek with Water Activities', 'Tumakuru', 641, 449],
      ['Devarayanadurga Sunrise Trek with Water Activities', 'Tumakuru', 641, 449],
      ['Manchanabele Sunrise Trek with Water Activities', 'Magadi, Ramanagara', 427, 299],
      ['Nijagal Betta Sunrise Trek With Rappelling', 'Dabaspet, Nelamangala', 427, 299],
      ['Chinaga Betta Sunrise Trek with Water Activities', 'Tumakuru', 641, 449],
      ['Avalabetta Sunrise Trek with Water Activities', 'Chikkaballapur', 641, 449],
      ['Mandaragiri Sunrise Trek', 'Tumakuru', 641, 449],
      ['Hosadurga Sunrise Trek with Water Activities', 'Kanakapura, Ramanagara', 1998, 1399],
      ['Avani Betta Sunrise Trek', 'Mulbagal, Kolar', 649, 349],
      ['Nanemachi Waterfall Trek', 'Gugulshi, Maharashtra', 2284, 1599],
      ['Avathi Betta Sunrise Trek with Water Activities', 'Devanahalli, Bengaluru', 1998, 1399],
      ['Channagiri Sunrise Trek', 'Chikkaballapur', 1927, 1349],
      ['Achalu Betta Sunrise Trek With Water Activities', 'Ramanagara', 427, 299],
      ['Horagina Betta Sunrise Trek with Water Activities', 'Chikkaballapur', 649, 399],
      ['Minchukallu Betta Sunrise Trek with Water Activities', 'Tumakuru', 641, 449],
      ['Rajmachi Trek', 'Pune, Lonavla', 1927, 1349],
      ['Karadikallu Betta Sunrise Trek with Water Activities', 'Ramanagara', 427, 299],
      ['Jala Siddeshwara Betta Sunrise Trek with Water Activities', 'Ramanagara', 427, 299],
      ['Ratangad Fort Trek', 'Ahmednagar, Maharashtra', 2212, 1549],
      ['Kalsubai Fireflies Trek', 'Bari, Maharashtra', 1855, 1299],
      ['Hulukudi Betta Sunrise Trek', 'Doddaballapura', 1855, 1299],
    ],
  },
  {
    category: 'Two Day Outing', tag: 'Two Days Trip', days: 2, nights: 2,
    rows: [
      ['Netravati Trek', 'Kalasa, Chikkamagaluru', 7855, 5499],
      ['Coorg Tour Package', 'Coorg, Madekeri', 6427, 4499],
      ['Kudremukh Trek', 'Kalsa, Chikkamagaluru', 7855, 5499],
      ['Chikmagalur Tour Package', 'Mullayanagiri, Chikkamagaluru', 6427, 4499],
      ['Gokarna Beach Trek with Camping', 'Gokarna, Uttara Kannada', 6427, 4499],
      ['Munnar Tour Package From Bangalore', 'Munnar, Kerala', 8570, 5999],
      ['Hampi Tour Package', 'Hospete, Vijayanagara', 6427, 4499],
      ['Kumara Parvatha Trek', 'Somwarpet, Kodagu', 6427, 4499],
      ['Ooty Tour Package', 'Ooty, Coonoor', 7855, 5499],
      ['Bandaje Falls Trek', 'Belthangavy, Dakshina Kannada', 7855, 5499],
      ['Kodaikanal Tour Package', 'Dindigul, Kodaikanal', 8570, 5999],
      ['Sakleshpur Trip', 'Sakleshpur, Hassan', 6427, 4499],
      ['Tadiandamol Trek', 'Madikeri, Kodagu', 6427, 4499],
      ['Dandeli Trip Package', 'Dandeli', 6999, 5799],
      ['Wayanad Tour Package', 'Wayanad', 8570, 5999],
      ['Rameshwaram Tour Package', 'Rameshwaram, Tamil Nadu', 8998, 6299],
      ['Kodachadri Trek', 'Hosanagar, Shimoga', 6785, 4750],
      ['Dudhsagar Waterfall Trek', 'Sonaulim, Goa', 8570, 5999],
      ['Agumbe Trip Package', 'Agumbe, Shivamoga', 6827, 4999],
      ['Kolukkumalai Trek', 'Munnar, Kerala', 9998, 6999],
      ['Pondicherry Tour Package From Bangalore', 'Pondicherry', 7855, 5499],
      ['Gokarna Tour Package', 'Gokarna, Honnavara', 7141, 4999],
      ['Udupi Tour Package', 'Udupi, Mangalore', 8570, 5999],
      ['Kurinjal Trek', 'Chikkamagaluru', 6427, 4499],
      ['Jog Falls Trip with Bheemeshwara Falls Trek', 'Siddapur, Uttara Kannada', 6141, 4299],
      ['Banasura Hill Trek', 'Wayanad, Kerala', 7855, 5499],
      ['Hampi Badami Tour', 'Badami, Hampi', 7141, 4999],
      ['Kochi - Alleppey Tour Package From Bangalore', 'Cochin, Alappuzha, Kerala', 9284, 6499],
      ['Nelji Hill Trek', 'Coorg, Karnataka', 6427, 4499],
      ['Netrani Island Scuba Diving', 'Murdeshwara, Gokarna', 10999, 7699],
      ['Theyyam Tour Package, Kannur', 'Kannur, Kerala', 9284, 6499],
      ['Mullayanagiri Peak Trek', 'Mullayanagiri, Chikkamagaluru', 6427, 4499],
      ['Chembra Peak Trek', 'Wayanad', 8856, 6199],
      ['Gangadikal Trek', 'Chikkamagalur', 6427, 4499],
      ['Valikunja Trek', 'Karkal', 5998, 4199],
      ['Yercaud Trip Package', 'Yercaud, Salem', 6855, 4799, [2, 1]],
      ['Gadaikallu Trek aka Jamalabad Fort', 'Jamalabad Fort, Dakshina Kannada', 6712, 4699],
      ['Badami Aihole Pattadakal Tour', 'Badami', 8570, 5999],
      ['Kopatty Trek', 'Coorg, Madikeri', 6427, 4499],
      ['Brahmagiri Trek', 'Wayanad, Kerala', 7627, 5699],
      ['Nishani Motte Trek', 'Madikeri, Coorg', 5855, 4099],
      ['Narasimha Parvatha Trek', 'Agumbe, Shivamoga', 5998, 4199],
      ['Ettina Bhuja Trek', 'Mudigare, Chikkamagalur', 6427, 4499],
      ['Kotagiri Trek', 'Kotagiri, Dindigul', 7141, 4999],
      ['Kakkabe Falls Trek with Coorg Sightseeing', 'Kodagu, Coorg', 6141, 4299],
      ['Vagamon Trip Package', 'Idukki, Kerala', 9284, 6499],
      ['Rishikesh Tour Package', 'Dehradun, Ganges river', 3855, 2699],
      ['Kote Betta Trek', 'Kodagu, Madikeri', 6141, 4299],
      ['Gandikota Camping With Adventure Activities', 'Kadapa', 6427, 4499, [2, 1]],
      ['Ranipuram Trek', 'Vellarikundu, Kasaragod', 7855, 5499],
      ['Vellagavi Trek, Kodaikanal', 'Dindigul, Tamil Nadu', 10712, 7499],
      ['Paithalmala Trek', 'Kannur, Kerala', 7141, 4999],
      ['Kemmangundi Trek', 'Tarikere, Chikkamagaluru', 5712, 3999],
      ['Mukurthi Peak Trek with Ooty sightseeing', 'Nilgiris, Tamilnadu', 9998, 6999],
      ['Manja Motte & Makaat Motte Trek', 'Madikeri, Coorg', 6141, 4299],
      ['Merthi Gudda Trek', 'Chikkamagaluru', 5998, 4199],
      ['AMK Trek (Alang Madan Kulang)', 'Ambewadi - Kulangwadi, Maharashtra', 4284, 2999],
      ['Yelagiri Trip with Camping', 'Yellagiri, Tirupathur', 6141, 4299],
      ['Bavikonda Trek', 'Mullodi Village', 6427, 4499],
      ['Mantralayam Package From Bangalore', 'Kurnool', 10498, 7349, [2, 1]],
      ['Didupe Falls Trek', 'Dakshina Kannada', 6427, 4499],
      ['Valparai Trip Package', 'Coimbatore, Tamil Nadu', 9284, 6499],
      ['Srisailam Tour Package from Bangalore', 'Nandyal', 9284, 6499],
      ['Kanyakumari Tour Package from Bangalore', 'Kanyakumari', 9284, 6499],
      ['Karwar Tour Package from Bangalore: Beaches, Island and Fort', 'Karwar', 8570, 5999],
      ['Chincholi Forest Trek', 'Chandrampalli', 4998, 3499],
      ['Karushi Gudda Trek', 'Kalasa, Chikkamagaluru', 6427, 4499],
      ['Kudlu Theertha Falls Trek', 'Agumbe, Shivamoga', 6427, 4499],
      ['Kyatanamakki Trek', 'Kalasa', 6427, 4499],
      ['Nagamale Trek', 'Chamarajanagar', 6427, 4499],
      ['Tavoor Hills Trek', 'Kodagu, Coorg', 6141, 6141],
      ['Sirsi Tour Package', 'Sirsi', 7855, 5499],
    ],
  },
  {
    category: 'Three Day Outing', tag: 'Three Day Outing', days: 3, nights: 3,
    rows: [
      ['Goa Tour Package', 'Baga Beach, Goa', 18570, 12999, [3, 4]],
      ['Kodaikanal Weekend Getaway', 'Dindigul, Kodaikanal', 11427, 7999],
      ['Coorg & Wayanad Tour Package', 'Coorg, Wayanad', 11427, 7999],
      ['Mysore Ooty Package', 'Ooty, Mysuru', 10712, 7499],
      ['Gokarna and Dandeli Weekend Getaway', 'Gokarna, Dandeli, Honavara', 11362, 7499],
      ['Alleppey 3 Day Weekend Getaway', 'Varkala, Cochin, Alappuzha Kerala', 15713, 10999],
      ['Sakleshpur & Chikmagalur Tour Package', 'Sakleshpur, Chikmagaluru', 12855, 8999],
      ['Mulki Surfing Package - 3 Days', 'Mulki', 15712, 10999],
    ],
  },
  {
    category: 'Himalayan Treks', tag: 'Himalayan Treks', days: 6, nights: 5,
    rows: [
      ['Roopkund Trek', 'Chamoli, Uttarakhand', 22855, 15999, [8, 7]],
      ['Valley Of Flowers Trek', 'Chamoli, Uttarakhand', 14284, 9999],
      ['Pindari Glacier Trek', 'Kumaon, Uttarakhand', 14998, 10499],
      ['Bali Pass Trek', 'Uttarkashi, Uttarakhand', 31212, 21849, [8, 7]],
      ['Sheshnag Lake Trek', 'Anantnag, Jammu & Kashmir', 12855, 8999, [3, 2]],
      ['Warwan Valley Trek', 'Kishtwar, Jammu & Kashmir', 27141, 18999, [9, 8]],
      ['Bodpathri Lake Trek', 'Kishtwar, Jammu & Kashmir', 24284, 16999],
      ['Nafran Valley Trek', 'Anantnag, Jammu & Kashmir', 19998, 13999, [7, 6]],
      ['Naranag Gangabal Trek', 'Ganderbal, Jammu & Kashmir', 21427, 14999, [4, 3]],
      ['Rohil Basmai Valley Trek', 'Anantnag, Jammu & Kashmir', 27141, 18999, [8, 7]],
      ['Thajiwas Glacier Trek', 'Ganderbal, Jammu & Kashmir', 11427, 7999, [3, 2]],
      ['Tulian Lake Trek', 'Anantnag, Jammu & Kashmir', 21427, 14999],
      ['Gangabal Lake Trek', 'Ganderbal, Jammu & Kashmir', 15712, 10999, [7, 6]],
      ['Sham Valley Trek', 'Leh, Ladakh', 34284, 23999, [4, 4]],
      ['Kang Yatse 2 Trek', 'Markha Valley Leh, Ladakh', 71427, 49999, [10, 9]],
      ['Rumtse to Tso Moriri Trek', 'Leh, Ladakh', 78570, 54999, [7, 6]],
      ['Nubra Valley Trek', 'Leh, Ladakh', 99998, 69999],
      ['Markha Valley Trek', 'Leh, Ladakh', 49998, 34999, [9, 8]],
      ['Digar La with Nubra And Pangong Tso Trek', 'Leh, Ladakh', 52855, 36999, [8, 7]],
      ['Kareri Lake Trek', 'Kangra, Himachal Pradesh', 7141, 4999, [3, 2]],
    ],
  },
  {
    category: 'Explore India', tag: 'Domestic Tours', days: 6, nights: 5,
    rows: [
      ['Meghalaya Tour Package from Bangalore', 'Meghalaya', 42855, 29999],
      ['Nepal Tour Package From Bengaluru', 'Kathmandu, Nepal', 82999, 57999],
      ['Manali Tour Package: 4 Days, 3 Nights', 'Manali', 9998, 6999, [5, 4]],
      ['Andaman Tour Package from Bangalore', 'Andaman', 84284, 58999],
      ['Gujarat Tour Package From Ahmedabad', 'Ahmedabad, Gujarat', 45712, 31999, [8, 7]],
      ['Shimla Tour Package From Bangalore', 'Manali, Shimla', 18570, 12999],
      ['Leh Ladakh Tour Package from Bangalore: 5 Days, 4 Nights', 'Leh, Ladakh', 27141, 18999, [5, 4]],
      ['Kashmir Tour Package from Bangalore', 'Srinagar', 21427, 14999],
    ],
  },
  {
    category: 'Night Camping', tag: 'Night Camping', days: 2, nights: 1,
    rows: [
      ['Kanva Dam Overnight Camping', 'Channapatna, Ramanagara', 2499, 1999],
      ['Kanva Dam Lakeside Camping', 'Kanva Dam, Bangalore', 2570, 1799],
      ['Kanva Dam Just Camp', 'Channapatna, Ramanagara', 1422, 1138, [0, 1]],
      ['Kanva Dam BYOT Camping', 'Channapatna, Bangalore', 712, 499],
      ['Makalidurga Trekking With Camping', 'Makalidurga Hill, Doddaballapur', 2299, 1899],
      ['Markonahalli Dam Lakeside Camping', 'Markonahalli Dam, Tumkur', 2141, 1499, [1, 1]],
      ['Makalidurga Trek With Overnight Camping', 'Makalidurga Hill, Doddaballapur', 2748, 2199],
      ['Markonahalli Dam Overnight Camping', 'Markonahalli Dam, Tumkur', 2427, 2699],
      ['Rajmachi Trek with Camping', 'Udhewadi, Maharashtra', 1855, 1299],
      ['Pawana Lakeside Camping', 'Pawana Dam, Pune', 1399, 1099],
      ['Ghangad Fort Trek with Pawna lake Camping', 'Ghangad Fort, Maharashtra', 3570, 2499],
      ['Korigad Fort Trek with Pawna lake Camping', 'Korigad Fort, Maharashtra', 3570, 2499],
      ['Vasota Fort Trek With Camping', 'Vasota Fort, Maharashtra', 2570, 1799],
      ['Salher Fort Trek with Camping', 'Satana Tehsil, Maharashtra', 2855, 1999],
      ['Harishchandragad Trek with Camping', 'Khireshwar, Maharashtra', 3284, 2299],
      ['Sandhan Valley Trek with Rappelling & Camping', 'Samrad, Maharashtra', 2784, 1949],
      ['Ratangad Fort Trek with Camping', 'Ratanwadi, Maharashtra', 3855, 2699],
    ],
  },
  {
    category: 'Rooms and Villa', tag: 'Rooms & Villa', days: 2, nights: 1,
    rows: [
      ['Makalidurga Trek With AC Deluxe Room Stay', 'Makalidurga Hill, Doddaballapur', 3748, 2899],
      ['Makalidurga Trek with AC Room Stay', 'Makalidurga Hill, Doddaballapur', 3311, 2649],
      ['Kanva Dam AC Deluxe Room Stay at Triquetra Resort', 'Kanva Dam, Bangalore', 3141, 2199],
      ['Sholay AC Room Stay with Water Activities', 'Ramanagara, Bangalore', 4570, 3199],
      ['Kanva Dam AC Room Stay at Triquetra Resort', 'Kanva Dam, Bangalore', 4141, 2899],
      ['Sholay AC Retreat Stay at Ramanagara', 'Ramanagara, Bangalore', 3570, 2499],
      ['Markonahalli Dam AC Room Stay', 'Markonahalli Dam, Tumkur', 4284, 2999],
      ['Farm Stay with Pool And Adventure Activities', 'Channapatna, Ramanagara', 3998, 2799],
      ['Markonahalli Dam Dormitory Stay', 'Markonahalli Dam, Tumkur', 3123, 2499],
      ['Mekedatu Room Stay with Adventure Activities', 'Kanakapur, Ramanagara', 2998, 2099],
      ['Mekedatu Overnight Room Stay with Adventures Activities', 'Kanakapur, Ramanagara', 3427, 2399],
      ['Luxury AC Retreat & Thrilling Water Activities', 'Kanva Dam, Ramanagara', 4141, 2899],
      ['Luxury Villa Retreat', 'Kanva Dam, Ramanagara', 3141, 2199],
      ['Gandhada Goodu Resort Room Stay', 'Kanakapura, Ramanagara', 4141, 2899],
      ['Gandhada Goodu Resort Dormitory Stay', 'Kanakapura, Ramanagara', 3570, 2499],
      ['Gandhada Goodu Resort Pool View Villa', 'Kanakapura, Ramanagara', 4141, 2899],
      ['Hillside Stay Near Nandi Hills', 'Nandi Hills, Chikkaballapura', 4284, 2999],
      ['Hillside Room Stay Near Nandi Hills', 'Nandi Hills, Chikkaballapura', 3570, 2499],
      ['Hilltop Room Stay Near Bandipur', 'Bandipur, Chamarajanagar', 3855, 2699],
      ['Mandagadde Resort AC Rooms Stay', 'Tirthahalli, Shimoga', 4855, 3399],
    ],
  },
  {
    category: 'Local Experiences', tag: 'Adventure Sports', days: 1, nights: 0,
    rows: [
      ['Rangarayara Doddi Lake Water Sports', 'Ramanagara', 285, 149],
      ['Horse Ride near Bangalore', 'Ramanagara', 799, 499],
      ['Nelligudde Kere (Wonder lake) Water Sports', 'Nalli Gudde Lake, Ramanagara', 285, 149],
      ['Avathi Lake Water Sports', 'Avati Lake, Bangalore', 499, 249],
      ['Amanikere Tumkur Water Sports', 'Amanikere, Tumakuru', 499, 249],
      ['Makalidurga Hill Water Sports', 'Gunjur Lake, Doddaballapur', 499, 249],
      ['Vatadahosahalli Lake Water Sports', 'Vatadahosahalli Lake, Gudibande, Chikkaballapur', 499, 349],
      ['Paragliding in Bangalore - Nandi Hills', 'Nandi Hills, Chikkaballapur', 7570, 5299],
      ['Markonahalli Dam Water Sports', 'Markonahalli Dam, Tumkur', 499, 249],
      ['Yagachi Dam Water Sports', 'Yagachi Dam, Hassan', 111, 89],
      ['River Rafting In Coorg', 'Nagarhole River, Coorg', 2998, 1499],
      ['Adventure Rappelling Near Bangalore', 'Ramanagara', 1070, 749],
      ['Manchanabele Dam Water Sports', 'Manchanabele Dam, Ramanagara', 499, 249],
      ['Mysore Lake Water Sports', 'Varuna Lake, Mysore', 499, 199],
      ['Bheemeshwari River Rafting', 'Kaveri River, Mandya', 2141, 1499],
      ['YG Gudde Dam Water Sports', 'YG Gudde Dam, Ramanagara', 299, 149],
      ['Bergman Triathlon', 'Bidadi, Bengaluru', 1399, 999, [2, 0]],
      ['Water Sports In Goa', 'Baga Beach, Goa', 2855, 1999],
      ['KRS Dam Water Sports', 'KRS Dam, Mysuru', 499, 349],
      ['Rock Climbing Near Bangalore', 'Ramanagara', 1427, 999],
    ],
  },
  {
    category: 'Cycling', tag: 'Cycling', days: 1, nights: 0,
    rows: [
      ['Ramanagara Cycling Trip With Water Activities', 'Ramanagara', 873, 699],
      ['Rasta Cafe Mid Night Cycling', 'Ramanagara', 873, 699, [0, 1]],
      ['Savandurga Cycling Trip With Water Activities', 'Magadi, Ramanagara', 1699, 1399],
      ['Bheemeshwari Off Road Cycling Trip', 'Malavalli, Mandya', 1699, 1399],
    ],
  },
  {
    category: 'Bike Trips', tag: 'Bike Trips', days: 1, nights: 0,
    rows: [['One Day Bike Trip From Bangalore', 'Himavad Gopalaswamy Hill', 2856, 1999]],
  },
  {
    category: 'Special Events', tag: 'Special Events', days: 2, nights: 1,
    rows: [
      ['Lakeside Camping New Year Eve', 'Kanva Dam, Bangalore', 2855, 1999],
      ['Gokarna New Year Eve Camping', 'Gokarna, Karnataka', 9570, 6999, [2, 2]],
      ['DJ Holi Celebration with Adventure Activities', 'Kanva Dam, Bangalore', 712, 499, [1, 1]],
      ['Valentines Day Special Lakeside Camping', 'Kanva Dam, Bangalore', 3570, 2499],
      ['Hillside New Year Event in Bangalore', 'Makalidurga, Bangalore', 4284, 2999],
    ],
  },
  {
    category: 'Photoshoot', tag: 'Photoshoot', days: 2, nights: 3,
    rows: [
      ['Pre Wedding Photoshoot in Honnavar', 'Honnavar Taluk, Uttara Kannada', 185713, 149999],
      ['Pre Wedding Photoshoot in Chikkamagaluru', 'Chikkamagaluru', 177141, 123999],
      ['Pre Wedding Photoshoot in Udupi', 'Udupi', 185713, 129999],
      ['Pre Wedding Photoshoot in Hampi', 'Hampi', 178570, 124999],
      ['Pre Wedding Photoshoot in Coorg', 'Coorg', 178570, 124999],
      ['Horse Riding Photoshoot', 'Ramanagara', 2855, 1999, [1, 0]],
    ],
  },
];

interface Place { slug: string; name: string; country: string; region?: string; test: RegExp }

/** First match on the location wins; anything unmatched is Karnataka. */
const PLACES: Place[] = [
  { slug: 'goa', name: 'Goa', country: 'India', region: 'West India', test: /\bgoa\b/i },
  { slug: 'nepal', name: 'Nepal', country: 'Nepal', test: /nepal/i },
  { slug: 'ladakh', name: 'Ladakh', country: 'India', region: 'North India', test: /ladakh|\bleh\b/i },
  { slug: 'jammu-and-kashmir', name: 'Jammu & Kashmir', country: 'India', region: 'North India', test: /jammu|kashmir|anantnag|kishtwar|ganderbal|srinagar/i },
  { slug: 'himachal-pradesh', name: 'Himachal Pradesh', country: 'India', region: 'North India', test: /himachal|manali|shimla|kangra/i },
  { slug: 'uttarakhand', name: 'Uttarakhand', country: 'India', region: 'North India', test: /uttarakhand|chamoli|kumaon|uttarkashi|dehradun|rishikesh/i },
  { slug: 'meghalaya', name: 'Meghalaya', country: 'India', region: 'North East India', test: /meghalaya/i },
  { slug: 'andaman-and-nicobar', name: 'Andaman & Nicobar Islands', country: 'India', region: 'Islands', test: /andaman/i },
  { slug: 'gujarat', name: 'Gujarat', country: 'India', region: 'West India', test: /gujarat|ahmedabad/i },
  { slug: 'maharashtra', name: 'Maharashtra', country: 'India', region: 'West India', test: /maharashtra|pune|lonavla|pawana|pawna/i },
  { slug: 'kerala', name: 'Kerala', country: 'India', region: 'South India', test: /kerala|munnar|wayanad|kannur|kasaragod|alleppey|alappuzha|cochin|kochi/i },
  { slug: 'tamil-nadu', name: 'Tamil Nadu', country: 'India', region: 'South India', test: /tamil|ooty|nilgiri|kodaikanal|dindigul|coimbatore|yercaud|salem|rameshwaram|kanyakumari|pondicherry|yelagiri|yellagiri|tirupathur|kotagiri/i },
  { slug: 'andhra-pradesh', name: 'Andhra Pradesh', country: 'India', region: 'South India', test: /kurnool|nandyal|kadapa/i },
  { slug: 'karnataka', name: 'Karnataka', country: 'India', region: 'South India', test: /(?:)/ },
];

const placeFor = (location: string): Place => PLACES.find((p) => p.test.test(location))!;

const slugify = (s: string) =>
  s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);

const titleKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Title -> location, to find a photo for rows imported earlier. */
const ROWS_BY_TITLE = new Map(BLOCKS.flatMap((b) => b.rows.map((r) => [titleKey(r[0]), r[1]] as const)));

function tagsFor(title: string, blockTag: string): string[] {
  const t = title.toLowerCase();
  const tags = [blockTag];
  if (/trek/.test(t)) tags.push('Trekking', 'Adventure');
  if (/camp/.test(t)) tags.push('Camping');
  if (/water|raft|kayak|scuba|surf|lake/.test(t)) tags.push('Water sports');
  if (/rappel|climb|paraglid|cycling|bike|rafting|scuba|surf|horse/.test(t)) tags.push('Adventure');
  if (/temple|tour package|hampi|theyyam|badami|mantralayam|srisailam|rameshwaram|melukote/.test(t)) tags.push('Cultural');
  if (/safari|sanctuary/.test(t)) tags.push('Wildlife');
  return [...new Set(tags)];
}

const durationHours = (days: number, nights: number) => (nights === 0 ? days * 10 : Math.max(days, 1) * 24);
const durationLabel = (days: number, nights: number) => (nights === 0 ? `${days}-day` : `${days}D/${nights}N`);

async function main(): Promise<void> {
  console.log(apply ? `APPLYING changes (${publish ? 'PUBLISHED' : 'DRAFT'}).` : 'Dry run: nothing will be written. Pass --apply to write.');
  const now = new Date();

  const existing = await prisma.experience.findMany({ where: { deletedAt: null }, select: { id: true, slug: true, title: true, tags: true, status: true } });
  const bySlug = new Map(existing.map((e) => [e.slug, e]));
  const slugs = new Set(existing.map((e) => e.slug));
  const titles = new Set(existing.map((e) => titleKey(e.title)));

  const destinations = new Map<string, string>(); // place slug -> destination id
  let sortOrder = await prisma.destination.count();
  async function destinationId(place: Place): Promise<string> {
    const cached = destinations.get(place.slug);
    if (cached !== undefined) return cached;
    let row =
      (await prisma.destination.findUnique({ where: { slug: place.slug } })) ??
      (await prisma.destination.findFirst({ where: { deletedAt: null, name: { equals: place.name, mode: 'insensitive' } } }));
    if (!row) {
      console.log(`+ destination ${place.name}`);
      if (!apply) {
        destinations.set(place.slug, '');
        return '';
      }
      row = await prisma.destination.create({
        data: {
          id: uuid7(), slug: place.slug, name: place.name, country: place.country, region: place.region ?? null,
          summary: `Experiences in ${place.name}.`, description: { text: `Experiences in ${place.name}.` },
          status: 'PUBLISHED', publishedAt: now, sortOrder: sortOrder++,
        },
      });
    }
    destinations.set(place.slug, row.id);
    return row.id;
  }

  /** Commons photo for a place name (first landscape JPEG that is not a map, flag or logo); null when none or offline. */
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const SKIP = /map|flag|logo|coat of arms|locator|diagram|plan|chart|poster|stamp|portrait|interior|office|delivery|bus|train|station/i;
  const found = new Map<string, string | null>(); // search text -> media id
  async function commonsPhoto(query: string, alt: string): Promise<string | null> {
    if (found.has(query)) return found.get(query)!;
    let mediaId: string | null = null;
    try {
      const api = `https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${encodeURIComponent(`${query} filetype:bitmap`)}&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1920`;
      const headers = { 'User-Agent': 'AnytymflyDev/1.0 (local seed script)' };
      let res = await fetch(api, { headers });
      for (let wait = 5000; res.status === 429 && wait <= 40_000; wait *= 2) {
        await sleep(wait);
        res = await fetch(api, { headers });
      }
      await sleep(1200);
      if (res.ok) {
        const data = (await res.json()) as { query?: { pages?: Record<string, { index: number; title: string; imageinfo?: Array<{ thumburl: string; width: number; height: number; mime: string }> }> } };
        const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => a.index - b.index);
        for (const pg of pages) {
          const i = pg.imageinfo?.[0];
          if (!i || i.mime !== 'image/jpeg' || SKIP.test(pg.title) || i.width < 1600) continue;
          const ratio = i.width / i.height;
          if (ratio < 1.2 || ratio > 2.2) continue;
          const url = i.thumburl.replace(/\?.*$/, '');
          const existing = await prisma.media.findUnique({ where: { key: url } });
          mediaId = existing?.id ?? uuid7();
          if (!existing) {
            const widths = [500, 960, 1280, 1920].map((w) => { const u = url.replace(/\/\d+px-/, `/${w}px-`); return { width: w, webp: u, avif: u }; });
            await prisma.media.create({
              data: { id: mediaId, key: url, mime: 'image/jpeg', alt, status: 'READY', bucket: 'public', scanStatus: 'CLEAN', purpose: 'CATALOGUE', ownerType: 'STAFF', originalName: pg.title.replace(/^File:/, ''), variants: { widths } },
            });
          }
          break;
        }
      }
    } catch (e) {
      console.log(`  (photo search failed for "${query}": ${(e as Error).message})`);
    }
    found.set(query, mediaId);
    return mediaId;
  }

  /** An experience's photo: Commons photo of its first location, else its destination's cover (hero, gallery, places). */
  const covers = new Map<string, string | null>(); // destination id -> media id
  async function destinationCover(destId: string, place: Place): Promise<string | null> {
    if (covers.has(destId)) return covers.get(destId)!;
    const d = destId ? await prisma.destination.findUnique({ where: { id: destId }, select: { heroMediaId: true, gallery: true, highlights: true } }) : null;
    const first = (list: unknown) => (Array.isArray(list) ? (list as Array<{ mediaId?: string }>).find((x) => x?.mediaId)?.mediaId : undefined);
    const cover = d?.heroMediaId ?? first(d?.gallery) ?? first(d?.highlights) ?? (apply ? await commonsPhoto(`${place.name} landscape`, place.name) : null);
    covers.set(destId, cover);
    if (cover && d && !d.heroMediaId && apply) await prisma.destination.update({ where: { id: destId }, data: { heroMediaId: cover } });
    return cover;
  }
  async function photoFor(title: string, location: string, destId: string, place: Place): Promise<string | null> {
    if (!apply || !wikimediaPhotos) return null;
    const spot = location.split(',')[0]!.trim();
    const own = await commonsPhoto(`${spot} ${place.name}`, `${title}, ${location}`);
    return own ?? (await destinationCover(destId, place));
  }

  // Experiences imported earlier without a photo get one too.
  for (const e of wikimediaPhotos ? await prisma.experience.findMany({ where: { deletedAt: null, heroMediaId: null }, select: { id: true, slug: true, title: true, destinationId: true, destination: { select: { slug: true, name: true } } } }) : []) {
    const place = PLACES.find((x) => x.slug === e.destination.slug) ?? placeFor(e.destination.name);
    const spot = ROWS_BY_TITLE.get(titleKey(e.title));
    const cover = apply ? await photoFor(e.title, spot ?? e.destination.name, e.destinationId, place) : null;
    console.log(`~ ${e.slug}: heroMediaId`);
    if (apply && cover) await prisma.experience.update({ where: { id: e.id }, data: { heroMediaId: cover } });
  }

  let created = 0;
  let skipped = 0;
  for (const block of BLOCKS) {
    for (const [title, location, mrp, sell, dn] of block.rows) {
      const [days, nights] = dn ?? [block.days, block.nights];
      let slug = slugify(title);
      if (slugs.has(slug) || titles.has(titleKey(title))) {
        skipped++;
        // Rows imported earlier (or by hand) still get their category tile tag; tags are only ever added.
        const row = bySlug.get(slug);
        if (row) {
          const data: { tags?: string[]; status?: 'PUBLISHED'; publishedAt?: Date } = {};
          if (!row.tags.some((t) => titleKey(t) === titleKey(block.tag))) data.tags = [...row.tags, block.tag];
          if (publish && row.status === 'DRAFT') Object.assign(data, { status: 'PUBLISHED', publishedAt: now });
          if (Object.keys(data).length) {
            console.log(`~ ${slug}: ${Object.keys(data).join(', ')}`);
            if (apply) await prisma.experience.update({ where: { id: row.id }, data });
          }
        }
        continue;
      }
      for (let n = 2; slugs.has(slug); n++) slug = `${slugify(title)}-${n}`;
      slugs.add(slug);
      titles.add(titleKey(title));

      const place = placeFor(location);
      const summary = `${title} (${durationLabel(days, nights)}) in ${location}.`;
      console.log(`+ ${block.category.padEnd(18)} ${title}  [${place.name}]  ${sell}${mrp > sell ? ` (was ${mrp})` : ''}`);
      created++;
      const destId = await destinationId(place);
      if (!apply) continue;
      await prisma.experience.create({
        data: {
          id: uuid7(), slug, title, summary, description: { text: summary }, destinationId: destId,
          durationHours: durationHours(days, nights), basePricePaise: sell * 100, originalPricePaise: mrp > sell ? mrp * 100 : null,
          heroMediaId: await photoFor(title, location, destId, place),
          tags: tagsFor(title, block.tag), status: publish ? 'PUBLISHED' : 'DRAFT', publishedAt: publish ? now : null,
        },
      });
    }
  }
  console.log(`${apply ? 'Created' : 'Would create'} ${created} experiences; ${skipped} already existed.`);
}

main()
  .catch((e: Error) => {
    console.error(`Failed: ${e.message}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
