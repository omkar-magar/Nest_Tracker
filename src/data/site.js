export const brand = {
  name: 'Nest Tracker',
  tagline: 'Live Better, Live Together.',
  phone: '0000000000',
  address: 'Near Hirai Sitai Mandir, Parkhe Vasti, Hinjewadi Phase 1, Pune 411057',
  mapQuery: 'Hirai Sitai Mandir Parkhe Vasti Hinjewadi Phase 1 Pune',
  // Add real links like { label: 'Instagram', href: 'https://...' }. The footer hides this block while it is empty.
  social: [],
}

// Files go in public/images/hero/
export const heroImages = [
  '/images/hero/hero-1.jpg',
  '/images/hero/hero-2.jpg',
  '/images/hero/hero-3.jpg',
]

// image: photo of the real facility (public/images/...). Leave it out for a facility without a photo yet.
// 360 photo (optional): public/images/360/<title in lower case, dashes for spaces>.jpg, e.g. gaming-zone.jpg, chill-cafe-area.jpg.
export const amenities = [
  { icon: '🛏️', title: 'AC & Non-AC rooms', text: 'Pick the room that suits your budget. Both are furnished and cleaned regularly.', image: '/images/rooms/pg-101.webp' },
  { icon: '🎮', title: 'Gaming zone', text: 'A common gaming area to unwind with your housemates.', image: '/images/hero/gaming.webp' },
  { icon: '🏋️', title: 'Gym', text: 'An in-house gym in the common area. No separate membership.', image: '/images/hero/gym.webp' },
  { icon: '🏓', title: 'Pickleball court', text: 'Play a game after work without leaving the building.', image: '/images/hero/pickleball.webp' },
  { icon: '☕', title: 'Chill café area', text: 'A relaxed corner for coffee, work calls and conversation.', image: '/images/hero/cafe.webp' },
  { icon: '💂', title: 'Security guard', text: 'Guard on duty so you and your belongings stay safe.' },
  { icon: '🍳', title: 'Self-cooking kitchen', text: 'Cook your own meals with induction stoves, a microwave and a fridge, plus 24x7 RO water.' },
  { icon: '📶', title: 'High-speed Wi-Fi', text: 'Included in your rent, for work calls and streaming.' },
  { icon: '🧺', title: 'Laundry station', text: 'Wash your clothes without leaving the building.' },
  { icon: '📹', title: 'CCTV & biometric entry', text: 'Monitored common areas and controlled entry to the building.' },
]

// "Why choose us" cards on the home page.
export const highlights = [
  { icon: '🤝', title: 'Zero brokerage', text: 'Deal directly with the owner. No broker and no brokerage fee.' },
  { icon: '🍳', title: 'Self-cooking kitchen', text: 'Induction, microwave and fridge, so you are not tied to mess food.' },
  { icon: '📶', title: 'Wi-Fi and housekeeping', text: 'Both come with your monthly rent, along with power backup.' },
  { icon: '🏓', title: 'Gym and pickleball', text: 'Stay active with a gym, a pickleball court and a gaming lounge.' },
]

// Options in the "Schedule a visit" form on the home page.
export const visitTypes = ['In-person guided visit', 'Virtual video tour']
export const visitSlots = ['10:00 AM – 12:00 PM', '12:00 PM – 2:00 PM', '2:00 PM – 4:00 PM', '4:00 PM – 6:00 PM', '6:00 PM – 8:00 PM']

// Image for each category: public/images/categories/<id>.jpg
export const categories = [
  { id: 'monthly-pg', name: 'Monthly PG', tag: 'From ₹6,500 / month' },
  { id: 'daily-pg', name: 'Daily PG', tag: 'From ₹700 / night' },
  { id: 'flat-1bhk', name: '1BHK Flat', tag: 'Furnished or empty' },
  { id: 'lodge', name: 'Lodge Rooms', tag: 'From ₹1,200 / night' },
  { id: 'airbnb', name: 'Airbnb-style Stay', tag: 'From ₹2,500 / night' },
]

// Real photos of the PG, shown as a gallery on the home and Rooms pages. Files go in public/images/gallery/.
export const gallery = [
  { src: '/images/gallery/twin-room.webp', caption: 'Twin-sharing room', alt: 'Twin-sharing room with two beds, a study desk and blackout curtains' },
  { src: '/images/gallery/single-room.webp', caption: 'Single room', alt: 'Single room with a bed, study desk, chair and bean bag' },
  { src: '/images/gallery/room-wardrobe.webp', caption: 'Room with wardrobe', alt: 'Room with two beds and a tall wooden wardrobe' },
  { src: '/images/gallery/bathroom.webp', caption: 'Bathroom', alt: 'Tiled bathroom with a geyser, western toilet and wash basin' },
  { src: '/images/gallery/balcony-lounge.webp', caption: 'Balcony lounge', alt: 'Balcony with green turf and bean bags, city lights in the evening' },
  { src: '/images/gallery/balcony-day.webp', caption: 'Balcony view', alt: 'Turf-covered balcony with a view over Hinjewadi by day' },
  { src: '/images/gallery/kitchen.webp', caption: 'Kitchen counter', alt: 'Kitchen with a granite counter, sink and RO water purifier' },
  { src: '/images/gallery/entrance.webp', caption: 'Room entrance', alt: 'Corridor with room doors, doormats and a potted plant' },
]

// Room photo: public/images/rooms/<id>.webp (real photos; a room that is not in this list can point
// image_url at any of them in the Properties screen)   360 photo: public/images/360/<id>.jpg
// With Supabase connected, rooms come from the database (supabase/seed.sql is the seed copy of this list).
// This list is only the fallback when Supabase is not configured.
// wing: 'A' or 'B' (the building the room is in; demo split, set the real one).
// rentBasis: 'bed' = price per bed, 'room' = price for the whole room.   billing: 'month' | 'night'.
// Prices and deposits below are demo values. Replace with the client's real prices.
export const rooms = [
  { id: 'pg-101', wing: 'A', category: 'monthly-pg', no: '101', floor: 1, type: 'AC', beds: 2, rentBasis: 'bed', billing: 'month', price: 7500, deposit: 7500, features: ['AC', 'Furnished'] },
  { id: 'pg-102', wing: 'A', category: 'monthly-pg', no: '102', floor: 1, type: 'Non-AC', beds: 3, rentBasis: 'bed', billing: 'month', price: 6500, deposit: 6500, features: ['Furnished'] },
  { id: 'dpg-201', wing: 'A', category: 'daily-pg', no: '201', floor: 2, type: 'AC', beds: 2, rentBasis: 'bed', billing: 'night', price: 800, deposit: 0, features: ['AC', 'Furnished'] },
  { id: 'flat-301', wing: 'B', category: 'flat-1bhk', no: '301', floor: 3, type: 'AC', beds: 2, rentBasis: 'room', billing: 'month', price: 18000, deposit: 18000, features: ['AC', 'Furnished'] },
  { id: 'lodge-401', wing: 'B', category: 'lodge', no: '401', floor: 4, type: 'AC', beds: 2, rentBasis: 'room', billing: 'night', price: 1500, deposit: 0, features: ['AC'] },
  { id: 'stay-501', wing: 'B', category: 'airbnb', no: '501', floor: 5, type: 'AC', beds: 4, rentBasis: 'room', billing: 'night', price: 3200, deposit: 0, features: ['AC', 'Furnished'] },
]

// Common questions. The answers describe how this site works. Check the policy ones (cancellation,
// deposits, check-in) with the owner and edit the wording here.
export const faqs = [
  { group: 'Booking', q: 'How do I book a bed or room?', a: 'Create a customer account, open Rooms, pick a room with free beds and choose your dates. Your beds are held for 30 minutes while you pay the first bills from your dashboard.' },
  { group: 'Booking', q: 'What if I do not pay within the hold time?', a: 'The hold is released and the beds go back on sale. You can book again at any time.' },
  { group: 'Booking', q: 'Is there a minimum stay on monthly rooms?', a: 'Yes. Monthly stays have a 3-month lock-in and need 30 days\' notice before you leave. Shorter terms may be possible for corporate projects, so call us to ask.' },
  { group: 'Booking', q: 'What documents do I need to move in?', a: 'A government photo ID (Aadhaar, passport or Voter ID), permanent address proof, a recent passport-size photo, an employee ID or offer letter (or college ID for students), and an emergency contact.' },
  { group: 'Payments', q: 'What does the monthly rent include?', a: 'Your furnished room or flat, high-speed Wi-Fi, housekeeping, gym and gaming zone access, power backup for essentials and lifts, and 24x7 purified water. Meals are not provided, but you can cook in the kitchen.' },
  { group: 'Payments', q: 'How do I pay?', a: 'Bills appear in your dashboard with a due date. Pay each one online from there. Your payment history and outstanding balance are always visible.' },
  { group: 'Payments', q: 'When is rent due?', a: 'For monthly stays, the next month\'s bill is created as soon as the current one is paid. Overdue bills are marked in your dashboard.' },
  { group: 'Security deposits', q: 'Is there a security deposit?', a: 'Monthly rooms carry a security deposit, shown on each room before you book. Nightly stays do not need one.' },
  { group: 'Security deposits', q: 'How do I get my deposit back?', a: 'It is refunded at checkout if you have completed the lock-in, given 30 days\' notice, cleared all dues and caused no damage. Refunds are processed within 7 bank working days.' },
  { group: 'House rules', q: 'Can friends or family visit?', a: 'Yes. Visitors can use the ground floor lounge and reception from 9:00 AM to 8:00 PM. Overnight guests are not allowed in sharing rooms.' },
  { group: 'Accommodation', q: 'What is the difference between bed-wise and whole-room stays?', a: 'PG rooms are rented per bed and shared. Flats, lodge rooms and the Airbnb-style stay are rented as a whole room, so one booking takes every bed.' },
  { group: 'Amenities', q: 'What facilities can residents use?', a: 'A gym, gaming zone, pickleball court, café area, self-cooking kitchen and laundry station, with CCTV and a security guard on duty. See the Amenities page for details.' },
  { group: 'Check-in and check-out', q: 'How do I choose my check-in and check-out dates?', a: 'You pick them while booking. Nightly stays need both dates. For early or late arrival, call us.' },
  { group: 'Cancellation', q: 'Can I cancel a booking?', a: 'You can cancel an unpaid hold yourself from your dashboard. For a paid stay, contact the PG office and we will help you.' },
]

// Places shown on the map in the hero (one per icon, 6 max).
// icon: metro | work | home | cart | mall | food (each has its own spot on the map).
// km: approximate distance range.  featured: shown first.  image: optional photo for the info card
// (put the file in public/images/nearby/).  label: how the name wraps on the map (one entry per line).
export const nearby = [
  { name: 'D-Mart, Hinjewadi', icon: 'cart', km: '1–2', note: 'Groceries and daily needs.', image: '/images/nearby/dmart-xion.jpg', featured: true },
  { name: 'Xion Mall', icon: 'mall', km: '1.5–2.5', note: 'Shopping, multiplex and food court.', image: '/images/nearby/xion.jpg' },
  { name: 'Blue Ridge Township', label: ['Blue Ridge', 'Township'], icon: 'home', km: '4–6', note: 'Large township with offices and homes.', image: '/images/nearby/blue-ridge.jpg' },
  { name: 'Rajiv Gandhi Infotech Park', label: ['Rajiv Gandhi', 'Infotech Park'], icon: 'work', km: '4–6', note: 'Short commute to the IT parks.', image: '/images/nearby/infotech.jpg' },
  { name: 'Balewadi High Street', label: ['Balewadi', 'High Street'], icon: 'food', km: '7–9', note: 'Popular for cafés, food and nightlife.', image: '/images/nearby/balewadi.jpg' },
  { name: 'Hinjawadi Phase 1 Metro Station', label: ['Hinjawadi Phase 1', 'Metro Station'], icon: 'metro', km: '4–6', note: 'Quick hop to the rest of Pune.', image: '/images/nearby/metro.jpg' },
]
