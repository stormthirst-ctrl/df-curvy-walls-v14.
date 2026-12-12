# DF Curvy Walls – Foundry v14 community patch

An **unofficial** Foundry VTT v14 patch of [DF Curvy Walls](https://github.com/flamewave000/dragonflagon-fvtt/tree/master/df-curvy-walls) by **flamewave000**. It adds Bezier curve, ellipse and rectangle tools to the Walls layer, so you can lay curved walls quickly and set how many segments they use.

All credit for the module goes to flamewave000. This fork only makes the changes needed for Foundry v14. It is not endorsed by or affiliated with DragonFlagon, so please report problems with this patch here, not upstream.

- **Foundry:** v13 and v14 (verified 14.371)
- **Requires:** [libWrapper](https://github.com/ruipin/fvtt-lib-wrapper) and *Library: DF Module Buttons* (included in this repo, installed automatically)

## Install

In Foundry go to **Add-on Modules → Install Module** and paste this manifest URL:

```
https://github.com/stormthirst-ctrl/df-curvy-walls-v14/releases/latest/download/module.json
```

Foundry also installs the patched button library and libWrapper. If you already have the official DF Curvy Walls installed, this replaces it. It uses the same module id, so your settings and keybindings carry over.

## What changed for v14

- Curvy walls use the **Wall Palette** preset you have selected (door, secret door, window, terrain, invisible, ethereal or custom). Without this patch, every curvy wall would come out as a plain wall.
- Walls are created on the **Scene Level** set in the palette, or on the level you are viewing.
- Every wall property is kept on creation, including window thresholds and door animations.
- Preview walls are updated through Foundry's document API.
- You can drag tool handles even when no wall-drawing tool is active.

See [CHANGELOG.md](CHANGELOG.md) for details.

## Usage

Switch to the Walls layer and pick a preset in the Wall Palette. Then choose one of the curvy wall tools: cubic curve, quadratic curve, ellipse or rectangle. Drag on the canvas to place the shape and adjust its handles. Press `+` or `-` to change the number of segments, `Enter` to create the walls, and `Delete` to cancel. Hold `Alt` and click to drop the last-used shape at a point. Hold `Ctrl` and right-click to leave the tool.

## Making a release (maintainers)

1. Update `version` in `module.json` and add a `CHANGELOG.md` entry.
2. Commit and push to `main`.
3. On GitHub, create a **Release** with a tag matching the version, for example `v13.0.2`, and publish it.
4. The **Release** workflow builds `df-curvy-walls.zip` and `lib-df-buttons.zip` and attaches them, together with the manifests, to the release.

## Licence

BSD 3-Clause. See [LICENSE](LICENSE). The original copyright belongs to flamewave000.
