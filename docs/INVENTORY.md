# Scan and find your belongings

Barcode scanning, photo entry and QR labels were added after `2026.12.0-rc.1`. That candidate supports manual inventory entry. These instructions apply to the newer source build.

Use Home inventory to record what is inside each box, track equipment, or both. Scan barcodes with an iPhone, an Android phone, a USB reader or a photo. Let AI list what it sees in a box, then review the list before saving.

Barcode scanning, photo reading and labels are coming in the next release. They are not in `2026.12.0-rc.1`.

## Set it up

An administrator installs **Home inventory** in **Settings → Modules**. If it is already installed, open the same page and update it. The update adds optional properties and keeps your items, names and views.

Every entry has a type: **Place**, **Box** or **Item**. Nesting is optional and goes as deep as you like:

- Keep a flat list of equipment with serial numbers and receipts.
- Put items in numbered boxes.
- Build a full path such as Home / Garage / Shelf 2 / Holiday box / Lights.

## Scan

1. Open **Inventory** and choose **Scan**. On a phone the camera starts right away. On a computer the barcode field is ready for a USB reader.
2. Optionally choose where to **Put things in**. Scanning a box or place also selects it.
3. Scan an item. If Lifebase knows the code, open the item, add or remove one, or move it into the selected box. Otherwise name the new item and save it.

Any USB reader that works as a keyboard is supported. Set it to press Enter after each code, which is the usual default. Readers in serial mode are not supported.

Live camera scanning needs an HTTPS address and camera permission. Without either, choose **Barcode photo** or type the code. Lifebase reads EAN, UPC, Code 39, Code 93, Code 128, QR and Data Matrix codes on your device.

### On a phone

- While you view Inventory, the middle button at the bottom becomes **Scan**. Inside a box, it scans into that box.
- A box lists its contents at the top of its page.
- Hold the barcode inside the frame. Codes outside it are ignored.
- The screen stays on while the camera scans, where the browser supports it.
- To open the scanner directly, bookmark `/#/scan` on your Lifebase address or use it in an **Open URLs** action in Shortcuts. On Android, press and hold the installed app and choose **Scan inventory**.

## Fill in from a photo

An administrator chooses the model in **Settings → AI & search**. Photos use the chat model if it accepts images, or [a separate photo model](AI.md#use-a-separate-model-for-photos) for better results.

- **Add from photo** lists the things in an open box. Edit names and quantities, clear anything that is wrong, then add them together. You can create the box at the same time.
- **Fill in from photo** on an item suggests its brand, model and serial number. Saved values are never replaced by a suggestion.

AI can miss or misname things, so check the list. Nothing is saved until you confirm.

Your browser shrinks the photo and removes its location and camera details. Lifebase sends it to your photo or chat provider only when you choose **Find items** or **Fill in details**. Provider charges may apply.

## Print labels

Choose **Labels** in Inventory, or **Print label** on one box. Select the boxes and items you want, then print. Scanning a label with Lifebase or your phone's camera app opens that page. People still need to sign in and have access.

Labels contain your Lifebase address. Print them again if that address changes.

## Look up products online

Product lookup is off by default. A server administrator can set `LIFEBASE_PRODUCT_LOOKUP=upcitemdb` and restart Lifebase. New UPC and EAN codes are then sent to [UPCitemdb](https://www.upcitemdb.com/) to suggest a name, brand and model. Asset tags, photos and account details are never sent.

The free service currently allows about 100 lookups a day and 6 a minute for each server address. Its [terms](https://www.upcitemdb.com/terms) apply to your use.

## API

`POST /api/v1/inventory/items` adds up to 50 items, with an optional new box, in one step. If anything fails, nothing is saved. Send an `Idempotency-Key` header to retry safely for 24 hours. See the [API guide](API.md).
