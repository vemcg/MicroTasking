/**
 * Copyright (c) 2026 Vern McGeorge. All rights reserved.
 * Updated 2026-09-24, after version v0.2.0-82 synchronization-improvements 2026-09-25
 *
 * MicroTasking - One-Click Google Apps Script to Populate your Google Sheet
 *
 * INSTRUCTIONS:
 * 1. Open YOUR copy of the Sheet (File -> Make a copy of the template first).
 * 2. In that copy: Extensions -> Apps Script. This must be the Sheet-bound editor, NOT a
 *    standalone script.google.com project - the script acts on the Sheet it is bound to.
 * 3. Delete any code in the editor, paste this entire file, and Save (Ctrl+S).
 * 4. In the toolbar function picker choose "setupMicroTaskingSheet", then click "Run".
 * 5. First run only: an "Authorization required" dialog appears. Review permissions -> pick your
 *    account -> "Advanced" -> "Go to <project> (unsafe)" -> Allow. If nothing pops up, the
 *    browser blocked the popup - allow popups for script.google.com and Run again.
 * 6. It finishes in a few seconds and shows a toast in the Sheet. No add-ons or libraries are
 *    needed, it works on a blank spreadsheet, and the Sheet needs no particular name.
 * 7. Reload the Sheet. From then on there's a "MicroTasking" menu:
 *      - "Repair headers & triggers": non-destructive - headers any tab that lacks one and
 *        (re)installs the edit triggers. Run this once in every copy, and after adding tabs.
 *      - "Rebuild everything from template": the full setupMicroTaskingSheet (wipes the built-in
 *        category tabs back to the canonical task list).
 * 8. OPTIONAL, only needed for "Refer to ActiveTasks" (MicroTasking) / referred-item actions
 *    (ActiveTasks): in this same editor, Deploy -> New deployment -> pick type "Web app" -> Execute
 *    as "Me", Who has access "Anyone with the link" -> Deploy. Paste the URL it gives you into
 *    both apps' Settings ("Apps Script Web App URL"). One deployment per Sheet copy; re-running
 *    "Repair headers & triggers"/"Rebuild everything from template" later doesn't require
 *    re-deploying. See SPEC.md "Sheet connection & API (Apps Script Web App)".
 *
 * The live behavior (auto-header a new tab, checkbox-on-type, master A1 toggle) runs on TWO
 * *installable* triggers (onGridChange_, onSheetEdit_) that setupMicroTaskingSheet / repairSheet_
 * install. Installable (not simple `onEdit`) because a simple trigger fires unreliably in a copy
 * of the template - which is why every copy must run one of the menu items once. The auth prompt
 * mentions managing triggers for this reason.
 *
 * If "Running..." never ends: open Executions (clock icon, left sidebar) to see whether the run
 * actually finished or errored. onOpen / onSheetEdit_ / onGridChange_ / addRowCheckbox_ /
 * repairSheet_ / ensureTaskIds_ / ensureCategoryId_ are triggers or menu handlers - don't run
 * them by hand.
 *
 * DEV BRANCH NOTE (sheet-surrogate-keys): this adds a persistent, random per-row "Task ID" (hidden
 * column F) and a persistent per-tab "categoryId" (Sheet-level Developer Metadata, not a cell -
 * see ensureCategoryId_) - see the exploration in chat: identity today is (tab name, description
 * text), which breaks the moment either is edited by hand. Script-only so far: doGet/doPost, both
 * apps, and the wire contract are untouched - this branch only generates and maintains the ids so
 * they can be inspected/tested directly in a Sheet first (menu: "Dev: List task/category IDs").
 * Not pushed to the shared template or any live deployment.
 *
 * MAINTAINER NOTE: this file is the source of truth and is pushed to the bound Apps Script
 * project of the shared template Sheet with `npm run push:sheet` (clasp). See .clasp.json.
 * `clasp push` uploads the code only - still open the editor and Run "setupMicroTaskingSheet"
 * once to (re)build the tabs. End users who copy the template still paste this file by hand.
 */

// Origin version of this template. Keep in sync with buildVersionBase in app/build.gradle.kts.
var TEMPLATE_VERSION = "0.2.1";

function setupMicroTaskingSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error(
      "No active spreadsheet. Open this from Extensions -> Apps Script inside your Sheet, " +
      "not as a standalone script.google.com project."
    );
  }

  // Keep the spreadsheet's own name stable ("MicroTasking Task Pool Template"); the version
  // lives in README row 2, not the title.
  ss.rename("MicroTasking Task Pool Template");

  var today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");

  // 1. Create or select README tab (ALL CAPS)
  var readmeSheet = ss.getSheetByName("README") || ss.insertSheet("README", 0);
  readmeSheet.clear();

  // Keep this text in sync with README_CONTENT in scripts/generate_sheet_template.py.
  var readmeData = [
    ["MICROTASKING TASK POOL TEMPLATE"],
    ["Template version: " + TEMPLATE_VERSION + "  (set up " + today + ")"],
    [""],
    ["Welcome to your MicroTasking Task Pool spreadsheet!"],
    [""],
    ["TWO APPS SHARE THIS SHEET:"],
    ["   - MicroTasking (Android): periodically prompts you with a random task from the tabs below, pulled from your checked/enabled rows."],
    ["   - ActiveTasks (Android, optional companion app): a traditional to-do list. It only shows tasks you've explicitly referred to it from MicroTasking's task queue ('Refer to ActiveTasks') - it does not mirror every row in this sheet. See section 4 below if you use it."],
    [""],
    ["HOW TO USE THIS SPREADSHEET:"],
    [""],
    ["1. CATEGORIES (TABS):"],
    ["   - Each tab at the bottom is a category (e.g. Decluttering, Cleaning, Paperwork, Finances, Health, Errands)."],
    ["   - You can add, rename, delete, and rearrange tabs."],
    ["   - Tab order sets the odds: tasks in your leftmost enabled category are about twice as likely to be assigned as tasks in your rightmost enabled category, sliding linearly in between. Enable or disable categories in the app's settings."],
    [""],
    ["2. COLUMNS IN TASK TABS:"],
    ["   - Column A (Enabled): each task row has a checkbox. Checked = the app may suggest it; unchecked = still imported, but never suggested. Typing a description in column B adds the checkbox automatically; clearing a row's description deletes the whole row. Cell A1 is the master toggle for the whole tab."],
    ["   - Column B (Description): The text description of the micro-task."],
    ["   - Column C (Link): Optional URL (e.g. video tutorial, document, or web tool)."],
    ["   - The order of task rows within a tab does not affect how often a task is assigned."],
    [""],
    ["3. SYNCING WITH THE APP:"],
    ["   - Set Share permissions to 'Anyone with the link can view'."],
    ["   - Paste your Sheet URL into the onboarding page to generate your custom QR code."],
    ["   - In the MicroTasking app, tap Settings -> Google Sheet Connection -> Scan Sheet QR Code, then Save Settings."],
    [""],
    ["4. REFERRING A TASK TO ACTIVETASKS (OPTIONAL):"],
    ["   - Only needed if you also use the ActiveTasks companion app. In this Sheet's Extensions -> Apps Script editor: Deploy -> New deployment -> Web app -> Execute as Me, Who has access Anyone with the link -> Deploy."],
    ["   - Paste the resulting URL into both apps' Settings ('Apps Script Web App URL')."],
    ["   - This adds two hidden columns (Importance, Urgency) to each task tab - don't unhide or edit them by hand, both apps manage them."]
  ];

  readmeSheet.getRange(1, 1, readmeData.length, 1).setValues(readmeData);
  // Bold the title, the version stamp, and every section heading (the rows that end with a colon)
  // - matched by content so inserting a line above doesn't silently shift the wrong rows bold.
  for (var r = 0; r < readmeData.length; r++) {
    if (r < 2 || /:\s*$/.test(readmeData[r][0])) {
      readmeSheet.getRange(r + 1, 1).setFontWeight("bold");
    }
  }
  readmeSheet.getRange("A1").setFontSize(14);
  // Fixed, on-screen-friendly width + wrap so every line shows in full instead of autoResize
  // blowing the column out to the length of the longest sentence.
  readmeSheet.setColumnWidth(1, 700);
  readmeSheet.getRange(1, 1, readmeData.length, 1).setWrap(true);

  // Categories data
  var categories = [
    {
      name: "Decluttering",
      tasks: [
        ["Find 3 things you don't need and throw them away.", ""],
        ["Clear off one flat surface completely (desk, counter, nightstand).", ""],
        ["Empty one trash/recycling bin that isn't empty yet.", ""],
        ["Sort the mail pile into keep / recycle / shred.", ""],
        ["Put away 5 items that are out of place.", ""],
        ["Empty your bag or pockets and toss any trash/receipts inside.", ""],
        ["Clear expired or unused items off one shelf.", ""],
        ["Delete 10 apps or photos you don't need from your phone.", ""],
        ["Toss expired food from the fridge door or one shelf.", ""],
        ["Gather stray cords/cables into a pile and toss the broken ones.", ""],
        ["Clear out one kitchen drawer.", ""],
        ["Sort through the stack of papers on your desk.", ""],
        ["Go through your closet and pull 5 items to donate.", ""],
        ["Wipe down and organize one bathroom cabinet or drawer.", ""],
        ["Consolidate duplicate pantry items (spices, condiments, etc.).", ""],
        ["Sort your sock/underwear drawer; pair or toss the unmatched ones.", ""],
        ["Clear off and reorganize one bookshelf.", ""],
        ["Go through your car's glovebox and center console.", ""],
        ["Sort through \"the junk drawer.\"", ""],
        ["Organize shoes by the front door; remove pairs you don't wear.", ""],
        ["Clean out one section of your closet and bag up donations.", ""],
        ["Go through a box you haven't opened in months.", ""],
        ["Fully declutter your desktop workspace — cables, papers, supplies.", ""],
        ["Sort through your bathroom counter/cabinet and toss old products.", ""],
        ["Go through your bookshelf and box up books to donate.", ""],
        ["Clear out the top of the fridge or a high cabinet you avoid.", ""],
        ["Sort the linen closet — towels/sheets you don't use.", ""],
        ["Go through the garage or entryway and remove items that don't belong there.", ""]
      ]
    },
    {
      name: "Cleaning",
      tasks: [
        ["Wipe down the kitchen counters.", ""],
        ["Wipe down the bathroom sink and faucet.", ""],
        ["Spot-clean one mirror or window.", ""],
        ["Wipe down the stovetop.", ""],
        ["Quick sweep of one room's floor.", ""],
        ["Wipe down light switches and door handles.", ""],
        ["Rinse the dishes sitting in the sink.", ""],
        ["Wipe down the microwave inside and out.", ""],
        ["Vacuum one room.", ""],
        ["Clean the toilet.", ""],
        ["Wipe down kitchen appliance exteriors (fridge, toaster, etc.).", ""],
        ["Sweep and mop one small floor area (kitchen/bathroom).", ""],
        ["Dust one room's surfaces (shelves, tables).", ""],
        ["Clean the shower or tub.", ""],
        ["Wipe down baseboards in one room.", ""],
        ["Deep-wipe the inside of the microwave, including the turntable.", ""],
        ["Vacuum and mop an entire room.", ""],
        ["Deep clean the bathroom (toilet, sink, tub, mirror).", ""],
        ["Clean the inside of the refrigerator.", ""],
        ["Wash a full sink of dishes.", ""],
        ["Clean the windows in one room, inside and out.", ""],
        ["Dust and wipe down all furniture in one room.", ""],
        ["Clean out and wipe down the oven interior (surface level).", ""]
      ]
    },
    {
      name: "Paperwork",
      tasks: [
        ["Open and sort today's mail.", ""],
        ["Shred one pile of old documents.", ""],
        ["File one document that's been sitting out.", ""],
        ["Update one contact's info in your phone.", ""],
        ["Set a reminder for one upcoming due date or bill.", ""],
        ["Unsubscribe from 3 unwanted emails or newsletters.", ""],
        ["Scan or photograph one important document for your records.", ""],
        ["Pay one outstanding bill.", ""],
        ["Sort through a stack of paperwork into keep/file/shred.", ""],
        ["Renew or schedule renewal of one subscription, license, or registration.", ""],
        ["Fill out one pending form.", ""],
        ["Update your calendar with upcoming appointments or deadlines.", ""],
        ["Organize digital files on your desktop into folders.", ""],
        ["Review and respond to one important email you've been avoiding.", ""],
        ["Set up autopay or reminders for a recurring bill.", ""],
        ["Organize a full folder or drawer of physical documents.", ""],
        ["Review your subscriptions and cancel the ones you don't use.", ""],
        ["Complete one section of a longer form (taxes, insurance, etc.).", ""],
        ["Back up your important files or photos.", ""],
        ["Draft and send one email you've been putting off.", ""]
      ]
    },
    {
      name: "Finances",
      tasks: [
        ["Check your bank account balance and recent transactions.", ""],
        ["Log one recent expense in your budget or app.", ""],
        ["Move a small amount into savings.", ""],
        ["Check for any unexpected charges on your statement.", ""],
        ["Review one upcoming bill's due date.", ""],
        ["Round up loose cash or coins and put them into savings.", ""],
        ["Categorize last week's transactions in your budgeting app.", ""],
        ["Compare prices on one recurring expense (insurance, phone plan, etc.).", ""],
        ["Review your credit card statement for errors.", ""],
        ["Set or adjust a budget for one spending category.", ""],
        ["Check your credit score.", ""],
        ["Cancel one unused subscription or service.", ""],
        ["Reconcile your budget for the week or month.", ""],
        ["Research and compare rates for one bill (insurance, utilities).", ""],
        ["Review your retirement or investment account balances.", ""],
        ["Set up or adjust automatic transfers to savings or investments.", ""],
        ["Create or update a simple monthly budget.", ""],
        ["Review your net worth (assets minus debts).", ""]
      ]
    },
    {
      name: "Health",
      tasks: [
        ["Take today's medication or vitamins.", ""],
        ["Schedule a doctor or dentist appointment you've been putting off.", ""],
        ["Refill one prescription.", ""],
        ["Do a quick stretch routine.", ""],
        ["Drink a full glass of water and refill your water bottle.", ""],
        ["Log today's meals or water in a health app.", ""],
        ["Do 20 pushups/squats or a short burst of exercise.", ""],
        ["Go for a short walk.", ""],
        ["Do a full stretching routine.", ""],
        ["Prep a healthy snack or meal for tomorrow.", ""],
        ["Call to confirm or reschedule an upcoming appointment.", ""],
        ["Do a quick home workout video.", ""],
        ["Organize your medicine cabinet and check expiration dates.", ""],
        ["Go for a brisk walk or short jog.", ""],
        ["Do a full home workout session.", ""],
        ["Meal-prep one healthy dish for the week.", ""],
        ["Research and book a needed medical or dental appointment.", ""],
        ["Organize your health records or insurance documents.", ""]
      ]
    },
    {
      name: "Errands",
      tasks: [
        ["Add missing items to your grocery list.", ""],
        ["Take out the trash/recycling.", ""],
        ["Start the errand of putting gas in the car if it's low.", ""],
        ["Gather items that need to be returned to a store.", ""],
        ["Water your plants.", ""],
        ["Bring in the mail or packages.", ""],
        ["Set aside a bag of items to donate or drop off.", ""],
        ["Pack a return package and prepare the shipping label.", ""],
        ["Drop off or pick up dry cleaning.", ""],
        ["Wash the car (quick exterior rinse).", ""],
        ["Take pets for a quick walk, feed them, and refill supplies.", ""],
        ["Organize your car — remove trash, wipe down surfaces.", ""],
        ["Prepare a grocery list and meal plan for the week.", ""],
        ["Do a full grocery run for a few essential items.", ""],
        ["Take a bag of donations to a donation center.", ""],
        ["Wash and detail the interior of your car.", ""],
        ["Run multiple small errands in one trip (post office, pharmacy, store).", ""],
        ["Take pets to a grooming or vet appointment.", ""]
      ]
    }
  ];

  for (var c = 0; c < categories.length; c++) {
    var cat = categories[c];
    var sheet = ss.getSheetByName(cat.name) || ss.insertSheet(cat.name);
    sheet.clear();

    // A1 is the master toggle; rows 2+ are independent, but can all be synced together.
    applyCategoryTabHeader_(sheet);

    var numTasks = cat.tasks.length;
    if (numTasks > 0) {
      // Set Column B (description) and Column C (link)
      sheet.getRange(2, 2, numTasks, 2).setValues(cat.tasks);
      
      // Each task row gets its own independent checkbox, while A1 remains the master toggle.
      var rowValues = [];
      for (var i = 0; i < numTasks; i++) {
        rowValues.push([true]);
      }
      var checkboxRange = sheet.getRange(2, 1, numTasks, 1);
      checkboxRange.setValues(rowValues);
      checkboxRange.insertCheckboxes();

      // Keep the master checkbox in A1 synchronized with the whole tab.
      var masterToggle = sheet.getRange("A1");
      if (!masterToggle.getValue()) {
        checkboxRange.setValues(Array(numTasks).fill([false]));
      }
    }
  }

  // Delete default Sheet1 if present
  var sheet1 = ss.getSheetByName("Sheet1");
  if (sheet1 && ss.getSheets().length > 1) {
    ss.deleteSheet(sheet1);
  }

  // Header any extra tabs the user added by hand (e.g. on mobile, where the edit triggers never
  // run) that don't have a header yet. Re-running setup is the reliable way to fix those up.
  ss.getSheets().forEach(function (sheet) {
    if (sheet.getName() === "README") return;
    if (String(sheet.getRange("B1").getValue()).trim() === "Description") return;
    applyCategoryTabHeader_(sheet);
  });

  // Install the installable onChange + onEdit triggers that drive the live behavior.
  ensureTriggers_();

  // toast(), not getUi().alert(): a toast is non-blocking and needs no UI context. alert() blocks
  // waiting for a click in the *spreadsheet* tab, which looks exactly like the script "hanging"
  // if you're still looking at the Apps Script editor.
  ss.toast(
    "README + " + categories.length + " category tabs ready, triggers installed. Reload for the MicroTasking menu.",
    "MicroTasking setup complete", 6
  );
}

/**
 * Writes the standard category-tab header and column widths: A1 = master checkbox (checked),
 * B1 = "Description", C1 = "Link", header row bold + centered, columns sized 40 / 500 / 250.
 * Idempotent - safe to re-run on a tab that already has it.
 */
function applyCategoryTabHeader_(sheet) {
  sheet.getRange("A1").insertCheckboxes();
  sheet.getRange("A1").setValue(true);
  sheet.getRange("B1").setValue("Description");
  sheet.getRange("C1").setValue("Link");
  sheet.getRange("A1:C1").setFontWeight("bold").setHorizontalAlignment("center");
  sheet.setColumnWidth(1, 40);
  sheet.setColumnWidth(2, 500);
  sheet.setColumnWidth(3, 250);
  ensurePlainTextDescriptions_(sheet);
  ensureReferralColumns_(sheet);
  ensureTaskIds_(sheet);
  ensureOwnerColumns_(sheet);
  ensureCategoryId_(sheet);
}

/**
 * Hardening (PUNCH_LIST "Harden against user edits to the shared Sheet"): pre-formats columns B
 * (Description) and C (Link) as Plain Text, so typing something that looks like a formula (e.g.
 * "=1+1") is stored as that literal text instead of Sheets silently evaluating it into a
 * confusing, wrong value that neither app can ever recover the original text from. Only protects
 * *future* typing - it can't retroactively fix a cell that already evaluated a formula (the
 * result is already computed and stored; re-typing the cell is the only fix for that one).
 * Idempotent - `setNumberFormat` never touches existing cell values, only how new input into that
 * cell is interpreted, so this is safe to re-run on a tab of real data at any time.
 */
function ensurePlainTextDescriptions_(sheet) {
  sheet.getRange("B2:C").setNumberFormat("@");
}

/**
 * Adds/repairs the D (Importance) / E (Urgency) columns MicroTasking's "Refer to ActiveTasks" feature
 * and ActiveTasks's own triage both write through the doPost endpoints below (see SPEC.md "Task
 * referral to ActiveTasks" / "Sheet connection & API"). Both columns are hidden and covered by a
 * warning-only protected range - not a hard lock (a warning-only protection doesn't block
 * script-driven edits at all, only shows a click-through warning in the Sheets UI), just enough
 * to keep an accidental manual edit from silently corrupting referral state. Idempotent - safe to
 * re-run on a tab that already has it (unlike applyCategoryTabHeader_'s caller in repairSheet_,
 * this one is NOT gated behind "does this tab already have a header", so re-running setup/repair
 * upgrades a tab created before this feature existed).
 */
function ensureReferralColumns_(sheet) {
  sheet.getRange("D1").setValue("Importance");
  sheet.getRange("E1").setValue("Urgency");
  sheet.getRange("D1:E1").setFontWeight("bold").setHorizontalAlignment("center");
  if (!sheet.isColumnHiddenByUser(4)) sheet.hideColumns(4);
  if (!sheet.isColumnHiddenByUser(5)) sheet.hideColumns(5);

  var range = sheet.getRange("D2:E");
  var alreadyProtected = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).some(function (p) {
    return p.getRange().getA1Notation() === range.getA1Notation();
  });
  if (!alreadyProtected) {
    range.protect()
      .setDescription("MicroTasking/ActiveTasks referral state - edit via the apps, not by hand")
      .setWarningOnly(true);
  }
}

/**
 * DEV (sheet-surrogate-keys): adds/repairs a hidden, warning-protected "Task ID" column (F) - a
 * random, content-independent token stamped once per row and never recomputed, so a task keeps
 * its identity across a description rename. Unlike Importance/Urgency, nothing reads this column
 * yet (doGet/doPost are untouched on this branch); it only exists so the id-generation and
 * dedupe behavior below can be tested directly in a Sheet.
 *
 * Idempotent, and safe to re-run any time: a blank cell (new row, or a tab that predates this
 * column) gets a fresh id; an id that turns out to be duplicated - the case this branch exists to
 * test, since a whole-row copy/paste carries the hidden cell along with the visible ones - is
 * re-minted on every row after the first that shares it, so two rows never end up meaning "the
 * same task" by accident.
 */
function ensureTaskIds_(sheet) {
  sheet.getRange("F1").setValue("Task ID");
  sheet.getRange("F1").setFontWeight("bold").setHorizontalAlignment("center");
  if (!sheet.isColumnHiddenByUser(6)) sheet.hideColumns(6);

  var idRange = sheet.getRange("F2:F");
  var alreadyProtected = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).some(function (p) {
    return p.getRange().getA1Notation() === idRange.getA1Notation();
  });
  if (!alreadyProtected) {
    idRange.protect()
      .setDescription("MicroTasking/ActiveTasks task identity - edit via the apps, not by hand")
      .setWarningOnly(true);
  }

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  var descriptions = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
  var ids = sheet.getRange(2, 6, lastRow - 1, 1).getValues();
  var seen = {};
  var changed = false;
  for (var i = 0; i < ids.length; i++) {
    if (String(descriptions[i][0]).trim().length === 0) continue; // no description yet - onSheetEdit_ stamps an id the moment one lands
    var id = String(ids[i][0]).trim();
    if (!id || Object.prototype.hasOwnProperty.call(seen, id)) {
      id = Utilities.getUuid();
      ids[i][0] = id;
      changed = true;
    }
    seen[id] = true;
  }
  if (changed) sheet.getRange(2, 6, ids.length, 1).setValues(ids);
}

/**
 * Task ownership + repeat date (SPEC.md "Ownership and repeat date"): hidden, warning-protected
 * columns G ("Owner") and H ("Repeat At").
 *   - G holds OWNER_MICROTASKING or OWNER_ACTIVETASKS: which app the task belongs to. A blank cell
 *     is claimed here by the one existing rule - importance/urgency set means ActiveTasks, else
 *     MicroTasking - so after a repair pass no described row is unowned. An explicit value is never
 *     overwritten by that rule.
 *   - H holds the earliest moment the task may be shown again, as a plain number of microseconds
 *     since the epoch (the apps write local midnight of the chosen day), or blank for "no repeat".
 *     Number format "0" so Sheets never renders ~1.8e15 in scientific notation.
 * Idempotent, safe to re-run any time, never touches a row that has no description yet.
 */
function ensureOwnerColumns_(sheet) {
  sheet.getRange("G1").setValue("Owner");
  sheet.getRange("H1").setValue("Repeat At");
  sheet.getRange("G1:H1").setFontWeight("bold").setHorizontalAlignment("center");
  if (!sheet.isColumnHiddenByUser(7)) sheet.hideColumns(7);
  if (!sheet.isColumnHiddenByUser(8)) sheet.hideColumns(8);
  sheet.getRange("H2:H").setNumberFormat("0");

  var range = sheet.getRange("G2:H");
  var alreadyProtected = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).some(function (p) {
    return p.getRange().getA1Notation() === range.getA1Notation();
  });
  if (!alreadyProtected) {
    range.protect()
      .setDescription("MicroTasking/ActiveTasks owner + repeat date - edit via the apps, not by hand")
      .setWarningOnly(true);
  }

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return;
  var count = lastRow - 1;
  var descriptions = sheet.getRange(2, 2, count, 1).getValues();
  var priorities = sheet.getRange(2, 4, count, 2).getValues();
  var owners = sheet.getRange(2, 7, count, 1).getValues();
  var changed = false;
  for (var i = 0; i < count; i++) {
    if (String(descriptions[i][0]).trim().length === 0) continue;
    if (String(owners[i][0]).trim() !== "") continue;
    owners[i][0] = ownerByRule_(priorities[i][0], priorities[i][1]);
    changed = true;
  }
  if (changed) sheet.getRange(2, 7, count, 1).setValues(owners);
}

var OWNER_MICROTASKING = "MicroTasking";
var OWNER_ACTIVETASKS = "ActiveTasks";

/** The ownership rule for an unclaimed row: has importance or urgency -> ActiveTasks, else MicroTasking. */
function ownerByRule_(importance, urgency) {
  return (importance === "" && urgency === "") ? OWNER_MICROTASKING : OWNER_ACTIVETASKS;
}

/** The row's owner: the stored value when it is one of the two names, else what the rule says. */
function effectiveOwner_(stored, importance, urgency) {
  var value = String(stored).trim();
  return (value === OWNER_MICROTASKING || value === OWNER_ACTIVETASKS) ? value : ownerByRule_(importance, urgency);
}

/** Repeat At cell -> number of microseconds, or null when blank/not a number. */
function repeatMicros_(cell) {
  if (cell === "" || cell === null) return null;
  var n = Number(cell);
  return isFinite(n) ? n : null;
}

/**
 * DEV (sheet-surrogate-keys): the TAB's own persistent id, as opposed to ensureTaskIds_'s per-row
 * ids - stored as Sheet-level Developer Metadata rather than a cell. Metadata isn't shown
 * anywhere in the Sheets UI and can't be pasted over, which fits "the tab's own identity" better
 * than a cell would (row 1 of column F is already a literal header label, "Task ID", matching
 * Description/Link/Importance/Urgency - a tab-level fact doesn't belong on that same row, and
 * would be exactly as vulnerable to an accidental paste as the row ids above). Idempotent.
 */
function ensureCategoryId_(sheet) {
  var existing = sheet.getDeveloperMetadata().filter(function (m) { return m.getKey() === "categoryId"; });
  if (existing.length > 0) return;
  sheet.addDeveloperMetadata("categoryId", Utilities.getUuid());
}

/** DEV (sheet-surrogate-keys): the tab's id from ensureCategoryId_, or null if not stamped yet. */
function categoryId_(sheet) {
  var entries = sheet.getDeveloperMetadata().filter(function (m) { return m.getKey() === "categoryId"; });
  return entries.length > 0 ? entries[0].getValue() : null;
}

/**
 * Adds the "MicroTasking" menu. onOpen is a simple trigger, so this alone needs no authorization -
 * the menu items it points at do, the first time they run. This is the reliable entry point in a
 * *copy* of the template (installable triggers and prior authorization never survive File → Make
 * a copy, so a fresh copy has no working automation until one of these is run once).
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("MicroTasking")
    .addItem("Repair headers & triggers", "repairSheet_")
    .addItem("Rebuild everything from template", "setupMicroTaskingSheet")
    .addSeparator()
    .addItem("Dev: List task/category IDs", "listIds_")
    .addItem("Dev: Self-test taskId lookup", "selfTestTaskIdLookup_")
    .addToUi();
}

/**
 * Non-destructive fix-up: header any tab that's missing one, and (re)install the edit triggers.
 * Safe to run any time - it never clears existing task rows. This is what a copy's owner runs
 * once after File → Make a copy, or after adding tabs on mobile where the triggers don't fire.
 */
function repairSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.getSheets().forEach(function (sheet) {
    if (sheet.getName() === "README") return;
    if (String(sheet.getRange("B1").getValue()).trim() === "Description") {
      // Header already present - still make sure a tab created before the referral feature
      // existed gets upgraded with the Importance/Urgency columns, before task ids existed gets
      // those backfilled (DEV, sheet-surrogate-keys), with any copy/paste duplicate re-minted,
      // and before the plain-text hardening existed gets that applied too.
      ensurePlainTextDescriptions_(sheet);
      ensureReferralColumns_(sheet);
      ensureTaskIds_(sheet);
      ensureOwnerColumns_(sheet);
      ensureCategoryId_(sheet);
      return;
    }
    applyCategoryTabHeader_(sheet);
  });
  var installed = ensureTriggers_();
  ss.toast(
    installed ? "Headers checked; edit triggers installed." : "Headers checked; edit triggers already set.",
    "MicroTasking", 5
  );
  // DEV (sheet-surrogate-keys): prove the taskId-based doPost path actually works every time
  // headers/ids get repaired, without a separate manual step.
  selfTestTaskIdLookup_();
}

/** DEV (sheet-surrogate-keys): {sheet, row, taskId} for the first task row found with a non-blank id, or null. */
function findAnyTaskIdRow_() {
  var sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  for (var s = 0; s < sheets.length; s++) {
    var sheet = sheets[s];
    if (sheet.getName() === "README") continue;
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) continue;
    var ids = sheet.getRange(2, 6, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      var id = String(ids[i][0]).trim();
      if (id) return { sheet: sheet, row: i + 2, taskId: id };
    }
  }
  return null;
}

/**
 * DEV (sheet-surrogate-keys). Proves the taskId-based doPost path (findRowByTaskId_) actually
 * works, entirely in-process - no deployment, no curl, no HTTP round trip. doPost is just a
 * regular function; calling it directly with a synthetic {postData: {contents: ...}} object,
 * exactly the shape a real Web App request arrives in, exercises the real function body, not a
 * reimplementation. Runs automatically at the end of repairSheet_, and separately from the "Dev:
 * Self-test taskId lookup" menu item.
 *
 * Non-destructive: picks one existing task row, remembers its current importance/urgency exactly
 * (blank or set - a genuinely already-referred row must come back exactly as it was, not wiped),
 * writes test values via doPost using that row's taskId alongside a DELIBERATELY WRONG
 * category/description - this is the actual property being proven, that taskId alone resolves
 * the row even when the category/description passed alongside it is stale or wrong, which is
 * exactly what a rename leaves you with - verifies the write landed on that exact physical row,
 * then restores the original values. Also checks that a made-up taskId is correctly rejected
 * rather than silently matching something.
 */
function selfTestTaskIdLookup_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var testRow = findAnyTaskIdRow_();
  if (!testRow) {
    ss.toast(
      "Self-test skipped: no task row with an id yet to test against.",
      "MicroTasking (dev) self-test", 6
    );
    return;
  }

  var sheet = testRow.sheet;
  var row = testRow.row;
  var taskId = testRow.taskId;
  var original = sheet.getRange(row, 4, 1, 2).getValues()[0]; // [importance, urgency], "" if blank
  var wasBlank = original[0] === "" && original[1] === "";
  var originalOwnerRepeat = sheet.getRange(row, 7, 1, 2).getValues()[0]; // setPriority claims the row, so restore these too
  var results = [];

  function callDoPost(body) {
    return JSON.parse(doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  }

  // 1. Write by taskId, with a deliberately wrong category/description alongside it - the row
  // must still be found correctly, since taskId is what a rename can't disturb.
  var writeResponse = callDoPost({
    action: "setPriority",
    taskId: taskId,
    category: "__self-test-wrong-category__",
    description: "__self-test-wrong-description__",
    importance: 0.42,
    urgency: 0.17
  });
  var afterWrite = sheet.getRange(row, 4, 1, 2).getValues()[0];
  var writeOk = writeResponse.ok && Math.abs(afterWrite[0] - 0.42) < 1e-9 && Math.abs(afterWrite[1] - 0.17) < 1e-9;
  results.push((writeOk ? "PASS" : "FAIL") + " - write by taskId, wrong category/description supplied too");

  // 2. Restore the row's original values exactly, whatever they were - never leaves real data
  // changed, whether the row was blank or already genuinely referred.
  if (wasBlank) {
    sheet.getRange(row, 4, 1, 2).setValues([["", ""]]);
  } else {
    callDoPost({ action: "setPriority", taskId: taskId, importance: Number(original[0]), urgency: Number(original[1]) });
  }
  sheet.getRange(row, 7, 1, 2).setValues([originalOwnerRepeat]);
  var afterRestore = sheet.getRange(row, 4, 1, 2).getValues()[0];
  var restoreOk = wasBlank
    ? (afterRestore[0] === "" && afterRestore[1] === "")
    : (Math.abs(afterRestore[0] - Number(original[0])) < 1e-9 && Math.abs(afterRestore[1] - Number(original[1])) < 1e-9);
  results.push((restoreOk ? "PASS" : "FAIL") + " - original values restored");

  // 3. A made-up taskId should fail cleanly, not silently match something.
  var bogusResponse = callDoPost({ action: "setPriority", taskId: "self-test-bogus-id-does-not-exist", importance: 0.5, urgency: 0.5 });
  results.push((!bogusResponse.ok ? "PASS" : "FAIL") + " - bogus taskId correctly rejected");

  var allPass = results.every(function (r) { return r.indexOf("PASS") === 0; });
  Logger.log("selfTestTaskIdLookup_ (" + sheet.getName() + " row " + row + "):\n" + results.join("\n"));
  ss.toast(
    (allPass ? "All 3 checks passed" : "SOME CHECKS FAILED - see Executions log") +
      ". Tested against " + sheet.getName() + " row " + row + ".",
    "MicroTasking (dev) self-test", 8
  );
}

/**
 * DEV (sheet-surrogate-keys), menu item only - not part of the Web App contract. Dumps every
 * tab's categoryId and each row's task id to the Executions log, and toasts a one-line summary
 * including a duplicate count, so ensureTaskIds_/ensureCategoryId_ can actually be inspected -
 * both are otherwise invisible (hidden column, Developer Metadata). Useful sequence to test the
 * copy/paste case: run this, copy a whole row (right-click the row number -> Copy, not just the
 * visible cells) into a blank row, run "Repair headers & triggers" (or just edit the sheet, since
 * onSheetEdit_ should already have self-healed it), then run this again and confirm the
 * duplicate count is still 0 and the pasted row's id differs from the row it was copied from.
 */
function listIds_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var totalRows = 0;
  var duplicates = 0;
  ss.getSheets().forEach(function (sheet) {
    if (sheet.getName() === "README") return;
    Logger.log("=== " + sheet.getName() + " (categoryId=" + categoryId_(sheet) + ") ===");
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return;
    var descriptions = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
    var ids = sheet.getRange(2, 6, lastRow - 1, 1).getValues();
    var seen = {};
    for (var i = 0; i < ids.length; i++) {
      var description = String(descriptions[i][0]).trim();
      if (!description) continue;
      var id = String(ids[i][0]).trim();
      totalRows++;
      if (id && Object.prototype.hasOwnProperty.call(seen, id)) duplicates++;
      seen[id] = true;
      Logger.log("  row " + (i + 2) + ": taskId=" + (id || "(blank!)") + "  " + description);
    }
  });
  ss.toast(
    totalRows + " task row(s) checked, " + duplicates + " duplicate id(s) found. Full detail in " +
      "Executions (clock icon, left sidebar).",
    "MicroTasking (dev)", 8
  );
}

/**
 * Installable onChange handler. A tab being inserted doesn't fire an edit event, so this fills in
 * the header row + column widths on any freshly added tab. Idempotent - it just re-headers
 * whichever non-README tab is still missing its "Description" header.
 */
function onGridChange_(e) {
  if (!e || e.changeType !== "INSERT_GRID") return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.getSheets().forEach(function (sheet) {
    if (sheet.getName() === "README") return;
    if (String(sheet.getRange("B1").getValue()).trim() === "Description") return;
    applyCategoryTabHeader_(sheet);
  });
}

/**
 * Idempotently installs the two spreadsheet triggers the live behavior needs, both *installable*
 * (not simple onEdit): an installable trigger runs with the installer's full authorization, which
 * is what makes it work reliably in a copy of the template - a plain `function onEdit` often
 * doesn't fire there. Returns true if it created anything.
 */
function ensureTriggers_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var handlers = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  var created = false;
  if (handlers.indexOf("onGridChange_") === -1) {
    ScriptApp.newTrigger("onGridChange_").forSpreadsheet(ss).onChange().create();
    created = true;
  }
  if (handlers.indexOf("onSheetEdit_") === -1) {
    ScriptApp.newTrigger("onSheetEdit_").forSpreadsheet(ss).onEdit().create();
    created = true;
  }
  return created;
}

/**
 * Installable onEdit handler (installed by ensureTriggers_ - there is deliberately no simple
 * `onEdit`, which fires unreliably in template copies and would double-run alongside this one).
 *   - A1 is the tab's master toggle: flipping it sets every row checkbox below to match.
 *   - Column B is the description: typing a description into a row with no checkbox adds one
 *     (checked); clearing a row's description (trimmed empty) deletes the whole row - checkbox,
 *     description, and link together - so the table stays gap-free.
 *   - Typing into a data row of a tab that has no header yet adds the header first.
 * Script-driven cell writes don't re-fire onEdit, so the A1 fan-out below can't loop.
 */
function onSheetEdit_(e) {
  if (!e || !e.range) return;
  var range = e.range;
  var sheet = range.getSheet();
  if (!sheet || sheet.getName() === "README") return;

  // Lazy header for a tab that was added with "+" before the onChange trigger was installed.
  if (range.getRow() >= 2 && String(sheet.getRange("B1").getValue()).trim() !== "Description") {
    applyCategoryTabHeader_(sheet);
  }

  // Master toggle in A1.
  if (range.getColumn() === 1 && range.getRow() === 1) {
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) return;
    var count = lastRow - 1;
    sheet.getRange(2, 1, count, 1).setValues(Array(count).fill([Boolean(range.getValue())]));
    return;
  }

  // Description column (B), data rows only - also covers a multi-row paste or block-clear.
  if (range.getColumn() <= 2 && range.getLastColumn() >= 2) {
    var clearedRows = [];
    for (var row = Math.max(2, range.getRow()); row <= range.getLastRow(); row++) {
      if (String(sheet.getRange(row, 2).getValue()).trim().length > 0) {
        addRowCheckbox_(sheet, row);
      } else {
        clearedRows.push(row);
      }
    }
    // Delete emptied rows bottom-up so earlier deletions don't shift the ones still to go.
    clearedRows.sort(function (a, b) { return b - a; });
    for (var i = 0; i < clearedRows.length; i++) {
      if (clearedRows[i] >= 2) sheet.deleteRow(clearedRows[i]);
    }
    // DEV (sheet-surrogate-keys): a brand-new row just got its checkbox above - give it a task id too.
    ensureTaskIds_(sheet);
    ensureOwnerColumns_(sheet);
  }

  // DEV (sheet-surrogate-keys): a paste that reached the hidden Task ID column (e.g. a whole-row
  // copy, which carries hidden cells along even though they're never visibly selected) can
  // duplicate a task id onto the pasted row - this is the exact scenario the branch exists to
  // test. Repair it immediately rather than waiting for a manual "Repair headers & triggers".
  // Idempotent, so it's harmless to also fire right after the branch above already ran.
  if (range.getLastColumn() >= 6) {
    ensureTaskIds_(sheet);
    ensureOwnerColumns_(sheet);
  }
}

/** Ensures row `row` has a checked column-A checkbox (used when a description is first typed). */
function addRowCheckbox_(sheet, row) {
  var toggleCell = sheet.getRange(row, 1);
  var rule = toggleCell.getDataValidation();
  var isCheckbox = rule != null &&
    rule.getCriteriaType() === SpreadsheetApp.DataValidationCriteria.CHECKBOX;
  if (!isCheckbox) {
    toggleCell.insertCheckboxes();
    toggleCell.setValue(true);
  }
}

/**
 * === Web App endpoints (MicroTasking <-> ActiveTasks referral bridge) ===
 *
 * Deploy from THIS sheet's bound Apps Script editor: Deploy -> New deployment -> Web app,
 * "Execute as: Me", "Who has access: Anyone with the link" (the resulting URL, not any
 * additional auth, is what keeps this private - same trust model as the sheet's own "Anyone
 * with the link" CSV export). Paste the resulting URL into the same onboarding flow that already
 * takes the Sheet share link.
 *
 * Row identity is (category = tab name, description = column B text), never a row/gid index -
 * see the comment on ensureReferralColumns_ and DEFECTS-style reasoning in SPEC.md "Task
 * referral to ActiveTasks": rows shift under onSheetEdit_'s delete-row-on-empty-description behavior,
 * so a cached row index would eventually point at the wrong row.
 *
 * DEV (sheet-surrogate-keys), additive and backward-compatible: doGet now also returns each row's
 * `taskId`/`categoryId` (see ensureTaskIds_/ensureCategoryId_ above), and doPost accepts an
 * optional `taskId` that, when present, is used INSTEAD of category+description to find the row -
 * see findRowByTaskId_. Neither app sends `taskId` yet, so every call today still takes the
 * legacy (category, description) path unchanged; this only makes the id-based path available for
 * whenever the apps are updated to use it.
 *
 * See MicroTasking's SPEC.md "Sheet connection & API (Apps Script Web App)" and ActiveTasks's SPEC.md
 * "Referral bridge" for the two apps' side of this contract.
 */

/**
 * GET ?action=getPriorities -> {"ok":true,"rows":[{"category","categoryId","description","taskId",
 * "owner","repeatAtMicros","importance","urgency"}, ...]} - only rows with an importance or urgency.
 * GET ?action=getTasks -> same row shape for EVERY described row (importance/urgency null when
 * blank): what MicroTasking uses to learn each row's owner and repeat date.
 * `owner` is always "MicroTasking" or "ActiveTasks" (a blank cell is resolved by the ownership rule,
 * see effectiveOwner_); `repeatAtMicros` is a number of microseconds since the epoch or null.
 * `taskId`/`categoryId` are null on a row/tab not yet repaired (the apps run the "repair" action
 * first, so in practice every row has one).
 */
function doGet(e) {
  var action = e && e.parameter && e.parameter.action;
  if (action !== "getPriorities" && action !== "getTasks") {
    return jsonResponse_({ ok: false, error: "Unknown or missing action" });
  }
  var all = action === "getTasks";
  try {
    var rows = [];
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ss.getSheets().forEach(function (sheet) {
      if (sheet.getName() === "README") return;
      var lastRow = sheet.getLastRow();
      if (lastRow < 2) return;
      var values = sheet.getRange(2, 2, lastRow - 1, 7).getValues(); // B..H
      var categoryId = categoryId_(sheet);
      for (var i = 0; i < values.length; i++) {
        var description = String(values[i][0]).trim();
        var importance = values[i][2];
        var urgency = values[i][3];
        var taskId = String(values[i][4]).trim();
        if (!description) continue;
        var hasPriority = !(importance === "" && urgency === "");
        if (!all && !hasPriority) continue;
        rows.push({
          category: sheet.getName(),
          categoryId: categoryId,
          description: description,
          taskId: taskId || null,
          owner: effectiveOwner_(values[i][5], importance, urgency),
          repeatAtMicros: repeatMicros_(values[i][6]),
          importance: importance === "" ? (all ? null : 0) : Number(importance),
          urgency: urgency === "" ? (all ? null : 0) : Number(urgency)
        });
      }
    });
    return jsonResponse_({ ok: true, rows: rows });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

/**
 * POST body (JSON): {"action", "taskId", ...}. Every row action is addressed by `taskId` ALONE -
 * never by tab or row number, and never by description text; a "category" sent along is an advisory
 * hint that is ignored (the row is found in whichever tab it is in, see findRowByTaskId_). A call
 * without a taskId, or with one no row carries, writes nothing.
 *  - setPriority: "importance", "urgency" (0-1). Claims the row for ActiveTasks (referral,
 *    activation, re-triage). When the row was owned by MicroTasking, any repeat date it carried is
 *    cleared, since the user is now explicitly working it.
 *  - setRepeat: "repeatAtMicros" (number, or null to clear), optionally with "importance" and
 *    "urgency" (ActiveTasks's "Complete for now": new priority + when to see it again; the row
 *    stays/becomes ActiveTasks's). An optional "owner" ("MicroTasking"/"ActiveTasks") is honored
 *    when present, with or without priority values. Without it: priority values -> ActiveTasks;
 *    no priority values -> ownership left alone except that a blank owner is claimed by the rule.
 *  - clearPriority: blanks importance/urgency/repeat and hands the row to MicroTasking.
 *  - deleteRow: removes the row entirely ("Fully complete").
 *  - createTask: appends a brand-new row to the end of the tab named "category" - checkbox checked,
 *    "description" (and optional "link") as plain text, "importance"/"urgency" (numbers 0-1, or
 *    null/omitted for none), the CALLER-GENERATED "taskId" as the row's Task ID, "owner"
 *    ("MicroTasking"/"ActiveTasks") and "repeatAtMicros" (number or null). Returns {"ok":true}.
 *    The caller picks the id so it can show the task at once and retry safely offline: if the id is
 *    already on any row the answer is {"ok":false,"code":"duplicate_task_id"} and nothing is written
 *    (callers treat that as "already created"). Other codes: no_such_tab, missing_task_id,
 *    missing_description, bad_owner. This is the one action that finds its tab by name.
 *  - repair: runs the whole repair pass (headers, Task IDs, owner/repeat columns) on every tab. Each
 *    app sends it once when it starts, so whichever runs first fixes every row.
 * Errors: {"ok":false,"error","code"} - code "missing_task_id" or "no_such_row" (error text for the
 * latter is the long-standing "No row with that task id").
 * The whole call runs under the script lock so two apps writing at once are applied one at a time.
 */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (lockErr) {
    return jsonResponse_({ ok: false, error: "Sheet is busy, try again", code: "busy" });
  }
  try {
    var body = JSON.parse(e.postData.contents);

    if (body.action === "repair") {
      var tabs = repairAllTabs_();
      return jsonResponse_({ ok: true, tabs: tabs });
    }

    var taskId = body.taskId ? String(body.taskId).trim() : "";
    if (!taskId) return jsonResponse_({ ok: false, error: "A taskId is required", code: "missing_task_id" });

    if (body.action === "createTask") return createTask_(body, taskId);

    var located = findRowByTaskId_(taskId);
    if (!located) return jsonResponse_({ ok: false, error: "No row with that task id", code: "no_such_row" });
    var sheet = located.sheet;
    var row = located.row;

    switch (body.action) {
      case "setPriority": {
        var current = sheet.getRange(row, 4, 1, 5).getValues()[0]; // D..H
        var wasOwner = effectiveOwner_(current[3], current[0], current[1]);
        sheet.getRange(row, 4, 1, 2).setValues([[Number(body.importance), Number(body.urgency)]]);
        sheet.getRange(row, 7).setValue(OWNER_ACTIVETASKS);
        if (wasOwner !== OWNER_ACTIVETASKS) sheet.getRange(row, 8).setValue("");
        break;
      }
      case "setRepeat": {
        var hasPriority = body.importance !== undefined && body.importance !== null &&
          body.urgency !== undefined && body.urgency !== null;
        var requestedOwner = (body.owner === OWNER_MICROTASKING || body.owner === OWNER_ACTIVETASKS) ? body.owner : null;
        if (hasPriority) {
          sheet.getRange(row, 4, 1, 2).setValues([[Number(body.importance), Number(body.urgency)]]);
          sheet.getRange(row, 7).setValue(requestedOwner || OWNER_ACTIVETASKS);
        } else {
          var cells = sheet.getRange(row, 4, 1, 4).getValues()[0]; // D..G
          sheet.getRange(row, 7).setValue(requestedOwner || effectiveOwner_(cells[3], cells[0], cells[1]));
        }
        var micros = body.repeatAtMicros;
        sheet.getRange(row, 8).setValue(micros === null || micros === undefined ? "" : Number(micros));
        break;
      }
      case "clearPriority":
        sheet.getRange(row, 4, 1, 2).setValues([["", ""]]);
        sheet.getRange(row, 7).setValue(OWNER_MICROTASKING);
        sheet.getRange(row, 8).setValue("");
        break;
      case "deleteRow":
        sheet.deleteRow(row);
        break;
      default:
        return jsonResponse_({ ok: false, error: "Unknown action \"" + body.action + "\"" });
    }
    return jsonResponse_({ ok: true });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/** createTask (see doPost): validates, refuses a duplicate id, appends the row. Runs under doPost's lock. */
function createTask_(body, taskId) {
  var description = body.description === undefined || body.description === null ? "" : String(body.description).trim();
  if (!description) return jsonResponse_({ ok: false, error: "A description is required", code: "missing_description" });
  var owner = String(body.owner);
  if (owner !== OWNER_MICROTASKING && owner !== OWNER_ACTIVETASKS) {
    return jsonResponse_({ ok: false, error: "owner must be MicroTasking or ActiveTasks", code: "bad_owner" });
  }
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(String(body.category));
  if (!sheet || sheet.getName() === "README") {
    return jsonResponse_({ ok: false, error: "No tab named \"" + body.category + "\"", code: "no_such_tab" });
  }
  if (findRowByTaskId_(taskId)) {
    return jsonResponse_({ ok: false, error: "That task id is already on a row", code: "duplicate_task_id" });
  }
  if (String(sheet.getRange("B1").getValue()).trim() !== "Description") applyCategoryTabHeader_(sheet);

  var row = Math.max(sheet.getLastRow(), 1) + 1;
  // Plain text first, so a description like "=1+1" is stored literally (B and C are text-formatted
  // for the whole column already; this also covers a tab that predates that).
  sheet.getRange(row, 2, 1, 2).setNumberFormat("@");
  var link = body.link === undefined || body.link === null ? "" : String(body.link);
  var hasPriority = body.importance !== undefined && body.importance !== null &&
    body.urgency !== undefined && body.urgency !== null;
  var micros = body.repeatAtMicros === undefined || body.repeatAtMicros === null ? "" : Number(body.repeatAtMicros);
  sheet.getRange(row, 1).insertCheckboxes();
  sheet.getRange(row, 1).setValue(true);
  sheet.getRange(row, 2, 1, 2).setValues([[description, link]]);
  sheet.getRange(row, 4, 1, 5).setValues([[
    hasPriority ? Number(body.importance) : "",
    hasPriority ? Number(body.urgency) : "",
    taskId,
    owner,
    micros
  ]]);
  return jsonResponse_({ ok: true });
}

/**
 * The repair pass behind both the menu's "Repair headers & triggers" and the apps' startup
 * "repair" call: every non-README tab gets its header (if missing), plain-text description columns,
 * the Importance/Urgency, Task ID and Owner/Repeat columns, and its categoryId. Task IDs are
 * assigned where missing and re-minted where duplicated; every described row ends up owned.
 * Returns the number of tabs processed.
 */
function repairAllTabs_() {
  var count = 0;
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(function (sheet) {
    if (sheet.getName() === "README") return;
    if (String(sheet.getRange("B1").getValue()).trim() !== "Description") {
      applyCategoryTabHeader_(sheet);
    } else {
      ensurePlainTextDescriptions_(sheet);
      ensureReferralColumns_(sheet);
      ensureTaskIds_(sheet);
      ensureOwnerColumns_(sheet);
      ensureCategoryId_(sheet);
    }
    count++;
  });
  return count;
}

/**
 * DEV (sheet-surrogate-keys): {sheet, row} (1-based) for the row whose Task ID column (F) matches
 * `taskId`, or null. Scans every non-README tab, not just one named tab - the whole point of a
 * task id is that it's still findable even if the row has moved to a different tab, or that tab
 * has been renamed, since the caller last synced.
 */
function findRowByTaskId_(taskId) {
  var sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets();
  for (var s = 0; s < sheets.length; s++) {
    var sheet = sheets[s];
    if (sheet.getName() === "README") continue;
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) continue;
    var ids = sheet.getRange(2, 6, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0]).trim() === taskId) return { sheet: sheet, row: i + 2 };
    }
  }
  return null;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
