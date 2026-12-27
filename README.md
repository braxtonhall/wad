# Wii Channel Editor

Make or change Wii channels in the browser: banner, icon, music, name and program. Open `index.html`, or put this folder on any web host. There is no build step, and files never leave the browser.

- **Open:** a channel WAD, a `.bnr` (such as a disc's `opening.bnr`) or a saved project, from the button or by dropping it on the page. A `.bnr` has the banner, icon, music and names, so it opens like a blank channel with those: a random ID and no program.
- **Export:** "Export" offers two files. A `.wad` is a channel that can be installed, with its program. A `.bnr` has only the banner, icon, music and names; it needs no program or ID, and after it, changes to those still count as unsaved. It is written in the form discs use.
- **Preview:** the banner with its music, and the icon, in 4:3 and 16:9.
- **Edit:** name (per language), ID, pictures, music and loop points, or take a whole banner, icon or sound from another channel.
- **Layout and animation editor:** opened from the Banner and Icon tabs. It takes over the window until "Done". "Save project" also works from inside.
  - Layout adds, moves, groups, renames and deletes layers: groups, pictures, text and windows. A layer's keyframes move along with it. It opens on the moment when everything has arrived, with a slider for other moments, and says so when a value is different by the end.
  - A layer that can't be seen says why, with a way to the cause.
  - The values panel has the sections Place, Showing, Looks and, in Animation, Effects. A closed one says on its heading what's in it. In Animation each value has a mark: filled for a keyframe at this moment, an outline when it moves, a dot when it doesn't. A field that does nothing for a layer says so. What isn't animated, like edges and the way a layer is drawn, is only in Layout.
  - Forward, Back, Copy, Delete, Group and Ungroup are under the layer list, in both modes. Copy takes everything in a group with it, and all keyframes. The copies have names and materials of their own.
  - When the file has languages, the bar has the one to look at, the list marks layers it hides, and "Shown in" under Showing picks the languages of a layer.
  - Animation sets keyframes on a timeline or on curves, and has ready-made effects. The edge above the timeline can be dragged, or moved with the arrow keys, and the browser remembers it.
  - The layer list and the timeline show layers in the same order. Pointing at a row in either outlines the layer in the picture.
  - Several layers can be picked in the list or, with Shift, in the picture. They then move, hide, copy, delete and take values and effects together. A value they don't share says "Several".
  - The message about a layer that jumps when the loop starts over depends on the cause. "Make it the intro" moves an entrance from the loop to the intro, so that it plays once.
  - The area that was clicked last has the keys, and a white line around it. "Shortcuts", or `?`, lists them.
  - Undo still works after closing the editor and opening it again, until the part's files are changed on its tab or another channel is opened. A saved project doesn't include this history.
- **Text:** its words, font, letter size, spacing, place in its box and colours. The panel says so when the font lacks a letter or a line doesn't fit.
- **Windows:** boxes with a frame that keeps its corners at any size. The frame has no picture, one that's mirrored, one per corner, or corners and sides. Each part has its own picture, colours, turn and keyframes. Pick the part above Looks.
- **Settings:** the Wii's own two fonts can be added there, see below.
- **Program:** the channel's own, a `.dol`, another WAD's whole program, or a basic forwarder that starts a file from the SD card or USB.
- **Start from nothing:** a blank channel has a white banner and icon, silence and a random ID.
- **Projects:** "Save project" saves a .zip that opens here again, with Undo still working.

## What a keyframe can change

Layouts (`.brlyt`) and animations (`.brlan`) are Nintendo's own formats, from the layout library (NW4R) that the Wii Menu, channels and many games use. This is everything an animation can hold. The numbers agree with the [decompiled library](https://github.com/Swiftshine/key/blob/main/src/nw4r/lyt/lyt_animation.h).

| Kind | Numbers | What they change | In the editor |
| --- | --- | --- | --- |
| `RLPA` | 0–2 | Position: X, Y, depth | Position. Not depth, which only shows inside a tilted group |
| | 3–5 | Rotation around X, Y, Z | Tilt (X, Y), Rotation (Z) |
| | 6–7 | Scale | Scale |
| | 8–9 | Size | Size |
| `RLVI` | 0 | Shown or hidden | Visible |
| `RLVC` | 0–15 | Red, green, blue and opacity of each corner | Flash, Tint or Corner colours; Corner opacity |
| | 16 | Opacity of the layer | Opacity |
| `RLMC` | 0–3 | Material: base colour | Base colour, or Tint when it tints the layer, when the material uses it |
| | 4–7 | Its dark end | Flash or Dark parts |
| | 8–11 | Its light end | Light parts, Picture opacity |
| | 12–31 | One more mixing colour, then four constant ones | Colour 3 to 7, when the material uses them |
| `RLTS` | 0–4, per picture | Picture's place, rotation and repeats inside its layer | Looks: Placement for the picture, and the cards for Shine and Mask |
| `RLTP` | 0, per picture | Which picture is shown | Which picture; in the timeline, Picture swaps |
| `RLIM` | 0–4, per ripple | How a picture is bent: place, rotation, strength across and up | Ripple strength, Ripple direction; Ripple push when the file moves it |

Keyframes of `RLVI` and `RLTP` switch at once. All others follow a curve set by each keyframe's value and slope.

**Many keyframes at once:** drag a box over empty rows, or Shift-click (⌘-click on a Mac). They can then be moved, stretched (Alt-drag the first or last one), eased, copied to another moment or layer, reversed and deleted. The panel on the right has the same as numbers to type. Moving them back gives the same bytes as before, unless something else was changed in between.

**Easings:** "Auto" goes smoothly through a keyframe towards its neighbours and never past them. "Overshoot" and "Bounce" add keyframes, so they need 4 frames or more and a value that changes. Between only two keyframes, Auto is the same as Smooth.

**Time:** boxes for a time take seconds (`1.5`, `0:01.50`) or frames (`46f`). "Fit" shows the intro, the loop, where they meet or the picked keyframes. Keyframes too close together to tell apart are drawn as one bar until there's room, and picked as one.

**Music:** the banner's timeline shows its music right under the ruler, with where it starts, where its loop begins and each time it goes back there. It follows the zoom, and clicking it goes to that moment. It shows the first time round: after that the animation's loop and the music's go on separately. Changing the music itself is done on the page's Music tab.

**Zooming the picture:** scroll with Ctrl or ⌘, pinch, press `+`, `-` and `0`, or use the buttons in its corner, up to 16 times. Zoomed in, scrolling moves the picture, as do dragging with Alt or the middle button, and Alt with the arrow keys. "Shortcuts" lists all of it.

## Looks

A material mixes its pictures and colours in up to 16 small steps. The editor shows them as looks, always applied in this order:

| Look | What it does |
| --- | --- |
| Picture, One colour or Corner colours | The base. The last two fill the picture's shape |
| Shine | Adds a second picture's light where the base is light |
| Mask | A picture that hides parts of the layer, by its opacity, its light or both |
| Ripple | A noise picture that bends the picture, the mask or both. It has a strength across and up, a direction, and its own placement, which is what usually moves |
| Corners | Tint multiplies by the corner colours, Flash adds them |
| Brightness | ×1, ×2 or ×4, over everything before it |
| Drawn, Hide below, Another cut-off | How the layer goes over what's behind it, and which opacities are left out |

- "Another cut-off" has every test the Wii can do: two comparisons, and how they go together. It appears once a layer has a cut-off; "Add a look", Hide below, gives it one.
- Opening a file, or changing a colour or picture, never rewrites the steps. Changing a look does.
- Steps count as a look only when both give the same result for a fixed set of test colours. Small differences in the file are kept, and named under "Kept from the file".
- Removing a look also removes its keyframes. The editor says how many first, and one Undo brings all of it back. Colours that aren't used any more stay in the file.
- Brightness comes last, so ×4 has fewer in-between shades than in files that brighten first. Those stay as they are.

### The steps themselves

"2 steps…" at the end of Looks opens the steps in place of the timeline, with the picture as it is after each. A step is one sum for the colour and one for the opacity: a start, plus or minus a blend from one thing to another by a third. Steps can be added, copied, moved and deleted, and three folds hold the rest:

- **Distortion:** which noise bends the step's picture and by which matrix, its precision, wrapping and starting value.
- **Channel swaps:** which channel is read as red, green, blue and opacity.
- **Pictures and coordinates:** up to 8 pictures and 8 sets of coordinates, 4 noises and 3 matrices. Coordinates can come from the layer's corners, from the spot in the layer, or from the corner colours. Nothing that's still used can be taken away; the editor says what uses it.

Looking changes nothing. A change that no look gives turns the material into "Its own mix", and the editor says so. Changing steps leaves keyframes alone, except those of a picture, placement or matrix that's taken away. The steps are for good, also when they're opened in Animation. A file without steps gets the Wii's own written into it at the first change.

## The Wii's fonts

Most text in channels uses a font from the Wii's system files, which isn't in the channel. It belongs to Nintendo, so it isn't here either. Without it, text is drawn with a free stand-in that has about the same widths, and the page says so.

To see the real letters, open Settings (the wrench) and add the Wii's shared font file or the two `.brfna` fonts. Settings says where they are. They're recognised by checksum, stay in this browser, and are never put in an exported channel or a saved project. Some browsers clear such storage after a while without a visit.

## What isn't supported

Whatever the editor can't change stays in the file as it was, unless its layer is deleted or the file is replaced.

The two gaps that matter most for making any channel from nothing:

1. **Numbered animations**, and the script or program in the channel that runs them (see Animations). Not built yet.
2. **Areas**, which can't be added (see Layers). Left out on purpose.

**Animations**

- **Depth (`RLPA` 2):** can't be changed by itself. It does nothing in a flat layout. Inside a tilted group it moves a layer on the screen, and the preview shows that.
- **Numbered animations (`banner_Rso0.brlan` and so on):** in some channels a small script or program of the channel's own changes the banner or icon while the Wii Menu shows it, for example to say that something new has arrived. Of 132 channels looked at, 13 have them, among them Mario Kart Wii, Wii Fit Plus and the Wii Shop, News and Forecast Channels. Mostly each one belongs to a group of layers with the same name (`Rso0`) and moves only that, so they aren't versions of the whole picture but parts that can run by themselves. In Mario Kart Wii they are four messages and two rows of karts.
  - The editor shows the ordinary intro and loop. Where one of them is missing, it takes the first numbered one. The rest can't be seen, edited or added, and the script or program can't be made, changed or run here. So the preview of these channels can differ from the Wii.
  - The files are kept as they are. Changes that would break them are refused: renaming, duplicating or deleting a layer they move or a group with one in it, regrouping that would shift things in them, and adding or removing the intro.
- **Moving keyframes between the intro and the loop:** only when all the picked ones land on the same side. Stretching and reversing stay inside one part.
- **Icon intro:** the icon has one animation. Only the banner can have an intro, so a layer that comes in does so each time round.
- **"Make it the intro":** isn't offered in channels with several animations that have no intro, as adding one would break the others.

**Layers**

- **Text:** only the Wii's two fonts and those already in the channel can be chosen. Other fonts can't be brought in; use a picture of the text. Changing one thing about a text rewrites all of it, so odd leftovers after the words in some files go.
- **Windows:** a frame with another number of pictures than 1, 4 or 8 stays as it is, and the Wii doesn't draw it. A frame's parts can't have a shine, mask, ripple or corner colours of their own: the Wii gives them one set of picture coordinates and white corners.
- **Areas (`bnd1`):** can be moved and renamed, not added. This is on purpose and won't change: they're invisible boxes that a game's code uses to check where the pointer is, and they do nothing in a channel.
- **Pasting:** layers can be pasted only into the banner or icon they were copied from.
- **Copies of layers that share a material with a layer outside the copy:** the copy gets its own. If the shared one has keyframes, and they belong to the other layer, the copy doesn't get those.
- **New languages:** "Shown in" offers the languages the file has. More can't be added, and a banner or icon without any doesn't get the choice.
- **Layout size:** can't be changed.

**Materials**

- **Colour mixing:** done with looks or step by step, see above. A material that no look matches is "Its own mix": its colours, pictures and steps can be changed, and "Start over" replaces all of it.
- **More pictures:** a layer can have a picture, a shine, a mask and a ripple. Others are added and removed in the steps.
- **Looks on text:** its colours, how it's drawn and the cut-off can be changed. It can't have a shine, mask or ripple. The Wii doesn't use the steps of a text, so they're shown but can't be changed.
- **Sharing:** when two layers use one material, changing its colours or pictures in Layout changes both. The panel says so, and "Make its own copy" ends it. A keyframe for them only works on the first of the two, as in the library, so the editor only offers it there. Not checked on a Wii.

**Preview**

- **Text** in the Wii's fonts is drawn with a stand-in until they're added in Settings. Fonts inside the channel are drawn as they are. The News Channel's two fonts have older names, and count as the same two.
- **Generated picture coordinates** from the spot in the layer and from the corner colours are drawn. Those from normals or bumps are drawn as ordinary ones, and the steps say so beside them. All the channels tried so far use only the corners, and at most four pictures.
- **Drawing with bitwise sums:** browsers can't do most of them, so the layer is drawn as if it covered everything. The panel says so beside the choice.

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
| `js/layout.js`, `js/render.js` | Layouts, animations, where layers end up, warnings; WebGL drawing |
| `js/font.js` | Reads the Wii's fonts, picks one or its stand-in, and places letters as the Wii does |
| `js/settings.js` | The Settings page: adding fonts, and keeping them in this browser |
| `fonts/banner-sans.js`, `fonts/banner-serif.js` | The stand-ins, made from free fonts (Open Font License, `fonts/OFL.txt`). Loaded only when a text needs them |
| `js/looks.js` | Reads a material's mixing steps as looks, and writes looks as steps. The same whole-number sum as the Wii's |
| `js/blank.js` | Makes the blank channel |
| `js/edit.js` | Writes layouts and animations: keyframes, one or many at a time, easing, layers, mixing steps, adding or removing an intro, moving an entrance to it. Checks what would break a channel's other animations |
| `js/studio.js` | The layout and animation editor's screen |
| `js/steps.js` | Its panel with a material's mixing steps |
| `js/zip.js` | Reads and writes .zip files |
| `js/app.js` | The page, and what goes in a project |
| `style.css` | The look, copied from the Wii's settings and data management screens |
| `fonts.css` | M PLUS 1p, embedded (Open Font License, `fonts/OFL.txt`) |
| `js/forwarder-dol.js` | The basic forwarder program, embedded |
| `img/`, `tile.css` | The Wii Menu's frame around the preview. This is Nintendo's artwork, not covered by `LICENSE` |

**Music timing:** sound and animation start separately. Dolphin starts the sound 0.24 s after the animation. A real Wii, filmed, starts it 0.172 s sooner than that. New music therefore gets 172 ms of silence first. One Wii was measured, once.
