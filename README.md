# Dropdown Properties

An Obsidian plugin that shows properties with a limited set of choices as colored pills. Click a pill to pick from a dropdown, or to clear the value. It starts with one property, `priority`.

<img src="docs/screenshots/properties.png" width="488" alt="The Properties panel of a note called Repaint the shed. The priority property is a pink pill that says 3 - Medium.">

## Install

You need Obsidian 1.15.1 or later. The plugin isn't in Obsidian's community plugin list, so install it by hand or with BRAT. BRAT needs a published release. If the [Releases page](https://github.com/LieseOnLife/obsidian-dropdown-properties/releases) is empty, build the plugin and install it by hand.

### By hand

1. Get `main.js`, `manifest.json` and `styles.css`. Either download them from the latest release, or build them: clone this repository and run `npm ci` and `npm run build` in it (use [Node.js 26](#development)). The three files are then in the repository folder.
2. Open your vault's configuration folder: `.obsidian`, unless you changed it. It's hidden, so your file manager may not show it. Inside it, create the folder `plugins/dropdown-properties/` and put the three files there.
3. Restart Obsidian.
4. Go to **Settings → Community plugins**. Turn on community plugins if they're off, then switch on **Dropdown Properties**.

### With BRAT

[BRAT](https://github.com/TfTHacker/obsidian42-brat) is a community plugin that installs other plugins from GitHub and can keep them up to date.

1. Install and enable BRAT.
2. In BRAT's settings, choose **Add beta plugin** and enter `LieseOnLife/obsidian-dropdown-properties`.
3. Pick the latest version and choose **Add plugin**.
4. If it isn't on yet, switch on **Dropdown Properties** under **Settings → Community plugins**.

## Usage

Add a property called `priority` to a note. It shows as a pill in the Properties panel, in Reading view and Live Preview.

Click the pill, or focus it and press Enter or Space, to open the dropdown. Picking an option saves its label as plain text in the note, for example `priority: 2 - High`. **Clear**, below the options, empties the property but keeps it in the note. It only shows when there's a value to clear. Closing the dropdown without picking changes nothing.

<img src="docs/screenshots/dropdown.png" width="354" alt="The open dropdown under a priority pill, with six options from 0 - top in dark pink to 5 - Lowest in pale pink. 3 - Medium has a check mark.">

These are the default options. You can change them in [Settings](#settings).

| Option | Color |
|---|---|
| `0 - top` | `#ad1457` |
| `1 - Highest` | `#d81b60` |
| `2 - High` | `#ec407a` |
| `3 - Medium` | `#f06292` |
| `4 - Low` | `#f48fb1` |
| `5 - Lowest` | `#f8bbd0` |

### In Bases

A Bases table with a `note.priority` column shows the same pills. Picking an option there saves it to that row's note, and **Clear** empties it. Scrolling closes the dropdown.

<img src="docs/screenshots/bases.png" width="652" alt="A Bases table of six household jobs, sorted by priority from 0 - top to 5 - Lowest, each with its colored pill.">

### Values that aren't an option

Showing a value that isn't one of your labels doesn't change it in the note. Click the pill to pick an option instead.

- **Red outline**: any other value, such as `urgent`, `2`, a list, or `true` or `false` from a checkbox. Labels must match exactly, so `2 - high` isn't `2 - High`.
- **Pick priority**: the note has no priority yet.

### Sorting

Options are stored as text, so Bases and Dataview sort them by label: alphabetically, except that Bases compares numbers by their value. The order in the plugin's settings doesn't affect sorting. It sets the order of the dropdown.

With the default labels, an ascending sort puts `0 - top` first. If you write your own labels, start each with a number to keep them in order. Without numbers, `High`, `Low` and `Medium` sort in that order.

When numbers have different lengths, Bases puts `2 - Soon` before `10 - Someday`, and Dataview puts it after. If you use Dataview, give every number as many digits as your highest one: with ten options, `01`, `02`, up to `10`.

If some notes in a Bases table still have `true` or `false`, the sort can come out in the wrong order until you pick an option for each. Without them, notes with an empty or missing priority came last in both ascending and descending order in Obsidian 1.15.1.

## Settings

Under **Settings → Dropdown Properties** you can rename, recolor, add, delete and reorder the options of `priority`. There's no save button: changes save on their own, and open pills update. The options are for this vault only.

The settings tab can't add other properties yet. The settings file, `data.json` in the plugin's folder, can hold several: each has a `name`, which matches whatever its capitals, and its own `options`. Restart Obsidian after editing it by hand.

```json
{
  "properties": [
    { "name": "priority", "options": [{ "label": "High", "color": "#ec407a" }] },
    { "name": "status", "options": [{ "label": "open", "color": "#d81b60" }, { "label": "done", "color": "#f8bbd0" }] }
  ]
}
```

<img src="docs/screenshots/settings.png" width="710" alt="The settings tab. Each of the six options has a pill, a label field, a color swatch, and buttons to move it up, move it down or delete it. Below are Add option and Reset options.">

- Renaming or deleting an option doesn't change your notes. They keep the old label, which gets a red outline while no option matches it.
- Labels can't be blank or repeated. While one is, its row shows an error and nothing is saved.
- You can't delete the last option.
- If Obsidian can't write the settings file, a message says your changes will be lost on restart.
- **Reset options** brings back the six default options after asking you to confirm.

## Limits

- **An Obsidian update can break it.** Obsidian has no official way to change how a property looks, so the plugin relies on Obsidian's internal code. It was tested on Obsidian 1.15.1 and 1.16.2. When it starts, it checks that code. If it finds a change it can't handle, it shows a message and leaves you the standard editor. The check can't catch every change: if properties or notes misbehave after an update, turn the plugin off. Your notes are plain text either way.
- **Some places don't show the pill:** the raw YAML in Source mode, and formula or file columns in Bases.
- **It hasn't been tested on mobile.** Obsidian lets you install it there.

The plugin doesn't change the property's type in Obsidian. If you had set it to Checkbox, it stays Checkbox. Disable the plugin and `priority` shows the standard editor again.

## Development

Use Node.js 26, the version CI uses.

```bash
npm ci
npm run build   # writes main.js
npm run dev     # rebuilds main.js when a source file changes
npm run check   # types and lint
npm test
```

### Try it in a scratch vault

`scripts/dev-vault.sh` builds the plugin and opens it in two scratch vaults with sample notes. It needs macOS, `jq` and Obsidian's command line interface (`obsidian`). Each run resets the sample notes and Base, the property types and the list of enabled plugins in both vaults.

The script can only open vaults Obsidian already knows. If it stops and lists folders, open each one in Obsidian with **Open folder as vault**, then run the script again.

### Cut a release

1. In a pull request, set the new version in `manifest.json` and `package.json`, and add it to `versions.json` with the oldest Obsidian version it supports. Run `npm install` to update `package-lock.json`.
2. After the merge, tag the latest commit on GitHub's `main` with the exact version, without a leading `v`, and push the tag: `git fetch origin && git tag -m 0.2.0 0.2.0 origin/main && git push origin 0.2.0`.
3. The [release workflow](.github/workflows/release.yml) checks, tests and builds the plugin, then creates a draft release with the three files. If the tag isn't the version in `manifest.json`, it fails and creates nothing.
4. Read the draft on the Releases page and publish it.

## License

[MIT](LICENSE)
