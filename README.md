# Wii Channel Editor

Make or change Wii channels in the browser: banner, icon, music, name and program. Open `index.html`, or put this folder on any web host. There is no build step, and files never leave the browser.

- **Preview:** the banner with its music, and the icon, in 4:3 and 16:9.
- **Edit:** name (per language), ID, pictures, music and loop points, or take a whole banner, icon or sound from another channel.
- **Layout and animation editor:** opened from the Banner and Icon tabs.
  - Layout adds, moves, groups, renames and deletes layers. A layer's keyframes move along with it.
  - Animation sets keyframes on a timeline or on curves, and has ready-made effects.
- **Program:** the channel's own, a `.dol`, another WAD's whole program, or a basic forwarder that starts a file from the SD card or USB.
- **Start from nothing:** a blank channel has a white banner and icon, silence and a random ID.
- **Projects:** "Save project" saves a .zip that opens here again, with Undo still working.

## What a keyframe can change

Layouts (`.brlyt`) and animations (`.brlan`) are Nintendo's own formats, from the layout library (NW4R) that the Wii Menu, channels and many games use. This is everything an animation can hold. The numbers agree with the [decompiled library](https://github.com/Swiftshine/key/blob/main/src/nw4r/lyt/lyt_animation.h).

| Kind | Numbers | What they change | In the editor |
| --- | --- | --- | --- |
| `RLPA` | 0–2 | Position: X, Y, depth | Position. Not depth, which nothing in a flat layout shows |
| | 3–5 | Rotation around X, Y, Z | Tilt (X, Y), Rotation (Z) |
| | 6–7 | Scale | Scale |
| | 8–9 | Size | Size |
| `RLVI` | 0 | Shown or hidden | Visible |
| `RLVC` | 0–15 | Red, green, blue and opacity of each corner | Flash, Tint or Corner colours; Corner opacity |
| | 16 | Opacity of the layer | Opacity |
| `RLMC` | 0–3 | Material: base colour | Base colour, when the material uses it |
| | 4–7 | Its dark end | Flash or Dark parts |
| | 8–11 | Its light end | Light parts, Picture opacity |
| | 12–31 | One more mixing colour, then four constant ones | Colour 3 to 7, when the material uses them |
| `RLTS` | 0–4, per picture | Picture's place, rotation and repeats inside its layer | Picture, Shine and Mask |
| `RLTP` | 0, per picture | Which picture is shown | Picture swaps |
| `RLIM` | 0–4, per picture | Place, rotation and scale of a distortion | Not supported, see below |

Keyframes of `RLVI` and `RLTP` switch at once. All others follow a curve set by each keyframe's value and slope.

## What isn't supported

Whatever the editor can't change stays in the file as it was, unless its layer is deleted or the file is replaced.

**Animations**

- **Distortion (`RLIM`):** keyframes can be moved, deleted and eased, but not added or given other values.
- **Depth (`RLPA` 2):** can't be changed by itself.
- **Window frames:** keyframes for a frame's own pictures and colours show up under "Other". They can be moved, deleted and eased, but not added or given other values.
- **Icon intro:** the icon has one animation. Only the banner can have an intro.

**Layers**

- **Text:** the words, font, letter size, spacing and alignment can't be changed. New text layers can't be added; use a picture of the text.
- **Windows:** the frame's pictures and colours and how far the middle reaches can't be changed. New window layers can't be added.
- **Areas (`bnd1`):** can be moved and renamed, not added.
- **Duplicating:** works for picture layers, not for groups, text or windows.
- **Language groups:** which layers show in which language can't be changed.
- **Layout size:** can't be changed.

**Materials**

- **Colour mixing:** the colours can be changed, but not the steps that mix them. The only ready-made additions are a shine and a mask.
- **More pictures:** a third or fourth picture on one layer can be changed, but not added or removed.
- **Drawing modes:** only "Normally" and "As light" can be chosen.
- **Opacity cut-off:** the setting that hides pixels above or below some opacity can't be changed.
- **Distortion, channel swaps and generated picture coordinates:** can't be changed.
- **Sharing:** when two layers use one material, changing its colours or pictures changes both.

**Preview**

- **Distortion** isn't drawn.
- **Text** is drawn with a stand-in font, not the channel's own.
- **Generated picture coordinates** are drawn as ordinary ones.
- **Drawing modes** that combine colours bit by bit are drawn as if nothing were behind them.

**Pictures and sound**

- **Paletted pictures (CI4, CI8, CI14)** can be read, but a replacement is saved in another format.
- **Large pictures:** anything over 1024 pixels wide or high is made smaller, the most the Wii can show.
- **Sound** is read from Nintendo's ADPCM (`.bns`) and from uncompressed 8 or 16-bit WAV. Channels with any other kind of sound can be opened, but not heard.

## Files

| File | What it does |
|---|---|
| `js/wad.js` | WAD, archives, hashes, encryption, forwarder detection, export |
| `js/tpl.js` | Textures |
| `js/sound.js` | BNS/WAV music, and the timing numbers |
| `js/layout.js`, `js/render.js` | Layouts, animations, WebGL drawing |
| `js/blank.js` | Makes the blank channel |
| `js/edit.js` | Writes layouts and animations: keyframes, easing, layers, adding or removing an intro |
| `js/studio.js` | The layout and animation editor's screen |
| `js/zip.js` | Reads and writes .zip files |
| `js/app.js` | The page, and what goes in a project |
| `style.css` | The look, copied from the Wii's settings and data management screens |
| `fonts.css` | M PLUS 1p, embedded (Open Font License, `fonts/OFL.txt`) |
| `js/forwarder-dol.js` | The basic forwarder program, embedded |
| `img/`, `tile.css` | The Wii Menu's frame around the preview. This is Nintendo's artwork, not covered by `LICENSE` |

**Music timing:** sound and animation start separately. Dolphin starts the sound 0.24 s after the animation. A real Wii, filmed, starts it 0.172 s sooner than that. New music therefore gets 172 ms of silence first. One Wii was measured, once.
