// The game: the painted sea, sky and coast, a windward-leeward course, and a fleet race on the
// sim (src/sim/): a two-minute start sequence, then round the marks to the finish against six AI
// crews (src/sim/ai.js), with the racing rules umpired on contact (src/sim/rules.js). You helm
// and trim the navy boat from the keyboard. The sim's world owns the clock: the wind texture,
// water, wakes and boats all run on its time, interpolated between its fixed 60 Hz steps.

import * as THREE from 'three';
import { CONFIG, quality } from './config.js';
import { createWind } from './sim/wind.js';
import { loadPalette } from './render/palette.js';
import { createWindTexture } from './render/windtex.js';
import { makeWaves } from './render/waves.js';
import { createWater } from './render/water.js';
import { createSky, sunVector } from './render/sky.js';
import { createCoast, createMarks, createCommitteeBoat, createShip } from './render/scenery.js';
import { createHorizon, preloadHorizons } from './render/horizon.js';
import { createBoat, toonMaterial, sailSun, teamFor } from './render/boatMesh.js';
import { createWake } from './render/wake.js';
import { createSailShadows } from './render/shadows.js';
import { createCameras } from './render/cameras.js';
import { createPost } from './render/post.js';
import { boatView } from './render/simView.js';
import { createInstruments } from './hud/instruments.js';
import { createRaceHud } from './hud/race.js';
import { createPause } from './hud/pause.js';
import { createHandbook } from './hud/handbook.js';
import { createKeyStrip } from './hud/keys.js';
import { createAudio } from './audio/engine.js';
import { createHorn } from './audio/horn.js';
import { createSoundscape } from './audio/soundscape.js';
import { createFleet } from './fleet.js';
import { createCourse, laylines } from './sim/course.js';
import { bestVmg } from './sim/polar.js';
import { DT } from './sim/world.js';
import { loadBoatModels } from './render/models.js';
import { createTitle } from './hud/title.js';
import { applyPalette } from './hud/theme.js';
import { createWindTrails } from './render/windTrails.js';
import { createGulls } from './render/gulls.js';
import { createSpray } from './render/spray.js';
import { classOf } from './sim/classes.js';
import { VENUES, venueFor } from './venues.js';

// Palette hexes are meant as on-screen colours, so colour management stays out of the way.
THREE.ColorManagement.enabled = false;

const BAKE_EVERY = 0.25;
const BAKE_ROWS = 8;   // of the wind texture's 64 per frame, so one bake is spread over 8 frames
// The sun's bearing from upwind (each venue turns it with its wind): it lights the sails'
// windward face on the opening (starboard) tack. The far water fades to a light haze band at the
// horizon over each venue's fog distances (src/venues.js).
const SUN = { az: 125, el: 36 };
const LAYLINE = 1600;   // metres of layline painted from each mark
const LEEWAY = 3;       // deg added to the upwind laylines: a close-hauled boat's track sags this much

// Small notes the game leaves itself in the browser: "sail again" across a reload (the tab's
// session), and whether you turned the steady helm off (kept for good). A private window that
// refuses storage just forgets them.
const AGAIN = 'ptm.again', STEADY = 'ptm.steady';
// Every race has its own wind and its own run of luck for the crews: the seed moves on by one
// with each race you set sail on from the start screen (from 1, the first time in this browser,
// round SEEDS of them), and "sail again" keeps the race's seed. ?seed=N fixes it, and so does
// ?autostart=1 (at 1), which the screenshot tools rely on.
const RACES = 'ptm.races', SEED = 'ptm.seed', SEEDS = 12;
const VOLUME_STEP = 0.1;   // what - and = change the volume by
function leaveNote(key, value = '1', store = sessionStorage) { try { store.setItem(key, value); } catch { /* fine */ } }
function readNote(key, store = localStorage) { try { return store.getItem(key); } catch { return null; } }
function takeNote(key) {
  try { const v = sessionStorage.getItem(key); sessionStorage.removeItem(key); return v !== null; } catch { return false; }
}

async function boot() {
  const P = await loadPalette();
  applyPalette(P);
  const canvas = document.getElementById('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;   // count both passes (scene + post) in the stats
  const pixelRatio = Math.min(window.devicePixelRatio || 1, quality.pixelRatio);
  renderer.setPixelRatio(pixelRatio);

  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xfff4e0, Math.PI * 0.62);
  const sky = new THREE.HemisphereLight(0xffffff, 0xffffff, Math.PI * 0.45);
  scene.add(sun, sun.target, sky);

  // What every race shares, loaded behind the start screen. The Blender boat (models.js) is the
  // Cup boat's; without it that boat is built procedurally, as before.
  try {
    await loadBoatModels();
  } catch (err) {
    console.warn('boat models failed to load; using the procedural boat', err);
  }
  // Every venue's painted coast starts loading now, behind the start screen.
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  preloadHorizons(Object.values(VENUES), anisotropy);
  const post = createPost(renderer, { P, quality });

  // Sound (src/audio/): browsers keep a page silent until a click or key press, so every one
  // unlocks it. The files load behind the start screen meanwhile. V turns the sound on and off,
  // B the music alone, and - and = set the volume, anywhere in the game; all are remembered.
  // F fills the screen.
  const audio = createAudio();
  const horn = createHorn(audio);
  window.__audio = audio;   // for tools on the start screen, before there's a race (__regatta)
  audio.unlock();
  for (const ev of ['keydown', 'pointerdown']) window.addEventListener(ev, () => audio.unlock());
  const blip = (name = 'ui_tick', gain = 0.5) => audio.play(name, { bus: 'ui', gain });
  window.addEventListener('keydown', e => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyV') { audio.setMuted(!audio.muted); blip(); }
    else if (e.code === 'KeyB') { audio.setMusic(!audio.musicOn); blip(); }
    else if (e.code === 'KeyF') {   // fill the screen, or come back out of it
      const el = document.documentElement;
      if (document.fullscreenElement ?? document.webkitFullscreenElement) (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document);
      else Promise.resolve((el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el)).catch(() => {});
    }
    else if (e.code === 'Minus' || e.code === 'Equal') {
      audio.setMuted(false);
      audio.setVolume(audio.volume + (e.code === 'Equal' ? VOLUME_STEP : -VOLUME_STEP));
      blip();
    }
  });

  // The race handbook (src/hud/handbook.js): G opens it anywhere, and so do the buttons on the
  // start screen and the pause card. Once there is a race it pauses under the book (guide.pause),
  // and a boat that owes a penalty finds the book open at that chapter (guide.chapter).
  const guide = { pause: null, chapter: null };
  const handbook = createHandbook({
    onOpen: () => { blip(); guide.pause?.(); },
    onClose: () => blip('ui_tick', 0.4),
    onTurn: () => blip(),
    want: () => guide.chapter?.(),
  });
  window.__handbook = handbook;   // for tools, as __audio is
  if (CONFIG.guide !== null) handbook.open(CONFIG.guide);

  // The start screen (src/hud/title.js): the boat, the breeze, the fleet and the crew's help.
  // Flags in the address win over it; ?autostart=1 takes its picks without showing it.
  const bootEl = document.getElementById('boot');
  const sailBtn = document.getElementById('sail');
  const title = createTitle(bootEl, P, {
    boat: CONFIG.boat ?? undefined,
    tws: CONFIG.given.tws ? CONFIG.tws : undefined,
    ai: CONFIG.given.ai ? CONFIG.ai : undefined,
    laps: CONFIG.given.laps ? CONFIG.laps : undefined,
    auto: CONFIG.given.auto ? CONFIG.auto : undefined,
  }, { onGuide: () => handbook.open() });
  // "Sail again" reloads the page with a note to itself to go straight back out with the same
  // picks, past the start screen (which stays up, saying Rigging…, while the race is built).
  const again = takeNote(AGAIN);
  // The start screen has the title theme (it starts with your first click or key, plays through,
  // and comes round again after a pause) and a tick for each choice.
  const showTitle = !CONFIG.autostart && !again;
  const theme = showTitle ? audio.music('title_theme', { gain: 0.55, gap: 6, fadeIn: 1.2 }) : null;
  const titleClick = e => {
    if (e.target.closest('[data-boat]')) blip('ui_select', 0.5);
    else if (e.target.closest('button')) blip();
  };
  const titleKey = e => {
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') blip('ui_select', 0.5);
    else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') blip();
  };
  if (showTitle) { bootEl.addEventListener('click', titleClick); window.addEventListener('keydown', titleKey); }
  // The steady helm is on until you turn it off with Z; that choice is remembered.
  const steady = CONFIG.steady ?? readNote(STEADY) !== '0';
  sailBtn.disabled = false;
  sailBtn.textContent = 'Set sail';
  document.getElementById('bootMsg').style.display = 'none';   // any "still loading" note from index.html
  if (CONFIG.autostart) bootEl.style.display = 'none';         // no fade, so screenshots never catch it
  const pick = CONFIG.autostart || again ? { ...title.pick } : await title.choose();
  let seed = CONFIG.seed;
  if (!CONFIG.given.seed && !CONFIG.autostart) {
    if (again) seed = parseInt(readNote(SEED, sessionStorage), 10) || 1;
    else {
      const n = parseInt(readNote(RACES), 10) || 0;
      seed = 1 + n % SEEDS;
      leaveNote(RACES, String(n + 1), localStorage);
    }
    leaveNote(SEED, String(seed));
  }
  // Set sail: the theme fades under a sail going up. (After a reload to sail again there has been
  // no click yet, so the sound starts with the first key or click of the race.)
  audio.unlock();
  bootEl.removeEventListener('click', titleClick);
  window.removeEventListener('keydown', titleKey);
  theme?.stop(2.5);
  if (showTitle) blip('ui_go', 0.6);
  sailBtn.disabled = true;
  sailBtn.textContent = 'Rigging…';
  await new Promise(r => setTimeout(r, 30));   // let the button say so before the build (rAF would wait on a hidden tab)

  // The race for that choice, at the boat's own venue (src/venues.js): its breeze, its sea and
  // sky colours (VP: the palette with the venue's roles over it), its light and its coast.
  const cls = classOf(pick.boat);
  const venue = CONFIG.venue ? VENUES[CONFIG.venue] : venueFor(cls.id);
  const twd = CONFIG.given.twd ? CONFIG.twd : venue.twd;
  const tws = pick.tws;
  const VP = { ...P };
  for (const [k, v] of Object.entries(venue.palette)) VP[k] = new THREE.Color(v);
  const fog = venue.fog;
  scene.fog = new THREE.Fog(VP.sea_haze, fog.near, fog.far);
  const sunDir = sunVector(SUN.az + twd, SUN.el);
  sailSun.value.copy(sunDir);
  sun.position.copy(sunDir).multiplyScalar(100);
  sky.color.copy(VP.sky_zenith).lerp(new THREE.Color(1, 1, 1), 0.2);
  sky.groundColor.copy(VP.sea_light);

  // The coast is a backdrop: like the sky it travels with the camera (frame() moves it), so no
  // amount of sailing reaches it or sails past it.
  let coast;
  try {
    coast = await createHorizon({ venue, P: VP, upwind: twd, anisotropy });
  } catch (err) {
    console.warn('painted horizon failed to load; using the procedural coast', err);
    coast = createCoast({ P: VP, upwind: twd, sunAz: SUN.az + twd });
  }
  scene.add(coast);

  const wind = createWind({ seed, twd, tws, ...venue.wind });
  const windTex = createWindTexture(wind);
  const waves = makeWaves(twd, tws, quality.waves, venue.sea);
  const downwind = new THREE.Vector2(-Math.sin(twd * Math.PI / 180), Math.cos(twd * Math.PI / 180));

  const water = createWater({ P: VP, windTex, waves, sunDir, quality, fog, debug: CONFIG.debug });
  const skyDome = createSky({ P: VP, tws, bank: venue.bank && { ...venue.bank, az: twd + venue.bank.az } });
  scene.add(water.mesh, skyDome.mesh);
  const course = createCourse({ twd, leg: CONFIG.leg ?? cls.leg, laps: pick.laps, scale: cls.scale });
  const toon = c => toonMaterial({ color: c });
  const marks = createMarks({ P, toon, marks: course.marks });
  const committee = createCommitteeBoat({ P, toon, ...course.byId.committee, twd });
  scene.add(marks.group, committee.root);
  const { a: lineA, b: lineB } = course.line;
  const ship = venue.ship && createShip({ P, toon, center: { x: (lineA.x + lineB.x) / 2, y: (lineA.y + lineB.y) / 2 }, twd, ship: venue.ship });
  if (ship) scene.add(ship.root);

  const fleet = createFleet({
    wind, course, gun: CONFIG.seq, level: pick.ai, fleet: CONFIG.fleet, seed,
    auto: pick.auto, hold: CONFIG.hold, steady, pilot: CONFIG.pilot, aiFouls: CONFIG.aiFouls, cls,
    approach: CONFIG.approach,
  });
  const { world, loop, race } = fleet;
  const hud = createInstruments();
  const crews = fleet.crews.map((c, i) => (i === 0 && cls.id !== 'iacc' ? cls.name : c));
  const raceKey = `${tws}kn-${twd}-${course.leg}m-${course.laps}-${CONFIG.fleet ? pick.ai + CONFIG.fleet : 'solo'}`;
  const raceHud = createRaceHud({
    course, race, P: VP, crews, colours: world.boats.map((_, i) => P[teamFor(i, cls).hull]),
    venue, onSea: CONFIG.cam === 'topdown' || CONFIG.cam === 'orbit',
    // The saved best is for the boat, breeze, course and fleet, whichever day's wind it was
    // sailed in; a seed fixed in the URL keeps its own. Bests saved before the seed moved on
    // were all sailed on seed 1 (oldKey).
    key: `${cls.id}-${CONFIG.given.seed ? `s${seed}-` : ''}${raceKey}`,
    oldKey: CONFIG.given.seed ? null : `${cls.id}-s1-${raceKey}`,
  });
  if (!CONFIG.hud) { document.getElementById('hud').classList.add('off'); raceHud.hide(); }
  const boats = world.boats.map((_, i) => createBoat(P, i, { cls, name: i === 0 && cls.id !== 'iacc' ? cls.name : null }));
  const wakes = boats.map(b => createWake(P, b.dims));
  const shadows = createSailShadows({ P: VP, waves, sunDir });
  for (const b of boats) { scene.add(b.root); b.sails.forEach(shadows.cast); }
  for (const w of wakes) scene.add(w.mesh);

  // The air and the life on the water: wind trails carried by the breeze, gulls, bow spray.
  const trails = createWindTrails({ P, wind, scale: boats[0].dims.camera, seed });
  const gulls = createGulls({ P, marks: course.marks, scale: boats[0].dims.camera, seed });
  const sound = createSoundscape(audio, { cls, venue, horn });
  const spray = createSpray({ P, boats, onBurst: (i, strength) => { if (i === 0) sound.slam(strength); } });
  scene.add(trails.mesh, gulls.group, spray.mesh);

  const small = boats[0].dims.small;
  const cams = createCameras(canvas, CONFIG.cam, small && CONFIG.topHeight === 380 ? 150 : CONFIG.topHeight, boats[0].dims);

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    post.setSize(Math.round(w * pixelRatio), Math.round(h * pixelRatio));
    cams.resize(w, h);
  }
  window.addEventListener('resize', resize);
  resize();

  // ?t0: run the boats forward before the first frame, laying their wakes as they go.
  const sternOf = (s, i) => {
    const h = s.hdg * Math.PI / 180, r = boats[i].root.position, half = boats[i].dims.L * 0.5;
    return [r.x - Math.sin(h) * half, r.z + Math.cos(h) * half];
  };
  const viewsAt = alpha => world.boats.map(b => boatView(b, alpha));
  for (let k = 0; k < CONFIG.t0 / DT; k++) {
    loop.advance(DT);
    if (k % 15 === 0) viewsAt(1).forEach((s, i) => { boats[i].update(s, waves, world.t); wakes[i].update(...sternOf(s, i), world.t, waves, s); });
  }
  fleet.takePresses();

  // First frame state, then compile every shader behind the start screen (Safari stalls otherwise).
  let views = viewsAt(1);
  windTex.bake(boats[0].root.position.x, boats[0].root.position.z, world.t);
  const placeBoats = t => views.forEach((s, i) => boats[i].update(s, waves, t));
  placeBoats(world.t);
  shadows.update(world.t);
  cams.update(1, boats[0], views[0], twd);
  coast.position.set(cams.camera.position.x, 0, cams.camera.position.z);
  trails.update(0, world.t, cams.camera, world.boats[0], false);
  gulls.update(0, world.t, world.boats[0], waves, false);
  spray.update(0, world.boats, cams.camera, post.size[1], false);
  await renderer.compileAsync(scene, cams.camera);

  // Off we go: the keys pressed on the start screen are dropped, so its Space doesn't tack.
  const started = true;
  fleet.discardInput();
  bootEl.classList.add('gone');
  sailBtn.blur();

  // The key strip above the instruments (src/hud/keys.js) lists what the chosen crew help leaves
  // to you. It fades to a ghost once the race is under way; H and the pause card have every key.
  const keyStrip = createKeyStrip();

  const statsEl = document.getElementById('stats');
  const dbg = document.getElementById('windDebug');
  if (CONFIG.stats) statsEl.style.display = 'block';
  if (CONFIG.debug) dbg.style.display = 'block';

  // Laylines turn with the wind, steadied over a few seconds so they don't flicker. L hides them.
  let showLay = true, layTwd = twd, rays = [];
  function courseLines(you, dt) {
    if (you.twd !== undefined) layTwd += (((you.twd - layTwd + 540) % 360) - 180) * Math.min(1, dt / 6);
    const r = race.tracker(0), leg = course.legs[r.leg];
    rays = [];
    if (showLay && r.finished === null && leg.kind !== 'start') {
      const up = leg.kind === 'windward';
      const twa = bestVmg(you.tws ?? tws, up, cls).twa + (up ? cls.leeway ?? LEEWAY : 0);
      rays = laylines(course, leg, layTwd, twa);
    }
    const lines = rays.map(l => ({ ax: l.x, ay: l.y, bx: l.x + l.dx * LAYLINE, by: l.y + l.dy * LAYLINE, color: P.foam, dashed: true }));
    if (leg.kind === 'start' || leg.kind === 'finish') {
      const { a, b } = course.line;
      lines.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, color: P.mark_yellow, dashed: true });
    }
    water.setLines(lines);
  }

  let last = performance.now(), sinceBake = 0;
  let frames = 0, frameMs = 0, statT = 0, slowFor = 0, fastFor = 0, vsync = 1 / 60;
  const recent = new Float64Array(31).fill(1 / 60), sorted = new Float64Array(31);   // the last half second of frame lengths
  let recentAt = 0;
  const bootAt = performance.now();
  let running = true;
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    last = performance.now();
  });

  // Pause (P or Esc): the sim's clock stops, and with it the wind, the water and the fleet. The
  // race also pauses itself when the window loses focus or the tab is hidden, so stepping away
  // costs nothing, and under the handbook (G). R while racing asks first, by way of the pause card; once you've finished it
  // sails again at once. Keys tapped while paused are dropped, so the Space that carries on
  // doesn't tack.
  let paused = false, dropInput = false;
  const sailAgain = () => { leaveNote(AGAIN); location.reload(); };
  const toBoats = () => location.reload();
  const pauseCard = createPause({ onResume: () => setPaused(false), onRestart: sailAgain, onQuit: toBoats, onGuide: () => handbook.open() });
  const finished = () => race.tracker(0).finished !== null;
  function setPaused(on, why = '') {
    if (on === paused) return;
    paused = on;
    dropInput = true;
    audio.pause(on);
    if (document.hasFocus()) blip('ui_tick', 0.4);   // not when it paused itself as you stepped away
    if (on) pauseCard.show(why); else pauseCard.hide();
  }
  window.addEventListener('keydown', e => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyP' || e.code === 'Escape') { setPaused(!paused); e.preventDefault(); }
    else if (!paused) return;
    else if (e.code === 'KeyR') sailAgain();
    else if (e.code === 'KeyQ') toBoats();
    else if (e.code === 'Space' || e.code === 'Enter') { setPaused(false); e.preventDefault(); }
  });
  guide.pause = () => { if (!finished() && !CONFIG.pilot) setPaused(true, 'The race is waiting while you read. Carry on when you are ready.'); };
  guide.chapter = () => (race.tracker(0).penalties > 0 && !finished() ? 'penalties' : null);
  const stepAway = () => { if (!finished() && !CONFIG.pilot) setPaused(true, 'The race is waiting for you.'); };
  window.addEventListener('blur', stepAway);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stepAway(); });
  // Stepped away while she was still rigging (before these listeners existed): wait for him too.
  if (!document.hasFocus() && !CONFIG.autostart) stepAway();

  function frame(now) {
    requestAnimationFrame(frame);
    if (!running) return;
    const raw = (now - last) / 1000;
    last = now;
    tick(raw, now);
  }

  // One frame of the game: raw is the frame's length in seconds. Tools drive it by hand through
  // window.__regatta.tick when the page is hidden (requestAnimationFrame stops then).
  function tick(raw, now = performance.now()) {
    const dt = Math.min(0.1, raw);

    // Fixed 60 Hz steps, with your keys read inside them. None while paused: the clock holds.
    if (dropInput) { fleet.discardInput(); dropInput = false; }
    const live = started && !paused;
    const alpha = live ? loop.advance(dt) : loop.alpha;
    const t = fleet.time;                         // one clock for boats, wind, water and wakes
    const presses = fleet.takePresses();
    hud.handle(presses);
    if (presses.has('KeyL')) showLay = !showLay;
    if (presses.has('KeyZ') && !CONFIG.pilot) leaveNote(STEADY, fleet.steady ? '1' : '0', localStorage);
    const asked = raceHud.handle(presses);
    if (asked === 'quit') { toBoats(); return; }
    if (asked === 'again') {
      if (finished()) { sailAgain(); return; }
      setPaused(true, 'Sail this race again? Press R once more, or carry on.');
    }
    // Race events you can hear (src/audio/soundscape.js): the committee's signals, your own
    // roundings, penalties and finish, and the umpire's whistle for a boat near you.
    const events = race.takeEvents();
    for (const e of events) {
      const them = world.boats[e.id], me = world.boats[0];
      sound.event(e, them && e.id !== 0 ? Math.max(0, 1 - Math.hypot(them.x - me.x, them.y - me.y) / 350) : 0);
    }
    views = viewsAt(alpha);
    placeBoats(t);
    shadows.update(t);
    views.forEach((s, i) => wakes[i].update(...sternOf(s, i), t, waves, s));

    // A fresh wind texture every BAKE_EVERY seconds, a few rows a frame (none while the clock
    // holds on the title screen: the field can't change).
    sinceBake += dt;
    if (live && !windTex.busy && sinceBake >= BAKE_EVERY) {
      sinceBake = 0;
      windTex.begin(boats[0].root.position.x, boats[0].root.position.z, t);
    }
    if (windTex.busy && windTex.advance(BAKE_ROWS) && CONFIG.debug) windTex.drawDebug(dbg);
    const you = world.boats[0];
    cams.update(dt, boats[0], views[0], you.twd ?? twd);
    cams.clearView(boats, dt);   // a rival's sails between the camera and you are thinned
    trails.update(dt, t, cams.camera, you, live);
    gulls.update(dt, t, you, waves, live);
    spray.update(dt, world.boats, cams.camera, post.size[1], live);
    sound.update(dt, you, views[0], live);
    // Dirty air: how much of the clear breeze another boat's sails are taking from you.
    const dirty = you.tws === undefined ? 0 : 1 - you.tws / Math.max(0.1, wind.clear(you.x, you.y, world.t).tws);
    hud.update(raw, you, world.helms[0], dirty);
    keyStrip.update(raw, you, world.helms[0], { toGun: race.toGun(t), finished: finished() });
    courseLines(you, dt);
    raceHud.events(events, world.t);
    raceHud.update(raw, t, world, rays, layTwd);
    committee.update(waves, t, live ? dt : 0, race.flags(t));
    water.update(cams.camera, t);
    skyDome.update(cams.camera, t, downwind);
    coast.position.set(cams.camera.position.x, 0, cams.camera.position.z);
    marks.update(waves, t);
    ship?.update(waves, t);
    renderer.info.reset();
    post.render(scene, cams.camera);

    // Dynamic resolution. vsync tracks the display's frame interval (it drops at once and creeps
    // back up slowly), so the same rule works at 60 and 120 Hz: frames well over it for a second
    // lower the internal resolution; frames on it for three seconds raise it again. The first
    // seconds after boot are ignored (shader warm-up stalls).
    // The interval is read from the middle frame of the last half second, never from one frame:
    // after a late frame Safari hands over two or three short ones to catch up, and taken singly
    // those look like a faster screen, which made every ordinary frame count as slow and sent a
    // steady 60 fps to the lowest resolution. A late frame costs the count towards raising it
    // a little instead of all of it, or the odd one every half second would keep it down for good.
    frames++; frameMs += raw * 1000; statT += raw;
    recent[recentAt] = raw; recentAt = (recentAt + 1) % recent.length;
    sorted.set(recent); sorted.sort();
    vsync = Math.min(vsync * 1.002, Math.max(sorted[recent.length >> 1], 1 / 240));
    if (now - bootAt > 3000) {
      if (raw > vsync * 1.45) slowFor += raw; else slowFor = Math.max(0, slowFor - raw * 0.5);
      if (raw < vsync * 1.15) fastFor += raw; else fastFor = Math.max(0, fastFor - raw * 6);
      const [lo, hi] = quality.dyn;
      if (slowFor > 1.0) { post.setScale(Math.max(lo, post.scale * 0.9)); slowFor = 0; fastFor = 0; }
      if (fastFor > 3.0 && post.scale < hi) { post.setScale(Math.min(hi, post.scale * 1.05)); fastFor = 0; }
    }

    if (CONFIG.stats && statT >= 0.5) {
      const [rw, rh] = post.size;
      statsEl.textContent =
        `${(frames / statT).toFixed(0)} fps  ${(frameMs / frames).toFixed(1)} ms\n` +
        `${rw}x${rh} (scale ${post.scale.toFixed(2)})  q=${quality.name}\n` +
        `calls ${renderer.info.render.calls}  tris ${(renderer.info.render.triangles / 1000).toFixed(0)}k\n` +
        `cam ${cams.mode}  t ${t.toFixed(1)}  TWD ${(you.twd ?? 0).toFixed(0)}  BSP ${you.bsp.toFixed(1)}`;
      frames = 0; frameMs = 0; statT = 0;
    }
  }
  requestAnimationFrame(frame);

  window.__regatta = { audio, sound, horn, renderer, scene, cams, fleet, world, wind, windTex, post, boats, P, VP, venue, ship, course, race, raceHud, trails, gulls, spray, tick, setPaused, get paused() { return paused; } };
}

boot().catch(err => {
  console.error(err);
  window.bootFail?.(`Something went wrong while loading (${err.message}). Try reloading the page.`);
});
