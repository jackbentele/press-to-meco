// The venues: where each boat races. Every class gets its own water: the coast on the horizon,
// the colours of its sea and sky, and the character of its breeze. A venue is data; main.js builds
// the race from it, and the start screen names it on the boat's card.
//
//   bay        The original: a generic bay with a lighthouse headland, islands on both flanks and
//              an oscillating breeze with puffs. No class races here now; it is the fallback, and
//              ?venue=bay sails any boat in it.
//   nantucket  Nantucket Sound, off the island's harbour mouth, where the Figawi race from
//              Hyannis finishes every Memorial Day weekend. Wave races here (the J/24 is a New
//              England boat). The town, its white steeple and gold-domed clock tower and the
//              Brant Point light lie upwind; the long dune spit to Great Point and its light lie
//              to the right; a faint far shore to the left; and a fog bank sits out on the open
//              Sound. The breeze is the afternoon southwesterly sea breeze: steadier than the bay's,
//              and it builds and veers right as the race goes on, so the right side pays late.
//   galveston  Upper Galveston Bay, just outside the Clear Lake channel, where the Clear Lake
//              yacht clubs race out on the bay. The Bayliner races here. Upwind across
//              the bay lie Texas City's refinery and dike with Galveston faint beyond; to the
//              right, the Kemah boardwalk (Ferris wheel, wooden coaster, drop tower), the channel
//              and its high bridge, and the Seabrook marinas; downwind, the port cranes at
//              Bayport, the Fred Hartman bridge and the San Jacinto Monument. The east side is
//              open bay, with a container ship coming up the Houston Ship Channel. The breeze is
//              the summer south-easterly off the Gulf: hot and hazy, with long slow swings in
//              direction and few puffs, over a short steep chop.
//   sf         San Francisco Bay's Cityfront course, off the Marina. Gold Fever races here (the
//              Santana 22 is a California boat). The Golden Gate Bridge stands up to the right
//              with fog pouring in behind it, the Palace of Fine Arts and the Presidio to its
//              left and the Marina waterfront up to the left; Sausalito, Mount Tam and Angel
//              Island to the right; Alcatraz and the Bay Bridge downwind either side, the city
//              (Coit Tower, the Transamerica Pyramid) behind the Bay Bridge. The summer westerly through the Gate: puffy, and it builds hard as
//              the race goes on. Container ships head out under the bridge.
//   auckland   The Hauraki Gulf off Auckland, where the America's Cup was sailed in 2000 and 2003.
//              The Cup boat races here. The city and the Sky Tower, North Head and the Harbour
//              Bridge lie upwind; Rangitoto's long, even cone to the right; Waiheke, the Gulf
//              islands and the far Coromandel ranges to the left; the open Gulf downwind. A shifty
//              southwesterly off the land, with big, quick shifts and gusts, in clear bright light.
//
// Fields:
//   twd        where the breeze blows from (compass deg); ?twd= overrides it.
//   wind       extra createWind options (src/sim/wind.js): shifts, puffs, trend, tune.
//   horizon    painted strips (assets/horizon/<file>.png, sized in horizon.json) on arcs around
//              the camera. spans maps the painting's width (u, 0..1) to compass degrees from
//              straight upwind (+ is to the right looking upwind), piecewise linear, so a strip
//              can keep its buildings near their painted shape and stretch only the land between;
//              a strip may use only part of a painting. deg is how high the top of the painting
//              stands seen from the course, radius its distance (m), haze how far it fades
//              toward the horizon colour (0..1), and fade how many degrees its ends soften over
//              (one number, or [left, right]).
//   palette    overrides for style/palette.json roles: this water's sea and sky.
//   fog        the far water's haze, near and far (m).
//   bank       a fog bank lying on the horizon: az (deg from upwind), width (deg), height (deg),
//              and optionally its color.
//   sea        scales the waves' length and steepness (render/waves.js), or absent for open water.
//   ship       a ship steaming past the course (scenery.js createShip), or absent: its kind
//              (ferry, freighter), a point on its line (ahead: m upwind of the start line's
//              middle; abeam: m to the right of that, negative left), its heading (deg clockwise
//              from straight upwind), speed (m/s), the run's half-length (m), and where along
//              the run it is at t = 0.

export const VENUES = {
  bay: {
    id: 'bay', name: 'The Bay', place: '',
    note: 'An oscillating breeze, with puffs and lulls rolling down the course.',
    twd: 0,
    wind: {},
    // The original strips, as horizon.js used to lay them: one uniform stretch each.
    horizon: [
      { file: 'horizon_bay', spans: [[0, -50], [1, 50]], radius: 7600, squash: 0.4 },
      { file: 'horizon_islands', spans: [[0, 64], [1, 124]], radius: 6900, squash: 0.55 },
      { file: 'horizon_islands', spans: [[1, -128], [0, -68]], radius: 7200, squash: 0.5 },
    ],
    palette: {},
    fog: { near: 500, far: 7000 },
    bank: null,
    ship: null,
  },

  nantucket: {
    id: 'nantucket', name: 'Nantucket Sound', place: 'Cape Cod & the Islands',
    note: 'A steady southwest sea breeze that builds and veers right as the race goes on, so the right side pays late. The island ferry runs past the course.',
    twd: 225,
    wind: { shifts: 0.6, puffs: 0.8, trend: { tws: 0.15, twd: 8, over: 900 } },
    horizon: [
      // The town (steeple, clock tower and harbour light in u 0.14–0.42) a little left of upwind,
      // its dunes and cottages running on toward the wind.
      { file: 'cape_town', spans: [[0, -50], [0.14, -44], [0.42, -34], [1, -6]], deg: 3.2, radius: 7000, haze: 0.12 },
      // The spit to Great Point: its light (u 0.075–0.125) nearest the wind, dunes trailing right.
      { file: 'cape_spit', spans: [[0, 5], [0.075, 8.5], [0.125, 10.1], [1, 60]], deg: 2.2, radius: 7400, haze: 0.18 },
      // The far shore on the left flank, faint.
      { file: 'cape_far', spans: [[0, -140], [1, -84]], deg: 1.1, radius: 8000, haze: 0.22 },
    ],
    // A cooler, clearer New England summer than the bay's warm afternoon, over greener, sandier water.
    palette: {
      sky_horizon: '#f6e6c0', sky_high: '#efdcb2', sky_mid: '#cdd5c9', sky_zenith: '#a6c2cb',
      sea_mid: '#04688a', sea_light: '#1f8193', sea_glint: '#56a0a8', sea_haze: '#7db3c0',
    },
    fog: { near: 450, far: 6400 },
    bank: { az: 140, width: 95, height: 1.5 },
    // The island ferry, steaming across in front of the town about a kilometre beyond the
    // windward mark; it passes straight upwind about six minutes in.
    ship: { kind: 'ferry', ahead: 1500, heading: 90, speed: 7.5, span: 6000, start: -2600 },
  },

  galveston: {
    id: 'galveston', name: 'Galveston Bay', place: 'Clear Lake & Kemah, Texas',
    note: 'A hot, hazy southeasterly off the Gulf that swings slowly back and forth, with few puffs, so tack on the headers and stay in phase. The shallow bay kicks up a short, steep chop, and ships come up the Houston Ship Channel.',
    twd: 150,
    // Long, slow oscillations (about eight minutes apart in 12 knots, against five on the bay),
    // a little wider, and half the puffs.
    wind: { shifts: 1.1, puffs: 0.45, tune: { shiftLen: 2400 } },
    horizon: [
      // Galveston faint on the left (u 0–0.29), seen over the bow on starboard tack; the marsh and
      // the dike; Texas City's refinery (u 0.6–0.97) just right of upwind.
      { file: 'galv_south', spans: [[0, -50], [0.29, -38], [0.6, -6], [0.97, 8.5], [1, 11.5]], deg: 2.4, radius: 7800, haze: 0.2 },
      // San Leon's stilt houses, the Kemah boardwalk and the bridge over the channel (u 0.15–0.62)
      // kept near their painted shape, then the Seabrook marina and wooded shore.
      { file: 'galv_kemah', spans: [[0, 22], [0.15, 30], [0.62, 45.5], [0.76, 51.5], [1, 72]], deg: 3.4, radius: 6800, haze: 0.1 },
      // Downwind: the wooded west shore, the San Jacinto Monument, the Hartman bridge (u 0.22–0.65)
      // and the port cranes (to u 0.93).
      { file: 'galv_north', spans: [[0, -206], [0.22, -194], [0.65, -176], [0.93, -162], [1, -154]], deg: 2.6, radius: 7600, haze: 0.18 },
    ],
    // A hot, humid Texas summer: a paler, whiter sky over greener, murkier bay water.
    palette: {
      sky_horizon: '#f8e8c6', sky_high: '#f3ddb2', sky_mid: '#d9d6c2', sky_zenith: '#a3c0cc',
      sea_gust: '#1a4846', sea_dark: '#21524f', sea_mid: '#2d6b62', sea_light: '#447f6e',
      sea_glint: '#79a593', sea_haze: '#a3b8a9',
    },
    fog: { near: 400, far: 5600 },
    bank: null,
    sea: { len: 0.6, steep: 1.2 },
    // A container ship inbound for Houston: out of the haze ahead, down the left side of the
    // course 1.5 to 2 km off, abeam of the start line about five and a half minutes in.
    ship: { kind: 'freighter', ahead: 0, abeam: -2000, heading: -160, speed: 4.5, span: 6000, start: -1485 },
  },

  sf: {
    id: 'sf', name: 'San Francisco Bay', place: 'The Cityfront, off the Marina',
    note: 'The summer westerly pours in through the Golden Gate, puffy and building hard as the race goes on: by the finish it blows a quarter harder. Ships head out under the bridge.',
    twd: 255,
    wind: { shifts: 0.7, puffs: 1.25, trend: { tws: 0.25, twd: 0, over: 900 } },
    horizon: [
      // The Golden Gate Bridge (u 0.36–0.84) up to the right, where it stands from the Cityfront,
      // so it is in view on port tack; the Palace of Fine Arts (u 0–0.16) and the Presidio's
      // groves just right of upwind; the Marin Headlands beyond the far tower.
      { file: 'sf_gate', spans: [[0, -2], [0.16, 3.2], [0.36, 16], [0.84, 33], [1, 43]], deg: 4.0, radius: 6400, haze: 0.08 },
      // Sausalito under Mount Tam (u 0–0.3), Belvedere, and Angel Island (to u 0.745) to the right;
      // the painting stops on Sausalito's hillside, so its left end fades.
      { file: 'sf_marin', spans: [[0, 48], [0.3, 58], [0.48, 66.5], [0.745, 76.5]], deg: 3.0, radius: 7000, haze: 0.12, fade: [2.5, 1.5] },
      // Alcatraz (the rest of the same painting), nearly downwind on the right.
      { file: 'sf_marin', spans: [[0.745, 160], [1, 169]], deg: 3.0, radius: 6200, haze: 0.06, fade: [1.2, 1.5] },
      // The city behind on the left: the Bay Bridge (u 0–0.25) nearly downwind, Coit Tower,
      // downtown and the Transamerica Pyramid (u 0.45–0.65).
      { file: 'sf_city', spans: [[0, -172], [0.25, -162], [0.45, -155], [0.65, -148]], deg: 4.2, radius: 6600, haze: 0.1, fade: [0, 2] },
      // Russian Hill, the piers and the Marina's lawn and masts (the rest of the same painting)
      // up to the left, in view on starboard tack.
      { file: 'sf_city', spans: [[0.65, -46], [0.8, -39], [1, -28]], deg: 4.2, radius: 6000, haze: 0.06, fade: [2.5, 0] },
    ],
    // A cool, breezy summer afternoon: a clean, cool sky over grey-green water.
    palette: {
      sky_horizon: '#f2e5ca', sky_high: '#ecdcbc', sky_mid: '#c5d0cc', sky_zenith: '#8fb2c9',
      sea_gust: '#0b3a50', sea_dark: '#12475b', sea_mid: '#1f5e6e', sea_light: '#367483',
      sea_glint: '#7aa2a9', sea_haze: '#9ab4bc',
    },
    fog: { near: 500, far: 7000 },
    // The fog coming in through the Gate, behind the bridge and over the Marin hills.
    bank: { az: 26, width: 60, height: 3.6, color: '#d3d9d7' },
    sea: { len: 0.8, steep: 1.15 },
    // A container ship outbound for the Gate, up the right side of the course about 1.5 km off:
    // behind at the start, abeam about three minutes in, then away toward the bridge.
    ship: { kind: 'freighter', ahead: 0, abeam: 1500, heading: -6, speed: 6, span: 6000, start: -1200 },
  },

  auckland: {
    id: 'auckland', name: 'Hauraki Gulf', place: "Auckland, the America's Cup waters",
    note: 'A shifty southwesterly off the land, with big, quick shifts and gusts: keep your head out of the boat and tack on the headers.',
    twd: 225,
    wind: { shifts: 1.2, puffs: 1.1, tune: { shiftLen: 1300, wobbleDeg: 3 } },
    horizon: [
      // North Head (u 0.18–0.42) in front of the city and the Sky Tower (u 0.41), the Harbour
      // Bridge (u 0.57–0.83), a little left of upwind.
      { file: 'akl_city', spans: [[0, -40], [0.18, -30], [0.57, -16.4], [0.83, -6.2], [1, 4]], deg: 3.6, radius: 7600, haze: 0.12, fade: [0, 1.5] },
      // Rangitoto's long, even cone, to the right.
      { file: 'akl_rangitoto', spans: [[0, 14], [1, 66]], deg: 3.0, radius: 7000, haze: 0.1 },
      // Waiheke (u 0–0.53), the smaller islands and the far Coromandel ranges, to the left.
      { file: 'akl_gulf', spans: [[0, -125], [0.53, -90], [1, -50]], deg: 1.9, radius: 8000, haze: 0.18 },
    ],
    // Clear, bright southern light: a bluer sky over deep blue-green water.
    palette: {
      sky_horizon: '#f9e3b4', sky_high: '#f2d6a0', sky_mid: '#c6d5cf', sky_zenith: '#7fb0d0',
      sea_gust: '#003d5e', sea_dark: '#03496a', sea_mid: '#06698a', sea_light: '#1b809d',
      sea_glint: '#52a2b8', sea_haze: '#6eb2c8',
    },
    fog: { near: 700, far: 8500 },
    bank: null,
    // A harbour ferry crossing ahead of the course from right to left, about a kilometre beyond
    // the windward mark; it passes straight upwind about five minutes in.
    ship: { kind: 'ferry', ahead: 1400, heading: -95, speed: 8, span: 6000, start: -2400 },
  },
};

// Which venue each class races in.
const BY_CLASS = { j24: 'nantucket', buccaneer240: 'galveston', santana22: 'sf', iacc: 'auckland' };

export const VENUE_IDS = Object.keys(VENUES);
export const venueFor = classId => VENUES[BY_CLASS[classId]] ?? VENUES.bay;
