export type AppLanguage = 'en' | 'simple_ng' | 'pidgin';

export interface LanguageOption {
  code: AppLanguage;
  label: string;
  shortLabel: string;
  nativeHint: string;
}

export const LANGUAGE_STORAGE_KEY = 'sticksmart_language_v1';

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'en', label: 'English', shortLabel: 'EN', nativeHint: 'Standard English' },
  {
    code: 'simple_ng',
    label: 'Simple English',
    shortLabel: 'Simple',
    nativeHint: 'Easy everyday English',
  },
  { code: 'pidgin', label: 'Pidgin', shortLabel: 'Pidgin', nativeHint: 'Nigerian Pidgin' },
];

export function loadLanguagePreference(): AppLanguage {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved === 'en' || saved === 'simple_ng' || saved === 'pidgin') {
        return saved;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 'en';
}

export function persistLanguagePreference(lang: AppLanguage): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function getLanguageDisplayName(lang: AppLanguage): string {
  return LANGUAGE_OPTIONS.find((opt) => opt.code === lang)?.label ?? 'English';
}

export type TranslationKey =
  // Language picker
  | 'lang.label'
  // Nav groups
  | 'nav.group.main'
  | 'nav.group.workspace'
  | 'nav.group.admin'
  // Nav items
  | 'nav.overview'
  | 'nav.inventory'
  | 'nav.sales'
  | 'nav.expenses'
  | 'nav.money'
  | 'nav.purchases'
  | 'nav.stockMovements'
  | 'nav.stocktake'
  | 'nav.closeout'
  | 'nav.voiceNotes'
  | 'nav.assistant'
  | 'nav.reports'
  | 'nav.suppliers'
  | 'nav.team'
  | 'nav.billing'
  | 'nav.settings'
  // Mobile bottom nav
  | 'mobile.today'
  | 'mobile.sale'
  | 'mobile.receive'
  | 'mobile.closeout'
  | 'mobile.check'
  // Topbar
  | 'topbar.stockLabel'
  | 'topbar.stockWorthTitle'
  | 'topbar.stockWorthDesc'
  | 'topbar.sellingValue'
  | 'topbar.costValue'
  | 'topbar.estMargin'
  | 'topbar.countedUnits'
  | 'topbar.expensesDeducted'
  | 'topbar.cashAtHand'
  | 'topbar.moneyLeft'
  | 'topbar.viewExpenses'
  | 'topbar.viewInventory'
  | 'topbar.viewDashboard'
  | 'topbar.searchStock'
  | 'topbar.notSet'
  | 'topbar.priceNotSet'
  | 'topbar.costNotSet'
  | 'topbar.showBalances'
  | 'topbar.hideBalances'
  | 'topbar.profile'
  | 'topbar.billingPlan'
  | 'topbar.businessSettings'
  | 'topbar.signOut'
  // Dashboard
  | 'dash.morning'
  | 'dash.afternoon'
  | 'dash.evening'
  | 'dash.today'
  | 'dash.7d'
  | 'dash.30d'
  | 'dash.trainingTour'
  | 'dash.addProduct'
  | 'dash.recordSale'
  // Calculator
  | 'calc.title'
  | 'calc.autoLive'
  | 'calc.subtitle'
  | 'calc.statusComplete'
  | 'calc.statusPartial'
  | 'calc.statusIncomplete'
  | 'calc.statusEmpty'
  | 'calc.statusPrefix'
  | 'calc.closeoutBtn'
  | 'calc.notesHeading'
  | 'calc.addCostHint'
  | 'calc.zeroSalesNotice'
  | 'calc.salesRevenue'
  | 'calc.salesRevenueSub'
  | 'calc.moneyCollected'
  | 'calc.cogs'
  | 'calc.cogsSub'
  | 'calc.cogsIncomplete'
  | 'calc.grossProfit'
  | 'calc.grossProfitSub'
  | 'calc.grossProfitIncomplete'
  | 'calc.expenses'
  | 'calc.expensesSub'
  | 'calc.operatingResult'
  | 'calc.operatingResultSub'
  | 'calc.operatingResultIncomplete'
  | 'calc.credit'
  | 'calc.creditEmpty'
  | 'calc.goodsOnHand'
  | 'calc.goodsBought'
  | 'calc.goodsSold'
  | 'calc.stockLosses'
  | 'calc.showBreakdown'
  | 'calc.hideBreakdown'
  | 'calc.goodsSoldHeading'
  | 'calc.noGoodsSold'
  | 'calc.goodsBoughtHeading'
  | 'calc.noGoodsBought'
  | 'calc.notIncludedHeading'
  | 'calc.review'
  | 'calc.viewSupporting'
  | 'calc.howCalculated'
  | 'calc.done'
  | 'calc.inspectRecords'
  | 'calc.formulaLabel'
  | 'calc.figuresLabel'
  | 'calc.includedLabel'
  | 'calc.excludedLabel'
  | 'calc.waitingCostFallback'
  | 'calc.incompleteCostsFallback'
  | 'calc.unallocatedFallback'
  // Inventory
  | 'inv.title'
  | 'inv.addProduct'
  | 'inv.sellValueCard'
  | 'inv.sellValueSub'
  | 'inv.costValueCard'
  | 'inv.countedUnitsCard'
  | 'inv.searchPlaceholder'
  | 'inv.allCategories'
  | 'inv.allStatuses'
  | 'inv.colProduct'
  | 'inv.colCategory'
  | 'inv.colQuantity'
  | 'inv.colUnit'
  | 'inv.colStatus'
  | 'inv.colUpdated'
  | 'inv.colActions'
  | 'inv.view'
  | 'inv.edit'
  // Product Form
  | 'prodForm.addTitle'
  | 'prodForm.subtitle'
  | 'prodForm.name'
  | 'prodForm.category'
  | 'prodForm.baseUnit'
  | 'prodForm.customUnit'
  | 'prodForm.sellPrice'
  | 'prodForm.costPrice'
  | 'prodForm.costHelper'
  | 'prodForm.openingQty'
  | 'prodForm.openingQtyHelper'
  | 'prodForm.lowStockThreshold'
  | 'prodForm.aliases'
  | 'prodForm.aliasesHelper'
  | 'prodForm.bulkConversionLabel'
  | 'prodForm.additionalUnits'
  // Assistant
  | 'asst.title'
  | 'asst.subtitle'
  | 'asst.suggestedLabel'
  | 'asst.you'
  | 'asst.name'
  | 'asst.thinking'
  | 'asst.placeholder'
  | 'asst.askBtn'
  | 'asst.contextTitle'
  | 'asst.contextProducts'
  | 'asst.contextVerified'
  | 'asst.contextEstimated'
  | 'asst.contextUnknown'
  | 'asst.contextSales'
  | 'asst.contextStockWorth'
  | 'asst.contextCredit'
  | 'asst.contextLanguage'
  | 'asst.contextQuota'
  | 'asst.offlineNotice'
  | 'asst.sourcePrefix'
  | 'asst.prompt1'
  | 'asst.prompt2'
  | 'asst.prompt3'
  | 'asst.prompt4'
  | 'asst.prompt5'
  | 'asst.prompt6';

const TRANSLATIONS: Record<AppLanguage, Record<TranslationKey, string>> = {
  en: {
    'lang.label': 'Language',
    'nav.group.main': 'Operations',
    'nav.group.workspace': 'Workspace',
    'nav.group.admin': 'Administration',
    'nav.overview': 'Overview',
    'nav.inventory': 'Inventory',
    'nav.sales': 'Sales',
    'nav.expenses': 'Expenses',
    'nav.money': 'Money & Capital',
    'nav.purchases': 'Purchases',
    'nav.stockMovements': 'Stock movements',
    'nav.stocktake': 'Stocktake',
    'nav.closeout': 'Daily closeout',
    'nav.voiceNotes': 'Voice notes',
    'nav.assistant': 'Sticksmartix assistant',
    'nav.reports': 'Reports',
    'nav.suppliers': 'Suppliers',
    'nav.team': 'Team and access',
    'nav.billing': 'Billing & Plan',
    'nav.settings': 'Settings',
    'mobile.today': 'Today',
    'mobile.sale': 'Sale',
    'mobile.receive': 'Receive',
    'mobile.closeout': 'Closeout',
    'mobile.check': 'Check',
    'topbar.stockLabel': 'Balance:',
    'topbar.stockWorthTitle': 'Balance (after sales & expenses)',
    'topbar.stockWorthDesc': 'Updates live automatically as you sell goods, receive stock, or record expenses.',
    'topbar.sellingValue': 'Goods left (sell value)',
    'topbar.costValue': 'Cost value (capital)',
    'topbar.estMargin': 'Est. gross margin',
    'topbar.countedUnits': 'Counted units on hand',
    'topbar.expensesDeducted': 'Expenses deducted',
    'topbar.cashAtHand': 'Cash at hand',
    'topbar.moneyLeft': 'Money left (sales − expenses)',
    'topbar.viewExpenses': 'Expenses',
    'topbar.viewInventory': 'Inventory',
    'topbar.viewDashboard': 'Dashboard',
    'topbar.searchStock': 'Search stock...',
    'topbar.notSet': 'Not set',
    'topbar.priceNotSet': 'Price not set',
    'topbar.costNotSet': 'Cost not set',
    'topbar.showBalances': 'Show balances',
    'topbar.hideBalances': 'Hide balances',
    'topbar.profile': 'Profile',
    'topbar.billingPlan': 'Billing & Plan',
    'topbar.businessSettings': 'Business settings',
    'topbar.signOut': 'Sign out',
    'dash.morning': 'Good morning',
    'dash.afternoon': 'Good afternoon',
    'dash.evening': 'Good evening',
    'dash.today': 'Today',
    'dash.7d': '7 Days',
    'dash.30d': '30 Days',
    'dash.trainingTour': 'Training tour',
    'dash.addProduct': 'Add product',
    'dash.recordSale': 'Record sale',
    'calc.title': 'Daily business calculator',
    'calc.autoLive': 'Auto-updates live',
    'calc.subtitle': 'Everything calculates automatically, tap any box to see records or ? to see how it works.',
    'calc.statusComplete': 'All details complete',
    'calc.statusPartial': 'Almost complete',
    'calc.statusIncomplete': 'Needs cost price',
    'calc.statusEmpty': 'No records yet',
    'calc.statusPrefix': 'Status:',
    'calc.closeoutBtn': 'End-of-day closeout',
    'calc.notesHeading': 'Helpful note (not an error): ',
    'calc.addCostHint': 'Add missing cost prices in Inventory',
    'calc.zeroSalesNotice': 'No confirmed sales recorded for this period yet, purchases or operating expenses recorded for these dates are shown below.',
    'calc.salesRevenue': 'Sales revenue',
    'calc.salesRevenueSub': 'Confirmed sale record(s)',
    'calc.moneyCollected': 'Money collected',
    'calc.cogs': 'Cost of goods sold',
    'calc.cogsSub': 'From product purchase costs',
    'calc.cogsIncomplete': 'Add product cost prices to calculate exact cost',
    'calc.grossProfit': 'Gross profit',
    'calc.grossProfitSub': 'Sales revenue minus cost of goods',
    'calc.grossProfitIncomplete': 'Add missing buy prices to show profit',
    'calc.expenses': 'Recorded expenses',
    'calc.expensesSub': 'Operating expense(s) (excludes stock bought)',
    'calc.operatingResult': 'Estimated profit left',
    'calc.operatingResultSub': 'Gross profit minus operating expenses',
    'calc.operatingResultIncomplete': 'Needs buy prices on sold goods first',
    'calc.credit': 'Outstanding credit',
    'calc.creditEmpty': 'No unpaid credit balances',
    'calc.goodsOnHand': 'Goods on hand (live)',
    'calc.goodsBought': 'Goods bought (received)',
    'calc.goodsSold': 'Goods sold',
    'calc.stockLosses': 'Stock losses (separate)',
    'calc.showBreakdown': 'Show goods & excluded',
    'calc.hideBreakdown': 'Hide breakdown & excluded',
    'calc.goodsSoldHeading': 'Goods sold (grouped by product & unit)',
    'calc.noGoodsSold': 'No confirmed product sales in this period.',
    'calc.goodsBoughtHeading': 'Goods bought (confirmed deliveries only)',
    'calc.noGoodsBought': 'No confirmed stock deliveries in this period.',
    'calc.notIncludedHeading': 'Not included',
    'calc.review': 'Review',
    'calc.viewSupporting': 'View supporting records',
    'calc.howCalculated': 'How is this calculated?',
    'calc.done': 'Done',
    'calc.inspectRecords': 'Inspect supporting records',
    'calc.formulaLabel': 'Formula',
    'calc.figuresLabel': 'Figures for selected period',
    'calc.includedLabel': 'Included records',
    'calc.excludedLabel': 'Missing cost / excluded',
    'calc.waitingCostFallback': 'Needs cost price',
    'calc.incompleteCostsFallback': 'Add buy prices to calculate',
    'calc.unallocatedFallback': 'Waiting for product details',
    'inv.title': 'Inventory',
    'inv.addProduct': 'Add product',
    'inv.sellValueCard': 'Est. selling value of stock',
    'inv.sellValueSub': 'Deducts automatically when sales are recorded',
    'inv.costValueCard': 'Est. cost value (capital tied up)',
    'inv.countedUnitsCard': 'Counted units on hand',
    'inv.searchPlaceholder': 'Search by name, alias, or SKU',
    'inv.allCategories': 'All categories',
    'inv.allStatuses': 'All statuses',
    'inv.colProduct': 'Product',
    'inv.colCategory': 'Category',
    'inv.colQuantity': 'Available quantity',
    'inv.colUnit': 'Unit',
    'inv.colStatus': 'Stock status',
    'inv.colUpdated': 'Last updated',
    'inv.colActions': 'Actions',
    'inv.view': 'View',
    'inv.edit': 'Edit',
    'prodForm.addTitle': 'Add product',
    'prodForm.subtitle': 'Only product name and base unit are required. Cost stays Unknown when left blank (never saved as ₦0).',
    'prodForm.name': 'Product name',
    'prodForm.category': 'Category',
    'prodForm.baseUnit': 'Base unit',
    'prodForm.customUnit': 'Custom base unit',
    'prodForm.sellPrice': 'Selling price per',
    'prodForm.costPrice': 'Purchase cost price per',
    'prodForm.costHelper': 'Leave blank if cost is unknown. Blank stays Unknown (never treated as ₦0).',
    'prodForm.openingQty': 'Opening quantity in',
    'prodForm.openingQtyHelper': 'Leave blank if uncounted, stock will be marked Unknown.',
    'prodForm.lowStockThreshold': 'Low-stock threshold',
    'prodForm.aliases': 'Aliases / common names',
    'prodForm.aliasesHelper': 'Separate multiple aliases with commas (e.g. Peak tin, Peak small).',
    'prodForm.bulkConversionLabel': 'Add bulk packaging conversion (e.g. 1 carton = 12 bottles)',
    'prodForm.additionalUnits': 'Additional selling / purchase units',
    'asst.title': 'Sticksmartix assistant',
    'asst.subtitle': 'Ask anything about your shop, profit, loss, customers, or everyday life advice. I know your account details and am always here to help.',
    'asst.suggestedLabel': 'Try asking:',
    'asst.you': 'You',
    'asst.name': 'Sticksmartix assistant',
    'asst.thinking': 'Thinking with care...',
    'asst.placeholder': 'Ask about your shop, profit, loss, customers, or life advice...',
    'asst.askBtn': 'Ask',
    'asst.contextTitle': 'Your shop at a glance',
    'asst.contextProducts': 'Products tracked',
    'asst.contextVerified': 'Verified stock',
    'asst.contextEstimated': 'Estimated stock',
    'asst.contextUnknown': 'Unknown stock',
    'asst.contextSales': 'Recorded sales',
    'asst.contextStockWorth': 'Goods on hand (worth)',
    'asst.contextCredit': 'Customer credit owed',
    'asst.contextLanguage': 'Reply language',
    'asst.contextQuota': 'Questions left this month',
    'asst.offlineNotice': 'You are offline right now. You can still view inventory, record sales, and count stock.',
    'asst.sourcePrefix': 'From:',
    'asst.prompt1': 'Which goods are almost finished?',
    'asst.prompt2': 'How much profit did I make today?',
    'asst.prompt3': 'What sold best this week?',
    'asst.prompt4': 'My shop feels slow lately, encourage me & advise me',
    'asst.prompt5': 'Help me write a polite message to a customer owing me',
    'asst.prompt6': 'How can I grow my profit without losing customers?',
  },
  simple_ng: {
    'lang.label': 'Language',
    'nav.group.main': 'Daily Work',
    'nav.group.workspace': 'My Shop',
    'nav.group.admin': 'Setup',
    'nav.overview': 'Home',
    'nav.inventory': 'My Goods',
    'nav.sales': 'Sales',
    'nav.expenses': 'Money Spent',
    'nav.money': 'Money & Capital',
    'nav.purchases': 'Buy Goods',
    'nav.stockMovements': 'Goods History',
    'nav.stocktake': 'Count Goods',
    'nav.closeout': 'Finish Today',
    'nav.voiceNotes': 'Voice Notes',
    'nav.assistant': 'Ask Helper',
    'nav.reports': 'Summary',
    'nav.suppliers': 'Suppliers',
    'nav.team': 'Workers',
    'nav.billing': 'Plan & Pay',
    'nav.settings': 'Settings',
    'mobile.today': 'Home',
    'mobile.sale': 'Sell',
    'mobile.receive': 'Buy',
    'mobile.closeout': 'Finish',
    'mobile.check': 'Check',
    'topbar.stockLabel': 'Balance:',
    'topbar.stockWorthTitle': 'Balance left (after sell & spend)',
    'topbar.stockWorthDesc': 'It removes every sale and expense by itself anytime you record them.',
    'topbar.sellingValue': 'Goods left in shop',
    'topbar.costValue': 'Money you put in (cost)',
    'topbar.estMargin': 'Expected gain',
    'topbar.countedUnits': 'Total items counted',
    'topbar.expensesDeducted': 'Expenses removed',
    'topbar.cashAtHand': 'Cash in hand',
    'topbar.moneyLeft': 'Money left (sales − spend)',
    'topbar.viewExpenses': 'Expenses',
    'topbar.viewInventory': 'My Goods',
    'topbar.viewDashboard': 'Home',
    'topbar.searchStock': 'Find item...',
    'topbar.notSet': 'No price',
    'topbar.priceNotSet': 'Put sell price',
    'topbar.costNotSet': 'Put buy price',
    'topbar.showBalances': 'Show money',
    'topbar.hideBalances': 'Hide money',
    'topbar.profile': 'My Account',
    'topbar.billingPlan': 'Plan & Pay',
    'topbar.businessSettings': 'Shop Settings',
    'topbar.signOut': 'Log out',
    'dash.morning': 'Good morning',
    'dash.afternoon': 'Good afternoon',
    'dash.evening': 'Good evening',
    'dash.today': 'Today',
    'dash.7d': '7 Days',
    'dash.30d': '30 Days',
    'dash.trainingTour': 'How to use',
    'dash.addProduct': 'Add goods',
    'dash.recordSale': 'Record sale',
    'calc.title': 'Your daily money calculator',
    'calc.autoLive': 'Calculates by itself',
    'calc.subtitle': 'No need to click any button, it adds and removes money by itself. Tap any box to see details.',
    'calc.statusComplete': 'Everything is ready',
    'calc.statusPartial': 'Almost ready',
    'calc.statusIncomplete': 'Add buy price',
    'calc.statusEmpty': 'No sale yet',
    'calc.statusPrefix': 'Note:',
    'calc.closeoutBtn': 'Close shop today',
    'calc.notesHeading': 'Small reminder (not an error): ',
    'calc.addCostHint': 'Tap here to add buy prices in My Goods',
    'calc.zeroSalesNotice': 'You have not recorded any sale for these days yet. Any goods you bought or money you spent still show below.',
    'calc.salesRevenue': 'Total sales',
    'calc.salesRevenueSub': 'sale record(s) saved',
    'calc.moneyCollected': 'Cash & transfer received',
    'calc.cogs': 'Cost of goods you sold',
    'calc.cogsSub': 'From the price you bought them',
    'calc.cogsIncomplete': 'Put buy price on your goods so we can count it',
    'calc.grossProfit': 'Gain before expenses',
    'calc.grossProfitSub': 'Sales minus buy price of goods',
    'calc.grossProfitIncomplete': 'Add buy price to see your real gain',
    'calc.expenses': 'Shop expenses',
    'calc.expensesSub': 'expense(s) like light, transport, shop rent',
    'calc.operatingResult': 'Profit left for you',
    'calc.operatingResultSub': 'Your gain minus shop expenses',
    'calc.operatingResultIncomplete': 'Put buy price on sold goods to see profit left',
    'calc.credit': 'Money customers owe you',
    'calc.creditEmpty': 'Nobody is owing you right now',
    'calc.goodsOnHand': 'Goods in shop now',
    'calc.goodsBought': 'Goods you bought',
    'calc.goodsSold': 'Goods you sold',
    'calc.stockLosses': 'Damaged / lost goods',
    'calc.showBreakdown': 'See full goods list',
    'calc.hideBreakdown': 'Hide goods list',
    'calc.goodsSoldHeading': 'Goods you sold',
    'calc.noGoodsSold': 'No goods sold for these days yet.',
    'calc.goodsBoughtHeading': 'Goods you received',
    'calc.noGoodsBought': 'No goods received for these days yet.',
    'calc.notIncludedHeading': 'Not counted yet',
    'calc.review': 'Check',
    'calc.viewSupporting': 'See records',
    'calc.howCalculated': 'How we get this number?',
    'calc.done': 'Okay',
    'calc.inspectRecords': 'See the records',
    'calc.formulaLabel': 'How we count it',
    'calc.figuresLabel': 'Numbers for these days',
    'calc.includedLabel': 'Counted records',
    'calc.excludedLabel': 'Missing buy price / skipped',
    'calc.waitingCostFallback': 'Put buy price',
    'calc.incompleteCostsFallback': 'Add buy price first',
    'calc.unallocatedFallback': 'Add item name',
    'inv.title': 'My Goods',
    'inv.addProduct': 'Add goods',
    'inv.sellValueCard': 'Total worth if you sell all',
    'inv.sellValueSub': 'It reduces by itself anytime you sell',
    'inv.costValueCard': 'Money used to buy these goods',
    'inv.countedUnitsCard': 'Total pieces counted',
    'inv.searchPlaceholder': 'Type item name to find it',
    'inv.allCategories': 'All types',
    'inv.allStatuses': 'All conditions',
    'inv.colProduct': 'Item',
    'inv.colCategory': 'Type',
    'inv.colQuantity': 'How many left',
    'inv.colUnit': 'Pack / Piece',
    'inv.colStatus': 'Condition',
    'inv.colUpdated': 'Last changed',
    'inv.colActions': 'Action',
    'inv.view': 'Open',
    'inv.edit': 'Change',
    'prodForm.addTitle': 'Add new goods',
    'prodForm.subtitle': 'Only the item name and how you sell it (piece, pack, carton) are required. If you forget the buy price, just leave it empty.',
    'prodForm.name': 'Item name',
    'prodForm.category': 'Group / Type',
    'prodForm.baseUnit': 'How you sell it',
    'prodForm.customUnit': 'Write your own unit',
    'prodForm.sellPrice': 'Sell price for 1',
    'prodForm.costPrice': 'Buy price for 1',
    'prodForm.costHelper': 'If you do not know the buy price yet, leave it empty.',
    'prodForm.openingQty': 'How many you have now in',
    'prodForm.openingQtyHelper': 'If you have not counted it yet, leave it empty.',
    'prodForm.lowStockThreshold': 'Warn me when left reaches',
    'prodForm.aliases': 'Other names people call it',
    'prodForm.aliasesHelper': 'Put comma between names (like: Peak tin, small milk).',
    'prodForm.bulkConversionLabel': 'Do you also buy in carton or pack? (e.g. 1 carton = 12)',
    'prodForm.additionalUnits': 'Other ways you sell or buy',
    'asst.title': 'Your friendly helper',
    'asst.subtitle': 'Ask me anything about your shop, gain, loss, debt, or life matter. I know your shop records and I am here to support you like a good friend.',
    'asst.suggestedLabel': 'Tap to ask:',
    'asst.you': 'You',
    'asst.name': 'Sticksmartix Helper',
    'asst.thinking': 'Checking your shop & thinking...',
    'asst.placeholder': 'Ask about your shop, money, customers, or life advice...',
    'asst.askBtn': 'Send',
    'asst.contextTitle': 'Your shop summary',
    'asst.contextProducts': 'Items in shop',
    'asst.contextVerified': 'Counted items',
    'asst.contextEstimated': 'Guess count',
    'asst.contextUnknown': 'Not counted yet',
    'asst.contextSales': 'Sales saved',
    'asst.contextStockWorth': 'Goods worth now',
    'asst.contextCredit': 'Customers owing',
    'asst.contextLanguage': 'Language',
    'asst.contextQuota': 'Questions left',
    'asst.offlineNotice': 'No internet right now. You can still see your goods and save sales.',
    'asst.sourcePrefix': 'From:',
    'asst.prompt1': 'Which goods are almost finished?',
    'asst.prompt2': 'How much gain did I make today?',
    'asst.prompt3': 'Which item sold fast this week?',
    'asst.prompt4': 'Market is slow today, encourage me and give me advice',
    'asst.prompt5': 'Write a nice message for a customer owing me money',
    'asst.prompt6': 'How can I make more profit without chasing customers?',
  },
  pidgin: {
    'lang.label': 'Language',
    'nav.group.main': 'Daily Hustle',
    'nav.group.workspace': 'My Shop',
    'nav.group.admin': 'Setup',
    'nav.overview': 'Home',
    'nav.inventory': 'My Goods',
    'nav.sales': 'Sales',
    'nav.expenses': 'Money Wey Go',
    'nav.money': 'Money & Capital',
    'nav.purchases': 'Buy Goods',
    'nav.stockMovements': 'Goods History',
    'nav.stocktake': 'Count Goods',
    'nav.closeout': 'Close Today',
    'nav.voiceNotes': 'Voice Notes',
    'nav.assistant': 'Ask Padi',
    'nav.reports': 'Summary',
    'nav.suppliers': 'Suppliers',
    'nav.team': 'Workers',
    'nav.billing': 'Plan & Pay',
    'nav.settings': 'Settings',
    'mobile.today': 'Home',
    'mobile.sale': 'Sell',
    'mobile.receive': 'Buy',
    'mobile.closeout': 'Close',
    'mobile.check': 'Check',
    'topbar.stockLabel': 'Balance:',
    'topbar.stockWorthTitle': 'Balance wey remain (after sell & spend)',
    'topbar.stockWorthDesc': 'E dey minus goods wey you sell and expenses by itself anytime you record am.',
    'topbar.sellingValue': 'Goods wey remain',
    'topbar.costValue': 'Capital inside goods',
    'topbar.estMargin': 'Gain wey go come',
    'topbar.countedUnits': 'Goods wey you count',
    'topbar.expensesDeducted': 'Money wey you spend',
    'topbar.cashAtHand': 'Cash for hand',
    'topbar.moneyLeft': 'Money left (sell − spend)',
    'topbar.viewExpenses': 'Expenses',
    'topbar.viewInventory': 'My Goods',
    'topbar.viewDashboard': 'Home',
    'topbar.searchStock': 'Find goods...',
    'topbar.notSet': 'No price',
    'topbar.priceNotSet': 'Put sell price',
    'topbar.costNotSet': 'Put buy price',
    'topbar.showBalances': 'Show money',
    'topbar.hideBalances': 'Hide money',
    'topbar.profile': 'My Account',
    'topbar.billingPlan': 'Plan & Pay',
    'topbar.businessSettings': 'Shop Settings',
    'topbar.signOut': 'Comot (Log out)',
    'dash.morning': 'Good morning',
    'dash.afternoon': 'Good afternoon',
    'dash.evening': 'Good evening',
    'dash.today': 'Today',
    'dash.7d': '7 Days',
    'dash.30d': '30 Days',
    'dash.trainingTour': 'Show me how',
    'dash.addProduct': 'Add goods',
    'dash.recordSale': 'Write sale',
    'calc.title': 'Your daily money calculator',
    'calc.autoLive': 'E dey calculate by itself',
    'calc.subtitle': 'No need to press anything, e dey update live by itself. Tap any box to see full gist.',
    'calc.statusComplete': 'Every tin complete',
    'calc.statusPartial': 'Almost complete',
    'calc.statusIncomplete': 'Add buy price',
    'calc.statusEmpty': 'No sale yet',
    'calc.statusPrefix': 'Status:',
    'calc.closeoutBtn': 'Close shop today',
    'calc.notesHeading': 'Small heads-up (no be error): ',
    'calc.addCostHint': 'Tap here to add buy price inside My Goods',
    'calc.zeroSalesNotice': 'You never write any sale for these days yet. Goods wey you buy or expenses still dey show below.',
    'calc.salesRevenue': 'Total sales',
    'calc.salesRevenueSub': 'sale record(s) saved',
    'calc.moneyCollected': 'Money wey enter hand',
    'calc.cogs': 'Buy price of goods sold',
    'calc.cogsSub': 'From how much you buy am',
    'calc.cogsIncomplete': 'Add buy price make we calculate am well',
    'calc.grossProfit': 'Gain before expenses',
    'calc.grossProfitSub': 'Sales minus buy price',
    'calc.grossProfitIncomplete': 'Add buy price to see your true gain',
    'calc.expenses': 'Shop expenses',
    'calc.expensesSub': 'expense(s) like fuel, light, transport',
    'calc.operatingResult': 'Profit wey remain',
    'calc.operatingResultSub': 'Your gain minus expenses',
    'calc.operatingResultIncomplete': 'Put buy price for sold goods first',
    'calc.credit': 'Debt (who owe you)',
    'calc.creditEmpty': 'Nobody owe you money now',
    'calc.goodsOnHand': 'Goods left for shop',
    'calc.goodsBought': 'Goods you buy',
    'calc.goodsSold': 'Goods you sell',
    'calc.stockLosses': 'Spoil / lost goods',
    'calc.showBreakdown': 'See full goods gist',
    'calc.hideBreakdown': 'Hide full gist',
    'calc.goodsSoldHeading': 'Goods wey you sell',
    'calc.noGoodsSold': 'No sale for these days yet.',
    'calc.goodsBoughtHeading': 'Goods wey land',
    'calc.noGoodsBought': 'No goods land for these days yet.',
    'calc.notIncludedHeading': 'Never enter count',
    'calc.review': 'Check',
    'calc.viewSupporting': 'See full gist',
    'calc.howCalculated': 'How we take count am?',
    'calc.done': 'Okay',
    'calc.inspectRecords': 'See the records',
    'calc.formulaLabel': 'How we calculate am',
    'calc.figuresLabel': 'Numbers for these days',
    'calc.includedLabel': 'Records counted',
    'calc.excludedLabel': 'No buy price / skipped',
    'calc.waitingCostFallback': 'Add buy price',
    'calc.incompleteCostsFallback': 'Add buy price first',
    'calc.unallocatedFallback': 'Add item name',
    'inv.title': 'My Goods',
    'inv.addProduct': 'Add goods',
    'inv.sellValueCard': 'How much all goods go sell',
    'inv.sellValueSub': 'E dey minus by itself anytime you sell',
    'inv.costValueCard': 'Money you take buy goods',
    'inv.countedUnitsCard': 'Goods wey you count',
    'inv.searchPlaceholder': 'Type name to find goods',
    'inv.allCategories': 'All types',
    'inv.allStatuses': 'All status',
    'inv.colProduct': 'Goods',
    'inv.colCategory': 'Type',
    'inv.colQuantity': 'How many remain',
    'inv.colUnit': 'Unit',
    'inv.colStatus': 'Status',
    'inv.colUpdated': 'Last update',
    'inv.colActions': 'Action',
    'inv.view': 'Open',
    'inv.edit': 'Edit',
    'prodForm.addTitle': 'Add new goods',
    'prodForm.subtitle': 'Just put the name and how you sell am. If you no remember buy price, leave am blank.',
    'prodForm.name': 'Goods name',
    'prodForm.category': 'Type',
    'prodForm.baseUnit': 'How you sell am',
    'prodForm.customUnit': 'Write your own unit',
    'prodForm.sellPrice': 'Sell price for 1',
    'prodForm.costPrice': 'Buy price for 1',
    'prodForm.costHelper': 'If you no know buy price now, leave am empty.',
    'prodForm.openingQty': 'How many dey shop now in',
    'prodForm.openingQtyHelper': 'If you never count am, just leave am empty.',
    'prodForm.lowStockThreshold': 'Alert me when remain reach',
    'prodForm.aliases': 'Other name people call am',
    'prodForm.aliasesHelper': 'Put comma between names (e.g. Peak tin, small milk).',
    'prodForm.bulkConversionLabel': 'You dey buy in carton or pack? (e.g. 1 carton = 12)',
    'prodForm.additionalUnits': 'Other way you sell or buy',
    'asst.title': 'Your shop padi',
    'asst.subtitle': 'Ask me anything, your shop, gain, loss, debt, or life matter. I sabi your full shop gist and I dey here for you.',
    'asst.suggestedLabel': 'Try ask:',
    'asst.you': 'You',
    'asst.name': 'Sticksmartix Padi',
    'asst.thinking': 'I dey check your shop & think am well...',
    'asst.placeholder': 'Ask about your shop, profit, loss, customer, or life gist...',
    'asst.askBtn': 'Ask',
    'asst.contextTitle': 'Your shop gist',
    'asst.contextProducts': 'Goods recorded',
    'asst.contextVerified': 'Counted goods',
    'asst.contextEstimated': 'Guess count',
    'asst.contextUnknown': 'Never count',
    'asst.contextSales': 'Sales saved',
    'asst.contextStockWorth': 'Goods worth now',
    'asst.contextCredit': 'Who owe you',
    'asst.contextLanguage': 'Language',
    'asst.contextQuota': 'Questions remain',
    'asst.offlineNotice': 'Network no dey now. You still fit check your goods and write sales.',
    'asst.sourcePrefix': 'From:',
    'asst.prompt1': 'Which goods don almost finish?',
    'asst.prompt2': 'How much gain I make today?',
    'asst.prompt3': 'Which goods sell pass this week?',
    'asst.prompt4': 'Market slow today, ginger me and give me advice',
    'asst.prompt5': 'Help me write sweet message for customer wey owe me',
    'asst.prompt6': 'How I go increase gain without losing customer?',
  },
};

export function t(lang: AppLanguage, key: TranslationKey): string {
  return TRANSLATIONS[lang]?.[key] ?? TRANSLATIONS.en[key] ?? key;
}
