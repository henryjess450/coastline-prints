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
  starts before 7:30 am on weekdays or 9 am on weekends. If it can't finish
  tonight, it waits for the next morning.
  If it's longer than a whole day's window, it won't run on its own.
  Change the times in `config/printers.ts` (`onDemand`). To run any
  print later than that, tick **Print it anyway** in Print now. It's remembered
  while the print waits for its time, the printer or a clear plate.
- **"The plate is clear":** press it on Today or Print now and the next print goes without asking the
  camera. It's used up by whatever prints next, even something started on the printer itself.
- **No calibrating every time:** the bed isn't probed before each print; the printer uses the map it saved
  last time. After moving the printer or changing the nozzle, run Calibration on its screen. (Bambu's own
  start routine still does a few seconds of vibration check; there's no switch for that.)
- **Presets:** `slicer/presets` is the A1 Mini's own routines on the Textured PEI Plate, made by
  `scripts/slicer/presets.mjs`. For another plate, change `curr_bed_type` there.
- **Queued prints:** when a print that had to wait starts, its owner gets an email (print page: the live
  status link; order: "on the print bed", even for short prints) and you get a notification.
- **Filament used** counts up while a print runs (the slicer's grams times how far along it is). A stopped
  print keeps what it had used.
- **Several colours (print pages):** a 3MF with more than one colour asks which AMS spool each one prints
  in. All the spools must be the same kind of plastic. Colour changes wipe on a small tower at the back left,
  so the model can be about 130 mm wide at most. Colour changes set by height (as in HueForge) aren't read.
- **Purge line:** drawn on the plate, 3 mm in from the front edge. If a model reaches that far forward, it
  goes on the front lip instead, where Bambu puts it.
- **Notifications:** Admin > Settings > Notifications, on each phone or computer. An iPhone needs the
  admin added to its Home Screen first (Safari > Share > Add to Home Screen) and opened from there.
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

- **Photos.** each print keeps a small picture (`job-photos/`): the MakerWorld listing's photo, else the one inside the 3MF, else the model drawn in its colour. Print now shows it.

- **Asking for a colour.** people can ask for a colour that isn't in the AMS (3 open at a time). You get a notification on Print now. Once that colour is set on a spool in the AMS, the request goes away by itself on both pages and they get an email (or press It's in the AMS).
- **The line.** With two or more prints waiting, Up next on Print now has buttons to move them. New paid orders and your own files still join ahead of print pages, after the ones already in line.
- **Finished email.** When a print from a print page is done, its owner gets an email with a photo from the camera, taken within about a minute, before the plate is cleared.
- **Saved links.** People can save links to print another day, even while the printer is off (60 each).
- **3D preview.** "See it in 3D first" turns the model in the chosen spool's colour and gives its size; models with several colours always show it, in the spools picked for them.
- **Finish times.** Prints in line show when they should be done, on their page, the status page and Up next. It counts the slicer's time, 10 minutes of warm-up, 10 minutes to clear the plate between prints, and the time rules. Nothing shows while the printer is off or a print is waiting for the plate.
- **Multicolour first.** When a MakerWorld listing has a multicolour version, or a zip has a multicolour 3MF, print pages use that one and offer the usual version or the other files. A link to a version that isn't the listing's default is left alone.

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

   then `docker compose up -d`.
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

## Auto-slicing

The Docker image includes OrcaSlicer 2.5.2 (the link is in docker-compose.yml),
so order prints are sliced by the site and arrive in Print now ready to say yes
to. It uses the A1 Mini presets in `slicer/presets` (0.4 nozzle; draft,
standard and fine; Bambu PLA Basic and PETG HF), made from Orca's own Bambu
profiles by `scripts/slicer/presets.mjs` (instructions at its top).

- To use your own presets instead: export them from OrcaSlicer as JSON, put
  them in a folder named `slicer` next to docker-compose.yml (`machine.json`,
  `process-standard.json`..., `filament-PLA.json`...), mount it
  (`- ./slicer:/app/slicer:ro`) and set `SLICER_PROFILES="/app/slicer"` in .env.
- To leave Orca out of the image: `ORCA_APPIMAGE_URL=` (empty) in .env.
- Multicolour (painted 3MF) orders always need slicing by hand.
- If a print shows "The slicer stopped: ...", that message is OrcaSlicer's own.

## LightLab lamps that print themselves

Add the lamp's sliced file (`.gcode.3mf`, exported from Bambu Studio or Orca
for the A1 Mini) to the product's files in the admin. When someone buys a
made-to-order lamp (no stock count), the site sends that file to the printer
by itself, one print per lamp, as long as the customer's colour (the option's
swatch) is loaded in the AMS. It still waits for an empty plate and the time
window. If the colour isn't loaded you get the usual "print this?" email.
With one file per colour, put the colour's name in each file name
(`wave-lamp-yellow.gcode.3mf`).

## Start 3D print

Each order's page has **Start 3D print**: it sends that order's prints through
the same steps as a brand-new order (for orders from before on-demand printing,
or ones you want to redo). Prints it already has are left alone.

## On the printer

- The printer's screen shows a badge instead of the plate picture: the
  Coastline (or LightLab) logo, the customer's first name and last initial, and
  the order number. The print is named "CP-1234-ABCD · Sam R.".
- Each print file is deleted from the printer once the print ends, and once an
  hour anything the site left behind is cleared (only the site's own `cp-...`
  files, never yours).
- Customers get one "on the print bed" email when their order starts (skipped
  for orders under 45 minutes) and one "printed" email when every print in it is
  done (held until 8 am overnight). Edit the wording in Admin > Emails.

## Print pages

A print page is a private page (nothing links to it) where someone sees what's in the AMS
and starts a print. Make them in Admin > Print pages; each lives at `/for/<link>`.
`/luca` goes to Luca's, whatever its link is.

- **Password:** until it's set, nobody can get in. A new one logs them out everywhere.
- **Limits:** prints per month (starts over on the 1st, shop time) and prints in total. Empty
  is no limit. Failed, stopped and removed prints give the turn back.
- **Filament:** each page shows its own grams by month and colour, there and in the admin.
- **MakerWorld login:** shared by every page. MakerWorld only gives files to someone logged in,
  so its links need your account's `token` cookie (the card says where to find it). It's
  checked when you save it, and it runs out after a while. This uses the same address Bambu's
  own apps use, not an official API, so it could change.

They pick a colour, paste a link or add a file (STL, 3MF or a zip of them), and press print once.
The Benchy shows the real progress while it's found, downloaded, sliced for that spool's
material and sent. Links that work: MakerWorld, GitHub, Dropbox, and any link straight to a file.
Printables, Thingiverse, Thangs, Cults3D and MyMiniFactory only let people download, so they add
the file themselves.

Everything is fitted to the A1 Mini: only the model's shape is used and it's sliced with the A1 Mini
presets. Bigger than 175 mm in any direction is refused (it says the largest size that fits), and any
file sliced for another printer, or hanging off the plate, is refused too, including in Print now.

While it prints they see the camera, how far it is and when it's done. "Email me with a status page"
sends a link to that same view, for that one print, to the address set on the page (no address, no
button). The camera shows only while their print is on the bed. The site looks for a new photo every
half second; the A1 Mini's camera takes one about every 2.5 seconds.

Their prints wait in the same line as everything else: orders go first, the plate has to be
clear, and they have to be done by the 9:15 pm cutoff (a longer one waits for morning). One colour per print. Projects with several plates ask which one.

`/dev/print-pages` (dev only) plays the loading screen with made-up progress.
