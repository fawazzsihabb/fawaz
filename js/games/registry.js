// The games shown on the menu, in order.
//
// GAME CONTRACT
// Each game is one ES module in this folder whose default export is a definition:
//
//   export default {
//     id: 'letters',              // lowercase letters only; also the file name and the #hash
//     title: 'Name',              // one or two words
//     tagline: 'Up to six words', // menu card
//     hint: 'Tap to do the thing',// shown over the play field before the first touch (max 8 words)
//     accent: '#ffd95a',          // colour of the best score on the menu card
//     hintAt: 'bottom',           // optional: where the hint sits over the play field before the first touch: 'top' | 'middle' | 'bottom'
//     multiTap: false,            // optional: true = also deliver 'down' for extra fingers (two-thumb tapping); they get no move/up
//     icon(g, size, t) {},        // draw a small emblem into a size x size square (68 CSS px); t = seconds, 0 when motion is reduced
//     create(api) { return { reset, update, draw, pointer, resize? }; },
//   };
//
// The shell owns the canvas, the frame loop, the HUD, pause, the game-over sheet and best scores. A game instance implements:
//
//   reset()              Start a fresh run. Called once after create() and again for every "Play again". The run does not
//                        tick yet: the shell shows the hint and waits for the first touch, which is also delivered to pointer().
//                        It may be called again before that first touch if the play field changes size.
//   update(dt)           Advance the simulation. dt is seconds, already clamped to 0.05. Called only while a run is live, and
//                        for a short while after api.end() so a finishing animation can play. Never called while paused.
//   draw(g, w, h)        Paint one frame. g is a CanvasRenderingContext2D already scaled so 1 unit = 1 CSS px, cleared to navy,
//                        wrapped in save()/restore(). Called every frame in every state (ready, playing, paused, over), so it
//                        must not change game state.
//   pointer(type, x, y)  type is 'down' | 'move' | 'up' | 'cancel', x/y in CSS px inside the play field. Only one finger is
//                        tracked; 'move' arrives only between 'down' and 'up'. Delivered only while a run is live. A pause
//                        sends 'cancel' (with x = y = 0) for a finger that is still down.
//   resize(w, h)         Optional. Called before the first reset() and whenever the play field changes size.
//   peek()               Optional. Returns a plain snapshot of the internal state, used only by automated playtests.
//
// The play field is roughly 300-410 px wide and 310-780 px tall depending on the phone; always lay out from w and h.
// Its corners are rounded (26 px), so keep anything important a few px clear of them.
// After a pause the shell waits for a touch before resuming; that touch is delivered as 'down'.
// A change of size during a live run pauses it.
//
// api (see makeApi in ../app.js):
//   api.w, api.h                 current play field size in CSS px
//   api.setScore(n)              the big number in the HUD; the best one is saved automatically
//   api.setStatus(text)          one short secondary HUD line ("Level 3", "x4 streak")
//   api.end({ headline, delay }) end the run once; update() keeps running for `delay` seconds (default 0.7) and then the sheet
//                                with the score appears. Pointer events stop immediately.
//   api.tone(freq, dur, { type, vol, slide, delay })   synth blip      api.noise(dur, { vol, freq, delay })   filtered noise
//   api.buzz(ms)                 short vibration where the phone allows it
//   api.best()                   saved best score for this game
//   api.load(key, fallback) / api.save(key, value)     small JSON values kept on this device for this game
//   api.colors                   { navy, cobalt, coral, butter, mint, white }
//   api.display(px) / api.body(px, weight)             canvas font strings for the display and body faces
//   api.reducedMotion            true when the player asked for less motion: skip screen shake and big flashes
//   api.rand()                   Math.random

import loftline from './loftline.js';
import unstamp from './unstamp.js';
import lash from './lash.js';

export const GAMES = [loftline, unstamp, lash];
