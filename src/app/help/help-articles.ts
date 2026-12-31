/**
 * The Help Center's how-to articles at /help/<slug> (2026-11-24 SEO audit
 * HC1, HC7). Each step was traced through the app's own code on
 * `reviewedAt`: the labels are the ones the app renders, the limits the ones
 * it enforces. When a flow's UI changes, re-trace it and move its date;
 * `help-articles.test.ts` fails once an article is a year past review.
 */

export interface HelpSection {
	heading: string;
	/** Text before the steps. */
	paragraphs?: string[];
	steps?: string[];
	/** Notes after the steps. */
	after?: string[];
}

export interface HelpArticle {
	slug: string;
	/** The H1. */
	title: string;
	/** The `<title>`, before the " | TenantFlow" suffix; at most 60 rendered. */
	metaTitle: string;
	/** The meta description, 120 to 155 characters. */
	description: string;
	/** One line for the /help list. */
	summary: string;
	intro: string;
	/** Which plans the article applies to, when not every plan. */
	plans?: string;
	sections: HelpSection[];
	related: { label: string; href: string }[];
	publishedAt: string;
	reviewedAt: string;
}

const PUBLISHED_AT = "2026-11-25";
const REVIEWED_AT = "2026-11-25";

export const HELP_ARTICLES: HelpArticle[] = [
	{
		slug: "import-properties-from-csv",
		title:
			"Import your properties, units, tenants and leases from a spreadsheet",
		metaTitle: "Import Properties, Tenants and Leases",
		description:
			"Bring your properties, units, tenants and leases into TenantFlow from one Excel or CSV file, or from a separate CSV file for each, and fix any errors.",
		summary:
			"Bring everything in from one Excel or CSV file, or one kind of record at a time.",
		intro:
			"If you keep one spreadsheet with a row for each unit, import it all at once. To add only one kind of record, use the separate CSV import on its own page.",
		sections: [
			{
				heading: "Import one spreadsheet",
				steps: [
					"Open Import a Spreadsheet: it's on the setup window, your dashboard's setup list and the empty Properties page, and in search (press Ctrl+K, or Cmd+K on a Mac).",
					"Choose your own Excel or CSV file, up to 250 rows and 5 MB, or download the template and fill it in. Use one row for each unit.",
					"Check columns shows which of your columns TenantFlow matched to each detail. Change any that are wrong.",
					"If the file has no city, state, ZIP code or lease start date, fill it in once for the rows that lack it.",
					"Read the preview: what will be added at each property, what is worth checking, and any row that will be left out and why.",
					"Choose when rent tracking starts, then click Add to my account. Everything is saved together, or nothing is.",
				],
			},
			{
				heading: "What one spreadsheet can say",
				paragraphs: [
					"A property's name can be on its first row only, and a whole address can be in one cell. A unit marked Vacant is added without a tenant, and a total row is skipped. Rent and deposits are whole dollars.",
					"A blank or past lease end date makes the lease month to month. Each lease is added as active, with a 3-day grace period and the property's own state. TenantFlow records no signatures for it.",
					"Importing the same file again adds only what is new: a property is matched by its address, a unit by its number, and a tenant by their name and email. A unit that already has a lease keeps it: a different rent or tenant in the file is listed under Worth checking, and nothing is changed. A lease that has ended isn't added again.",
				],
			},
			{
				heading: "Where each separate import lives",
				paragraphs: [
					"Properties: Import Properties on the Properties page. Units: Import Units in the Units card of a property's page. A single-family home, condo or townhouse with no units yet asks whether it has one unit or several: choose Several units to see it. Tenants: Import Tenants on the Tenants page. Leases: Import Leases on the Leases page. Import properties, units and tenants first: a lease row names them.",
				],
			},
			{
				heading: "Run a separate import",
				steps: [
					"Each takes a CSV file of up to 100 rows. Click the import button. The dialog's first step is Upload.",
					"Under Need a template?, click Download and fill in the template in your spreadsheet app. Keep the header row.",
					"Save it as CSV (comma-separated, UTF-8) and select it, or drag it onto the upload area. The file can be up to 5 MB: a file that isn't a CSV, or is larger, is refused with the reason under the upload area.",
					"Review the preview. Every row must show Valid before you can continue.",
					"Click Import. Rows are added one by one, and the result shows how many were imported.",
				],
			},
			{
				heading: "The columns each separate import needs",
				paragraphs: [
					"Properties: name, address_line1, city, state (two letters), postal_code (a US ZIP code) and property_type: SINGLE_FAMILY, MULTI_UNIT, APARTMENT, COMMERCIAL, CONDO, TOWNHOUSE or OTHER. address_line2 is optional.",
					"Units: unit_number and rent_amount (whole dollars). bedrooms (0 for a studio), bathrooms, square_feet and status are optional. Units are added to the property whose page you're on.",
					"Tenants: email, first_name and last_name. phone and status are optional. Add emergency contacts afterward, from each tenant's Edit page.",
				],
			},
			{
				heading: "Fix errors",
				paragraphs: [
					"If any row has an error, the preview lists it as the column and the problem, and nothing is imported until you fix the file and upload it again. If some rows fail while importing, the others stay added: download the failed rows, correct them, and click Retry failed rows.",
					"A unit import holds back any row whose unit_number the property already has, or that repeats another row's. Property, tenant and lease imports don't check for records you already have, so importing the same file twice adds those rows twice.",
				],
			},
			{
				heading: "Your plan's limits",
				paragraphs: [
					"Properties and units count toward your plan: the Free plan covers up to 3 properties and 3 units, the free trial and Starter up to 10 and 25, Growth up to 20 and 100, and Max has no limit. A spreadsheet that goes past your plan's limit is not added at all, and the preview warns you first. In a separate import, only the rows past the limit fail, and the failed rows list says which limit they reached.",
				],
			},
			{
				heading: "The separate lease import",
				paragraphs: [
					"A lease row names its property, unit and tenant the way you know them: property (its name), unit (its number; leave it blank when the property has one unit) and tenant_email, then start_date and end_date (YYYY-MM-DD), rent_amount, security_deposit and payment_day. Leave end_date blank for a month-to-month lease, which has no end date. rent_currency, status and grace_period_days are optional.",
					"status is draft or active: leave it blank for a draft, and use active for a lease that is already signed and running. An active lease can't have an end_date before today. grace_period_days is the lease's grace period, a whole number from 0 to 30: leave it blank for 3 days.",
					"Before anything is imported, each row is matched to your records, ignoring capital letters and extra spaces. The preview names any row that doesn't match, such as a property name you don't have or two properties with the same name, and nothing imports until every row matches.",
					"A lease imported as a draft stays a draft until it's signed. To mark several signed at once, tick them on the Leases page and click Mark signed: each selected draft becomes Active, and TenantFlow records no signatures for them.",
				],
			},
		],
		related: [
			{
				label: "Add a tenant and create a lease",
				href: "/help/add-a-tenant-and-create-a-lease",
			},
			{
				label: "Property management on the features page",
				href: "/features#property-management",
			},
		],
		publishedAt: PUBLISHED_AT,
		reviewedAt: "2026-12-30",
	},
	{
		slug: "add-a-tenant-and-create-a-lease",
		title: "Add a tenant and create a lease",
		metaTitle: "Add a Tenant and Create a Lease",
		description:
			"Add a tenant record in TenantFlow, then create a draft lease for them in four steps: the property and unit, the terms, the details, and a final review.",
		summary:
			"Add the tenant's record, then build their lease in the four-step lease form.",
		intro:
			"A tenant is a record you keep, not a user: they never get a login. Add the tenant, then create the lease, which starts as a draft.",
		sections: [
			{
				heading: "Add the tenant",
				steps: [
					"Click Tenants in the sidebar, then Add Tenant.",
					"Enter their first name, last name and email address. The phone number is optional.",
					"Optionally pick a property, and a unit if it has more than one.",
					"Click Add Tenant.",
				],
				after: [
					"If you picked a property, TenantFlow takes you straight to a new lease with the tenant, property and unit filled in. Add an emergency contact later from the tenant's Edit page.",
				],
			},
			{
				heading: "Create the lease",
				paragraphs: [
					"Click Leases in the sidebar, then New Lease, and work through the four steps with Next.",
				],
				steps: [
					"Selection: choose the property, an available unit and the primary tenant. Choosing the unit fills in its rent. No record for the tenant yet? Click Add New Tenant, enter their name and email, then Add Tenant: they become the lease's primary tenant.",
					"Terms: pick a duration or set the start and end dates, then the monthly rent, security deposit, the day rent is due, the grace period and any late fee. Amounts are whole dollars.",
					"Details (all optional): maximum occupants, governing state, pet policy, which utilities are included or the tenant's responsibility, property rules, and the lead-based paint disclosure for properties built before 1978.",
					"Review: check everything, then click Create Draft Lease.",
				],
			},
			{
				heading: "After you create it",
				paragraphs: [
					"The lease opens as a draft, and the unit's status doesn't change until the lease becomes active. Send it for e-signature from the lease's page: it becomes active when both of you have signed.",
					"A unit can't have two active or pending leases with overlapping dates.",
				],
			},
		],
		related: [
			{
				label: "Send a lease for e-signature",
				href: "/help/send-a-lease-for-e-signature",
			},
			{
				label: "Track rent in a lease's ledger",
				href: "/help/track-rent-in-the-ledger",
			},
		],
		publishedAt: PUBLISHED_AT,
		reviewedAt: "2026-11-27",
	},
	{
		slug: "send-a-lease-for-e-signature",
		title: "Send a lease for e-signature",
		metaTitle: "How to Send a Lease for E-Signature",
		description:
			"Send a draft lease to your tenant for e-signature in TenantFlow: what the tenant receives, how you countersign, and how to resend or cancel a request.",
		summary:
			"Email your tenant a signing link, countersign in the app, and file the executed PDF on the lease.",
		intro:
			"Send a draft lease to its tenant from the lease's page. The tenant signs from an emailed link, with no account; you sign in the app. When both have signed, the lease becomes active and the executed PDF is filed on it.",
		plans:
			"Every paid plan includes lease e-sign: 5 signature requests a month on Starter, 25 on Growth, and no limit on Max. On the free trial and the Free plan, sending asks you to choose a plan first.",
		sections: [
			{
				heading: "Before you send",
				paragraphs: [
					"The lease must be a draft with a tenant attached, and the tenant needs an email address. Open it from Leases: the Send for Signature button shows in the lease header only while the lease is a draft with a tenant.",
				],
			},
			{
				heading: "Send the request",
				steps: [
					"Open the lease from Leases.",
					"Click Send for Signature.",
					"Add a message if you like, list any immediate family members, and enter the Landlord notice address (required): the address where the tenant must send formal notices.",
					"Optionally click Preview PDF to open the unsigned lease in a new tab.",
					"Click Send for Signature. The lease's status becomes Pending Signature.",
				],
				after: [
					"While the request is open, the lease's rent, deposit, dates, unit, tenant and contract text can't be edited.",
				],
			},
			{
				heading: "What your tenant sees",
				paragraphs: [
					'Your tenant gets an email titled "Please sign your lease agreement" with a Review & Sign Lease button. The link is single-use, tied to their email, and expires in 14 days; they don\'t need an account.',
					"On the signing page they see the property, unit, rent and dates, consent to sign electronically, open and read the full lease, type their full legal name, and click Sign Lease.",
				],
			},
			{
				heading: "Countersign",
				steps: [
					"Open the lease while it is Pending Signature.",
					"Click Sign Lease, confirm that you have read the lease and agree to be bound by it, and click Sign as Owner.",
				],
				after: [
					"Either of you can sign first. The lease becomes Active when the second signature lands, and you get an in-app notification when your tenant signs.",
				],
			},
			{
				heading: "After both have signed",
				paragraphs: [
					"The executed PDF includes an electronic signature audit certificate with each party's signing time. It is filed automatically in the lease's Documents and in the document vault, under the Lease category, and can't be removed. Your tenant is emailed a copy; you can download it with Download Signed Lease on the lease.",
				],
			},
			{
				heading: "Resend or cancel a request",
				paragraphs: [
					"Resend emails your tenant a new link and stops the old one working. It doesn't count toward Growth's monthly limit.",
					"Cancel Request puts the lease back to draft, stops the tenant's link working and clears any signature already given. Sending it again counts as a new request.",
				],
			},
			{
				heading: "Your monthly limit",
				paragraphs: [
					"Settings, Billing, Usage shows how many of Growth's 25 requests you've used this month. A request beyond the limit asks you to upgrade to Max.",
				],
			},
		],
		related: [
			{
				label: "Add a tenant and create a lease",
				href: "/help/add-a-tenant-and-create-a-lease",
			},
			{
				label: "Lease management on the features page",
				href: "/features#lease-management",
			},
			{ label: "Compare plans", href: "/pricing" },
		],
		publishedAt: PUBLISHED_AT,
		reviewedAt: REVIEWED_AT,
	},
	{
		slug: "upload-and-organize-documents",
		title: "Upload and organize documents",
		metaTitle: "Upload and Organize Rental Documents",
		description:
			"Upload PDFs and images to a property, lease, tenant, maintenance request, inspection or expense, sort them by category, and find them in the vault.",
		summary:
			"Attach files to the record they belong to, sort them by category, and find any of them in the vault.",
		intro:
			"Every document lives on the record it belongs to: a property, lease, tenant, maintenance request, inspection or expense. The document vault lists all of them in one place, with search and filters.",
		sections: [
			{
				heading: "Upload files to a record",
				steps: [
					"Open the property, lease, tenant, maintenance request or inspection.",
					"In its Documents card, pick a category for the files you're about to add. The default is Other; one category applies to the whole batch.",
					"Click Upload and choose one or more files.",
				],
				after: [
					"Files can be PDF, JPG, PNG or WebP, up to 10 MB each. Anything else is skipped, and the message after the upload says which files were skipped and why. A file's name becomes its title, so name files the way you'll want to search for them.",
					"An expense's receipts go in the Receipts section of its dialog on the Expenses page, where the category starts at Receipt.",
				],
			},
			{
				heading: "Photograph a receipt, or split it between properties",
				steps: [
					"On your phone, open the Expenses page and tap Photograph a receipt. The camera opens, and the expense form opens with your photo attached. On a computer, click Add expense and choose the file under Receipts.",
					"Enter the receipt's total, its date and its category.",
					"If it covers more than one property, turn on Split between properties. Give each part its property, unit and amount, or click Split evenly.",
					"Click Save expenses. The parts must add up to the total.",
				],
				after: [
					"Each part becomes an expense of its own, so reports count it under its own property, including the Schedule E report. The receipt is stored once and shows on every part.",
					"Editing or deleting one part leaves the others as they are. An expense that repeats can't be split.",
				],
			},
			{
				heading: "Set up your categories",
				paragraphs: [
					"Seven categories come built in: Lease, Receipt, Tax return, Inspection report, Maintenance invoice, Insurance and Other. Under Settings, Categories, you can add your own, rename or reorder any of them, and delete the ones you added; deleting one moves its documents to a category you choose.",
				],
			},
			{
				heading: "Find a document in the vault",
				steps: [
					"Click Documents in the sidebar, then Open the vault.",
					"Search by words in a document's title, or filter by the kind of record it belongs to, by category, or by the date it was uploaded.",
					"Click a document to preview it, or use its download button.",
				],
				after: [
					"The vault is read-only: upload and remove documents on the record they belong to.",
				],
			},
			{
				heading: "Remove a document",
				paragraphs: [
					"On the record's Documents card, click Remove on the document and confirm. This deletes the file for good. E-signed leases are filed automatically and can't be removed.",
				],
			},
		],
		related: [
			{
				label: "Download your documents for tax season",
				href: "/help/download-documents-for-tax-season",
			},
			{
				label: "The document vault on the features page",
				href: "/features#document-vault",
			},
		],
		publishedAt: PUBLISHED_AT,
		reviewedAt: "2026-12-30",
	},
	{
		slug: "download-documents-for-tax-season",
		title: "Download your documents for tax season",
		metaTitle: "Download Rental Documents for Tax Season",
		description:
			"Download a year of receipts, invoices and tax documents from TenantFlow's document vault as one ZIP file, filtered by category, record type and date.",
		summary:
			"Filter the vault to the files your accountant needs and download them as one ZIP.",
		intro:
			"The document vault downloads exactly what its filters show, as a single ZIP. Narrow it to a year's receipts and invoices, and hand your accountant one file.",
		sections: [
			{
				heading: "Download a filtered set",
				steps: [
					"Click Documents in the sidebar, then Open the vault.",
					"Set the date range to the tax year, and pick the categories you need, such as Receipt, Maintenance invoice and Tax return.",
					"Click Download all. The button shows how many files the ZIP will hold.",
				],
			},
			{
				heading: "What's in the ZIP",
				paragraphs: [
					"Files are grouped in folders by the kind of record they belong to (property, lease, tenant and so on) and named after each document's title. If a file can't be read, a _DOWNLOAD_NOTES.txt file in the ZIP lists it.",
				],
			},
			{
				heading: "Limits",
				paragraphs: [
					"One ZIP holds up to 500 documents. If your filters match more, the button is disabled: narrow the date range or the categories and download in parts.",
					"The date filter uses the date a document was uploaded, not the date on the receipt. Upload receipts as they come in, and a year's filter will catch them.",
				],
			},
			{
				heading: "Your financial reports",
				paragraphs: [
					"The vault holds your files; your reports come from Reports. Every plan exports the income statement, cash flow statement, balance sheet and year-end report as CSV, and Growth and Max add PDF year-end and tax-document exports.",
					"The Schedule E report puts each property's rent and expenses for a tax year on the lines of the IRS form, as a CSV or PDF for your tax preparer, on every plan. It leaves out depreciation, and it doesn't decide which expenses are deductible.",
				],
			},
		],
		related: [
			{
				label: "Upload and organize documents",
				href: "/help/upload-and-organize-documents",
			},
			{
				label: "Free landlord tax deduction tracker",
				href: "/resources/landlord-tax-deduction-tracker",
			},
		],
		publishedAt: PUBLISHED_AT,
		reviewedAt: REVIEWED_AT,
	},
	{
		slug: "track-rent-in-the-ledger",
		title: "Track rent in a lease's ledger",
		metaTitle: "Track Rent and Payments in the Ledger",
		description:
			"Start a rent ledger for a lease in TenantFlow, record the payments you receive, add late fees or credits, and correct an entry with a reversal.",
		summary:
			"Start a lease's ledger, record payments you receive, and see its running balance.",
		intro:
			"Each lease has its own ledger of charges, payments and a running balance. TenantFlow doesn't move money: you record the payments you've already received, however your tenant paid.",
		sections: [
			{
				heading: "Start tracking a lease",
				steps: [
					"Open the lease from Leases and choose the Ledger tab.",
					"Click Start tracking rent.",
					"Pick the date to start from, and enter what the tenant owes on that date, including rent already due that hasn't been paid (0 if the tenant is current).",
					"Click Start tracking rent.",
				],
				after: [
					"History before the start date isn't rebuilt: the ledger begins with an opening balance line on that date.",
					"To start every untracked lease at once, open Rent Roll and click Start tracking all untracked leases. Each ledger opens at $0 from the date you pick, so start a lease that already owes rent, or needs a prorated first month, from its own Ledger tab first.",
					"If you chose a start date still to come, the Ledger tab shows it with a Start earlier button. Pick the earlier date and what the tenant owed on it; that replaces the first choice.",
				],
			},
			{
				heading: "How rent charges are added",
				paragraphs: [
					"Once a lease is tracked, a Rent charge for its monthly rent posts each month, due on the lease's payment day (the month's last day in a shorter month). Rent due on or after your start date is charged as soon as you start tracking; each later month's charge posts in a nightly run. Rent due before the start date isn't charged: it belongs in the opening balance. If the start month's rent was already due and is still unpaid, include it in the balance and answer Yes when asked whether the balance includes that month's rent: it is recorded as that month's rent charge, so the Rent Roll shows the month as charged.",
					"A lease that starts after its payment day isn't charged a full month for its first month. When you start tracking in that month, you can add a prorated amount (the rent times the days left in the month, divided by the days in the month), change it, or leave it out and add a line later. Late fees are never added automatically.",
				],
			},
			{
				heading: "Record a payment",
				steps: [
					"On the Ledger tab, click Record receipt.",
					"Choose the charge the payment applies to.",
					"Check the amount and the date. They fill in from the charge, with what is still owed on it and its due date (today, if it isn't due yet); change them to what you received and when. The date can't be in the future: record a post-dated check on the day you deposit it.",
					"Add a method, such as cash, check or Zelle. It's a label for your records only.",
					"Click Record receipt.",
				],
				after: [
					"A partial payment is fine: record one receipt per payment. An overpayment becomes a credit.",
					"To record a month's rent for several leases, open Rent Roll, select the leases, click Mark paid, and choose one date and method for all of them. Each is recorded for what it still owes for that month.",
				],
			},
			{
				heading: "Add a late fee, another charge or a credit",
				paragraphs: [
					"Click Add line, choose Late fee, Other charge or Credit, and enter the amount, date and a description. A charge raises the balance; a credit lowers it.",
				],
			},
			{
				heading: "Record a security deposit you received",
				paragraphs: [
					"Deposits are kept apart from rent. Open the lease and, in the Security deposit card, click Record deposit. Enter the amount, the date you received it and, if you like, where it's held, such as a bank name. Leave account numbers out.",
					"The card shows what you hold next to the amount in the lease. A deposit paid in parts is one entry per part. Deposits don't count as rent received. To correct an entry, use its Reverse entry button and record it again.",
				],
			},
			{
				heading: "Deduct from a deposit and record what you returned",
				paragraphs: [
					"In the Security deposit card, click Add deduction for each amount you keep. Choose a reason, enter the amount and date, and describe what it was for. For cleaning, damage or other, you can point to a room from the move-out inspection or to an expense on the property.",
					"A deduction for rent or charges owed asks which ledger charge it pays and records that payment on the ledger. Reversing the deduction reverses the payment, and reversing the payment reverses the deduction.",
					"When you give money back, click Record return and enter the amount, the date and the day the tenant moved out. You can't deduct or return more than you hold.",
				],
			},
			{
				heading: "Check your state's return deadline and write the letter",
				paragraphs: [
					"Once a deposit is recorded, the Security deposit card shows the return deadline for the property's state, with its statute. Where the law counts a plain number of days from move-out, set the move-out day and the card shows the date. In other states the count can start on a different day, so the card shows the rule without a date.",
					"After you record a deduction or a return, click Deposit letter. The PDF lists the deposit, each deduction and what you returned. Download it, or save it to the lease's documents. TenantFlow doesn't send it for you.",
					"The deadline and the letter are for your records, not legal advice. Some states ask for specific wording, receipts or a way of sending it, so check the statute first.",
				],
			},
			{
				heading: "See deposits in your reports",
				paragraphs: [
					"The balance sheet lists the deposits you hold apart from cash, and the same amount as money you owe tenants. The cash flow lists deposits received and returned.",
					"What you keep for cleaning, damage or other reasons is income on the income statement, on the day you keep it. Rent owed that you take from a deposit isn't counted again, because the charge already was.",
					"The year-end report and tax documents show that money on its own line, Deposit Money Kept, and count it in net income. The Schedule E report doesn't include it, so tell your tax preparer about it.",
				],
			},
			{
				heading: "Correct a mistake",
				paragraphs: [
					"Entries are never edited or deleted. Use the Reverse entry button on the row instead: it posts an offsetting entry, and the original stays on the ledger marked Reversed. Reversing a charge also reverses the payments recorded against it.",
				],
			},
			{
				heading: "Read the balance",
				paragraphs: [
					"The Ledger tab shows the balance, the total charged and the total received. Each row shows a running balance and a status: Paid, Partial, Unpaid or Late. A charge counts as late once the lease's grace period has passed after its due date: with a 3-day grace, rent due on the 1st is late from the 5th.",
				],
			},
		],
		related: [
			{
				label: "Rent ledger and financial reports on the features page",
				href: "/features#financial-reporting",
			},
			{
				label: "Add a tenant and create a lease",
				href: "/help/add-a-tenant-and-create-a-lease",
			},
		],
		publishedAt: PUBLISHED_AT,
		reviewedAt: "2026-11-27",
	},
	{
		slug: "import-a-bank-statement",
		title: "Import a bank statement and match it to rent and expenses",
		metaTitle: "Import a Bank Statement (CSV)",
		description:
			"Import your bank's CSV file into TenantFlow, match deposits to rent and withdrawals to expenses, and undo a match. No bank connection is needed.",
		summary:
			"Save your bank's CSV file, then match deposits to rent and withdrawals to expenses.",
		intro:
			"You download a CSV file from your bank and choose it on the Bank Import page. TenantFlow never connects to your bank or moves money, and nothing is recorded until you confirm it.",
		sections: [
			{
				heading: "Save your bank's file",
				steps: [
					"On your bank's website, open the account and download its activity as CSV, sometimes called Excel or spreadsheet. Use one file per account.",
					"In TenantFlow, open Bank Import from the menu and click Choose file, or drag the file onto the page. It can be up to 5MB and 1,000 rows.",
					"Check the columns. Many banks' files are recognized; otherwise choose the date, description and amount columns yourself. Your choice is remembered for the next file.",
					"Look over the preview, name the account, such as Checking, and click Save.",
				],
				after: [
					"Rows you saved from an earlier file are skipped, so files with overlapping dates are fine. Two identical charges on one day are both kept.",
					"The file itself isn't kept, and long account and card numbers are cut to their last four digits.",
				],
			},
			{
				heading: "Match deposits to rent",
				paragraphs: [
					"Each deposit shows what it most likely paid, from the tenant's name, who paid for each lease before, and what each lease still owes. Only leases with a rent ledger can be matched.",
				],
				steps: [
					"If the suggestion is right, click Record payment. It adds the payment to the lease's ledger, dated the day of the deposit.",
					"If you had already recorded that payment, the button says Match instead. It links the two and adds nothing.",
					"Otherwise, click Choose and tick what the deposit paid. One deposit can cover several charges or leases.",
					"For anything else, such as a transfer or a refund, click Not rent.",
				],
				after: [
					"A security deposit isn't rent. Record it in the lease's Security deposit card instead.",
				],
			},
			{
				heading: "Let it remember who pays",
				paragraphs: [
					"Once you match a deposit, TenantFlow remembers the payer's name for that lease. Their next deposit is suggested for the same lease, even when the payer isn't the tenant, such as a parent or a housing agency. You still confirm each one.",
					"Payers remembered, at the bottom of the Deposits tab, lists them. Click Remove next to a name to stop its suggestions for that lease. Payments you already matched stay. Undoing a match also takes back what it taught.",
					"A deposit where the bank gives no name, such as a mobile deposit, can't be remembered.",
				],
			},
			{
				heading: "Match withdrawals to expenses",
				steps: [
					"If you've paid someone before, the withdrawal shows the category and property you used last time. Click Record expense to use them again, for this withdrawal's amount and date.",
					"If you had already recorded that expense, the button says Match instead. It links the two and adds nothing. A receipt you split between properties is matched as one, for its total.",
					"Otherwise, click Choose. Pick an expense you already recorded, or add a new one with its property, unit, category and payee.",
					"For anything else, such as a transfer or personal spending, click Not an expense.",
				],
				after: [
					"To attach a receipt, edit the expense on the Expenses page after you save it.",
					"A new expense is for the whole withdrawal. To record only part of it, or to split it between properties, use Add expense on the Expenses page, then match it here.",
				],
			},
			{
				heading: "Undo a match or remove a file",
				paragraphs: [
					"Click Undo on a reviewed row to send it back to review. A payment the match recorded is reversed on the ledger, and an expense it recorded is deleted. Payments and expenses you had recorded yourself stay.",
					"Reversing the payment on the lease, or deleting the expense on the Expenses page, sends the row back to review too.",
					"To take back a whole file, click Remove next to it under Imported files. Undo what you matched from it first.",
				],
			},
		],
		related: [
			{
				label: "Track rent in a lease's ledger",
				href: "/help/track-rent-in-the-ledger",
			},
			{
				label: "Download your documents for tax season",
				href: "/help/download-documents-for-tax-season",
			},
			{ label: "Privacy policy", href: "/privacy" },
		],
		publishedAt: "2026-12-26",
		reviewedAt: "2026-12-30",
	},
	{
		slug: "change-plan-or-cancel",
		title: "Change your plan or cancel",
		metaTitle: "Change Your TenantFlow Plan or Cancel",
		description:
			"Choose a plan when your trial ends, upgrade or downgrade, or cancel your TenantFlow subscription, and what happens to your records afterward.",
		summary:
			"Pick a plan, switch plans, or cancel, and what happens to your data when a plan ends.",
		intro:
			"Billing lives under Settings, Billing. Your properties, tenants and leases are kept whatever you choose.",
		sections: [
			{
				heading: "Choose a plan",
				steps: [
					"Open Settings and choose the Billing tab.",
					"Click Choose a Plan, or View All Plans.",
					"Pick Starter, Growth or Max and confirm. Checkout opens in Stripe.",
				],
				after: [
					"Plans in the app are billed monthly. For annual billing, choose your plan from the pricing page.",
				],
			},
			{
				heading: "Upgrade or downgrade",
				paragraphs: [
					"With a subscription in place, the Billing tab's Manage Plan button, and Upgrade or Downgrade on the plans page, take you to Stripe's billing portal, where the change is made. You can also update your payment method and see invoices there.",
				],
			},
			{
				heading: "Cancel",
				steps: [
					"On the Billing tab, click Cancel Plan.",
					"Click Yes, cancel plan.",
				],
				after: [
					"Your plan stays active until the end of the period you've paid for, and you can click Reactivate Plan until then.",
				],
			},
			{
				heading: "When a plan or trial ends",
				paragraphs: [
					"Your properties, tenants and leases are kept, and nothing is deleted unless you ask. An account with up to 3 properties and 3 units moves to the Free plan by itself and stays open. It has the rent roll, tenants, leases, repairs, expenses and reports, with 1GB of document storage and no lease e-sign.",
					"A larger account needs a plan. Until you choose one, only Settings and the plans page open: from Settings you can download your data, request account deletion, or resubscribe.",
					"Recurring expenses pause too. When you choose a plan again, the entries they would have added while your plan was inactive are added, each on its own date.",
					"The free trial lasts 14 days and needs no card. You get an email about three days before it ends, and another when it has ended.",
				],
			},
		],
		related: [
			{
				label: "Download your data or delete your account",
				href: "/help/download-your-data-or-delete-your-account",
			},
			{ label: "Plans and pricing", href: "/pricing" },
		],
		publishedAt: PUBLISHED_AT,
		reviewedAt: "2026-12-12",
	},
	{
		slug: "download-your-data-or-delete-your-account",
		title: "Download your data or delete your account",
		metaTitle: "Download Your Data or Delete Your Account",
		description:
			"Download a JSON copy of your TenantFlow records, or request account deletion: what the export holds, what deletion removes, and how to cancel a request.",
		summary:
			"Export your records as a JSON file, or schedule your account for deletion.",
		intro:
			"Both live under Settings, My Data, and both stay open after a plan or trial ends.",
		sections: [
			{
				heading: "Download your data",
				steps: [
					"Open Settings and choose the My Data tab.",
					"Under Data Portability, click Download My Data.",
				],
				after: [
					"You get a JSON file with your profile, properties, units, tenants, leases, maintenance requests, expenses and recurring expenses, your property key dates, your communication history with tenants, and the list of your documents. The document files themselves aren't in it: download those from the vault. The rent ledger, recorded security deposits, late notices, inspections, turnovers, vendors, rental applications, imported bank transactions, the terms you accepted at sign-up and your feedback form answers aren't included either.",
				],
			},
			{
				heading: "Request account deletion",
				steps: [
					"On the My Data tab, under Danger Zone, click Delete My Account.",
					"Type DELETE to confirm, then click Request Account Deletion.",
				],
				after: [
					"Deletion runs 30 days after your request. If a lease is still active then, it waits until none is.",
					"A paid plan stops renewing when you make the request. If you cancel the deletion, you can resume the plan under Settings, Billing.",
				],
			},
			{
				heading: "What deletion removes and keeps",
				paragraphs: [
					"Your sign-in, name, email, phone, photo and emergency contact are deleted, your properties are marked inactive, and your notifications, rental applications, imported bank transactions, property key dates and communication history with tenants are deleted. Your recurring expenses stop, so no new entries are added. Your property photos are deleted 30 days later. Your leases, tenants, maintenance requests, inspections, turnovers, vendors, documents, expenses, security deposits, late notices and rent records are kept for 7 years, then deleted.",
				],
			},
			{
				heading: "Cancel a deletion request",
				paragraphs: [
					"Until deletion runs, the My Data tab shows when it's scheduled and a Cancel Deletion button.",
				],
			},
		],
		related: [
			{
				label: "Change your plan or cancel",
				href: "/help/change-plan-or-cancel",
			},
			{ label: "Privacy policy", href: "/privacy" },
			{ label: "Security policy", href: "/security-policy" },
		],
		publishedAt: PUBLISHED_AT,
		reviewedAt: "2026-12-29",
	},
];

export function helpArticle(slug: string): HelpArticle | undefined {
	return HELP_ARTICLES.find((article) => article.slug === slug);
}
