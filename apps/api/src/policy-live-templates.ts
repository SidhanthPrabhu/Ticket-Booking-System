export interface LiveVenueRecord {
  id: string;
  name: string;
  address_line1: string;
  city: string;
  venue_type: 'AUDITORIUM' | 'CINEMA' | 'CLUB' | 'OPEN_AIR' | string;
}

export interface LiveEventRecord {
  id: string;
  title: string;
  category: 'MOVIE' | 'CONCERT' | 'STAND_UP' | string;
  language: string;
  description: string;
}

function sanitizeText(value: string, maxLen = 420): string {
  const cleaned = value
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001f\u200b-\u200f]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

export function renderVenueTypePolicy(venue: LiveVenueRecord): string {
  const name = sanitizeText(venue.name, 120);
  const address = sanitizeText(venue.address_line1, 140);
  const city = sanitizeText(venue.city, 80);
  const type = (venue.venue_type || 'AUDITORIUM').toUpperCase();

  if (type === 'CINEMA') {
    return `# ${name} — Venue Policies

## Bags and Strollers
Small handbags and compact daypacks that fit completely under a cinema seat are permitted inside ${name} (${city}). Oversized luggage, travel backpacks, and strollers cannot be taken into screening aisles due to fire-exit clearance rules; lobby stroller parking is available at guest services.

## Age Ratings and Certification
Screenings at ${name} strictly enforce CBFC and event age certifications. For A-rated or 18+ screenings, every attendee must present a valid government photo ID at the auditorium door; minors are not admitted even when accompanied by a parent or guardian.

## Accessibility, Captions and Assistive Listening
${name} provides step-free cinema entry, dedicated wheelchair bays with adjacent companion seating, and assistive-listening headsets upon request at the guest services desk. Arrive 20 minutes before showtime if you need staff escort to accessible seating.

## Re-Entry Policy
${name} enforces a strict no re-entry policy once a ticket has been scanned into the screening wing. Guests stepping out to lobby restrooms remain inside the ticketed zone, but exiting past the main foyer doors voids admission for that screening.

## Outside Food and Concessions
Outside hot meals, strong-smelling food, and outside beverages are not permitted inside ${name} auditoriums. Sealed bottled water and doctor-prescribed dietary items are allowed, and the foyer concession counter serves refreshments.

## Parking and Arrival
${name} is located at ${address}, ${city}. Paid mall or complex parking is available on-site with box-office validation where applicable, alongside designated ride-share drop-off lanes at the main entrance.

## Late Seating and Recording Ban
Auditorium doors open 20 minutes before showtime and close 15 minutes after the main feature starts. All photography, filming, audio recording, and phone-screen usage during the projection are strictly prohibited under anti-piracy rules.
`;
  }

  if (type === 'CLUB') {
    return `# ${name} — Venue Policies

## Bags and Belongings
Because ${name} (${city}) is an intimate club with tightly spaced seating, only small purses and sling bags that fit on your lap or under your chair are permitted inside. Backpacks, laptop bags, and shopping totes must be checked at reception before entering.

## Age Restriction and ID Check
${name} is an 18+ evening club venue due to mature live material. Every guest must show a valid government photo ID at check-in; guests under 18 are not admitted even with an adult guardian.

## Step-Free Access and Seating
${name} at ${address}, ${city} provides step-free access and reserved aisle wheelchair spaces with companion chairs. Notify the door host on arrival for priority seating before general doors open.

## Re-Entry and Hand Stamps
Guests may step outside between sets and re-enter ${name} with a valid UV hand stamp from the door host. Re-entry during a live set is paused at the curtain until a natural break to avoid stage distraction.

## Outside Food and Club Refreshments
Outside food and beverages are not permitted inside ${name}. The club bar serves beverages and light snacks prior to the headliner; check the event listing for any cover or minimum rules.

## Doors Open, Etiquette and Recording Ban
Club doors open 30 minutes before showtime. Heckling performers, talking loudly, or recording audio or video on phones is strictly prohibited inside ${name} to protect unreleased live material.
`;
  }

  if (type === 'OPEN_AIR') {
    return `# ${name} — Open-Air Venue Policies

## Bags, Security and Prohibited Items
Small bags and clear totes up to 30 x 25 x 15 cm are permitted inside ${name} (${city}) after gate security screening. Large backpacks, umbrellas with pointed tips, glass containers, drones, professional camera rigs, and outside alcohol are prohibited.

## Weather and Outdoor Conditions
Events at ${name} (${address}, ${city}) run rain or shine unless severe lightning or safety advisories require a pause. Compact rain ponchos are recommended over umbrellas so sightlines remain clear for other guests.

## Accessibility and Viewing Platforms
${name} provides step-free ground pathways, accessible restrooms, and an elevated accessible viewing platform with companion seating. Contact gate staff on arrival for priority entry and mobility assistance.

## Re-Entry and Wristbands
Same-evening re-entry at ${name} requires a scanned exit pass and an intact official wristband issued at the main gate. Removing or tampering with a wristband voids re-entry.

## Hydration, Food and Medical Aid
Empty reusable plastic or metal water bottles up to 750 ml may be brought into ${name} for free refill at concourse hydration stations. Outside food and alcohol are not permitted, except medical nutrition and infant formula. First-aid tents operate from gates open until venue clear.

## Parking, Shuttles and Arrival
Gates at ${name} open 60 minutes before the scheduled start time. Paid ground parking is limited; using metro, event shuttles, or designated ride-share drop-off zones along ${address} is strongly recommended.
`;
  }

  return `# ${name} — Venue Policies

## Bags and Cloakroom
Small personal bags and totes up to 30 x 25 x 15 cm are permitted inside ${name} (${city}) after visual security screening. Large backpacks, suitcases, helmets, and bulky camera bags must be checked at the foyer cloakroom.

## Age Restrictions and Identification
Unless an event specifies a higher age rating, ${name} admits guests aged 6 and above; children under 14 must be accompanied by an adult aged 18 or older. Valid government photo ID is required for age-restricted zones.

## Wheelchair Accessibility and Companion Seating
${name} (${address}, ${city}) offers step-free access, dedicated wheelchair seating with adjacent companion seats, and accessible restrooms on the main concourse. Arrive 20 minutes early for floor-staff assistance.

## Re-Entry Policy
Same-evening re-entry at ${name} is permitted only with a scanned exit pass and matching UV wrist stamp issued at the gate. Leaving without an exit scan forfeits re-entry.

## Outside Food and Beverages
Outside food, glass bottles, cans, and alcoholic beverages are not permitted inside ${name}. Empty reusable water bottles up to 750 ml may be filled at concourse water stations; medical nutrition and infant formula are exempt.

## Parking, Doors and Late Seating
Foyer doors at ${name} open 45 minutes before showtime and auditorium doors open 30 minutes prior. Latecomers are held in the vestibule until a designated pause; on-site or nearby paid parking and ride-share drop-off are available along ${address}.

## Photography and Recording
Personal non-flash smartphone photos are allowed unless an event announces a phone-free policy. Professional DSLR cameras with detachable lenses, tripods, and continuous video or audio recording are prohibited without press accreditation.
`;
}

export function renderEventCategoryPolicy(event: LiveEventRecord): string {
  const title = sanitizeText(event.title, 140);
  const language = sanitizeText(event.language || 'English', 40);
  const description = sanitizeText(event.description || 'Live scheduled event on TicketFlow.', 380);
  const category = (event.category || 'CONCERT').toUpperCase();

  if (category === 'MOVIE') {
    return `# ${title} — Screening Policies

## Screening Overview and Language
${title} is a TicketFlow cinema screening presented in ${language}. ${description}

## Late Seating and Auditorium Silence
Present your TicketFlow booking confirmation at the cinema desk starting 20 minutes before showtime. Doors close 15 minutes after the feature begins so dark-room viewing is undisturbed, and phones must remain silenced throughout the screening.

## Recording Ban and Technical Reschedule
Photography, video filming, and audio recording of the screen are strictly prohibited. If a projection fault cannot be resolved within 20 minutes, the organizer will issue a replacement screening pass for an alternate date; demo checkouts are simulated with no real-money charges.
`;
  }

  if (category === 'STAND_UP') {
    return `# ${title} — Stand-Up Show Policies

## Show Overview and Admission
${title} is a live ${language} stand-up comedy performance. ${description}

## Age Policy and Late Arrival Seating
Stand-up comedy shows typically enforce 18+ admission with valid government photo ID checked at the door. Reserved front-row seats are held until 10 minutes after the opening set begins, after which empty seats may be reassigned to keep the room balanced.

## Phone-Free Recording and Lineup Policy
To protect unreleased comedy material, audience filming, audio recording, and flash photography are strictly prohibited during ${title}. Individual opener substitutions do not cancel the event as long as the main showcase proceeds.
`;
  }

  return `# ${title} — Concert Policies

## Event Overview and Standing Safety
${title} is a live ${language} concert experience. ${description} On standing floors, crowd surfing, moshing, and sitting on shoulders are prohibited for guest safety; complimentary earplugs are available near the sound desk.

## Lighting, Sound and Check-In
Live concerts like ${title} may use dynamic strobe lighting, theatrical haze, and high-decibel amplification. Present your authenticated TicketFlow booking record at the gate for entry; commercial resale above face value and self-service name transfers are not supported.

## Reschedule and Postponement Terms
If ${title} is postponed or rescheduled by the organizer due to artist illness, weather, or technical force majeure, confirmed bookings remain valid for the new date. Because TicketFlow demo checkouts are simulated with no real money charged, commercial refund processing is outside demo scope.
`;
}
