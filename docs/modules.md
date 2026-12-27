# Set up personal modules

Starting in RC3, new workspaces have all built-in modules enabled, with or without sample records. Open **Settings → Modules** and choose **Disable** beside anything you don’t need. Choose **Enable** to bring it back. Both actions apply to every collection in that module for the whole workspace and require a workspace administrator.

Disabling a module hides its collections and saved views without deleting records, attachments, mappings or customizations. Use **Workspace objects** to show or hide individual collections and change their order. Visibility does not replace access permissions.

Upgrades keep your existing setup. Use **Preview** to install a missing module or update it. Review its collections and map compatible fields before confirming. For example, attach Contacts to People to keep your existing people and their links.

## Build a collection from reusable features

The recipe editor requires RC3 or later. Each collection is a starting configuration. A **property** holds a value, a **feature** uses one or more properties, and a **component** groups properties and features for reuse. A **module** packages related collections. An administrator can combine them without writing code.

Try an inspection checklist with the same step timer used in Recipes:

1. In **Settings → Modules → Custom object**, name the collection **Inspections**. Open **Features & components** and choose **Guided steps with timers**.
2. Use **Create steps property**, or map a compatible steps property. Set **Feature label** to `Run inspection` and choose **Add feature**. Under **Card summary & photos**, select the properties to show, in order. **New record defaults** prefills the creation form; you can change each value before saving.
3. Open **Save a component**, enter `Inspection`, check **Run inspection** and save the component. Its steps property travels with it. Choose **Save object**.
4. Open **Vehicles → Customize object → Features & components → Reuse a component**. Choose **Inspections · Inspection v1**, enter `Annual` as the instance name and choose **Insert component**. Repeat with `Weekly` for an independent set of steps. Save the object.
5. Open a vehicle, add a timed step such as “Check tire pressure”, then choose **Run inspection**. Each instance uses its own steps. To share the configuration, choose **Export component** and use **Import component** in another collection.

To group components, choose a parent when saving a component. To publish an update, select **Revise** under **Save a component**, include the additions, then choose **Save next version** and save the object. Existing instances stay pinned. In the destination, select the new version and enter the original instance name and mappings. Review the new properties and features before choosing **Update component**. Updates preserve local labels and defaults. Use a new instance name for incompatible changes.

## Duplicate a module without copying records

In **Settings → Modules → Create a module or duplicate collections**, enter a new name. Select a whole module or individual collections. For example, select all of **kitchen** to get separate recipes, meal plans and shopping lists. Review the preview and choose **Create module** or **Export module**. To install an exported file, use **Install a JSON module** and review the changes.

Use **Customize copy keys** to give copied collections or properties new API names. Links between selected collections point to their copies. Other links still point to their original destinations. For a checklist template and its runs, include both collections so the runs can link back to their new template. When building these from scratch, save the template collection first. Add **Checklist runs** to the destination, set the Template relation to the source, then add **Run a checklist template** to the source and select the destination.

Choose **Edit** beside a feature to change its label, mapped properties or destination. **Form layout** lets you put frequently used fields first and mark short fields as compact. Save the object to apply the changes.

Copies include definitions, templates and configured defaults. They start without records, files, grants, automation rules, personal views or device credentials. Review template text and defaults before sharing a file. Configure **Device sync** and automation destinations separately. Disable either module independently.

Financial and approval rules apply to the feature wherever you put it. Create a new collection to add a governed role, or use the versioned installer for adoption. Posted entries stay immutable, and financial collections are excluded from device sync, offline capture and external AI by default. Removing a module from navigation keeps its data and rules.

## Turn a recipe into a shopping list

1. Open **Recipes → New recipe**, name the dish and set the original number of servings to four.
2. Under **Ingredients**, add an ingredient such as two cups of flour. Save the ingredient. Add a step, its instructions and a time, then save the step and create the recipe.
3. Open the recipe and change **Servings** to three. Two cups should now read as one and a half. Choose **Create shopping list** and open the resulting list to check items off.
4. When cooking, start the timer beside a timed step. Keep the recipe open to follow the next step.

## Track macros

**Macro tracking** requires RC4 or later. On an upgraded workspace, finish the API and worker rollout, then install it from **Settings → Modules** using **Preview**. You can also add the **Macro tracking** feature to a custom collection by mapping a date and a nutrition property.

1. Open **Food log**. For an earlier meal, select the day under **Daily macros** first. Choose **New food entry**, name the meal, check the date and optionally choose a meal category.
2. Choose **Add ingredient**. Enter **Amount eaten** in grams. For **Label serving**, use the weight printed beside the nutrition facts, or leave it blank for 100 g. Enter protein, carbs, fat and optional calories for that serving. For example, if the label says 80 kcal per 30 g and you ate 45 g, the preview shows 120 kcal. Without label calories, the estimate uses 4 kcal per gram of protein or carbs and 9 per gram of fat.
3. Choose **Save ingredient** and repeat for other foods. **Recent ingredients** lets you search up to 100 distinct foods from visible entries in the same collection. Adjust the copied portion without changing the original.
4. Optionally, with a [photo model](AI.md#use-a-separate-model-for-photos) configured, take or choose a picture. Only **Estimate ingredients** sends the resized photo to the displayed model. Lifebase does not attach or retain it. Check portions and nutrition in the ingredient menu and add anything the photo missed, such as oil. Choose **Add reviewed ingredients** to append them or **Discard estimates** to start over. Photo estimates stay marked until you verify them and uncheck **Estimated from a photo**.
5. Choose **Create food entry**. Expand the entry count under **Daily macros** to see which meals contributed. Filters and access permissions apply. Entries without dates or ingredients are excluded. Editing a portion recalculates its contribution.

![Food log on a phone showing daily totals for a breakfast bowl with 100 g of yogurt and 50 g of berries.](images/food-log.webp)

## Plan and log workouts

Open **Workouts** for today’s schedule, a quick session or an editable starter program. [Training](TRAINING.md) covers set logging, encrypted offline sessions, progression, program enrollment and custom mappings.

## Pack from a checklist

In **Checklists**, create a checklist template with a passport, charger and tickets. Start a run for this trip and check off a packed item. Start another run from the template for the next trip. Each run keeps its own completion state.

Use **Trips** to add stops and reservations. Give each leg its actual departure and arrival time zones. Check the chronological itinerary, especially for overnight flights.

## Track spending

In **Personal finance**, create an account, set its currency and opening balance, then record a small expense with an explicit currency such as `USD 25.00`. Check the account and budget after posting. Correct a posted mistake with a reversal. For a transfer, select different editable accounts in the same currency.

Use only the last four digits of a card. Finance capture needs a network connection. External chat and embedding providers exclude financial records by default.

## Keep recurring work visible

Use **Habits** for a weekly target and daily check-ins. Use **Subscriptions** for the price and renewal of a recurring service. In **Customize home**, enable **Renewals**, **Timeline** or **Checklists** to put upcoming work on the first screen.

For a repeating task, set **Repeat** before marking it done. Completion creates the next task. For a personal reminder instead, open **Share and discuss** and set a reminder. Snooze or dismiss it in **Shared with me**.
