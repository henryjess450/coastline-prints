# Print now (A1 Mini)

Admin > **Print now** sends prints straight to the Bambu Lab A1 Mini, asks you
before printing customer orders, and keeps the printer from starting on top of
something.

## What it does

- **Press Go:** drop a sliced `.gcode.3mf` on the page, tap the AMS spool, press Go.
- **On-demand orders:** when a paid order lands on the A1 Mini, the site gets it
  ready (it slices it if a slicer is set up, see below), then emails you
  "Print this?" with one button per loaded AMS spool (the closest match to the
  customer's colour is marked). The button opens a page with the plate camera
  and one more button, **Print it**, so nothing prints just because an email
  app opened a link. There's also **Don't print**.
- **Ends before 9:15 pm:** an order print never runs past 9:15 pm and never
  starts before 7 am. If it can't finish tonight, it waits for 7 am tomorrow.
  If it's longer than a whole day's window, it won't run on its own.
  Change the times in `config/printers.ts` (`onDemand`). Your own files can
  ignore the cutoff if you tick the box.
- **Clear plate only:** before anything starts, the site takes a picture with
  the printer's camera and compares it with a photo of the empty plate. If
  anything is on the plate, it doesn't start. You get an email, and it starts
  by itself within a minute of you clearing the plate (if it can still finish
  in time). If the camera can't see the plate, or you haven't saved an
  empty-plate photo, nothing starts by itself. You can still start it yourself
  by ticking "I've looked: the plate is clear".
- **Out of service:** under Machines, take any printer out of service. Customers
  see it greyed out on the order page, orders can't be routed to it (a model
  only it can fit is refused with a note), and nothing gets sent to it.

## Connect the printer (once)

1. On the A1 Mini: **Settings > LAN Only Mode** on, then **Developer Mode** on.
   Newer firmware refuses outside control without Developer Mode. Note the
   **access code** on that screen.
2. Find the printer's IP (Settings > WLAN, or your router) and give it a fixed
   address in the router so it doesn't change.
3. The serial number: Settings > Device.
4. On the PC, add to `C:\coastline-prints\.env`:

   ```
   BAMBU_A1_MINI_HOST="10.0.0.60"
   BAMBU_A1_MINI_SERIAL="0309DA..."
   BAMBU_A1_MINI_CODE="12345678"
   ```

   then `docker compose up -d --build`.
5. Open Admin > Print now. The A1 Mini should say Idle and show the AMS spools.
6. **Clear the plate, then press "This is the empty plate".** Check the dashed
   box covers the plate in the camera picture ("Adjust the checked area").
   Put a small print on the plate and refresh: a print waiting on a cluttered
   plate should say so. If a clean plate gets flagged (shadows, lights),
   raise "Allowed change" a little; if small prints slip through, lower it.

> The A1 Mini's bed moves front to back, so save the empty-plate photo while
> the printer is idle (the bed parks in the same place each time). Redo it if
> you move the printer, swap the plate, or change the lighting a lot.

If the printer says it's offline: check the IP, that the PC and the printer
are on the same network, and that the access code hasn't changed (it changes
if you toggle LAN mode).

If prints upload but don't start, add `BAMBU_FILE_URL_STYLE="ftp"` to .env (some
firmware wants the other file address).

## Auto-slicing (optional)

Without it, order prints arrive as **Needs a sliced file**: slice them in Bambu
Studio and drop the `.gcode.3mf` on that print. With it, the site slices them
for you using OrcaSlicer's command line.

1. In OrcaSlicer on your computer, set up the A1 Mini printer, a process preset
   and a filament preset the way you like them, then export each as JSON
   (the files in OrcaSlicer's `user` presets folder). Put them in a folder
   named `slicer` next to docker-compose.yml:
   - `machine.json`
   - `process.json`, or one per quality: `process-standard.json`, `process-draft.json`, ...
   - `filament-PLA.json`, `filament-PETG.json` (or one `filament.json`)
2. OrcaSlicer must be inside the Docker image. Build with:
   `docker compose build --build-arg ORCA_APPIMAGE_URL=<OrcaSlicer Linux AppImage link from its GitHub releases>`
3. Mount the presets and point the site at them (docker-compose.yml, under `app`):
   `volumes: - ./slicer:/app/slicer:ro` and in .env
   `SLICER_PATH="/opt/orca/AppRun"`, `SLICER_PROFILES="/app/slicer"`.

Multicolour (painted 3MF) orders always need slicing by hand.

The slicer command line hasn't been tried on the PC yet. If a print shows
"The slicer stopped: ...", that message is OrcaSlicer's own.
